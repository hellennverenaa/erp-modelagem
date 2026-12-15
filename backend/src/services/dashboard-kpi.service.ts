import { In, SelectQueryBuilder } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTesteStatus } from '../entities/OrdemTeste';
import { OcorrenciaProducao, StatusOcorrencia } from '../entities/OcorrenciaProducao';
import { Inspecao, TipoInspecao } from '../entities/Inspecao';
import { Retrabalho } from '../entities/Retrabalho';
import { Anexo } from '../entities/Anexo';
import { Planta } from '../entities/Planta';
import { Setor } from '../entities/Setor';
import {
  PlantaScopeError,
  PlantaScopeUser,
  resolvePlantaScopeFromUser,
} from '../middlewares/planta-scope';

export interface FiltrosDashboardInput {
  plantaId?: string;
  setorId?: string;
  dataInicio?: string;
  dataFim?: string;
}

export interface EscopoPlantasDashboard {
  acessoTodasPlantas: boolean;
  plantaId: string | null;
}

export class DashboardRequestError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

function safeNum(val: number | null | undefined, decimals = 2): number {
  if (val == null || isNaN(val as number)) return 0;
  return Number((val as number).toFixed(decimals));
}

function proximoDia(data: string): string {
  const valor = new Date(`${data}T00:00:00.000Z`);
  valor.setUTCDate(valor.getUTCDate() + 1);
  return valor.toISOString().slice(0, 10);
}

function aplicarFiltroPeriodo(
  queryBuilder: SelectQueryBuilder<any>,
  colunaData: string,
  filtros: Pick<FiltrosDashboardInput, 'dataInicio' | 'dataFim'>,
): void {
  if (filtros.dataInicio) {
    queryBuilder.andWhere(`${colunaData} >= :dataInicio`, { dataInicio: filtros.dataInicio });
  }
  if (filtros.dataFim) {
    queryBuilder.andWhere(`${colunaData} < :dataFimExclusiva`, {
      dataFimExclusiva: proximoDia(filtros.dataFim),
    });
  }
}

export class DashboardKpiService {
  public async resolverEscopoPlantas(
    user: PlantaScopeUser | undefined,
    _plantaIdSolicitada?: string,
  ): Promise<EscopoPlantasDashboard> {
    const plantaId = resolvePlantaScopeFromUser(user);
    return { acessoTodasPlantas: false, plantaId };
  }

  public async validarSetorNoEscopo(setorId: string | undefined, escopo: EscopoPlantasDashboard): Promise<void> {
    if (!setorId) return;

    const setor = await AppDataSource.getRepository(Setor)
      .createQueryBuilder('setor')
      .where('setor.id = :setorId', { setorId })
      .getOne();

    if (!setor) {
      throw new DashboardRequestError(
        400,
        'SETOR_FORA_DO_ESCOPO',
        'O setor informado não está disponível para a planta selecionada.',
      );
    }

    if (escopo.plantaId && setor.plantaId !== escopo.plantaId) {
      throw new PlantaScopeError('O setor informado pertence a outra unidade.');
    }
  }

  public async carregarFiltros(
    user: PlantaScopeUser | undefined,
    plantaIdSolicitada?: string,
  ) {
    const escopo = await this.resolverEscopoPlantas(user, plantaIdSolicitada);
    const plantaRepo = AppDataSource.getRepository(Planta);
    const plantas = escopo.plantaId
      ? await plantaRepo.find({ where: { id: escopo.plantaId }, order: { nome: 'ASC' } })
      : await plantaRepo.find({ order: { nome: 'ASC' } });
    const plantaIds = plantas.map((planta) => planta.id);
    const setores = plantaIds.length > 0
      ? await AppDataSource.getRepository(Setor).find({
          where: { plantaId: In(plantaIds) },
          relations: { planta: true },
          order: { nome: 'ASC' },
        })
      : [];

    return {
      acessoTodasPlantas: escopo.acessoTodasPlantas,
      plantaId: escopo.plantaId,
      plantas: plantas.map((planta) => ({
        id: planta.id,
        nome: planta.nome,
        ativo: planta.ativo,
      })),
      setores: setores.map((setor) => ({
        id: setor.id,
        nome: setor.nome,
        plantaId: setor.plantaId,
        planta: setor.planta?.nome ?? 'Planta não informada',
        ativo: setor.ativo,
      })),
    };
  }

  public async carregarKpis(
    user: PlantaScopeUser | undefined,
    filtros: FiltrosDashboardInput,
  ) {
    const escopo = await this.resolverEscopoPlantas(user, filtros.plantaId);
    await this.validarSetorNoEscopo(filtros.setorId, escopo);

    const [kpiA, kpiBResultado, kpiC, kpiD] = await Promise.all([
      this.calcularKpiA(escopo, filtros),
      this.calcularKpiB(escopo, filtros),
      this.calcularKpiC(escopo, filtros),
      this.calcularKpiD(escopo, filtros),
    ]);

    return {
      kpiA,
      kpiB: kpiBResultado.itens,
      kpiC,
      kpiD,
      kpiBTotal: kpiBResultado.total,
      kpiBResumo: kpiBResultado.resumo,
    };
  }

  private async calcularKpiA(escopo: EscopoPlantasDashboard, filtros: FiltrosDashboardInput) {
    const kpiAParams: unknown[] = [OrdemTesteStatus.REPROVADO];
    const condicoesKpiA: string[] = ['o.status <> $1'];

    if (escopo.plantaId) {
      kpiAParams.push(escopo.plantaId);
      condicoesKpiA.push(`o.planta_id = $${kpiAParams.length}`);
    }
    if (filtros.dataInicio) {
      kpiAParams.push(filtros.dataInicio);
      condicoesKpiA.push(`o.data_inicio >= $${kpiAParams.length}`);
    }
    if (filtros.dataFim) {
      kpiAParams.push(proximoDia(filtros.dataFim));
      condicoesKpiA.push(`o.data_inicio < $${kpiAParams.length}`);
    }
    if (filtros.setorId) {
      kpiAParams.push(filtros.setorId);
      const setorParam = `$${kpiAParams.length}`;
      condicoesKpiA.push(`(
        (o.rota_snapshot IS NOT NULL AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(COALESCE(o.rota_snapshot->'etapas', '[]'::jsonb)) etapa
          WHERE etapa->>'setorId' = ${setorParam}
        ))
        OR (o.rota_snapshot IS NULL AND EXISTS (
          SELECT 1 FROM rastreamentos r_f WHERE r_f.planta_id = o.planta_id AND r_f.ordem_teste_id = o.id AND r_f.setor_id = ${setorParam}::uuid
        ))
      )`);
    }

    const kpiASql = `
      WITH ordens_filtradas AS (
        SELECT
          o.id,
          o.planta_id,
          o.modelo_id,
          o.codigo_barras,
          o.data_inicio,
          o.data_fim_real,
          o.status,
          o.possui_caixa_teste,
          o.permitir_avanco_parcial,
          m.nome AS modelo_nome,
          ma.nome AS marca_nome,
          ma.cor_hex AS marca_cor_hex
        FROM ordens_teste o
        LEFT JOIN modelos m ON m.id = o.modelo_id
        LEFT JOIN marcas ma ON ma.id = m.marca_id
        WHERE ${condicoesKpiA.join(' AND ')}
      ),
      ultimo_rastreamento_por_ordem AS (
        SELECT DISTINCT ON (r.ordem_teste_id)
          r.ordem_teste_id,
          COALESCE(s.nome, 'Aguardando entrada') AS setor_atual,
          CASE WHEN r."tipoLote" = 'CAIXA_TESTE' THEN 'CAIXA_TESTE' ELSE 'LOTE_PRINCIPAL' END AS tipo_lote
        FROM ordens_filtradas o
        INNER JOIN rastreamentos r ON r.planta_id = o.planta_id AND r.ordem_teste_id = o.id
        LEFT JOIN setores s ON s.id = r.setor_id
        ORDER BY r.ordem_teste_id, COALESCE(r.data_saida, r.data_entrada, r.created_at) DESC, r.created_at DESC
      ),
      lead_time_por_lote AS (
        SELECT
          o.id AS ordem_id,
          COALESCE(o.modelo_id::text, o.codigo_barras) AS modelo_chave,
          o.codigo_barras,
          o.data_inicio,
          o.status,
          COALESCE(o.modelo_nome, 'N/A') AS modelo,
          COALESCE(o.marca_nome, 'N/A') AS marca,
          o.marca_cor_hex,
          COALESCE(ur.setor_atual, 'Em acompanhamento') AS etapa_atual,
          CASE WHEN r."tipoLote" = 'CAIXA_TESTE' THEN 'CAIXA_TESTE' ELSE 'LOTE_PRINCIPAL' END AS tipo_lote,
          MIN(COALESCE(r.data_entrada, r.created_at)) AS inicio_lote,
          MAX(r.data_saida) AS fim_lote,
          CASE
            WHEN o.permitir_avanco_parcial THEN
              GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (MAX(COALESCE(r.data_saida, NOW())) - MIN(COALESCE(r.data_entrada, r.created_at)))) / 60)
                - COALESCE(SUM(COALESCE(r.tempo_pausado_min, 0)), 0)
              )
            ELSE
              SUM(
                CASE
                  WHEN r.data_saida IS NOT NULL THEN COALESCE(r.tempo_permanencia_min, 0)
                  ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(r.data_entrada, r.created_at))) / 60))
                END
              )
          END AS total_min
        FROM ordens_filtradas o
        INNER JOIN rastreamentos r ON r.planta_id = o.planta_id AND r.ordem_teste_id = o.id
        LEFT JOIN ultimo_rastreamento_por_ordem ur ON ur.ordem_teste_id = o.id
        GROUP BY
          o.id,
          o.modelo_id,
          o.codigo_barras,
          o.data_inicio,
          o.status,
          o.permitir_avanco_parcial,
          o.modelo_nome,
          o.marca_nome,
          o.marca_cor_hex,
          ur.setor_atual,
          CASE WHEN r."tipoLote" = 'CAIXA_TESTE' THEN 'CAIXA_TESTE' ELSE 'LOTE_PRINCIPAL' END
      ),
      resumo_wip AS (
        SELECT COUNT(DISTINCT id)::int AS total_ordens_ativas FROM ordens_filtradas
      ),
      ordens_ativas_lista AS (
        SELECT
          o.id AS "ordemId",
          o.codigo_barras AS "ordemCodigo",
          COALESCE(o.modelo_nome, 'N/A') AS "modeloNome",
          COALESCE(o.marca_nome, 'N/A') AS "marcaNome",
          o.marca_cor_hex AS "marcaCorHex",
          COALESCE(ur.tipo_lote, CASE WHEN o.possui_caixa_teste THEN 'CAIXA_TESTE' ELSE 'LOTE_PRINCIPAL' END) AS "tipoLote",
          COALESCE(ur.setor_atual, 'Aguardando entrada') AS "setorAtual",
          o.status,
          o.data_inicio AS "dataInicio"
        FROM ordens_filtradas o
        LEFT JOIN ultimo_rastreamento_por_ordem ur ON ur.ordem_teste_id = o.id
        ORDER BY o.data_inicio DESC
        LIMIT 100
      ),
      top_ct AS (
        SELECT
          ordem_id AS "ordemId",
          codigo_barras AS "ordemCodigo",
          modelo AS "modeloNome",
          marca AS "marcaNome",
          marca_cor_hex AS "marcaCorHex",
          ROUND((total_min / 60.0)::numeric, 2)::float AS "leadTimeHoras",
          COALESCE(inicio_lote, data_inicio) AS "dataInicio",
          fim_lote AS "dataFim",
          total_min / 60.0 AS horas
        FROM lead_time_por_lote
        WHERE tipo_lote = 'CAIXA_TESTE'
        ORDER BY data_inicio DESC
        LIMIT 5
      ),
      top_lp AS (
        SELECT
          ordem_id AS "ordemId",
          codigo_barras AS "ordemCodigo",
          modelo AS "modeloNome",
          marca AS "marcaNome",
          marca_cor_hex AS "marcaCorHex",
          ROUND((total_min / 60.0)::numeric, 2)::float AS "leadTimeHoras",
          COALESCE(inicio_lote, data_inicio) AS "dataInicio",
          fim_lote AS "dataFim",
          total_min / 60.0 AS horas
        FROM lead_time_por_lote
        WHERE tipo_lote = 'LOTE_PRINCIPAL'
        ORDER BY data_inicio DESC
        LIMIT 5
      ),
      lp_mais_recente_por_modelo AS (
        SELECT DISTINCT ON (modelo_chave)
          ordem_id,
          codigo_barras,
          tipo_lote,
          ROUND((total_min / 60.0)::numeric, 2)::float AS lead_time_horas,
          modelo,
          marca,
          marca_cor_hex,
          data_inicio,
          status,
          etapa_atual
        FROM lead_time_por_lote
        WHERE tipo_lote = 'LOTE_PRINCIPAL'
        ORDER BY modelo_chave, data_inicio DESC
      ),
      grafico_top10 AS (
        SELECT
          ordem_id AS "ordemId",
          codigo_barras AS "codigoBarras",
          tipo_lote AS "tipoLote",
          lead_time_horas AS "leadTimeHoras",
          modelo,
          marca,
          marca_cor_hex AS "marcaCorHex",
          data_inicio AS "dataInicio",
          status,
          etapa_atual AS "etapaAtual"
        FROM lp_mais_recente_por_modelo
        ORDER BY lead_time_horas DESC, data_inicio DESC
        LIMIT 10
      )
      SELECT
        (SELECT total_ordens_ativas FROM resumo_wip) AS total_ordens_ativas,
        COALESCE((SELECT AVG(horas) FROM top_ct), 0)::float AS media_caixa_teste,
        COALESCE((SELECT AVG(horas) FROM top_lp), 0)::float AS media_lote_principal,
        COALESCE((SELECT json_agg(g) FROM grafico_top10 g), '[]'::json) AS grafico,
        COALESCE((SELECT json_agg(oa) FROM ordens_ativas_lista oa), '[]'::json) AS ordens_ativas,
        COALESCE((SELECT json_agg(json_build_object(
          'ordemId', ct."ordemId",
          'ordemCodigo', ct."ordemCodigo",
          'modeloNome', ct."modeloNome",
          'marcaNome', ct."marcaNome",
          'marcaCorHex', ct."marcaCorHex",
          'leadTimeHoras', ct."leadTimeHoras",
          'dataInicio', ct."dataInicio",
          'dataFim', ct."dataFim"
        )) FROM top_ct ct), '[]'::json) AS lotes_caixa_teste,
        COALESCE((SELECT json_agg(json_build_object(
          'ordemId', lp."ordemId",
          'ordemCodigo', lp."ordemCodigo",
          'modeloNome', lp."modeloNome",
          'marcaNome', lp."marcaNome",
          'marcaCorHex', lp."marcaCorHex",
          'leadTimeHoras', lp."leadTimeHoras",
          'dataInicio', lp."dataInicio",
          'dataFim', lp."dataFim"
        )) FROM top_lp lp), '[]'::json) AS lotes_lote_principal
    `;

    const kpiARows = (await AppDataSource.query(kpiASql, kpiAParams)) as Array<{
      total_ordens_ativas: number | string;
      media_caixa_teste: number | string;
      media_lote_principal: number | string;
      grafico: unknown;
      ordens_ativas?: unknown;
      lotes_caixa_teste?: unknown;
      lotes_lote_principal?: unknown;
    }>;
    const kpiARow = kpiARows[0];
    const parseJsonArray = (val: unknown) => {
      const parsed = typeof val === 'string' ? JSON.parse(val) : (val ?? []);
      return Array.isArray(parsed) ? parsed : [];
    };

    return {
      totalOrdensAtivas: Number(kpiARow?.total_ordens_ativas ?? 0),
      mediaCaixaTeste: safeNum(Number(kpiARow?.media_caixa_teste ?? 0)),
      mediaLotePrincipal: safeNum(Number(kpiARow?.media_lote_principal ?? 0)),
      grafico: parseJsonArray(kpiARow?.grafico),
      ordensAtivas: parseJsonArray(kpiARow?.ordens_ativas),
      lotesCaixaTeste: parseJsonArray(kpiARow?.lotes_caixa_teste),
      lotesLotePrincipal: parseJsonArray(kpiARow?.lotes_lote_principal),
    };
  }

  public async carregarAnexosOcorrencia(user: PlantaScopeUser | undefined, ocorrenciaId: string) {
    const plantaId = resolvePlantaScopeFromUser(user);
    const linhas = await AppDataSource.getRepository(OcorrenciaProducao).createQueryBuilder('oc')
      .innerJoin('oc.ordemTeste', 'ordem')
      .leftJoin(
        Anexo, 'anexo',
        'anexo.entidadeId = oc.id AND anexo.entidadeTipo = :tipo AND (anexo.plantaId = ordem.plantaId OR anexo.plantaId IS NULL)',
        { tipo: 'ocorrencias_producao' },
      )
      .select('anexo.caminhoArquivo', 'caminho')
      .where('oc.id = :ocorrenciaId', { ocorrenciaId })
      .andWhere('ordem.plantaId = :plantaId', { plantaId })
      .orderBy('anexo.createdAt', 'ASC')
      .addOrderBy('anexo.id', 'ASC')
      .getRawMany<{ caminho: string | null }>();

    if (linhas.length === 0) {
      throw new DashboardRequestError(404, 'OCORRENCIA_NOT_FOUND', 'Ocorrência não encontrada.');
    }
    return { anexos: linhas.flatMap(({ caminho }) => caminho ? [caminho] : []) };
  }

  private async calcularKpiB(escopo: EscopoPlantasDashboard, filtros: FiltrosDashboardInput) {
    const queryOcorrencias = AppDataSource
      .getRepository(OcorrenciaProducao)
      .createQueryBuilder('oc')
      .leftJoinAndSelect('oc.setor', 'setor')
      .leftJoinAndSelect('setor.planta', 'plantaSetor')
      .leftJoinAndSelect('oc.reportadoPor', 'reporter')
      .leftJoinAndSelect('oc.ordemTeste', 'ordem')
      .leftJoinAndSelect('ordem.modelo', 'modelo')
      .leftJoinAndSelect('modelo.marca', 'marca')
      .leftJoinAndSelect('ordem.planta', 'plantaOrdem')
      .where('oc.status IN (:...statuses)', {
        statuses: [StatusOcorrencia.ABERTA, StatusOcorrencia.EM_ANALISE],
      })
      .orderBy('oc.dataOcorrencia', 'DESC');

    if (escopo.plantaId) queryOcorrencias.andWhere('ordem.plantaId = :plantaId', { plantaId: escopo.plantaId });
    if (filtros.setorId) queryOcorrencias.andWhere('oc.setorId = :setorId', { setorId: filtros.setorId });
    aplicarFiltroPeriodo(queryOcorrencias, 'oc.dataOcorrencia', filtros);

    const queryResumo = queryOcorrencias.clone().orderBy();
    const resumoPromise = queryResumo
      .select('"oc"."setor_id"', 'setorId')
      .addSelect('COALESCE("setor"."nome", \'N/A\')', 'setor')
      .addSelect(
        'COALESCE("ordem"."planta_id"::text, "setor"."planta_id"::text, \'PLANTA_DESCONHECIDA\')',
        'plantaId',
      )
      .addSelect('COALESCE("plantaOrdem"."nome", "plantaSetor"."nome", \'N/A\')', 'planta')
      .addSelect('"oc"."gravidade"', 'gravidade')
      .addSelect('COUNT(*)::int', 'quantidade')
      .groupBy('"oc"."setor_id"')
      .addGroupBy('"setor"."nome"')
      .addGroupBy('"ordem"."planta_id"')
      .addGroupBy('"setor"."planta_id"')
      .addGroupBy('"plantaOrdem"."nome"')
      .addGroupBy('"plantaSetor"."nome"')
      .addGroupBy('"oc"."gravidade"')
      .getRawMany<{
        setorId: string | null;
        setor: string | null;
        plantaId: string | null;
        planta: string | null;
        gravidade: string;
        quantidade: number | string;
      }>();
    const [ocorrencias, resumoRows] = await Promise.all([
      queryOcorrencias.take(200).getMany(),
      resumoPromise,
    ]);

    const gravityOrder: Record<string, number> = { CRITICA: 1, ALTA: 2, MEDIA: 3, BAIXA: 4 };
    ocorrencias.sort((a, b) => {
      const diff = (gravityOrder[a.gravidade] ?? 99) - (gravityOrder[b.gravidade] ?? 99);
      return diff !== 0 ? diff : b.dataOcorrencia.getTime() - a.dataOcorrencia.getTime();
    });

    const occurrenceIds = ocorrencias.map((ocorrencia) => ocorrencia.id);
    const contagensAnexos = occurrenceIds.length > 0
      ? await AppDataSource.getRepository(Anexo).createQueryBuilder('anexo')
          .select('anexo.entidadeId', 'ocorrenciaId')
          .addSelect('COUNT(*)', 'total')
          .where('anexo.entidadeTipo = :tipo', { tipo: 'ocorrencias_producao' })
          .andWhere('anexo.entidadeId IN (:...occurrenceIds)', { occurrenceIds })
          .andWhere('(anexo.plantaId = :plantaId OR anexo.plantaId IS NULL)', { plantaId: escopo.plantaId })
          .groupBy('anexo.entidadeId')
          .getRawMany<{ ocorrenciaId: string; total: string }>()
      : [];
    const totalPorOcorrencia = new Map(contagensAnexos.map(({ ocorrenciaId, total }) => [ocorrenciaId, Number(total)]));

    const itens = ocorrencias.map((ocorrencia) => {
      const setorNome = ocorrencia.setor?.nome ?? 'N/A';
      const responsavelNome = ocorrencia.reportadoPor?.nomeCompleto ?? 'N/A';
      const criadoEm = ocorrencia.dataOcorrencia ?? ocorrencia.createdAt;
      return {
        id: ocorrencia.id,
        ordemId: ocorrencia.ordemTesteId ?? ocorrencia.ordemTeste?.id ?? null,
        ordemCodigo: ocorrencia.ordemTeste?.codigoBarras ?? 'N/A',
        modeloNome: ocorrencia.ordemTeste?.modelo?.nome ?? 'N/A',
        marcaNome: ocorrencia.ordemTeste?.modelo?.marca?.nome ?? 'N/A',
        titulo: ocorrencia.titulo ?? '',
        descricao: ocorrencia.descricao ?? '',
        tipoOcorrencia: ocorrencia.tipoOcorrencia,
        gravidade: ocorrencia.gravidade,
        status: ocorrencia.status,
        dataOcorrencia: ocorrencia.dataOcorrencia,
        criadoEm,
        setorId: ocorrencia.setorId,
        setor: setorNome,
        setorNome,
        plantaId: ocorrencia.ordemTeste?.plantaId ?? ocorrencia.setor?.plantaId ?? null,
        planta: ocorrencia.ordemTeste?.planta?.nome ?? ocorrencia.setor?.planta?.nome ?? 'N/A',
        reportadoPor: responsavelNome,
        responsavelNome,
        interrompeSla: Boolean(ocorrencia.interrompeSla),
        pecasAfetadas: ocorrencia.pecasAfetadas ?? [],
        totalFotos: totalPorOcorrencia.get(ocorrencia.id) ?? 0,
      };
    });

    const resumo = resumoRows.map((row) => ({
      setorId: row.setorId,
      setor: row.setor ?? 'N/A',
      plantaId: row.plantaId === 'PLANTA_DESCONHECIDA' ? null : row.plantaId,
      planta: row.planta ?? 'N/A',
      gravidade: row.gravidade,
      quantidade: Number(row.quantidade ?? 0),
    }));

    return {
      itens,
      total: resumo.reduce((acumulado, row) => acumulado + row.quantidade, 0),
      resumo,
    };
  }

  private async calcularKpiC(escopo: EscopoPlantasDashboard, filtros: FiltrosDashboardInput) {
    const queryInspecoes = AppDataSource
      .getRepository(Inspecao)
      .createQueryBuilder('insp')
      .leftJoin('insp.setor', 'setor')
      .leftJoin('setor.planta', 'plantaSetor')
      .leftJoin('insp.ordemTeste', 'ordem')
      .leftJoin('ordem.planta', 'plantaOrdem')
      .select('"insp"."setor_id"', 'setorId')
      .addSelect('"setor"."nome"', 'setor')
      .addSelect('COALESCE("ordem"."planta_id"::text, "setor"."planta_id"::text, \'PLANTA_DESCONHECIDA\')', 'plantaId')
      .addSelect('COALESCE("plantaOrdem"."nome", "plantaSetor"."nome", \'Planta não informada\')', 'planta')
      .addSelect('COUNT(*)::int', 'total')
      .addSelect("COUNT(*) FILTER (WHERE \"insp\".\"resultado\" IN ('APROVADO', 'APROVADO_CONCESSAO'))::int", 'aprovadas')
      .where('"insp"."tipoInspecao" = :tipo', { tipo: TipoInspecao.SAIDA_SETOR });

    if (escopo.plantaId) {
      queryInspecoes.andWhere('(ordem.plantaId = :plantaId OR (ordem.plantaId IS NULL AND setor.plantaId = :plantaId))', { plantaId: escopo.plantaId });
    }
    if (filtros.setorId) {
      queryInspecoes.andWhere('insp.setorId = :setorId', { setorId: filtros.setorId });
    }
    aplicarFiltroPeriodo(queryInspecoes, 'insp.dataInspecao', filtros);

    queryInspecoes
      .groupBy('"insp"."setor_id"')
      .addGroupBy('"setor"."nome"')
      .addGroupBy('COALESCE("ordem"."planta_id"::text, "setor"."planta_id"::text, \'PLANTA_DESCONHECIDA\')')
      .addGroupBy('COALESCE("plantaOrdem"."nome", "plantaSetor"."nome", \'Planta não informada\')');

    const fpyRows: Array<{
      setorId: string;
      setor: string | null;
      plantaId: string;
      planta: string;
      total: number;
      aprovadas: number;
    }> = await queryInspecoes.getRawMany();

    let totalInspGlobal = 0;
    let aprovadasGlobal = 0;

    const fpySetores = fpyRows.map((dados) => {
      const total = Number(dados.total || 0);
      const aprovadas = Number(dados.aprovadas || 0);
      totalInspGlobal += total;
      aprovadasGlobal += aprovadas;

      return {
        setorId: dados.setorId,
        setor: dados.setor ?? 'SETOR DESCONHECIDO',
        plantaId: dados.plantaId,
        planta: dados.planta,
        totalInspecoes: total,
        aprovadasPrimeira: aprovadas,
        fpyPercentual: safeNum(total > 0 ? (aprovadas / total) * 100 : 0),
      };
    });
    fpySetores.sort((a, b) => a.fpyPercentual - b.fpyPercentual);

    const queryInspecoesDetalhe = AppDataSource
      .getRepository(Inspecao)
      .createQueryBuilder('insp')
      .leftJoin('insp.setor', 'setor')
      .leftJoin('insp.ordemTeste', 'ordem')
      .leftJoin('ordem.modelo', 'modelo')
      .leftJoin('modelo.marca', 'marca')
      .leftJoin('insp.inspetor', 'inspetor')
      .select('"insp"."id"', 'id')
      .addSelect('"insp"."ordem_teste_id"', 'ordemId')
      .addSelect('COALESCE("ordem"."codigo_barras", \'N/A\')', 'ordemCodigo')
      .addSelect('COALESCE("modelo"."nome", \'N/A\')', 'modeloNome')
      .addSelect('COALESCE("marca"."nome", \'N/A\')', 'marcaNome')
      .addSelect('"insp"."setor_id"', 'setorId')
      .addSelect('COALESCE("setor"."nome", \'SETOR DESCONHECIDO\')', 'setorNome')
      .addSelect('"insp"."resultado"', 'resultado')
      .addSelect('COALESCE("inspetor"."nome_completo", \'N/A\')', 'inspetoraNome')
      .addSelect('"insp"."data_inspecao"', 'dataInspecao')
      .where('"insp"."tipoInspecao" = :tipo', { tipo: TipoInspecao.SAIDA_SETOR });

    if (escopo.plantaId) {
      queryInspecoesDetalhe.andWhere(
        '(ordem.plantaId = :plantaId OR (ordem.plantaId IS NULL AND setor.plantaId = :plantaId))',
        { plantaId: escopo.plantaId },
      );
    }
    if (filtros.setorId) {
      queryInspecoesDetalhe.andWhere('insp.setorId = :setorId', { setorId: filtros.setorId });
    }
    aplicarFiltroPeriodo(queryInspecoesDetalhe, 'insp.dataInspecao', filtros);

    const inspecoesDetalheRows: Array<{
      id: string;
      ordemId: string | null;
      ordemCodigo: string;
      modeloNome: string;
      marcaNome: string;
      setorId: string;
      setorNome: string;
      resultado: string;
      inspetoraNome: string;
      dataInspecao: Date | string;
    }> = await queryInspecoesDetalhe
      .orderBy('insp.dataInspecao', 'DESC')
      .limit(100)
      .getRawMany();

    return {
      fpyGlobal: totalInspGlobal > 0 ? safeNum((aprovadasGlobal / totalInspGlobal) * 100) : null,
      totalInspecoes: totalInspGlobal,
      setores: fpySetores,
      inspecoes: inspecoesDetalheRows.map((item) => ({
        id: item.id,
        ordemId: item.ordemId ?? null,
        ordemCodigo: item.ordemCodigo ?? 'N/A',
        modeloNome: item.modeloNome ?? 'N/A',
        marcaNome: item.marcaNome ?? 'N/A',
        setorId: item.setorId,
        setorNome: item.setorNome ?? 'SETOR DESCONHECIDO',
        resultado: item.resultado,
        inspetoraNome: item.inspetoraNome ?? 'N/A',
        dataInspecao: item.dataInspecao,
      })),
    };
  }

  private async calcularKpiD(escopo: EscopoPlantasDashboard, filtros: FiltrosDashboardInput) {
    const queryRetrabalhos = AppDataSource
      .getRepository(Retrabalho)
      .createQueryBuilder('rt')
      .leftJoin('rt.setorOrigem', 'setorOrigem')
      .leftJoin('setorOrigem.planta', 'plantaSetor')
      .leftJoin('rt.divergencia', 'divergencia')
      .leftJoin('rt.ordemTeste', 'ordem')
      .leftJoin('ordem.planta', 'plantaOrdem')
      .select('"rt"."setor_origem_id"', 'setorId')
      .addSelect('"setorOrigem"."nome"', 'setorOrigem')
      .addSelect('COALESCE("ordem"."planta_id"::text, "setorOrigem"."planta_id"::text, \'PLANTA_DESCONHECIDA\')', 'plantaId')
      .addSelect('COALESCE("plantaOrdem"."nome", "plantaSetor"."nome", \'Planta não informada\')', 'planta')
      .addSelect('COUNT(*)::int', 'totalRetrabalhos')
      .addSelect(`ROUND(AVG(
        CASE 
          WHEN "rt"."data_inicio" IS NOT NULL AND "rt"."data_fim" IS NOT NULL 
          THEN GREATEST(0, EXTRACT(EPOCH FROM ("rt"."data_fim" - "rt"."data_inicio")) / 60)
          ELSE NULL 
        END
      ))::int`, 'tempoMedioMin')
      .addSelect('string_agg(DISTINCT "divergencia"."tipo_divergencia", \', \')', 'tiposDivergencia');

    if (escopo.plantaId) {
      queryRetrabalhos.andWhere('(ordem.plantaId = :plantaId OR (ordem.plantaId IS NULL AND setorOrigem.plantaId = :plantaId))', { plantaId: escopo.plantaId });
    }
    if (filtros.setorId) {
      queryRetrabalhos.andWhere('rt.setorOrigemId = :setorId', { setorId: filtros.setorId });
    }
    aplicarFiltroPeriodo(queryRetrabalhos, 'COALESCE(rt.dataInicio, rt.createdAt)', filtros);

    queryRetrabalhos
      .groupBy('"rt"."setor_origem_id"')
      .addGroupBy('"setorOrigem"."nome"')
      .addGroupBy('COALESCE("ordem"."planta_id"::text, "setorOrigem"."planta_id"::text, \'PLANTA_DESCONHECIDA\')')
      .addGroupBy('COALESCE("plantaOrdem"."nome", "plantaSetor"."nome", \'Planta não informada\')');

    const retrabalhoRows: Array<{
      setorId: string;
      setorOrigem: string | null;
      plantaId: string;
      planta: string;
      totalRetrabalhos: number;
      tempoMedioMin: number | null;
      tiposDivergencia: string | null;
    }> = await queryRetrabalhos.getRawMany();

    let totalRetrabalhosGlobal = 0;
    for (const row of retrabalhoRows) {
      totalRetrabalhosGlobal += Number(row.totalRetrabalhos || 0);
    }

    const retrabalhoSetores = retrabalhoRows.map((dados) => {
      const total = Number(dados.totalRetrabalhos || 0);
      return {
        setorId: dados.setorId,
        setorOrigem: dados.setorOrigem ?? 'SETOR DESCONHECIDO',
        plantaId: dados.plantaId,
        planta: dados.planta,
        totalRetrabalhos: total,
        tempoMedioMin: dados.tempoMedioMin != null ? Number(dados.tempoMedioMin) : null,
        tiposDivergencia: dados.tiposDivergencia || 'Não especificada',
        percentualDoTotal: safeNum(totalRetrabalhosGlobal > 0 ? (total / totalRetrabalhosGlobal) * 100 : 0),
      };
    });
    retrabalhoSetores.sort((a, b) => b.totalRetrabalhos - a.totalRetrabalhos);

    const queryRetrabalhosDetalhe = AppDataSource
      .getRepository(Retrabalho)
      .createQueryBuilder('rt')
      .leftJoin('rt.setorOrigem', 'setorOrigem')
      .leftJoin('rt.divergencia', 'divergencia')
      .leftJoin('rt.peca', 'peca')
      .leftJoin('rt.ordemTeste', 'ordem')
      .leftJoin('ordem.modelo', 'modelo')
      .leftJoin('modelo.marca', 'marca')
      .select('"rt"."id"', 'id')
      .addSelect('"rt"."ordem_teste_id"', 'ordemId')
      .addSelect('COALESCE("ordem"."codigo_barras", \'N/A\')', 'ordemCodigo')
      .addSelect('COALESCE("modelo"."nome", \'N/A\')', 'modeloNome')
      .addSelect('COALESCE("marca"."nome", \'N/A\')', 'marcaNome')
      .addSelect('"rt"."setor_origem_id"', 'setorOrigemId')
      .addSelect('COALESCE("setorOrigem"."nome", \'SETOR DESCONHECIDO\')', 'setorOrigemNome')
      .addSelect('COALESCE("divergencia"."tipo_divergencia", "rt"."descricao", \'Não especificado\')', 'motivo')
      .addSelect('COALESCE("peca"."nome", \'Lote geral\')', 'pecaNome')
      .addSelect('COALESCE("rt"."data_inicio", "rt"."created_at")', 'dataHora')
      .addSelect(`CASE
        WHEN "rt"."data_inicio" IS NOT NULL AND "rt"."data_fim" IS NOT NULL
        THEN ROUND(GREATEST(0, EXTRACT(EPOCH FROM ("rt"."data_fim" - "rt"."data_inicio")) / 60))::int
        ELSE NULL
      END`, 'tempoMin')
      .addSelect('"rt"."status"', 'status');

    if (escopo.plantaId) {
      queryRetrabalhosDetalhe.andWhere(
        '(ordem.plantaId = :plantaId OR (ordem.plantaId IS NULL AND setorOrigem.plantaId = :plantaId))',
        { plantaId: escopo.plantaId },
      );
    }
    if (filtros.setorId) {
      queryRetrabalhosDetalhe.andWhere('rt.setorOrigemId = :setorId', { setorId: filtros.setorId });
    }
    aplicarFiltroPeriodo(queryRetrabalhosDetalhe, 'COALESCE(rt.dataInicio, rt.createdAt)', filtros);

    const retrabalhosDetalheRows: Array<{
      id: string;
      ordemId: string | null;
      ordemCodigo: string;
      modeloNome: string;
      marcaNome: string;
      setorOrigemId: string;
      setorOrigemNome: string;
      motivo: string;
      pecaNome: string;
      dataHora: Date | string;
      tempoMin: number | null;
      status: string;
    }> = await queryRetrabalhosDetalhe
      .orderBy('COALESCE(rt.dataInicio, rt.createdAt)', 'DESC')
      .limit(100)
      .getRawMany();

    return {
      totalRetrabalhos: totalRetrabalhosGlobal,
      setores: retrabalhoSetores,
      casos: retrabalhosDetalheRows.map((item) => ({
        id: item.id,
        ordemId: item.ordemId ?? null,
        ordemCodigo: item.ordemCodigo ?? 'N/A',
        modeloNome: item.modeloNome ?? 'N/A',
        marcaNome: item.marcaNome ?? 'N/A',
        setorOrigemId: item.setorOrigemId,
        setorOrigemNome: item.setorOrigemNome ?? 'SETOR DESCONHECIDO',
        motivo: item.motivo ?? 'Não especificado',
        pecaNome: item.pecaNome ?? 'Lote geral',
        dataHora: item.dataHora,
        tempoMin: item.tempoMin != null ? Number(item.tempoMin) : null,
        status: item.status ?? 'PENDENTE',
      })),
    };
  }
}

export const dashboardKpiService = new DashboardKpiService();

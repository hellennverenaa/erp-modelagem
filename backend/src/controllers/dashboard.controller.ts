import { Request, Response } from 'express';
import { In, SelectQueryBuilder } from 'typeorm';
import { z } from 'zod';
import { AppDataSource } from '../config/database';
import { OrdemTesteStatus } from '../entities/OrdemTeste';
import { OcorrenciaProducao, StatusOcorrencia } from '../entities/OcorrenciaProducao';
import { Inspecao, TipoInspecao } from '../entities/Inspecao';
import { Retrabalho } from '../entities/Retrabalho';
import { Anexo } from '../entities/Anexo';
import { Planta } from '../entities/Planta';
import { Setor } from '../entities/Setor';
import { perfilPossuiPermissao } from '../services/rbac.service';
import { logger } from '../config/logger';

const dataFiltroSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data deve usar o formato AAAA-MM-DD.')
  .refine((value) => {
    const data = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === value;
  }, 'A data informada não existe.');

const filtrosDashboardSchema = z.object({
  plantaId: z.string().uuid().optional(),
  setorId: z.string().uuid().optional(),
  dataInicio: dataFiltroSchema.optional(),
  dataFim: dataFiltroSchema.optional(),
}).superRefine((filtros, ctx) => {
  if (filtros.dataInicio && filtros.dataFim && filtros.dataInicio > filtros.dataFim) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'A data inicial não pode ser posterior à data final.',
      path: ['dataFim'],
    });
  }
});

type FiltrosDashboard = z.infer<typeof filtrosDashboardSchema>;

interface EscopoPlantas {
  acessoTodasPlantas: boolean;
  plantaId: string | null;
}

class DashboardRequestError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Retorna 0 se o valor for null/undefined/NaN */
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
  filtros: Pick<FiltrosDashboard, 'dataInicio' | 'dataFim'>,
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

export class DashboardController {
  private async resolverEscopoPlantas(req: Request, plantaIdSolicitada?: string): Promise<EscopoPlantas> {
    if (!req.user) {
      throw new DashboardRequestError(401, 'AUTH_UNAUTHENTICATED', 'Usuário não autenticado.');
    }

    const acessoTodasPlantas = await perfilPossuiPermissao(req.user.perfilId, 'ACESSAR_TODAS_PLANTAS');
    if (acessoTodasPlantas) {
      if (plantaIdSolicitada) {
        const planta = await AppDataSource.getRepository(Planta).findOneBy({ id: plantaIdSolicitada });
        if (!planta) {
          throw new DashboardRequestError(400, 'PLANTA_INVALIDA', 'A planta informada não foi encontrada.');
        }
      }
      return { acessoTodasPlantas: true, plantaId: plantaIdSolicitada ?? null };
    }

    if (!req.user.plantaId) {
      throw new DashboardRequestError(403, 'PLANTA_NAO_CONFIGURADA', 'O usuário não possui uma planta de lotação configurada.');
    }
    if (plantaIdSolicitada && plantaIdSolicitada !== req.user.plantaId) {
      throw new DashboardRequestError(403, 'PLANTA_FORA_DO_ESCOPO', 'O usuário não tem acesso à planta informada.');
    }

    return { acessoTodasPlantas: false, plantaId: req.user.plantaId };
  }

  private async validarSetorNoEscopo(setorId: string | undefined, escopo: EscopoPlantas): Promise<void> {
    if (!setorId) return;

    const query = AppDataSource.getRepository(Setor)
      .createQueryBuilder('setor')
      .where('setor.id = :setorId', { setorId });

    if (escopo.plantaId) {
      query.andWhere('setor.plantaId = :plantaId', { plantaId: escopo.plantaId });
    }

    if (!await query.getOne()) {
      throw new DashboardRequestError(400, 'SETOR_FORA_DO_ESCOPO', 'O setor informado não está disponível para a planta selecionada.');
    }
  }

  public getFilters = async (req: Request, res: Response): Promise<Response> => {
    try {
      const parseResult = z.object({ plantaId: z.string().uuid().optional() }).safeParse(req.query);
      if (!parseResult.success) {
        return res.status(400).json({ error: 'Filtros inválidos.', code: 'DASHBOARD_FILTERS_INVALID' });
      }

      const escopo = await this.resolverEscopoPlantas(req, parseResult.data.plantaId);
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

      return res.json({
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
      });
    } catch (error: any) {
      if (error instanceof DashboardRequestError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[DashboardController] Erro ao carregar filtros:');
      return res.status(500).json({ error: 'Erro ao carregar filtros do Dashboard' });
    }
  };

  public getKpis = async (req: Request, res: Response): Promise<Response> => {
    try {
      const parseResult = filtrosDashboardSchema.safeParse(req.query);
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Filtros inválidos.',
          code: 'DASHBOARD_FILTERS_INVALID',
          details: parseResult.error.flatten().fieldErrors,
        });
      }

      const filtros = parseResult.data;
      const escopo = await this.resolverEscopoPlantas(req, filtros.plantaId);
      await this.validarSetorNoEscopo(filtros.setorId, escopo);

      // ==========================================
      // KPI A: LEAD TIME + ORDENS EM ANDAMENTO (SQL Agregado via CTEs)
      // ==========================================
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
            SELECT 1 FROM rastreamentos r_f WHERE r_f.ordem_teste_id = o.id AND r_f.setor_id = ${setorParam}
          ))
        )`);
      }

      const kpiASql = `
        WITH ordens_filtradas AS (
          SELECT
            o.id,
            o.modelo_id,
            o.codigo_barras,
            o.data_inicio,
            o.permitir_avanco_parcial,
            m.nome AS modelo_nome,
            ma.nome AS marca_nome
          FROM ordens_teste o
          LEFT JOIN modelos m ON m.id = o.modelo_id
          LEFT JOIN marcas ma ON ma.id = m.marca_id
          WHERE ${condicoesKpiA.join(' AND ')}
        ),
        lead_time_por_lote AS (
          SELECT
            o.id AS ordem_id,
            COALESCE(o.modelo_id::text, o.codigo_barras) AS modelo_chave,
            o.codigo_barras,
            o.data_inicio,
            COALESCE(o.modelo_nome, 'N/A') AS modelo,
            COALESCE(o.marca_nome, 'N/A') AS marca,
            CASE WHEN r."tipoLote" = 'CAIXA_TESTE' THEN 'CAIXA_TESTE' ELSE 'LOTE_PRINCIPAL' END AS tipo_lote,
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
          INNER JOIN rastreamentos r ON r.ordem_teste_id = o.id
          GROUP BY
            o.id,
            o.modelo_id,
            o.codigo_barras,
            o.data_inicio,
            o.permitir_avanco_parcial,
            o.modelo_nome,
            o.marca_nome,
            CASE WHEN r."tipoLote" = 'CAIXA_TESTE' THEN 'CAIXA_TESTE' ELSE 'LOTE_PRINCIPAL' END
        ),
        resumo_wip AS (
          SELECT COUNT(DISTINCT id)::int AS total_ordens_ativas FROM ordens_filtradas
        ),
        top_ct AS (
          SELECT total_min / 60.0 AS horas
          FROM lead_time_por_lote
          WHERE tipo_lote = 'CAIXA_TESTE'
          ORDER BY data_inicio DESC
          LIMIT 5
        ),
        top_lp AS (
          SELECT total_min / 60.0 AS horas
          FROM lead_time_por_lote
          WHERE tipo_lote = 'LOTE_PRINCIPAL'
          ORDER BY data_inicio DESC
          LIMIT 5
        ),
        lp_mais_recente_por_modelo AS (
          SELECT DISTINCT ON (modelo_chave)
            codigo_barras,
            tipo_lote,
            ROUND((total_min / 60.0)::numeric, 2)::float AS lead_time_horas,
            modelo,
            marca,
            data_inicio
          FROM lead_time_por_lote
          WHERE tipo_lote = 'LOTE_PRINCIPAL'
          ORDER BY modelo_chave, data_inicio DESC
        ),
        grafico_top10 AS (
          SELECT
            codigo_barras AS "codigoBarras",
            tipo_lote AS "tipoLote",
            lead_time_horas AS "leadTimeHoras",
            modelo,
            marca,
            data_inicio AS "dataInicio"
          FROM lp_mais_recente_por_modelo
          ORDER BY lead_time_horas DESC, data_inicio DESC
          LIMIT 10
        )
        SELECT
          (SELECT total_ordens_ativas FROM resumo_wip) AS total_ordens_ativas,
          COALESCE((SELECT AVG(horas) FROM top_ct), 0)::float AS media_caixa_teste,
          COALESCE((SELECT AVG(horas) FROM top_lp), 0)::float AS media_lote_principal,
          COALESCE((SELECT json_agg(g) FROM grafico_top10 g), '[]'::json) AS grafico
      `;

      const kpiARows = (await AppDataSource.query(kpiASql, kpiAParams)) as Array<{
        total_ordens_ativas: number | string;
        media_caixa_teste: number | string;
        media_lote_principal: number | string;
        grafico: unknown;
      }>;
      const kpiARow = kpiARows[0];
      const graficoBruto = typeof kpiARow?.grafico === 'string'
        ? JSON.parse(kpiARow.grafico)
        : (kpiARow?.grafico ?? []);

      const kpiA = {
        totalOrdensAtivas: Number(kpiARow?.total_ordens_ativas ?? 0),
        mediaCaixaTeste: safeNum(Number(kpiARow?.media_caixa_teste ?? 0)),
        mediaLotePrincipal: safeNum(Number(kpiARow?.media_lote_principal ?? 0)),
        grafico: Array.isArray(graficoBruto) ? graficoBruto : [],
      };

      // ==========================================
      // KPI B: OCORRÊNCIAS ABERTAS
      // ==========================================
      const queryOcorrencias = AppDataSource
        .getRepository(OcorrenciaProducao)
        .createQueryBuilder('oc')
        .leftJoinAndSelect('oc.setor', 'setor')
        .leftJoinAndSelect('setor.planta', 'plantaSetor')
        .leftJoinAndSelect('oc.reportadoPor', 'reporter')
        .leftJoinAndSelect('oc.ordemTeste', 'ordem')
        .leftJoinAndSelect('ordem.planta', 'plantaOrdem')
        .where('oc.status IN (:...statuses)', {
          statuses: [StatusOcorrencia.ABERTA, StatusOcorrencia.EM_ANALISE],
        })
        .orderBy('oc.dataOcorrencia', 'DESC');

      if (escopo.plantaId) queryOcorrencias.andWhere('ordem.plantaId = :plantaId', { plantaId: escopo.plantaId });
      if (filtros.setorId) queryOcorrencias.andWhere('oc.setorId = :setorId', { setorId: filtros.setorId });
      aplicarFiltroPeriodo(queryOcorrencias, 'oc.dataOcorrencia', filtros);

      const ocorrencias = await queryOcorrencias.getMany();
      const gravityOrder: Record<string, number> = { CRITICA: 1, ALTA: 2, MEDIA: 3, BAIXA: 4 };
      ocorrencias.sort((a, b) => {
        const diff = (gravityOrder[a.gravidade] ?? 99) - (gravityOrder[b.gravidade] ?? 99);
        return diff !== 0 ? diff : b.dataOcorrencia.getTime() - a.dataOcorrencia.getTime();
      });

      const occurrenceIds = ocorrencias.map((ocorrencia) => ocorrencia.id);
      const anexos = occurrenceIds.length > 0
        ? await AppDataSource.getRepository(Anexo).find({
            where: { entidadeTipo: 'ocorrencias_producao', entidadeId: In(occurrenceIds) },
          })
        : [];

      const kpiB = ocorrencias.map((ocorrencia) => {
        const anexosOcorrencia = anexos.filter((anexo) => anexo.entidadeId === ocorrencia.id);
        return {
          id: ocorrencia.id,
          titulo: ocorrencia.titulo ?? '',
          descricao: ocorrencia.descricao ?? '',
          tipoOcorrencia: ocorrencia.tipoOcorrencia,
          gravidade: ocorrencia.gravidade,
          status: ocorrencia.status,
          dataOcorrencia: ocorrencia.dataOcorrencia,
          setorId: ocorrencia.setorId,
          setor: ocorrencia.setor?.nome ?? 'N/A',
          plantaId: ocorrencia.ordemTeste?.plantaId ?? ocorrencia.setor?.plantaId ?? null,
          planta: ocorrencia.ordemTeste?.planta?.nome ?? ocorrencia.setor?.planta?.nome ?? 'N/A',
          reportadoPor: ocorrencia.reportadoPor?.nomeCompleto ?? 'N/A',
          totalFotos: anexosOcorrencia.length,
          fotos: anexosOcorrencia.map((anexo) => anexo.caminhoArquivo),
        };
      });

      // ==========================================
      // KPI C: INSPEÇÕES DE SAÍDA / FPY (Otimizado via SQL Agregado)
      // ==========================================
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

      const kpiC = {
        fpyGlobal: totalInspGlobal > 0 ? safeNum((aprovadasGlobal / totalInspGlobal) * 100) : null,
        totalInspecoes: totalInspGlobal,
        setores: fpySetores,
      };

      // ==========================================
      // KPI D: RETRABALHOS (Otimizado via SQL Agregado)
      // ==========================================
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

      const kpiD = {
        totalRetrabalhos: totalRetrabalhosGlobal,
        setores: retrabalhoSetores,
      };

      return res.json({ kpiA, kpiB, kpiC, kpiD });
    } catch (error: any) {
      if (error instanceof DashboardRequestError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[DashboardController] Erro ao carregar KPIs:');
      return res.status(500).json({ error: 'Erro ao carregar KPIs do Dashboard' });
    }
  };
}

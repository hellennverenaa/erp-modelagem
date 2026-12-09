import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { RotaModelo } from '../entities/RotaModelo';
import { Peca } from '../entities/Peca';
import { Rastreamento } from '../entities/Rastreamento';
import { AuditLog } from '../entities/AuditLog';
import { DossieModelo } from '../entities/DossieModelo';
import { AprovacaoFinal } from '../entities/AprovacaoFinal';
import {
  assertPlantaScopeMatch,
  FORBIDDEN_PLANT_SCOPE_CODE,
  PlantaScopeError,
} from '../middlewares/planta-scope';
import { CORTE_AUTOMATICO_SLA_KEY } from './ficha-tecnica-import.service';
import { sanitizeRastreamentoUsuarios, toUsuarioResumoDTO } from '../utils/usuario-dto';

function resolveOrderSlas(lote: OrdemTeste): Record<string, number> | null {
  const slas = lote.slasPorSetor ? { ...lote.slasPorSetor } : null;
  const slaCorteModelo = lote.modelo?.slaCorteAutomaticoMin;
  if (
    typeof slaCorteModelo === 'number' &&
    Number.isFinite(slaCorteModelo) &&
    slaCorteModelo > 0 &&
    (!slas || slas[CORTE_AUTOMATICO_SLA_KEY] === undefined)
  ) {
    return {
      ...(slas || {}),
      [CORTE_AUTOMATICO_SLA_KEY]: slaCorteModelo,
    };
  }
  return slas;
}

export const STATUS_FINAIS_ORDEM = [
  OrdemTesteStatus.APROVADO,
  OrdemTesteStatus.APROVACAO_CONCESSAO,
  OrdemTesteStatus.REPROVADO,
  OrdemTesteStatus.LIBERADO_PRODUCAO,
];

export class LoteQueryError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LoteQueryError';
  }
}

export function formatarAuditLogLote(log: AuditLog) {
  return {
    id: log.id,
    acao: log.acao,
    entidadeTipo: log.entidadeTipo,
    dadosAnteriores: log.dadosAnteriores,
    dadosNovos: log.dadosNovos,
    ipAddress: log.ipAddress,
    criadoEm: log.createdAt,
    usuario: log.usuario
      ? {
          id: log.usuario.id,
          nome: (log.usuario as any).nomeCompleto || (log.usuario as any).nome || (log.usuario as any).usuario || 'Sistema',
          nomeCompleto: (log.usuario as any).nomeCompleto || (log.usuario as any).nome || (log.usuario as any).usuario,
          usuario: (log.usuario as any).usuario,
        }
      : null,
  };
}

export class LoteQueryService {
  public async listarLotes(params: {
    acessoTodasPlantas: boolean;
    plantaUsuarioId?: string | null;
    page?: number;
    limit?: number;
    status?: OrdemTesteStatus;
    ativosOnly?: boolean;
    compact?: boolean;
    q?: string;
  }) {
    if (!params.acessoTodasPlantas && !params.plantaUsuarioId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const queryBuilder = AppDataSource.getRepository(OrdemTeste)
      .createQueryBuilder('ordem')
      .leftJoinAndSelect('ordem.modelo', 'modelo')
      .leftJoinAndSelect('modelo.marca', 'marca')
      .leftJoinAndSelect('ordem.planta', 'planta')
      .leftJoin('ordem.criadoPor', 'criadoPor')
      .addSelect(['criadoPor.id', 'criadoPor.nomeCompleto', 'criadoPor.usuario']);

    if (params.compact) {
      queryBuilder.select([
        'ordem.id',
        'ordem.modeloId',
        'ordem.plantaId',
        'ordem.criadoPorId',
        'ordem.codigoBarras',
        'ordem.dataInicio',
        'ordem.dataFimPrevista',
        'ordem.dataFimReal',
        'ordem.prioridadePcp',
        'ordem.status',
        'ordem.liberadoProducao',
        'ordem.possuiCaixaTeste',
        'ordem.permitirAvancoParcial',
        'ordem.observacoes',
        'ordem.slasPorSetor',
        'ordem.rotaVersao',
        'ordem.pecasRemanejadas',
        'ordem.createdAt',
        'ordem.updatedAt',
        'modelo.id',
        'modelo.nome',
        'modelo.codigoProduto',
        'modelo.dataCorte',
        'modelo.temporada',
        'modelo.status',
        'modelo.slaCorteAutomaticoMin',
        'marca.id',
        'marca.nome',
        'marca.corHex',
        'planta.id',
        'planta.nome',
        'planta.codigo',
        'criadoPor.id',
        'criadoPor.nomeCompleto',
        'criadoPor.usuario',
      ]);
    }

    if (params.plantaUsuarioId) {
      queryBuilder.andWhere('ordem.plantaId = :plantaId', { plantaId: params.plantaUsuarioId });
    }

    if (params.status && Object.values(OrdemTesteStatus).includes(params.status)) {
      queryBuilder.andWhere('ordem.status = :status', { status: params.status });
    } else if (params.ativosOnly) {
      queryBuilder.andWhere('ordem.status NOT IN (:...statusFinais)', { statusFinais: STATUS_FINAIS_ORDEM });
    }

    if (params.q) {
      queryBuilder.andWhere(
        '(LOWER(ordem.codigoBarras) LIKE LOWER(:q) OR LOWER(modelo.nome) LIKE LOWER(:q) OR LOWER(modelo.codigoProduto) LIKE LOWER(:q))',
        { q: `%${params.q}%` },
      );
    }

    const statusAprovados = [
      OrdemTesteStatus.APROVADO,
      OrdemTesteStatus.APROVACAO_CONCESSAO,
      OrdemTesteStatus.LIBERADO_PRODUCAO,
    ];
    const kpiRow =
      typeof queryBuilder.clone === 'function'
        ? await queryBuilder
            .clone()
            .select('COUNT(ordem.id)', 'total')
            .addSelect(
              'SUM(CASE WHEN ordem.status NOT IN (:...statusFinaisKpi) THEN 1 ELSE 0 END)',
              'emAndamento',
            )
            .addSelect(
              'SUM(CASE WHEN ordem.status IN (:...statusAprovadosKpi) THEN 1 ELSE 0 END)',
              'aprovados',
            )
            .setParameters({
              statusFinaisKpi: STATUS_FINAIS_ORDEM,
              statusAprovadosKpi: statusAprovados,
            })
            .getRawOne<{ total?: string | number; emAndamento?: string | number; aprovados?: string | number }>()
        : null;

    const kpis = {
      total: Number(kpiRow?.total ?? 0),
      emAndamento: Number(kpiRow?.emAndamento ?? 0),
      aprovados: Number(kpiRow?.aprovados ?? 0),
    };

    queryBuilder.orderBy('ordem.createdAt', 'DESC');

    let lotes: OrdemTeste[];
    let total = 0;

    if (params.page !== undefined || params.limit !== undefined) {
      const take = params.limit || 20;
      const skip = ((params.page || 1) - 1) * take;
      const [items, count] = await queryBuilder.skip(skip).take(take).getManyAndCount();
      lotes = items;
      total = count;
    } else {
      lotes = await queryBuilder.take(200).getMany();
      total = lotes.length;
    }

    if (lotes.length > 0) {
      const ordemIds = lotes.map((l) => l.id);
      const modeloIds = [...new Set(lotes.map((l) => l.modeloId).filter(Boolean))];

      const [pecas, rotas, rastreamentos, dossies, aprovacoes] = await Promise.all([
        !params.compact && modeloIds.length > 0
          ? AppDataSource.getRepository(Peca).find({
              where: { modeloId: In(modeloIds) },
              relations: { setorCorteOpcao: true },
            })
          : Promise.resolve([]),
        !params.compact && modeloIds.length > 0
          ? AppDataSource.getRepository(RotaModelo).find({
              where: {
                modeloId: In(modeloIds),
                ...(params.plantaUsuarioId ? { plantaId: params.plantaUsuarioId } : {}),
              },
              relations: { setor: true },
              order: { ordem: 'ASC' },
            })
          : Promise.resolve([]),
        !params.compact
          ? AppDataSource.getRepository(Rastreamento)
              .createQueryBuilder('r')
              .leftJoinAndSelect('r.setor', 'setor')
              .leftJoinAndSelect('r.estacao', 'estacao')
              .leftJoin('r.operadorEntrada', 'operadorEntrada')
              .leftJoin('r.operadorSaida', 'operadorSaida')
              .addSelect([
                'operadorEntrada.id',
                'operadorEntrada.nomeCompleto',
                'operadorEntrada.usuario',
                'operadorSaida.id',
                'operadorSaida.nomeCompleto',
                'operadorSaida.usuario',
              ])
              .where('r.ordemTesteId IN (:...ordemIds)', { ordemIds })
              .orderBy('r.dataEntrada', 'ASC')
              .getMany()
          : Promise.resolve([]),
        AppDataSource.getRepository(DossieModelo).find({
          where: { ordemTesteId: In(ordemIds) },
          select: { id: true, ordemTesteId: true, status: true, geradoEm: true, tamanhoBytes: true },
        }),
        AppDataSource.getRepository(AprovacaoFinal).find({
          where: { ordemTesteId: In(ordemIds) },
          relations: { aprovador: true },
          order: { dataAprovacao: 'DESC', createdAt: 'DESC' },
        }),
      ]);

      const dossiePorOrdem = new Map(dossies.map((d) => [d.ordemTesteId, d]));
      const aprovacaoPorOrdem = new Map<string, AprovacaoFinal>();
      for (const ap of aprovacoes) {
        if (!aprovacaoPorOrdem.has(ap.ordemTesteId)) {
          aprovacaoPorOrdem.set(ap.ordemTesteId, ap);
        }
      }

      const pecasPorModelo = new Map<string, Peca[]>();
      for (const peca of pecas) {
        const lista = pecasPorModelo.get(peca.modeloId) ?? [];
        lista.push(peca);
        pecasPorModelo.set(peca.modeloId, lista);
      }

      const rotasPorModelo = new Map<string, RotaModelo[]>();
      for (const rota of rotas) {
        const lista = rotasPorModelo.get(rota.modeloId) ?? [];
        lista.push(rota);
        rotasPorModelo.set(rota.modeloId, lista);
      }

      const rastPorOrdem = new Map<string, Rastreamento[]>();
      for (const rast of rastreamentos) {
        const lista = rastPorOrdem.get(rast.ordemTesteId) ?? [];
        lista.push(rast);
        rastPorOrdem.set(rast.ordemTesteId, lista);
      }

      for (const lote of lotes) {
        if (!params.compact) {
          lote.rastreamentos = (rastPorOrdem.get(lote.id) ?? []).map((rast) =>
            sanitizeRastreamentoUsuarios(rast),
          );
        }
        (lote as any).criadoPor = toUsuarioResumoDTO(lote.criadoPor);
        const dossieOrdem = dossiePorOrdem.get(lote.id);
        const apOrdem = aprovacaoPorOrdem.get(lote.id);
        (lote as any).dossie = dossieOrdem
          ? {
              id: dossieOrdem.id,
              status: dossieOrdem.status,
              geradoEm: dossieOrdem.geradoEm,
              tamanhoBytes: dossieOrdem.tamanhoBytes,
            }
          : null;
        (lote as any).aprovacaoFinal = apOrdem
          ? {
              id: apOrdem.id,
              resultado: apOrdem.resultado,
              justificativa: apOrdem.justificativa,
              dataAprovacao: apOrdem.dataAprovacao,
              aprovador: toUsuarioResumoDTO(apOrdem.aprovador),
            }
          : null;
        if (!params.compact && lote.modelo) {
          lote.modelo.pecas = pecasPorModelo.get(lote.modeloId) ?? [];
          const rotasDaPlanta = (rotasPorModelo.get(lote.modeloId) ?? []).filter(
            (rota) => rota.plantaId === lote.plantaId,
          );
          const versao =
            lote.rotaVersao ??
            rotasDaPlanta.reduce((maior, rota) => Math.max(maior, rota.versao || 1), 0);
          lote.modelo.rotas = rotasDaPlanta.filter((rota) => (rota.versao || 1) === versao);
        }
      }
    }

    return {
      lotes: lotes.map((l) => ({ ...l, slasPorSetor: resolveOrderSlas(l) })),
      total,
      kpis,
    };
  }

  public async listarLotesRastreamentoTv(params: {
    acessoTodasPlantas: boolean;
    plantaUsuarioId?: string | null;
    page: number;
    limit: number;
    ordemTesteId?: string;
  }) {
    if (!params.acessoTodasPlantas && !params.plantaUsuarioId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    if (params.ordemTesteId && !params.acessoTodasPlantas) {
      const ordemAlvo = await AppDataSource.getRepository(OrdemTeste).findOne({
        where: { id: params.ordemTesteId },
        select: { id: true, plantaId: true },
      });
      if (ordemAlvo) {
        assertPlantaScopeMatch(params.plantaUsuarioId, ordemAlvo.plantaId, false);
      }
    }

    const skip = (params.page - 1) * params.limit;
    const queryBuilder = AppDataSource.getRepository(OrdemTeste)
      .createQueryBuilder('ordem')
      .leftJoin('ordem.modelo', 'modelo')
      .leftJoin('ordem.planta', 'planta')
      .select([
        'ordem.id',
        'ordem.codigoBarras',
        'ordem.status',
        'ordem.possuiCaixaTeste',
        'ordem.permitirAvancoParcial',
        'ordem.slasPorSetor',
        'ordem.rotaSnapshot',
        'ordem.rotaVersao',
        'ordem.plantaId',
        'ordem.modeloId',
        'ordem.createdAt',
        'modelo.id',
        'modelo.nome',
        'modelo.codigoProduto',
        'modelo.dataCorte',
        'planta.id',
        'planta.nome',
      ])
      .where('ordem.status NOT IN (:...statusFinais)', { statusFinais: STATUS_FINAIS_ORDEM });

    if (params.plantaUsuarioId) {
      queryBuilder.andWhere('ordem.plantaId = :plantaId', { plantaId: params.plantaUsuarioId });
    }
    if (params.ordemTesteId) {
      queryBuilder.andWhere('ordem.id = :ordemTesteId', { ordemTesteId: params.ordemTesteId });
    }

    const [ordens, total] = await queryBuilder
      .orderBy('ordem.createdAt', 'DESC')
      .skip(skip)
      .take(params.limit)
      .getManyAndCount();

    if (ordens.length > 0) {
      const ordemIds = ordens.map((o) => o.id);
      const modeloIdsSemSnapshot = [
        ...new Set(
          ordens
            .filter((o) => !o.rotaSnapshot?.etapas?.length)
            .map((o) => o.modeloId)
            .filter(Boolean),
        ),
      ];

      const rastreamentoQb = AppDataSource.getRepository(Rastreamento)
        .createQueryBuilder('r')
        .leftJoin('r.setor', 'setor')
        .leftJoin('r.estacao', 'estacao')
        .leftJoin('r.operadorEntrada', 'operadorEntrada')
        .leftJoin('r.operadorSaida', 'operadorSaida')
        .select([
          'r.id',
          'r.ordemTesteId',
          'r.setorId',
          'r.tipoLote',
          'r.status',
          'r.dataEntrada',
          'r.dataSaida',
          'r.tempoPermanenciaMin',
          'setor.id',
          'setor.nome',
          'estacao.id',
          'estacao.codigo',
          'estacao.descricao',
          'operadorEntrada.id',
          'operadorEntrada.nomeCompleto',
          'operadorEntrada.usuario',
          'operadorSaida.id',
          'operadorSaida.nomeCompleto',
          'operadorSaida.usuario',
        ])
        .where('r.ordemTesteId IN (:...ordemIds)', { ordemIds });

      if (params.plantaUsuarioId) {
        rastreamentoQb.andWhere('r.plantaId = :plantaId', { plantaId: params.plantaUsuarioId });
      }

      const [rastreamentos, rotas] = await Promise.all([
        rastreamentoQb.orderBy('r.dataEntrada', 'ASC').getMany(),
        modeloIdsSemSnapshot.length > 0
          ? AppDataSource.getRepository(RotaModelo).find({
              where: {
                modeloId: In(modeloIdsSemSnapshot),
                ...(params.plantaUsuarioId ? { plantaId: params.plantaUsuarioId } : {}),
              },
              relations: { setor: true },
              order: { ordem: 'ASC' },
            })
          : Promise.resolve([]),
      ]);

      const rastPorOrdem = new Map<string, Rastreamento[]>();
      for (const r of rastreamentos) {
        const lista = rastPorOrdem.get(r.ordemTesteId) ?? [];
        lista.push(r);
        rastPorOrdem.set(r.ordemTesteId, lista);
      }

      const rotasPorModelo = new Map<string, RotaModelo[]>();
      for (const rota of rotas) {
        const lista = rotasPorModelo.get(rota.modeloId) ?? [];
        lista.push(rota);
        rotasPorModelo.set(rota.modeloId, lista);
      }

      for (const ordem of ordens) {
        ordem.rastreamentos = rastPorOrdem.get(ordem.id) ?? [];
        if (!ordem.modelo) continue;

        if (ordem.rotaSnapshot?.etapas?.length) {
          const slasSnap = ordem.rotaSnapshot.slasPorSetor || {};
          (ordem.modelo as any).rotas = ordem.rotaSnapshot.etapas.map((etapa) => ({
            setorId: etapa.setorId,
            ordem: etapa.ordem,
            bipagemApenasSaida: etapa.bipagemApenasSaida,
            slaAlvoMin: slasSnap[etapa.setorId] ?? null,
            setor: { id: etapa.setorId, nome: etapa.nome },
          }));
        } else {
          const rotasDaPlanta = (rotasPorModelo.get(ordem.modeloId) ?? []).filter(
            (rota) => rota.plantaId === ordem.plantaId,
          );
          const versao =
            ordem.rotaVersao ??
            rotasDaPlanta.reduce((maior, rota) => Math.max(maior, rota.versao || 1), 0);
          ordem.modelo.rotas = rotasDaPlanta.filter((rota) => (rota.versao || 1) === versao);
        }
      }
    }

    return {
      data: ordens.map((o) => ({ ...o, slasPorSetor: o.slasPorSetor || null })),
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.ceil(total / params.limit),
    };
  }

  public async buscarLotePorId(params: {
    id: string;
    acessoTodasPlantas: boolean;
    plantaUsuarioId?: string | null;
  }) {
    if (!params.acessoTodasPlantas && !params.plantaUsuarioId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const lote = await AppDataSource.getRepository(OrdemTeste).findOne({
      where: { id: params.id },
      relations: {
        modelo: { pecas: { setorCorteOpcao: true }, marca: true, rotas: { setor: true } },
        planta: true,
        criadoPor: true,
      },
    });

    if (!lote) {
      throw new LoteQueryError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
    }

    assertPlantaScopeMatch(params.plantaUsuarioId, lote.plantaId, params.acessoTodasPlantas);

    if (lote.modelo?.rotas) {
      const rotasDaPlanta = lote.modelo.rotas.filter((rota) => rota.plantaId === lote.plantaId);
      const versao = lote.rotaVersao ?? rotasDaPlanta.reduce((maior, rota) => Math.max(maior, rota.versao || 1), 0);
      lote.modelo.rotas = rotasDaPlanta.filter((rota) => (rota.versao || 1) === versao);
    }

    const [auditLogs, dossieOrdem, aprovacaoOrdem] = await Promise.all([
      AppDataSource.getRepository(AuditLog).find({
        where: { entidadeId: params.id },
        relations: { usuario: true },
        order: { createdAt: 'DESC' },
      }),
      AppDataSource.getRepository(DossieModelo).findOne({
        where: { ordemTesteId: params.id },
        select: { id: true, ordemTesteId: true, status: true, geradoEm: true, tamanhoBytes: true },
      }),
      AppDataSource.getRepository(AprovacaoFinal).findOne({
        where: { ordemTesteId: params.id },
        relations: { aprovador: true },
        order: { dataAprovacao: 'DESC', createdAt: 'DESC' },
      }),
    ]);

    return {
      ...lote,
      criadoPor: toUsuarioResumoDTO(lote.criadoPor),
      slasPorSetor: resolveOrderSlas(lote),
      auditLogs: auditLogs.map(formatarAuditLogLote),
      dossie: dossieOrdem
        ? {
            id: dossieOrdem.id,
            status: dossieOrdem.status,
            geradoEm: dossieOrdem.geradoEm,
            tamanhoBytes: dossieOrdem.tamanhoBytes,
          }
        : null,
      aprovacaoFinal: aprovacaoOrdem
        ? {
            id: aprovacaoOrdem.id,
            resultado: aprovacaoOrdem.resultado,
            justificativa: aprovacaoOrdem.justificativa,
            dataAprovacao: aprovacaoOrdem.dataAprovacao,
            aprovador: toUsuarioResumoDTO(aprovacaoOrdem.aprovador),
          }
        : null,
    };
  }

  public async listarAuditoriaLote(params: {
    id: string;
    acessoTodasPlantas: boolean;
    plantaUsuarioId?: string | null;
  }) {
    if (!params.acessoTodasPlantas && !params.plantaUsuarioId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const lote = await AppDataSource.getRepository(OrdemTeste).findOne({
      where: { id: params.id },
      select: { id: true, plantaId: true },
    });
    if (!lote) {
      throw new LoteQueryError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
    }
    assertPlantaScopeMatch(params.plantaUsuarioId, lote.plantaId, params.acessoTodasPlantas);

    const logs = await AppDataSource.getRepository(AuditLog).find({
      where: { entidadeId: params.id, entidadeTipo: 'ordens_teste' },
      relations: { usuario: true },
      order: { createdAt: 'DESC' },
    });

    return logs.map(formatarAuditLogLote);
  }
}

export const loteQueryService = new LoteQueryService();

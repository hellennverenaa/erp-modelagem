import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppDataSource } from '../config/database';
import { EtapaApoio, EtapaApoioStatus, EtapaApoioTipo } from '../entities/EtapaApoio';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus } from '../entities/Rastreamento';
import { assertPlantaAccess, PlantaScopeError } from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import {
  ApoioOrdemTesteIdParam,
  apoioOrdemTesteIdParamSchema,
  PostEtapaApoioBody,
  postEtapaApoioBodySchema,
  PostLaboratorioApoioBody,
  postLaboratorioApoioBodySchema,
} from '../schemas/apoio.schema';

const MAP_ETAPA_APOIO_TIPO: Record<PostEtapaApoioBody['etapaApoioTipo'], EtapaApoioTipo> = {
  SERIGRAFIA: EtapaApoioTipo.FUSE,
  BORDADO: EtapaApoioTipo.FREQUENCIA,
  COSTURA_PROGRAMADA: EtapaApoioTipo.PRENSAGEM,
  LABORATORIO: EtapaApoioTipo.TESTE_LABORATORIO_APOIO,
};

const MAP_STATUS_APOIO: Record<PostEtapaApoioBody['status'], EtapaApoioStatus> = {
  AGUARDANDO_INICIO: EtapaApoioStatus.PENDENTE,
  EM_ANDAMENTO: EtapaApoioStatus.EM_PROCESSO,
  CONCLUIDO: EtapaApoioStatus.CONCLUIDO,
  SUSPENSO: EtapaApoioStatus.REPROVADO,
};

async function buscarOrdemAutorizada(req: Request, ordemTesteId: string): Promise<OrdemTeste | null> {
  const ordem = await AppDataSource.getRepository(OrdemTeste).findOne({
    where: { id: ordemTesteId },
    select: { id: true, plantaId: true, status: true },
  });
  if (!ordem) return null;
  assertPlantaAccess(req, ordem.plantaId);
  return ordem;
}

async function localizarRastreamentoApoio(ordemTesteId: string, plantaId: string): Promise<Rastreamento | null> {
  const repo = AppDataSource.getRepository(Rastreamento);
  const emProcesso = await repo.findOne({
    where: { ordemTesteId, plantaId, status: RastreamentoStatus.EM_PROCESSO },
    order: { createdAt: 'DESC' },
  });
  if (emProcesso) return emProcesso;

  return repo.findOne({
    where: { ordemTesteId, plantaId },
    order: { createdAt: 'DESC' },
  });
}

export class ApoioController {
  public postEtapa = async (req: Request, res: Response): Promise<Response> => {
    try {
      const body =
        (res.locals?.validated?.body as PostEtapaApoioBody | undefined) ??
        postEtapaApoioBodySchema.parse(req.body ?? {});

      const ordem = await buscarOrdemAutorizada(req, body.ordemTesteId);
      if (!ordem) {
        return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'ORDEM_NOT_FOUND' });
      }

      const rastreamento = await localizarRastreamentoApoio(ordem.id, ordem.plantaId);
      if (!rastreamento) {
        return res.status(409).json({
          error: 'Nenhum rastreamento ativo encontrado para esta ordem na unidade.',
          code: 'RASTREAMENTO_NAO_ENCONTRADO',
        });
      }

      const etapaEnum = MAP_ETAPA_APOIO_TIPO[body.etapaApoioTipo];
      const statusEnum = MAP_STATUS_APOIO[body.status];
      const agora = new Date();

      const repo = AppDataSource.getRepository(EtapaApoio);
      const etapa = repo.create({
        rastreamentoId: rastreamento.id,
        rastreamentoCreatedAt: rastreamento.createdAt,
        etapa: etapaEnum,
        operadorId: req.user?.userId ?? null,
        status: statusEnum,
        dataInicio: statusEnum === EtapaApoioStatus.EM_PROCESSO || statusEnum === EtapaApoioStatus.CONCLUIDO ? agora : null,
        dataFim: statusEnum === EtapaApoioStatus.CONCLUIDO ? agora : null,
      });
      const salva = await repo.save(etapa);

      return res.status(201).json({
        id: salva.id,
        ordemTesteId: ordem.id,
        etapaApoioTipo: body.etapaApoioTipo,
        status: body.status,
        createdAt: salva.createdAt,
        updatedAt: salva.updatedAt,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[ApoioController.postEtapa] Erro:');
      return res.status(500).json({ error: 'Erro ao registrar etapa do apoio' });
    }
  };

  public postLaboratorio = async (req: Request, res: Response): Promise<Response> => {
    try {
      const body =
        (res.locals?.validated?.body as PostLaboratorioApoioBody | undefined) ??
        postLaboratorioApoioBodySchema.parse(req.body ?? {});

      const ordem = await buscarOrdemAutorizada(req, body.ordemTesteId);
      if (!ordem) {
        return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'ORDEM_NOT_FOUND' });
      }

      const rastreamento = await localizarRastreamentoApoio(ordem.id, ordem.plantaId);
      if (!rastreamento) {
        return res.status(409).json({
          error: 'Nenhum rastreamento ativo encontrado para esta ordem na unidade.',
          code: 'RASTREAMENTO_NAO_ENCONTRADO',
        });
      }

      const agora = new Date();
      const repo = AppDataSource.getRepository(EtapaApoio);
      const etapa = repo.create({
        rastreamentoId: rastreamento.id,
        rastreamentoCreatedAt: rastreamento.createdAt,
        etapa: EtapaApoioTipo.TESTE_LABORATORIO_APOIO,
        operadorId: req.user?.userId ?? null,
        status: EtapaApoioStatus.EM_PROCESSO,
        dataInicio: agora,
        observacao: body.descricaoAnalise ?? null,
      });
      const salva = await repo.save(etapa);

      return res.status(201).json({
        id: salva.id,
        ordemTesteId: ordem.id,
        descricaoAnalise: salva.observacao ?? null,
        enviadoParaLab: true,
        dataEnvio: salva.dataInicio ?? salva.createdAt,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[ApoioController.postLaboratorio] Erro:');
      return res.status(500).json({ error: 'Erro ao enviar amostra para laboratório' });
    }
  };

  public getStatus = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { ordemTesteId } =
        (res.locals?.validated?.params as ApoioOrdemTesteIdParam | undefined) ??
        apoioOrdemTesteIdParamSchema.parse(req.params ?? {});

      const ordem = await buscarOrdemAutorizada(req, ordemTesteId);
      if (!ordem) {
        return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'ORDEM_NOT_FOUND' });
      }

      const ultimaEtapa = await AppDataSource.getRepository(EtapaApoio)
        .createQueryBuilder('ea')
        .innerJoin('ea.rastreamento', 'r')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId: ordem.id })
        .andWhere('r.plantaId = :plantaId', { plantaId: ordem.plantaId })
        .orderBy('ea.createdAt', 'DESC')
        .getOne();

      const tempoProcessamentoMin =
        ultimaEtapa?.dataInicio && ultimaEtapa?.dataFim
          ? Math.max(0, Math.round((new Date(ultimaEtapa.dataFim).getTime() - new Date(ultimaEtapa.dataInicio).getTime()) / 60000))
          : 0;

      return res.json({
        ordemTesteId: ordem.id,
        etapaApoioTipo: ultimaEtapa?.etapa ?? null,
        status: ultimaEtapa?.status ?? EtapaApoioStatus.PENDENTE,
        tempoProcessamentoMin,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'params',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[ApoioController.getStatus] Erro:');
      return res.status(500).json({ error: 'Erro ao buscar status do apoio' });
    }
  };
}

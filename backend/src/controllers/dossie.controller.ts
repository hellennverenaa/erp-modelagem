import { Request, Response } from 'express';
import { ZodError } from 'zod';
import fs from 'fs';
import { AppDataSource } from '../config/database';
import { DossieModelo, DossieStatus } from '../entities/DossieModelo';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Rastreamento } from '../entities/Rastreamento';
import { Inspecao } from '../entities/Inspecao';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { Retrabalho } from '../entities/Retrabalho';
import { AprovacaoFinal } from '../entities/AprovacaoFinal';
import { processarGeracaoDossie, triggerGeracaoDossie } from '../services/dossie.service';
import { assertPlantaAccess, PlantaScopeError } from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import {
  DossieIdParam,
  dossieIdParamSchema,
  GerarDossieBody,
  gerarDossieBodySchema,
  OrdemTesteIdParam,
  ordemTesteIdParamSchema,
} from '../schemas/dossie.schema';

function formatZodIssues(error: ZodError, fallbackField: string) {
  return error.issues.map((issue) => ({
    campo: issue.path.join('.') || fallbackField,
    mensagem: issue.message,
  }));
}

const dossieLocksPorOrdem = new Map<string, Promise<void>>();

async function comLockDossieOrdem<T>(ordemTesteId: string, fn: () => Promise<T>): Promise<T> {
  const anterior = dossieLocksPorOrdem.get(ordemTesteId) ?? Promise.resolve();
  let liberar!: () => void;
  const atual = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const encadeada = anterior.then(() => atual);
  dossieLocksPorOrdem.set(ordemTesteId, encadeada);

  await anterior;
  try {
    return await fn();
  } finally {
    liberar();
    if (dossieLocksPorOrdem.get(ordemTesteId) === encadeada) {
      dossieLocksPorOrdem.delete(ordemTesteId);
    }
  }
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  const ms = new Date(val as string | Date).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

async function obterUltimaAtualizacaoOrdemMs(ordem: OrdemTeste): Promise<number> {
  const ordemTesteId = ordem.id;
  const [rastRow, inspRow, occRow, retRow, apRow] = await Promise.all([
    AppDataSource.getRepository(Rastreamento)
      .createQueryBuilder('r')
      .select(
        'MAX(GREATEST(COALESCE(r.updatedAt, r.createdAt), COALESCE(r.dataSaida, r.dataEntrada, r.createdAt)))',
        'ultima',
      )
      .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
      .getRawOne<{ ultima?: Date | string | null }>(),
    AppDataSource.getRepository(Inspecao)
      .createQueryBuilder('i')
      .select('MAX(GREATEST(COALESCE(i.dataInspecao, i.createdAt), i.createdAt))', 'ultima')
      .where('i.ordemTesteId = :ordemTesteId', { ordemTesteId })
      .getRawOne<{ ultima?: Date | string | null }>(),
    AppDataSource.getRepository(OcorrenciaProducao)
      .createQueryBuilder('o')
      .select(
        'MAX(GREATEST(COALESCE(o.updatedAt, o.createdAt), COALESCE(o.dataResolucao, o.dataOcorrencia, o.createdAt)))',
        'ultima',
      )
      .where('o.ordemTesteId = :ordemTesteId', { ordemTesteId })
      .getRawOne<{ ultima?: Date | string | null }>(),
    AppDataSource.getRepository(Retrabalho)
      .createQueryBuilder('ret')
      .select('MAX(GREATEST(COALESCE(ret.updatedAt, ret.createdAt), ret.createdAt))', 'ultima')
      .where('ret.ordemTesteId = :ordemTesteId', { ordemTesteId })
      .getRawOne<{ ultima?: Date | string | null }>(),
    AppDataSource.getRepository(AprovacaoFinal)
      .createQueryBuilder('ap')
      .select('MAX(GREATEST(COALESCE(ap.dataAprovacao, ap.createdAt), ap.createdAt))', 'ultima')
      .where('ap.ordemTesteId = :ordemTesteId', { ordemTesteId })
      .getRawOne<{ ultima?: Date | string | null }>(),
  ]);

  return Math.max(
    toTimestampMs(ordem.updatedAt),
    toTimestampMs(rastRow?.ultima),
    toTimestampMs(inspRow?.ultima),
    toTimestampMs(occRow?.ultima),
    toTimestampMs(retRow?.ultima),
    toTimestampMs(apRow?.ultima),
  );
}

export class DossieController {
  /**
   * POST /api/dossies/gerar
   * Registra a solicitação de dossiê, muda status para GERANDO, e aciona o processamento em background.
   */
  public gerarDossie = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const { ordemTesteId } =
        (res.locals?.validated?.body as GerarDossieBody | undefined) ??
        gerarDossieBodySchema.parse(req.body ?? {});

      // Busca a Ordem de Teste para obter o modeloId
      const otRepo = AppDataSource.getRepository(OrdemTeste);
      const testOrder = await otRepo.findOne({ where: { id: ordemTesteId } });
      if (!testOrder) {
        return res.status(404).json({ error: 'Ordem de Teste não encontrada.', code: 'ORDEM_TESTE_NOT_FOUND' });
      }
      assertPlantaAccess(req, testOrder.plantaId);

      const dossieRepo = AppDataSource.getRepository(DossieModelo);
      let dossie = await dossieRepo.findOne({ where: { ordemTesteId } });

      if (dossie) {
        // Se já existe, redefine para GERANDO e atualiza quem solicitou
        dossie.status = DossieStatus.GERANDO;
        dossie.geradoPorId = req.user.userId;
        dossie.metadadosCompilacao = null;
        dossie.geradoEm = null;
        dossie = await dossieRepo.save(dossie);
      } else {
        // Se é novo, cria o registro
        dossie = dossieRepo.create({
          ordemTesteId,
          modeloId: testOrder.modeloId,
          geradoPorId: req.user.userId,
          status: DossieStatus.GERANDO,
        });
        dossie = await dossieRepo.save(dossie);
      }

      // Dispara geração do PDF em background via fila assíncrona BullMQ
      const jobId = await triggerGeracaoDossie(dossie.id, {
        ordemTesteId: dossie.ordemTesteId,
        plantaId: testOrder.plantaId,
        userId: req.user.userId,
        requestId: req.requestId,
      });

      return res.status(201).json({
        id: dossie.id,
        jobId,
        ordemTesteId: dossie.ordemTesteId,
        status: dossie.status,
        urlDocumento: `/api/dossies/download/${dossie.id}`,
        createdAt: dossie.createdAt,
        updatedAt: dossie.updatedAt,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: formatZodIssues(error, 'body'),
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[DossieController] Erro ao registrar dossiê:');
      return res.status(500).json({ error: 'Erro interno ao iniciar a geração do dossiê' });
    }
  };

  /**
   * GET /api/dossies/:id
   * Busca e retorna o registro do dossiê
   */
  public getDossieById = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as DossieIdParam | undefined) ??
        dossieIdParamSchema.parse(req.params ?? {});
      const dossieRepo = AppDataSource.getRepository(DossieModelo);
      const dossie = await dossieRepo.findOne({
        where: { id },
        relations: { ordemTeste: true },
      });

      if (!dossie) {
        return res.status(404).json({ error: 'Dossiê não encontrado.', code: 'DOSSIE_NOT_FOUND' });
      }
      assertPlantaAccess(req, dossie.ordemTeste?.plantaId);

      return res.json({
        id: dossie.id,
        ordemTesteId: dossie.ordemTesteId,
        status: dossie.status,
        urlDocumento: dossie.caminhoPdf ? `/api/dossies/download/${dossie.id}` : null,
        tamanhoBytes: dossie.tamanhoBytes,
        geradoEm: dossie.geradoEm,
        createdAt: dossie.createdAt,
        updatedAt: dossie.updatedAt,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: formatZodIssues(error, 'params'),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[DossieController] Erro ao buscar dossiê:');
      return res.status(500).json({ error: 'Erro ao buscar dossiê' });
    }
  };

  /**
   * GET /api/dossies/download/:id
   * Endpoint para download físico do PDF gerado
   */
  public downloadDossie = async (req: Request, res: Response): Promise<Response | void> => {
    try {
      const { id } =
        (res.locals?.validated?.params as DossieIdParam | undefined) ??
        dossieIdParamSchema.parse(req.params ?? {});
      const dossieRepo = AppDataSource.getRepository(DossieModelo);
      const dossie = await dossieRepo.findOne({
        where: { id },
        relations: { ordemTeste: true },
      });

      if (!dossie || !dossie.caminhoPdf) {
        return res.status(404).json({ error: 'Dossiê ou arquivo PDF ainda não disponível.', code: 'PDF_NOT_FOUND' });
      }
      assertPlantaAccess(req, dossie.ordemTeste?.plantaId);

      if (!fs.existsSync(dossie.caminhoPdf)) {
        return res.status(404).json({ error: 'Arquivo físico do PDF não localizado no servidor.', code: 'FILE_NOT_FOUND' });
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=dossie_${dossie.ordemTesteId}.pdf`);
      return res.sendFile(dossie.caminhoPdf);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: formatZodIssues(error, 'params'),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[DossieController] Erro ao efetuar download do PDF:');
      return res.status(500).json({ error: 'Erro ao efetuar download do PDF' });
    }
  };

  /**
   * GET /api/dossies/ordem/:ordemTesteId/pdf
   * Compila (se necessário) e retorna diretamente o PDF do dossiê da ordem.
   */
  public downloadDossiePorOrdem = async (req: Request, res: Response): Promise<Response | void> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const { ordemTesteId } =
        (res.locals?.validated?.params as OrdemTesteIdParam | undefined) ??
        ordemTesteIdParamSchema.parse(req.params ?? {});

      const ordem = await AppDataSource.getRepository(OrdemTeste).findOne({
        where: { id: ordemTesteId },
      });

      if (!ordem) {
        return res.status(404).json({ error: 'Ordem de Teste não encontrada.', code: 'ORDEM_TESTE_NOT_FOUND' });
      }
      assertPlantaAccess(req, ordem.plantaId);

      const userId = req.user.userId;
      const dossie = await comLockDossieOrdem(ordemTesteId, async () => {
        const dossieRepo = AppDataSource.getRepository(DossieModelo);
        let atual = await dossieRepo.findOne({ where: { ordemTesteId } });

        if (!atual) {
          atual = await dossieRepo.save(
            dossieRepo.create({
              ordemTesteId,
              modeloId: ordem.modeloId,
              geradoPorId: userId,
              status: DossieStatus.GERANDO,
            }),
          );
        }

        const ultimaAtualizacaoMs = await obterUltimaAtualizacaoOrdemMs(ordem);
        const geradoEmMs = atual.geradoEm ? new Date(atual.geradoEm).getTime() : 0;
        const dossieDesatualizado = !atual.geradoEm || geradoEmMs < ultimaAtualizacaoMs;

        if (
          atual.status !== DossieStatus.CONCLUIDO ||
          !atual.caminhoPdf ||
          !fs.existsSync(atual.caminhoPdf) ||
          dossieDesatualizado
        ) {
          atual.status = DossieStatus.GERANDO;
          atual.geradoPorId = userId;
          await dossieRepo.save(atual);
          await processarGeracaoDossie(atual.id);
          atual = await dossieRepo.findOne({ where: { id: atual.id } });
        }

        return atual;
      });

      if (!dossie || dossie.status !== DossieStatus.CONCLUIDO || !dossie.caminhoPdf || !fs.existsSync(dossie.caminhoPdf)) {
        const erroDetalhe = dossie?.metadadosCompilacao?.error || 'Não foi possível compilar o PDF do dossiê.';
        return res.status(500).json({ error: erroDetalhe, code: 'DOSSIE_GENERATION_FAILED' });
      }

      const nomeSeguro = String(ordem.codigoBarras || ordem.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="dossie_${nomeSeguro}.pdf"`);
      return res.sendFile(dossie.caminhoPdf);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: formatZodIssues(error, 'params'),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[DossieController] Erro ao baixar PDF por ordem:');
      return res.status(500).json({ error: 'Erro ao gerar/baixar o dossiê em PDF.' });
    }
  };
}

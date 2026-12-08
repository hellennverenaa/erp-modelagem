import { Request, Response } from 'express';
import { ZodError } from 'zod';
import fs from 'fs';
import { AppDataSource } from '../config/database';
import { DossieModelo, DossieStatus } from '../entities/DossieModelo';
import { OrdemTeste } from '../entities/OrdemTeste';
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

      const dossieRepo = AppDataSource.getRepository(DossieModelo);
      let dossie = await dossieRepo.findOne({ where: { ordemTesteId } });

      if (!dossie) {
        dossie = await dossieRepo.save(
          dossieRepo.create({
            ordemTesteId,
            modeloId: ordem.modeloId,
            geradoPorId: req.user.userId,
            status: DossieStatus.GERANDO,
          }),
        );
      }

      const dossieDesatualizado =
        !dossie.geradoEm ||
        (ordem.updatedAt && new Date(dossie.geradoEm).getTime() < new Date(ordem.updatedAt).getTime());

      if (
        dossie.status !== DossieStatus.CONCLUIDO ||
        !dossie.caminhoPdf ||
        !fs.existsSync(dossie.caminhoPdf) ||
        dossieDesatualizado
      ) {
        dossie.status = DossieStatus.GERANDO;
        dossie.geradoPorId = req.user.userId;
        await dossieRepo.save(dossie);
        await processarGeracaoDossie(dossie.id);
        dossie = await dossieRepo.findOne({ where: { id: dossie.id } });
      }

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

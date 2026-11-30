import { Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  ApoioOrdemTesteIdParam,
  apoioOrdemTesteIdParamSchema,
  PostEtapaApoioBody,
  postEtapaApoioBodySchema,
  PostLaboratorioApoioBody,
  postLaboratorioApoioBodySchema,
} from '../schemas/apoio.schema';

export class ApoioController {
  public async postEtapa(req: Request, res: Response): Promise<Response> {
    try {
      const body =
        (res.locals?.validated?.body as PostEtapaApoioBody | undefined) ??
        postEtapaApoioBodySchema.parse(req.body ?? {});

      return res.status(201).json({
        id: '550e8400-e29b-41d4-a716-446655440000',
        ordemTesteId: body.ordemTesteId,
        etapaApoioTipo: body.etapaApoioTipo,
        status: body.status,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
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
      return res.status(500).json({ error: 'Erro ao registrar etapa do apoio' });
    }
  }

  public async postLaboratorio(req: Request, res: Response): Promise<Response> {
    try {
      const body =
        (res.locals?.validated?.body as PostLaboratorioApoioBody | undefined) ??
        postLaboratorioApoioBodySchema.parse(req.body ?? {});

      return res.status(201).json({
        id: '550e8400-e29b-41d4-a716-446655440000',
        ordemTesteId: body.ordemTesteId,
        descricaoAnalise: body.descricaoAnalise ?? null,
        enviadoParaLab: true,
        dataEnvio: new Date().toISOString(),
      });
    } catch (error) {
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
      return res.status(500).json({ error: 'Erro ao enviar amostra para laboratório' });
    }
  }

  public async getStatus(req: Request, res: Response): Promise<Response> {
    try {
      const { ordemTesteId } =
        (res.locals?.validated?.params as ApoioOrdemTesteIdParam | undefined) ??
        apoioOrdemTesteIdParamSchema.parse(req.params ?? {});

      return res.json({
        ordemTesteId,
        etapaApoioTipo: 'SERIGRAFIA',
        status: 'CONCLUIDO',
        tempoProcessamentoMin: 120,
      });
    } catch (error) {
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
      return res.status(500).json({ error: 'Erro ao buscar status do apoio' });
    }
  }
}

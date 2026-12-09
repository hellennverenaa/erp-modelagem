import { Request, Response } from 'express';
import { z } from 'zod';
import { ModelPiecesError } from '../services/model-pieces.service';
import { PecasServiceError, pecasService } from '../services/pecas.service';
import { PlantaScopeError, resolvePlantaScope } from '../middlewares/planta-scope';
import { logger } from '../config/logger';

const salvarPecasModeloSchema = z.object({
  pecas: z.array(z.object({
    id: z.string().uuid().optional(),
    catalogoPecaId: z.string().uuid(),
    setorCorteOpcaoId: z.string().uuid(),
  })).min(1),
});

export class PecasController {
  public getPecasPorModelo = async (req: Request, res: Response): Promise<Response> => {
    try {
      const plantaId = resolvePlantaScope(req);
      const modeloId = req.params.modeloId as string;
      const pecas = await pecasService.listarPecasDoModelo(modeloId, plantaId);
      return res.json(pecas);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[PecasController] Erro ao buscar pecas do modelo:');
      return res.status(500).json({ error: 'Erro ao buscar peças do modelo.' });
    }
  };

  public postPecasPorModelo = async (req: Request, res: Response): Promise<Response> => {
    const modeloId = z.string().uuid().safeParse(req.params.modeloId);
    const parsed = salvarPecasModeloSchema.safeParse(req.body);
    if (!modeloId.success || !parsed.success) {
      return res.status(400).json({
        error: 'Informe peças e sub-setores válidos para o modelo.',
        code: 'VALIDATION_ERROR',
      });
    }

    try {
      const plantaId = resolvePlantaScope(req);
      const result = await pecasService.salvarPecasDoModelo(modeloId.data, parsed.data.pecas, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.status(201).json(result);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ModelPiecesError) {
        return res.status(400).json({ error: error.message, code: error.code });
      }
      if (error instanceof PecasServiceError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[PecasController] Erro ao salvar peças do modelo:');
      return res.status(400).json({ error: error.message || 'Erro ao salvar peças do modelo.' });
    }
  };

  public getCatalogoPecas = async (req: Request, res: Response): Promise<Response> => {
    try {
      const plantaId = resolvePlantaScope(req);
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
      const page = req.query.page ? Math.max(1, Number(req.query.page) || 1) : undefined;
      const limit = req.query.limit ? Math.max(1, Math.min(200, Number(req.query.limit) || 50)) : undefined;

      const { pecas, total } = await pecasService.listarCatalogoPecas({ plantaId, q, page, limit });

      res.setHeader('X-Total-Count', total);

      if (page !== undefined || limit !== undefined) {
        const take = limit || 50;
        return res.json({
          data: pecas,
          total,
          page: page || 1,
          limit: take,
          totalPages: Math.ceil(total / take),
        });
      }

      return res.json(pecas);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[PecasController] Erro ao buscar catálogo de peças:');
      return res.status(500).json({ error: 'Erro ao buscar catálogo de peças.' });
    }
  };

  public createCatalogoPeca = async (req: Request, res: Response): Promise<Response> => {
    try {
      const plantaId = resolvePlantaScope(req);
      const { numero, nome, codigoOriginal, descricao } = req.body;
      if (!numero || !nome) {
        return res.status(400).json({ error: 'Campos "numero" e "nome" são obrigatórios.' });
      }

      const saved = await pecasService.criarPecaCatalogo(
        {
          numero: String(numero),
          nome: String(nome),
          codigoOriginal: codigoOriginal ? String(codigoOriginal) : null,
          descricao: descricao ? String(descricao) : null,
        },
        plantaId,
        {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );

      return res.status(201).json(saved);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof PecasServiceError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const pgCode = error?.code ?? error?.driverError?.code;
      if (pgCode === '23505') {
        return res.status(409).json({
          error: 'Já existe uma peça cadastrada com este número.',
          code: 'PECA_CATALOGO_DUPLICATE_NUMERO',
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[PecasController] Erro ao criar peça no catálogo:');
      return res.status(400).json({ error: error.message || 'Erro ao cadastrar peça no catálogo.' });
    }
  };

  public updateCatalogoPeca = async (req: Request, res: Response): Promise<Response> => {
    try {
      const plantaId = resolvePlantaScope(req);
      const id = String(req.params.id);
      const { numero, nome, codigoOriginal, descricao } = req.body ?? {};
      const updated = await pecasService.atualizarPecaCatalogo(
        id,
        {
          ...(numero !== undefined ? { numero: String(numero) } : {}),
          ...(nome !== undefined ? { nome: String(nome) } : {}),
          ...(codigoOriginal !== undefined ? { codigoOriginal: codigoOriginal ? String(codigoOriginal) : null } : {}),
          ...(descricao !== undefined ? { descricao: descricao ? String(descricao) : null } : {}),
        },
        plantaId,
        {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.json(updated);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof PecasServiceError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const pgCode = error?.code ?? error?.driverError?.code;
      if (pgCode === '23505') {
        return res.status(409).json({
          error: 'Já existe uma peça cadastrada com este número.',
          code: 'PECA_CATALOGO_DUPLICATE_NUMERO',
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[PecasController] Erro ao atualizar peça no catálogo:');
      return res.status(400).json({ error: error.message || 'Erro ao atualizar peça no catálogo.' });
    }
  };

  public deleteCatalogoPeca = async (req: Request, res: Response): Promise<Response> => {
    try {
      const plantaId = resolvePlantaScope(req);
      const id = String(req.params.id);
      const inativada = await pecasService.inativarPecaCatalogo(id, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Peça inativada com sucesso.', peca: inativada });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof PecasServiceError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[PecasController] Erro ao inativar peça no catálogo:');
      return res.status(400).json({ error: error.message || 'Erro ao inativar peça no catálogo.' });
    }
  };
}

export const pecasController = new PecasController();

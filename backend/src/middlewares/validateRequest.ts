import { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { logger } from '../config/logger';

export interface RequestValidationSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

export interface ValidationIssueDetail {
  campo: string;
  mensagem: string;
}

export interface ValidatedRequestBag {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

/**
 * Middleware genérico de validação com Zod para params, query e body.
 * Armazena os dados saneados em `res.locals.validated` (evitando mutar getters
 * somente leitura do Express 5 como `req.query`) e sobrescreve `req.body`
 * quando `schemas.body` é fornecido.
 */
export function validateRequest(schemas: RequestValidationSchemas): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const validated: ValidatedRequestBag = {};

    const targets: Array<{ key: keyof RequestValidationSchemas; value: unknown }> = [
      { key: 'params', value: req.params },
      { key: 'query', value: req.query },
      { key: 'body', value: req.body },
    ];

    for (const target of targets) {
      const schema = schemas[target.key];
      if (!schema) continue;

      const parsed = await schema.safeParseAsync(target.value);
      if (!parsed.success) {
        const detalhes: ValidationIssueDetail[] = parsed.error.issues.map((issue) => ({
          campo: issue.path.join('.') || String(target.key),
          mensagem: issue.message,
        }));

        logger.warn(
          {
            requestId: (req as Request & { requestId?: string }).requestId,
            method: req.method,
            path: req.path,
            target: target.key,
            issuesCount: detalhes.length,
          },
          'Falha de validação de requisição',
        );

        res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes,
        });
        return;
      }

      validated[target.key] = parsed.data;
      if (target.key === 'body') {
        req.body = parsed.data;
      }
    }

    res.locals = res.locals || {};
    res.locals.validated = {
      ...(res.locals.validated || {}),
      ...validated,
    };

    next();
  };
}

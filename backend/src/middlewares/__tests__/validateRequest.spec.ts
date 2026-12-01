import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { validateRequest } from '../validateRequest';
import { filtrosKpisDashboardQuerySchema } from '../../schemas/dashboard.schema';
import { filtrosMovimentacoesHistoricoQuerySchema } from '../../schemas/historico.schema';
import { dossieIdParamSchema, gerarDossieBodySchema } from '../../schemas/dossie.schema';
import {
  auditoriaRbacQuerySchema,
  createPerfilBodySchema,
  updatePermissoesBodySchema,
} from '../../schemas/admin.schema';
import { loginBodySchema, validarCrachaBodySchema } from '../../schemas/auth.schema';
import { createInspecaoBodySchema, createRetrabalhoBodySchema } from '../../schemas/inspecoes.schema';
import { criarOcorrenciaBodySchema, resolverOcorrenciaBodySchema } from '../../schemas/ocorrencias.schema';
import {
  etiquetaAsyncQuerySchema,
  etiquetaJobIdParamSchema,
  gerarEtiquetasBodySchema,
} from '../../schemas/etiquetas.schema';
import { getRotaQuerySchema, salvarRotaBodySchema } from '../../schemas/rotas.schema';
import {
  listarLotesQuerySchema,
  listarLotesRastreamentoTvQuerySchema,
  updateManutencaoBodySchema,
} from '../../schemas/lotes.schema';
import { biparCorteBodySchema, distribuirCorteBodySchema } from '../../schemas/corte.schema';
import { postEtapaApoioBodySchema, postLaboratorioApoioBodySchema } from '../../schemas/apoio.schema';

function createMockRes() {
  const res = {
    locals: {} as Record<string, unknown>,
    statusCode: 200,
    payload: null as unknown,
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      res.payload = body;
      return res;
    }),
  };
  return res as unknown as Response & { statusCode: number; payload: any };
}

describe('validateRequest middleware', () => {
  it('valida params, query e body com sucesso, atualiza req.body/res.locals.validated e chama next()', async () => {
    const middleware = validateRequest({
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ page: z.coerce.number().int().min(1) }),
      body: z.object({ nome: z.string().trim().min(2) }),
    });

    const req = {
      method: 'POST',
      path: '/api/teste',
      params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      query: { page: '2' },
      body: { nome: '  Gáspea  ' },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.body).toEqual({ nome: 'Gáspea' });
    expect(res.locals.validated).toEqual({
      params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      query: { page: 2 },
      body: { nome: 'Gáspea' },
    });
  });

  it('retorna HTTP 400 com code VALIDATION_ERROR quando o body é inválido', async () => {
    const middleware = validateRequest({
      body: z.object({
        numero: z.string().min(1, 'Número obrigatório.'),
      }),
    });

    const req = {
      method: 'POST',
      path: '/api/pecas',
      params: {},
      query: {},
      body: { numero: '' },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({
      error: 'Dados de entrada inválidos.',
      code: 'VALIDATION_ERROR',
      detalhes: [{ campo: 'numero', mensagem: 'Número obrigatório.' }],
    });
  });

  it('retorna HTTP 400 quando params.id não é um UUID válido sem invocar next()', async () => {
    const middleware = validateRequest({
      params: z.object({ modeloId: z.string().uuid('modeloId inválido') }),
    });

    const req = {
      method: 'GET',
      path: '/api/pecas/modelo/invalido',
      params: { modeloId: 'nao-uuid' },
      query: {},
      body: {},
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({
      error: 'Dados de entrada inválidos.',
      code: 'VALIDATION_ERROR',
      detalhes: [{ campo: 'modeloId', mensagem: 'modeloId inválido' }],
    });
  });

  describe('Schemas estritos (.strict()) e normalização de strings vazias (Bloco B)', () => {
    it('normaliza strings vazias em query de dashboard e histórico para undefined e aplica defaults', async () => {
      const dashMiddleware = validateRequest({ query: filtrosKpisDashboardQuerySchema });
      const dashReq = {
        method: 'GET',
        path: '/api/dashboard/kpis',
        params: {},
        query: { plantaId: '', setorId: '   ', dataInicio: '', dataFim: '' },
        body: {},
      } as unknown as Request;
      const dashRes = createMockRes();
      const dashNext = vi.fn() as unknown as NextFunction;

      await dashMiddleware(dashReq, dashRes, dashNext);

      expect(dashNext).toHaveBeenCalledTimes(1);
      expect(dashRes.locals.validated).toEqual({
        query: { plantaId: undefined, setorId: undefined, dataInicio: undefined, dataFim: undefined },
      });

      const histMiddleware = validateRequest({ query: filtrosMovimentacoesHistoricoQuerySchema });
      const histReq = {
        method: 'GET',
        path: '/api/historico/movimentacoes',
        params: {},
        query: { pagina: '', limite: '  ', plantaId: '', setorId: '', categoria: '', busca: '   ' },
        body: {},
      } as unknown as Request;
      const histRes = createMockRes();
      const histNext = vi.fn() as unknown as NextFunction;

      await histMiddleware(histReq, histRes, histNext);

      expect(histNext).toHaveBeenCalledTimes(1);
      expect(histRes.locals.validated).toEqual({
        query: {
          pagina: 1,
          limite: 25,
          dataInicio: undefined,
          dataFim: undefined,
          plantaId: undefined,
          setorId: undefined,
          categoria: undefined,
          busca: undefined,
        },
      });
    });

    it('rejeita propriedades desconhecidas em query (.strict()) e intervalo de datas invertido com HTTP 400', async () => {
      const middleware = validateRequest({ query: filtrosKpisDashboardQuerySchema });

      const reqExtra = {
        method: 'GET',
        path: '/api/dashboard/kpis',
        params: {},
        query: { plantaId: '', extraField: '123' },
        body: {},
      } as unknown as Request;
      const resExtra = createMockRes();
      const nextExtra = vi.fn() as unknown as NextFunction;

      await middleware(reqExtra, resExtra, nextExtra);

      expect(nextExtra).not.toHaveBeenCalled();
      expect(resExtra.statusCode).toBe(400);
      expect(resExtra.payload.code).toBe('VALIDATION_ERROR');

      const reqDatas = {
        method: 'GET',
        path: '/api/dashboard/kpis',
        params: {},
        query: { dataInicio: '2026-11-20', dataFim: '2026-11-10' },
        body: {},
      } as unknown as Request;
      const resDatas = createMockRes();
      const nextDatas = vi.fn() as unknown as NextFunction;

      await middleware(reqDatas, resDatas, nextDatas);

      expect(nextDatas).not.toHaveBeenCalled();
      expect(resDatas.statusCode).toBe(400);
      expect(resDatas.payload.code).toBe('VALIDATION_ERROR');
    });

    it('rejeita chaves extras em gerarDossieBodySchema e dossieIdParamSchema (.strict())', async () => {
      const bodyMiddleware = validateRequest({ body: gerarDossieBodySchema });
      const reqBody = {
        method: 'POST',
        path: '/api/dossies/gerar',
        params: {},
        query: {},
        body: { ordemTesteId: '550e8400-e29b-41d4-a716-446655440000', hack: true },
      } as unknown as Request;
      const resBody = createMockRes();
      const nextBody = vi.fn() as unknown as NextFunction;

      await bodyMiddleware(reqBody, resBody, nextBody);

      expect(nextBody).not.toHaveBeenCalled();
      expect(resBody.statusCode).toBe(400);
      expect(resBody.payload.code).toBe('VALIDATION_ERROR');

      const paramMiddleware = validateRequest({ params: dossieIdParamSchema });
      const reqParam = {
        method: 'GET',
        path: '/api/dossies/550e8400-e29b-41d4-a716-446655440000',
        params: { id: '550e8400-e29b-41d4-a716-446655440000', extra: 'x' },
        query: {},
        body: {},
      } as unknown as Request;
      const resParam = createMockRes();
      const nextParam = vi.fn() as unknown as NextFunction;

      await paramMiddleware(reqParam, resParam, nextParam);

      expect(nextParam).not.toHaveBeenCalled();
      expect(resParam.statusCode).toBe(400);
      expect(resParam.payload.code).toBe('VALIDATION_ERROR');
    });

    it('valida admin.schema.ts: normaliza auditoriaRbacQuerySchema e rejeita campos extras em createPerfil e updatePermissoes', async () => {
      const auditMiddleware = validateRequest({ query: auditoriaRbacQuerySchema });
      const reqAudit = {
        method: 'GET',
        path: '/api/admin/auditoria/rbac',
        params: {},
        query: { offset: '', limit: '' },
        body: {},
      } as unknown as Request;
      const resAudit = createMockRes();
      const nextAudit = vi.fn() as unknown as NextFunction;

      await auditMiddleware(reqAudit, resAudit, nextAudit);

      expect(nextAudit).toHaveBeenCalledTimes(1);
      expect(resAudit.locals.validated).toEqual({ query: { offset: 0, limit: 30 } });

      const perfilMiddleware = validateRequest({ body: createPerfilBodySchema });
      const reqPerfil = {
        method: 'POST',
        path: '/api/admin/perfis',
        params: {},
        query: {},
        body: { nome: 'SUPERVISOR', campoExtra: 'nao-permitido' },
      } as unknown as Request;
      const resPerfil = createMockRes();
      const nextPerfil = vi.fn() as unknown as NextFunction;

      await perfilMiddleware(reqPerfil, resPerfil, nextPerfil);
      expect(nextPerfil).not.toHaveBeenCalled();
      expect(resPerfil.statusCode).toBe(400);
      expect(resPerfil.payload.code).toBe('VALIDATION_ERROR');

      const permMiddleware = validateRequest({ body: updatePermissoesBodySchema });
      const reqPermOk = {
        method: 'PUT',
        path: '/api/admin/permissoes',
        params: {},
        query: {},
        body: {
          perfilId: '550e8400-e29b-41d4-a716-446655440000',
          setorId: '',
          acao: 'REABRIR_SETOR_FLUXO',
          permitido: true,
        },
      } as unknown as Request;
      const resPermOk = createMockRes();
      const nextPermOk = vi.fn() as unknown as NextFunction;

      await permMiddleware(reqPermOk, resPermOk, nextPermOk);
      expect(nextPermOk).toHaveBeenCalledTimes(1);
      expect(reqPermOk.body.setorId).toBeNull();

      const reqPermExtra = {
        method: 'PUT',
        path: '/api/admin/permissoes',
        params: {},
        query: {},
        body: [
          {
            perfilId: '550e8400-e29b-41d4-a716-446655440000',
            setorId: null,
            acao: 'REABRIR_SETOR_FLUXO',
            permitido: true,
            extra: 1,
          },
        ],
      } as unknown as Request;
      const resPermExtra = createMockRes();
      const nextPermExtra = vi.fn() as unknown as NextFunction;

      await permMiddleware(reqPermExtra, resPermExtra, nextPermExtra);
      expect(nextPermExtra).not.toHaveBeenCalled();
      expect(resPermExtra.statusCode).toBe(400);
      expect(resPermExtra.payload.code).toBe('VALIDATION_ERROR');
    });

    it('valida schemas estritos das rotas restantes (auth, inspecoes, ocorrencias, etiquetas, rotas, lotes, corte e apoio)', async () => {
      // Auth
      expect(loginBodySchema.safeParse({ usuario: 'admin', senha: '123', extra: true }).success).toBe(false);
      expect(validarCrachaBodySchema.safeParse({ codigoCredencial: 'RF-123', extra: true }).success).toBe(false);

      // Inspeções
      expect(
        createInspecaoBodySchema.safeParse({
          ordemTesteId: '550e8400-e29b-41d4-a716-446655440000',
          setorId: '550e8400-e29b-41d4-a716-446655440001',
          tipoInspecao: 'SAIDA_SETOR',
          tipoLote: 'LOTE_PRINCIPAL',
          resultado: 'REPROVADO',
        }).success,
      ).toBe(false);
      expect(
        createRetrabalhoBodySchema.safeParse({
          inspecaoId: '550e8400-e29b-41d4-a716-446655440000',
          setorDestinoId: '550e8400-e29b-41d4-a716-446655440001',
          descricaoDefeito: 'Defeito grave',
          extra: 1,
        }).success,
      ).toBe(false);

      // Ocorrências
      expect(
        criarOcorrenciaBodySchema.safeParse({
          ordemTesteId: '550e8400-e29b-41d4-a716-446655440000',
          setorId: '550e8400-e29b-41d4-a716-446655440001',
          titulo: 'Parada',
          descricao: 'Prensa parada',
          tipoOcorrencia: 'GARGALO_MAQUINA',
          gravidade: 'ALTA',
          extra: 'x',
        }).success,
      ).toBe(false);
      expect(resolverOcorrenciaBodySchema.safeParse({ resolucaoDescricao: 'Ok', extra: 1 }).success).toBe(false);

      // Etiquetas
      expect(etiquetaAsyncQuerySchema.parse({ async: '' })).toEqual({ async: undefined });
      expect(etiquetaJobIdParamSchema.safeParse({ jobId: '../traversal' }).success).toBe(false);
      expect(
        gerarEtiquetasBodySchema.safeParse({
          ordemTesteIds: ['550e8400-e29b-41d4-a716-446655440000'],
          setorId: '550e8400-e29b-41d4-a716-446655440001',
          tipoLote: 'LOTE_PRINCIPAL',
          extra: true,
        }).success,
      ).toBe(false);

      // Rotas
      expect(getRotaQuerySchema.safeParse({ plantaId: '' }).success).toBe(false);
      expect(
        salvarRotaBodySchema.safeParse({
          plantaId: '550e8400-e29b-41d4-a716-446655440000',
          rota: [{ setorId: '550e8400-e29b-41d4-a716-446655440001', ordem: 1, extra: true }],
        }).success,
      ).toBe(false);

      // Lotes (normalização de strings vazias em query e strict body)
      expect(
        listarLotesQuerySchema.parse({
          page: '',
          limit: '  ',
          status: '',
          ativosOnly: '',
          q: '   ',
        }),
      ).toEqual({
        page: undefined,
        limit: undefined,
        status: undefined,
        ativosOnly: undefined,
        q: undefined,
      });
      expect(
        listarLotesRastreamentoTvQuerySchema.parse({
          page: '',
          limit: '',
          ordemTesteId: '  ',
        }),
      ).toEqual({
        page: 1,
        limit: 50,
        ordemTesteId: undefined,
      });
      expect(
        updateManutencaoBodySchema.safeParse({
          permitirAvancoParcial: true,
          extra: 'invalido',
        }).success,
      ).toBe(false);

      // Corte & Apoio
      expect(
        distribuirCorteBodySchema.safeParse({
          ordemTesteId: '550e8400-e29b-41d4-a716-446655440000',
          extra: 1,
        }).success,
      ).toBe(false);
      expect(
        biparCorteBodySchema.safeParse({
          codigoPeca: 'PEC-1',
          codigoMaquina: 'MAQ-1',
          extra: 1,
        }).success,
      ).toBe(false);
      expect(
        postEtapaApoioBodySchema.safeParse({
          ordemTesteId: '550e8400-e29b-41d4-a716-446655440000',
          etapaApoioTipo: 'SERIGRAFIA',
          status: 'EM_ANDAMENTO',
          extra: 1,
        }).success,
      ).toBe(false);
      expect(
        postLaboratorioApoioBodySchema.safeParse({
          ordemTesteId: '550e8400-e29b-41d4-a716-446655440000',
          extra: 1,
        }).success,
      ).toBe(false);
    });
  });
});

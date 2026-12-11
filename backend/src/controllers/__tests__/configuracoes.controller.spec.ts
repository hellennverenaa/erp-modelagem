import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { ConfiguracoesController } from '../configuracoes.controller';
import { configuracoesService, ConfigOpcaoError } from '../../services/configuracoes.service';
import { criarOpcaoBodySchema, atualizarOpcaoBodySchema, historicoQuerySchema } from '../../schemas/configuracoes.schema';

vi.mock('../../services/configuracoes.service', () => ({
  ConfigOpcaoError: class ConfigOpcaoError extends Error {
    constructor(
      message: string,
      public readonly statusCode = 409,
      public readonly code = 'CONFIG_OPCAO_ERROR',
    ) {
      super(message);
    }
  },
  ConfiguracaoNaoEncontradaError: class ConfiguracaoNaoEncontradaError extends Error {},
  ConfiguracaoNaoEditavelError: class ConfiguracaoNaoEditavelError extends Error {},
  ValorConfiguracaoInvalidoError: class ValorConfiguracaoInvalidoError extends Error {},
  configuracoesService: {
    listarHistoricoRecente: vi.fn(),
    criarOpcao: vi.fn(),
    atualizarOpcao: vi.fn(),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    locals: {},
  } as unknown as Response;
}

describe('ConfiguracoesController & Schemas Zod Strict', () => {
  const controller = new ConfiguracoesController();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejeita campos extras (.strict()) nos schemas de criarOpcao, atualizarOpcao e historicoQuery', () => {
    expect(() =>
      criarOpcaoBodySchema.parse({ categoria: 'marca', valor: 'NIKE', label: 'Nike', extra: true }),
    ).toThrow();

    expect(() =>
      atualizarOpcaoBodySchema.parse({ label: 'Novo', extra: 'x' }),
    ).toThrow();

    expect(() => atualizarOpcaoBodySchema.parse({})).toThrow();

    expect(() => historicoQuerySchema.parse({ limite: 0 })).toThrow();
    expect(() => historicoQuerySchema.parse({ limite: -5 })).toThrow();
    expect(() => historicoQuerySchema.parse({ limite: 25, extra: '1' })).toThrow();
  });

  it('retorna 400 VALIDATION_ERROR para UUID inválido e payload inválido em criarOpcao/atualizarOpcao/getHistoricoGeral', async () => {
    const resHist = criarResponseMock();
    await controller.getHistoricoGeral(
      { query: { limite: '-10' }, user: { plantaId: '11111111-1111-4111-8111-111111111111' } } as unknown as Request,
      resHist,
    );
    expect(resHist.status).toHaveBeenCalledWith(400);
    expect(resHist.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const resCriar = criarResponseMock();
    await controller.criarOpcao(
      { body: { categoria: 'marca', valor: 'NIKE' }, ip: '127.0.0.1', user: { plantaId: '11111111-1111-4111-8111-111111111111' } } as unknown as Request,
      resCriar,
    );
    expect(resCriar.status).toHaveBeenCalledWith(400);

    const resAtualizar = criarResponseMock();
    await controller.atualizarOpcao(
      {
        params: { id: 'nao-e-uuid' },
        body: { label: 'Atualizado' },
        ip: '127.0.0.1',
        user: { plantaId: '11111111-1111-4111-8111-111111111111' },
      } as unknown as Request,
      resAtualizar,
    );
    expect(resAtualizar.status).toHaveBeenCalledWith(400);
    expect(resAtualizar.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('retorna status HTTP semânticos (404, 409, 500) em criarOpcao e atualizarOpcao', async () => {
    const validId = '550e8400-e29b-41d4-a716-446655440000';
    const validPlanta = '11111111-1111-4111-8111-111111111111';

    vi.mocked(configuracoesService.criarOpcao).mockRejectedValueOnce(
      new ConfigOpcaoError('Categoria não encontrada', 404, 'CONFIG_CATEGORIA_NOT_FOUND'),
    );
    const res404 = criarResponseMock();
    await controller.criarOpcao(
      { body: { categoria: 'inexistente', valor: 'X', label: 'X' }, ip: '127.0.0.1', user: { plantaId: validPlanta } } as unknown as Request,
      res404,
    );
    expect(res404.status).toHaveBeenCalledWith(404);
    expect(res404.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'CONFIG_CATEGORIA_NOT_FOUND' }));

    vi.mocked(configuracoesService.criarOpcao).mockRejectedValueOnce({ code: '23505' });
    const res409 = criarResponseMock();
    await controller.criarOpcao(
      { body: { categoria: 'marca', valor: 'X', label: 'X' }, ip: '127.0.0.1', user: { plantaId: validPlanta } } as unknown as Request,
      res409,
    );
    expect(res409.status).toHaveBeenCalledWith(409);
    expect(res409.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'CONFIG_OPCAO_DUPLICATE' }));

    vi.mocked(configuracoesService.atualizarOpcao).mockRejectedValueOnce(new Error('DB down'));
    const res500 = criarResponseMock();
    await controller.atualizarOpcao(
      { params: { id: validId }, body: { ativo: false }, ip: '127.0.0.1', user: { plantaId: validPlanta } } as unknown as Request,
      res500,
    );
    expect(res500.status).toHaveBeenCalledWith(500);
    expect(res500.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'CONFIG_OPCAO_UPDATE_FAILED' }));
  });
});

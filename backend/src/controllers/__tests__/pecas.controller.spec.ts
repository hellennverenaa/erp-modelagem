import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { PecasController } from '../pecas.controller';
import { pecasService } from '../../services/pecas.service';

vi.mock('../../services/pecas.service', () => ({
  PecasServiceError: class PecasServiceError extends Error {
    constructor(
      public readonly statusCode: number,
      public readonly code: string,
      message: string,
    ) {
      super(message);
    }
  },
  pecasService: {
    listarPecasDoModelo: vi.fn(),
    salvarPecasDoModelo: vi.fn(),
    listarCatalogoPecas: vi.fn(),
    criarPecaCatalogo: vi.fn(),
    atualizarPecaCatalogo: vi.fn(),
    inativarPecaCatalogo: vi.fn(),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

const PLANTA_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

describe('PecasController - Catálogo de Peças', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('POST /api/catalogo-pecas retorna 409 PECA_CATALOGO_DUPLICATE_NUMERO quando PostgreSQL lança 23505', async () => {
    vi.mocked(pecasService.criarPecaCatalogo).mockRejectedValueOnce({
      code: '23505',
      detail: 'Key (planta_id, numero)=(..., 026) already exists.',
    });

    const controller = new PecasController();
    const req = {
      user: { userId: USER_ID, perfilNome: 'ADMIN', plantaId: PLANTA_ID },
      body: { numero: '026', nome: 'GÁSPEA' },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createCatalogoPeca(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Já existe uma peça cadastrada com este número.',
      code: 'PECA_CATALOGO_DUPLICATE_NUMERO',
    });
  });

  it('PUT /api/catalogo-pecas/:id retorna 409 PECA_CATALOGO_DUPLICATE_NUMERO quando PostgreSQL lança 23505 em driverError', async () => {
    vi.mocked(pecasService.atualizarPecaCatalogo).mockRejectedValueOnce({
      driverError: { code: '23505' },
    });

    const controller = new PecasController();
    const req = {
      user: { userId: USER_ID, perfilNome: 'ADMIN', plantaId: PLANTA_ID },
      params: { id: '33333333-3333-4333-8333-333333333333' },
      body: { numero: '026', nome: 'GÁSPEA' },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.updateCatalogoPeca(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Já existe uma peça cadastrada com este número.',
      code: 'PECA_CATALOGO_DUPLICATE_NUMERO',
    });
  });
});

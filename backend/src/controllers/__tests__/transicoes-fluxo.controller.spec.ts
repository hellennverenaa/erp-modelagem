import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { TransicaoFluxo } from '../../entities/TransicaoFluxo';
import { AuditLog } from '../../entities/AuditLog';
import { TransicoesFluxoController } from '../transicoes-fluxo.controller';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    locals: {},
  } as unknown as Response;
}

describe('TransicoesFluxoController — criarTransicao e excluirTransicao', () => {
  const controller = new TransicoesFluxoController();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cria regra da esteira (201), calcula próxima ordem e grava audit_logs', async () => {
    const mockTransicaoRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      createQueryBuilder: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getRawOne: vi.fn().mockResolvedValue({ maxOrdem: 20 }),
      })),
      create: vi.fn((data: any) => ({ ...data, id: '11111111-1111-4111-8111-111111111111' })),
      save: vi.fn(async (data: any) => data),
    };
    const mockAuditRepo = {
      create: vi.fn((data: any) => data),
      save: vi.fn(async (data: any) => data),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TransicaoFluxo) return mockTransicaoRepo;
        if (entity === AuditLog) return mockAuditRepo;
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const req = {
      body: {
        statusOrigem: 'em corte',
        statusDestino: 'inspecao qualidade',
        acaoNecessaria: 'concluir corte',
        permissaoNecessaria: 'bipar corte',
        exigeChecklist: true,
        bloqueiaSeDivergencia: false,
      },
      user: {
        userId: '22222222-2222-4222-8222-222222222222',
        plantaId: '33333333-3333-4333-8333-333333333333',
      },
      ip: '127.0.0.1',
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.criarTransicao(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mockTransicaoRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        statusOrigem: 'EM_CORTE',
        statusDestino: 'INSPECAO_QUALIDADE',
        acaoNecessaria: 'CONCLUIR_CORTE',
        permissaoNecessaria: 'BIPAR_CORTE',
        exigeChecklist: true,
        bloqueiaSeDivergencia: false,
        ordem: 21,
        ativo: true,
      }),
    );
    expect(mockAuditRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'TRANSICAO_FLUXO_CRIADA',
        entidadeTipo: 'transicoes_fluxo',
      }),
    );
  });

  it('retorna 409 quando regra duplicada já existe', async () => {
    const mockTransicaoRepo = {
      findOne: vi.fn().mockResolvedValue({ id: 'existing-id' }),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TransicaoFluxo) return mockTransicaoRepo;
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const req = {
      body: {
        statusOrigem: 'EM_CORTE',
        statusDestino: 'INSPECAO_QUALIDADE',
        acaoNecessaria: 'CONCLUIR_CORTE',
      },
      user: {
        userId: '22222222-2222-4222-8222-222222222222',
        plantaId: '33333333-3333-4333-8333-333333333333',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.criarTransicao(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'TRANSICAO_DUPLICADA' }),
    );
  });

  it('retorna 400 na criação quando payload falha na validação Zod', async () => {
    const req = {
      body: {
        statusOrigem: '',
        statusDestino: 'INSPECAO_QUALIDADE',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.criarTransicao(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });

  it('exclui regra da esteira (200) e grava audit_logs', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const mockTransicaoRepo = {
      findOne: vi.fn().mockResolvedValue({
        id,
        statusOrigem: 'EM_CORTE',
        statusDestino: 'INSPECAO_QUALIDADE',
        acaoNecessaria: 'CONCLUIR_CORTE',
        permissaoNecessaria: 'BIPAR_CORTE',
        exigeChecklist: true,
        bloqueiaSeDivergencia: false,
        ativo: true,
        ordem: 4,
      }),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    const mockAuditRepo = {
      create: vi.fn((data: any) => data),
      save: vi.fn(async (data: any) => data),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TransicaoFluxo) return mockTransicaoRepo;
        if (entity === AuditLog) return mockAuditRepo;
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const req = {
      params: { id },
      user: {
        userId: '22222222-2222-4222-8222-222222222222',
        plantaId: '33333333-3333-4333-8333-333333333333',
      },
      ip: '127.0.0.1',
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.excluirTransicao(req, res);

    expect(mockTransicaoRepo.delete).toHaveBeenCalledWith({ id });
    expect(mockAuditRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'TRANSICAO_FLUXO_EXCLUIDA',
        entidadeTipo: 'transicoes_fluxo',
        entidadeId: id,
      }),
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        mensagem: 'Regra da esteira excluída com sucesso.',
      }),
    );
  });

  it('retorna 404 ao excluir regra inexistente', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const mockTransicaoRepo = {
      findOne: vi.fn().mockResolvedValue(null),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TransicaoFluxo) return mockTransicaoRepo;
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const req = {
      params: { id },
      user: {
        userId: '22222222-2222-4222-8222-222222222222',
        plantaId: '33333333-3333-4333-8333-333333333333',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.excluirTransicao(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'TRANSICAO_NOT_FOUND' }),
    );
  });

  it('retorna 400 ao excluir com UUID inválido', async () => {
    const req = { params: { id: 'invalido' } } as unknown as Request;
    const res = criarResponseMock();

    await controller.excluirTransicao(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });

  it('atualiza regra da esteira em transação e registra TRANSICAO_FLUXO_ATUALIZADA no audit_log', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const transicaoExistente = {
      id,
      plantaId: '33333333-3333-4333-8333-333333333333',
      ativo: true,
      exigeChecklist: false,
      bloqueiaSeDivergencia: false,
      descricao: 'Antiga',
      ordem: 2,
    };
    const mockTransicaoRepo = {
      findOne: vi.fn().mockResolvedValue(transicaoExistente),
      save: vi.fn(async (data: any) => ({ ...data })),
    };
    const mockAuditRepo = {
      create: vi.fn((data: any) => data),
      save: vi.fn(async (data: any) => data),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TransicaoFluxo) return mockTransicaoRepo;
        if (entity === AuditLog) return mockAuditRepo;
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const req = {
      params: { id },
      body: {
        exigeChecklist: true,
        descricao: 'Nova descrição',
      },
      user: {
        userId: '22222222-2222-4222-8222-222222222222',
        plantaId: '33333333-3333-4333-8333-333333333333',
      },
      ip: '127.0.0.1',
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.atualizarTransicao(req, res);

    expect(AppDataSource.transaction).toHaveBeenCalledTimes(1);
    expect(mockAuditRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'TRANSICAO_FLUXO_ATUALIZADA',
        entidadeTipo: 'transicoes_fluxo',
        entidadeId: id,
        dadosAnteriores: expect.objectContaining({
          exigeChecklist: false,
          descricao: 'Antiga',
        }),
        dadosNovos: expect.objectContaining({
          exigeChecklist: true,
          descricao: 'Nova descrição',
        }),
      }),
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ mensagem: 'Transição atualizada com sucesso.' }),
    );
  });
});

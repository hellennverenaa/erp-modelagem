import { describe, it, expect, vi, beforeEach } from 'vitest';
import { patchSetorBodySchema } from '../../schemas/admin.schema';
import { createLoteBodySchema, criarOrdemPcpBodySchema } from '../../schemas/lotes.schema';
import { finalizarNovoTesteSchema } from '../../schemas/novo-teste.schema';
import { AppDataSource } from '../../config/database';
import { AdminEstruturaService } from '../admin-estrutura.service';
import { Setor } from '../../entities/Setor';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Planta } from '../../entities/Planta';
import { AuditLog } from '../../entities/AuditLog';
import { PlantaScopeError } from '../../middlewares/planta-scope';
import { cacheService } from '../cache.service';

describe('SLA por Setor & Default prioridadePcp', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('valida slaPadraoMin em patchSetorBodySchema (aceita 1..10080 e rejeita inválidos)', () => {
    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: 480 }).success).toBe(true);
    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: 1 }).success).toBe(true);
    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: 10080 }).success).toBe(true);

    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: 0 }).success).toBe(false);
    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: -5 }).success).toBe(false);
    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: 10081 }).success).toBe(false);
    expect(patchSetorBodySchema.safeParse({ slaPadraoMin: 120.5 }).success).toBe(false);
  });

  it('aplica default NORMAL em prioridadePcp quando omitido na abertura de ordens', () => {
    const uuid1 = '01950f40-0000-7000-8000-000000000001';
    const uuid2 = '01950f40-0000-7000-8000-000000000002';
    const uuid3 = '01950f40-0000-7000-8000-000000000003';
    const uuid4 = '01950f40-0000-7000-8000-000000000004';

    const loteParsed = createLoteBodySchema.parse({ modeloId: uuid1, plantaId: uuid2 });
    expect(loteParsed.prioridadePcp).toBe('NORMAL');

    const pcpParsed = criarOrdemPcpBodySchema.parse({ modeloId: uuid1, plantaId: uuid2 });
    expect(pcpParsed.prioridadePcp).toBe('NORMAL');

    const wizardParsed = finalizarNovoTesteSchema.parse({
      modelo: { marcaId: uuid1, codigoProduto: '123456', nome: 'Modelo Teste' },
      pecas: [
        { catalogoPecaId: uuid1, setorCorteOpcaoId: uuid2 },
        { catalogoPecaId: uuid3, setorCorteOpcaoId: uuid4 },
      ],
      rota: [{ setorId: uuid1, ordem: 1 }],
      ordem: { plantaId: uuid2 },
    });
    expect(wizardParsed.ordem.prioridadePcp).toBe('NORMAL');
  });

  it('expõe slaPadraoMin em listarSetores e atualiza slaPadraoMin em atualizarSetor', async () => {
    const mockSetor = {
      id: '01950f40-0000-7000-8000-000000000010',
      plantaId: '01950f40-0000-7000-8000-000000000001',
      nome: 'Costura',
      tipoOpcaoId: '01950f40-0000-7000-8000-000000000020',
      ordemFluxo: 9,
      isCondicional: false,
      slaPadraoMin: 480,
      ativo: true,
    } as Setor;

    const setorRepoMock = {
      find: vi.fn().mockResolvedValue([mockSetor]),
      findOne: vi.fn().mockResolvedValue(mockSetor),
      save: vi.fn().mockImplementation(async (s: Setor) => s),
    };
    const opcaoRepoMock = {
      find: vi.fn().mockResolvedValue([
        { id: mockSetor.tipoOpcaoId, valor: 'COSTURA', label: 'Costura' } as ConfigOpcao,
      ]),
    };
    const auditRepoMock = {
      create: vi.fn((data: any) => data),
      save: vi.fn().mockImplementation(async (data: any) => data),
    };

    vi.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: unknown) => {
      if (entity === Setor) return setorRepoMock as never;
      if (entity === ConfigOpcao) return opcaoRepoMock as never;
      throw new Error('Unexpected repository');
    });
    vi.spyOn(AppDataSource, 'transaction').mockImplementation(async (callback: any) =>
      callback({
        getRepository: (entity: unknown) => {
          if (entity === Setor) return setorRepoMock;
          if (entity === AuditLog) return auditRepoMock;
          throw new Error('Unexpected tx repository');
        },
      }),
    );
    vi.spyOn(cacheService, 'delByPattern').mockResolvedValue(undefined);

    const service = new AdminEstruturaService();
    const listagem = await service.listarSetores(false);
    expect(listagem).toHaveLength(1);
    expect(listagem[0].slaPadraoMin).toBe(480);

    const atualizado = await service.atualizarSetor(
      mockSetor.id,
      { slaPadraoMin: 360 },
      undefined,
      { usuarioId: 'user-admin', plantaId: mockSetor.plantaId },
    );
    expect(atualizado.slaPadraoMin).toBe(360);
    expect(cacheService.delByPattern).toHaveBeenCalledWith(`rota:*:${mockSetor.plantaId}*`);
    expect(setorRepoMock.save).toHaveBeenCalledWith(expect.objectContaining({ slaPadraoMin: 360 }));
    expect(auditRepoMock.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'SETOR_ATUALIZADO',
        entidadeTipo: 'setores',
        entidadeId: mockSetor.id,
        plantaId: mockSetor.plantaId,
        usuarioId: 'user-admin',
      }),
    );
  });

  it('registra AuditLog ao atualizar planta em atualizarPlanta', async () => {
    const mockPlanta = {
      id: '01950f40-0000-7000-8000-000000000099',
      nome: 'Unidade Sul',
      ativo: true,
      endereco: 'Rua A',
      cidade: 'SJE',
      estado: 'SC',
    } as Planta;

    const plantaRepoMock = {
      findOne: vi.fn().mockResolvedValue(mockPlanta),
      save: vi.fn().mockImplementation(async (p: Planta) => p),
    };
    const auditRepoMock = {
      create: vi.fn((data: any) => data),
      save: vi.fn().mockImplementation(async (data: any) => data),
    };

    vi.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: unknown) => {
      if (entity === Planta) return plantaRepoMock as never;
      throw new Error('Unexpected repository');
    });
    vi.spyOn(AppDataSource, 'transaction').mockImplementation(async (callback: any) =>
      callback({
        getRepository: (entity: unknown) => {
          if (entity === Planta) return plantaRepoMock;
          if (entity === AuditLog) return auditRepoMock;
          throw new Error('Unexpected tx repository');
        },
      }),
    );

    const service = new AdminEstruturaService();
    const atualizada = await service.atualizarPlanta(
      mockPlanta.id,
      { ativo: false },
      undefined,
      { usuarioId: 'user-admin', plantaId: mockPlanta.id },
    );

    expect(atualizada.ativo).toBe(false);
    expect(auditRepoMock.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'PLANTA_ATUALIZADA',
        entidadeTipo: 'plantas',
        entidadeId: mockPlanta.id,
        plantaId: mockPlanta.id,
        usuarioId: 'user-admin',
      }),
    );

    const reativada = await service.atualizarPlanta(
      mockPlanta.id,
      { ativo: true },
      { plantaId: mockPlanta.id, isAdminAutomacao: false },
      { usuarioId: 'user-admin', plantaId: mockPlanta.id },
    );
    expect(reativada.ativo).toBe(true);
  });

  it('bloqueia atualização de planta de outra unidade para usuário comum e permite para ADMIN_AUTOMACAO', async () => {
    const mockPlanta = {
      id: '01950f40-0000-7000-8000-000000000088',
      nome: 'Unidade Norte',
      ativo: true,
      endereco: 'Rua B',
      cidade: 'Igrejinha',
      estado: 'RS',
    } as Planta;

    const plantaRepoMock = {
      findOne: vi.fn().mockResolvedValue(mockPlanta),
      save: vi.fn().mockImplementation(async (p: Planta) => p),
    };
    const auditRepoMock = {
      create: vi.fn((data: any) => data),
      save: vi.fn().mockImplementation(async (data: any) => data),
    };

    vi.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: unknown) => {
      if (entity === Planta) return plantaRepoMock as never;
      throw new Error('Unexpected repository');
    });
    vi.spyOn(AppDataSource, 'transaction').mockImplementation(async (callback: any) =>
      callback({
        getRepository: (entity: unknown) => {
          if (entity === Planta) return plantaRepoMock;
          if (entity === AuditLog) return auditRepoMock;
          throw new Error('Unexpected tx repository');
        },
      }),
    );

    const service = new AdminEstruturaService();
    await expect(
      service.atualizarPlanta(
        mockPlanta.id,
        { ativo: false },
        { plantaId: '01950f40-0000-7000-8000-000000000001', isAdminAutomacao: false },
      ),
    ).rejects.toThrow(PlantaScopeError);

    const atualizadaGlobal = await service.atualizarPlanta(
      mockPlanta.id,
      { ativo: false },
      { plantaId: '01950f40-0000-7000-8000-000000000001', isAdminAutomacao: true },
      { usuarioId: 'usr-automacao', plantaId: null },
    );
    expect(atualizadaGlobal.ativo).toBe(false);
    expect(auditRepoMock.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'PLANTA_ATUALIZADA',
        entidadeTipo: 'plantas',
        entidadeId: mockPlanta.id,
        plantaId: mockPlanta.id,
        usuarioId: 'usr-automacao',
      }),
    );
  });

  it('filtra listarConfigOpcoes por cat.slug e cat.ativo = true para subsetor_corte', async () => {
    const opcoesEsperadas = [
      { id: 'opt-lectra', valor: 'LECTRA', label: 'Corte Lectra', ordem: 1, ativo: true },
      { id: 'opt-ponte', valor: 'PONTE', label: 'Corte Ponte', ordem: 2, ativo: true },
    ] as ConfigOpcao[];

    const qbMock = {
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue(opcoesEsperadas),
    };

    vi.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: unknown) => {
      if (entity === ConfigOpcao) return { createQueryBuilder: () => qbMock } as never;
      throw new Error('Unexpected repository');
    });

    const service = new AdminEstruturaService();
    const resultado = await service.listarConfigOpcoes('subsetor_corte');

    expect(qbMock.innerJoin).toHaveBeenCalledWith('co.categoria', 'cat');
    expect(qbMock.where).toHaveBeenCalledWith('cat.slug = :categoria', { categoria: 'subsetor_corte' });
    expect(qbMock.andWhere).toHaveBeenCalledWith('cat.ativo = true');
    expect(qbMock.andWhere).toHaveBeenCalledWith('co.ativo = true');
    expect(resultado).toEqual(opcoesEsperadas);
  });
});

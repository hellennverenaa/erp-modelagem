import { describe, it, expect, vi, beforeEach } from 'vitest';
import { finalizarNovoTeste, NovoTesteServiceError } from '../novo-teste.service';
import { AppDataSource } from '../../config/database';
import { Marca } from '../../entities/Marca';
import { Modelo, ModeloStatus } from '../../entities/Modelo';
import { Planta } from '../../entities/Planta';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Setor } from '../../entities/Setor';
import { Peca } from '../../entities/Peca';
import { RotaModelo, TipoExecucao } from '../../entities/RotaModelo';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { validateRouteIntegrity } from '../route-integrity.service';
import { garantirTicketsSetorDaOrdem } from '../ticket-setor.service';
import { registrarAuditoria } from '../auditoria.service';
import { FinalizarNovoTesteInput } from '../../schemas/novo-teste.schema';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    transaction: vi.fn(),
  },
}));

vi.mock('../route-integrity.service', () => ({
  validateRouteIntegrity: vi.fn(),
}));

vi.mock('../ticket-setor.service', () => ({
  garantirTicketsSetorDaOrdem: vi.fn(),
}));

vi.mock('../auditoria.service', () => ({
  registrarAuditoria: vi.fn(),
}));

vi.mock('../cache.service', () => ({
  cacheService: {
    del: vi.fn().mockResolvedValue(undefined),
    delByPattern: vi.fn().mockResolvedValue(undefined),
  },
}));

describe('NovoTesteService - finalizarNovoTeste', () => {
  let mockManager: any;
  let mockMarcaRepo: any;
  let mockModeloRepo: any;
  let mockPlantaRepo: any;
  let mockCatalogoPecaRepo: any;
  let mockConfigOpcaoRepo: any;
  let mockConfigOpcaoQb: any;
  let mockSetorRepo: any;
  let mockPecaRepo: any;
  let mockRotaModeloRepo: any;
  let mockOrdemTesteRepo: any;

  const baseInput: FinalizarNovoTesteInput = {
    modelo: {
      marcaId: '11111111-1111-4111-8111-111111111111',
      codigoProduto: 'PROD-2026-001',
      nome: 'Tênis Runner Pro',
    },
    pecas: [
      {
        catalogoPecaId: '22222222-2222-4222-8222-222222222221',
        setorCorteOpcaoId: '33333333-3333-4333-8333-333333333331',
      },
      {
        catalogoPecaId: '22222222-2222-4222-8222-222222222222',
        setorCorteOpcaoId: '33333333-3333-4333-8333-333333333332',
      },
    ],
    rota: [
      {
        setorId: '44444444-4444-4444-8444-444444444441',
        ordem: 1,
        obrigatorio: true,
        tipoExecucao: TipoExecucao.SEQUENCIAL,
        bipagemApenasSaida: false,
      },
      {
        setorId: '44444444-4444-4444-8444-444444444442',
        ordem: 2,
        obrigatorio: true,
        tipoExecucao: TipoExecucao.PARALELO,
        bipagemApenasSaida: true,
      },
    ],
    ordem: {
      plantaId: '55555555-5555-4555-8555-555555555555',
      prioridadePcp: 'ALTA',
      possuiCaixaTeste: true,
      permitirAvancoParcial: false,
      observacoes: 'Ordem piloto da coleção 2026',
      slasPorSetor: {
        '44444444-4444-4444-8444-444444444441': 90,
      },
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockMarcaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: baseInput.modelo.marcaId, ativo: true }),
    };

    mockModeloRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((data: any) => ({ id: 'modelo-uuid-created', ...data })),
      save: vi.fn((data: any) => Promise.resolve({ id: 'modelo-uuid-created', ...data })),
    };

    mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: baseInput.ordem.plantaId, ativo: true }),
    };

    mockCatalogoPecaRepo = {
      find: vi.fn().mockResolvedValue([
        {
          id: '22222222-2222-4222-8222-222222222221',
          numero: 1,
          nome: 'Gáspea',
          descricao: 'Parte frontal',
          ativo: true,
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          numero: 2,
          nome: 'Taloeira',
          descricao: 'Parte traseira',
          ativo: true,
        },
      ]),
    };

    mockConfigOpcaoQb = {
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        { id: '33333333-3333-4333-8333-333333333331', ativo: true },
        { id: '33333333-3333-4333-8333-333333333332', ativo: true },
      ]),
    };

    mockConfigOpcaoRepo = {
      createQueryBuilder: vi.fn(() => mockConfigOpcaoQb),
    };

    mockSetorRepo = {
      find: vi.fn().mockResolvedValue([
        { id: '44444444-4444-4444-8444-444444444441', nome: 'Corte Lectra', slaPadraoMin: 240, ativo: true },
        { id: '44444444-4444-4444-8444-444444444442', nome: 'Costura', slaPadraoMin: 480, ativo: true },
      ]),
    };

    mockPecaRepo = {
      create: vi.fn((data: any) => ({ id: `peca-${data.catalogoPecaId}`, ...data })),
      save: vi.fn((items: any[]) => Promise.resolve(items)),
    };

    mockRotaModeloRepo = {
      create: vi.fn((data: any) => ({ id: `rota-${data.setorId}`, versao: 1, ...data })),
      save: vi.fn((items: any[]) => Promise.resolve(items)),
    };

    mockOrdemTesteRepo = {
      create: vi.fn((data: any) => ({ id: 'ordem-uuid-created', ...data })),
      save: vi.fn((data: any) => Promise.resolve({ id: 'ordem-uuid-created', ...data })),
    };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Marca) return mockMarcaRepo;
        if (entity === Modelo) return mockModeloRepo;
        if (entity === Planta) return mockPlantaRepo;
        if (entity === CatalogoPeca) return mockCatalogoPecaRepo;
        if (entity === ConfigOpcao) return mockConfigOpcaoRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === Peca) return mockPecaRepo;
        if (entity === RotaModelo) return mockRotaModeloRepo;
        if (entity === OrdemTeste) return mockOrdemTesteRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(mockManager));
    (validateRouteIntegrity as any).mockResolvedValue(undefined);
    (garantirTicketsSetorDaOrdem as any).mockResolvedValue(undefined);
    (registrarAuditoria as any).mockResolvedValue(undefined);
  });

  describe('Validações de Duplicidade, Planta, Marca e Catálogos', () => {
    it('deve lançar 404 MARCA_NOT_FOUND quando a marca não existir ou estiver inativa', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce(null);

      await expect(finalizarNovoTeste(baseInput, 'user-1', '127.0.0.1')).rejects.toThrow(
        new NovoTesteServiceError('Marca não encontrada ou inativa.', 404, 'MARCA_NOT_FOUND'),
      );
      expect(mockModeloRepo.save).not.toHaveBeenCalled();
    });

    it('deve tratar duplicidade lançando 409 MODELO_DUPLICATE_CODE quando já existir modelo com o mesmo codigoProduto', async () => {
      mockModeloRepo.findOne.mockResolvedValueOnce({ id: 'modelo-ja-existente' });

      await expect(finalizarNovoTeste(baseInput, 'user-1', '127.0.0.1')).rejects.toMatchObject({
        name: 'NovoTesteServiceError',
        status: 409,
        code: 'MODELO_DUPLICATE_CODE',
        message: 'Já existe um modelo com este código de produto.',
      });
      expect(mockPlantaRepo.findOne).not.toHaveBeenCalled();
      expect(mockOrdemTesteRepo.save).not.toHaveBeenCalled();
    });

    it('deve validar a planta lançando 404 PLANTA_NOT_FOUND quando a planta não existir ou estiver inativa', async () => {
      mockPlantaRepo.findOne.mockResolvedValueOnce(null);

      await expect(finalizarNovoTeste(baseInput, 'user-1', '127.0.0.1')).rejects.toMatchObject({
        name: 'NovoTesteServiceError',
        status: 404,
        code: 'PLANTA_NOT_FOUND',
        message: 'Planta não encontrada ou inativa.',
      });
      expect(mockPlantaRepo.findOne).toHaveBeenCalledWith({
        where: { id: baseInput.ordem.plantaId, ativo: true },
        select: { id: true },
      });
      expect(mockOrdemTesteRepo.save).not.toHaveBeenCalled();
    });

    it('deve lançar 400 CATALOG_PIECES_INVALID quando alguma peça do catálogo não existir ou estiver inativa', async () => {
      mockCatalogoPecaRepo.find.mockResolvedValueOnce([
        { id: '22222222-2222-4222-8222-222222222221', nome: 'Gáspea', ativo: true },
      ]);

      await expect(finalizarNovoTeste(baseInput, 'user-1')).rejects.toMatchObject({
        status: 400,
        code: 'CATALOG_PIECES_INVALID',
      });
    });

    it('deve lançar 400 CUT_OPTIONS_INVALID quando alguma opção de corte for inválida ou inativa', async () => {
      mockConfigOpcaoQb.getMany.mockResolvedValueOnce([
        { id: '33333333-3333-4333-8333-333333333331', ativo: true },
      ]);

      await expect(finalizarNovoTeste(baseInput, 'user-1')).rejects.toMatchObject({
        status: 400,
        code: 'CUT_OPTIONS_INVALID',
      });
    });

    it('deve lançar 400 ROUTE_SECTORS_INVALID quando algum setor da rota não existir ou estiver inativo', async () => {
      mockSetorRepo.find.mockResolvedValueOnce([
        { id: '44444444-4444-4444-8444-444444444441', nome: 'Corte Lectra', ativo: true },
      ]);

      await expect(finalizarNovoTeste(baseInput, 'user-1')).rejects.toMatchObject({
        status: 400,
        code: 'ROUTE_SECTORS_INVALID',
      });
    });

    it('deve lançar 400 CATALOG_PIECE_NAME_TOO_LONG quando o nome da peça no catálogo exceder 150 caracteres', async () => {
      mockCatalogoPecaRepo.find.mockResolvedValueOnce([
        {
          id: '22222222-2222-4222-8222-222222222221',
          numero: 10,
          nome: 'P'.repeat(151),
          descricao: 'Peça longa',
          ativo: true,
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          numero: 20,
          nome: 'Taloeira',
          descricao: 'Normal',
          ativo: true,
        },
      ]);

      await expect(finalizarNovoTeste(baseInput, 'user-1')).rejects.toMatchObject({
        status: 400,
        code: 'CATALOG_PIECE_NAME_TOO_LONG',
      });
    });
  });

  describe('Criação de Ordem de Teste e Snapshot de Rota', () => {
    it('deve criar modelo, peças, rota, construir rotaSnapshot fiel e gerar ordem de teste com tickets e auditoria', async () => {
      const result = await finalizarNovoTeste(baseInput, 'usuario-criador-1', '10.0.0.15');

      expect(validateRouteIntegrity).toHaveBeenCalledWith(
        mockManager,
        baseInput.rota,
        baseInput.pecas,
        baseInput.ordem.plantaId,
      );

      expect(mockModeloRepo.create).toHaveBeenCalledWith({
        plantaId: baseInput.ordem.plantaId,
        marcaId: baseInput.modelo.marcaId,
        codigoProduto: 'PROD-2026-001',
        nome: 'Tênis Runner Pro',
        temporada: null,
        dataCorte: null,
        mfmReferenciaUrl: null,
        fichaTecnicaUrl: null,
        status: ModeloStatus.EM_TESTE,
        ativo: true,
      });

      expect(mockRotaModeloRepo.create).toHaveBeenCalledTimes(2);
      expect(mockRotaModeloRepo.create).toHaveBeenNthCalledWith(1, {
        modeloId: 'modelo-uuid-created',
        plantaId: baseInput.ordem.plantaId,
        setorId: '44444444-4444-4444-8444-444444444441',
        ordem: 1,
        slaAlvoMin: 90,
        obrigatorio: true,
        tipoExecucao: TipoExecucao.SEQUENCIAL,
        bipagemApenasSaida: false,
      });
      expect(mockRotaModeloRepo.create).toHaveBeenNthCalledWith(2, {
        modeloId: 'modelo-uuid-created',
        plantaId: baseInput.ordem.plantaId,
        setorId: '44444444-4444-4444-8444-444444444442',
        ordem: 2,
        slaAlvoMin: 480, // slaPadraoMin real do setor Costura quando não informado em slasPorSetor
        obrigatorio: true,
        tipoExecucao: TipoExecucao.PARALELO,
        bipagemApenasSaida: true,
      });

      const expectedSnapshot = {
        versao: 1,
        plantaId: baseInput.ordem.plantaId,
        etapas: [
          {
            setorId: '44444444-4444-4444-8444-444444444441',
            nome: 'Corte Lectra',
            ordem: 1,
            obrigatorio: true,
            tipoExecucao: TipoExecucao.SEQUENCIAL,
            bipagemApenasSaida: false,
          },
          {
            setorId: '44444444-4444-4444-8444-444444444442',
            nome: 'Costura',
            ordem: 2,
            obrigatorio: true,
            tipoExecucao: TipoExecucao.PARALELO,
            bipagemApenasSaida: true,
          },
        ],
        slasPorSetor: {
          '44444444-4444-4444-8444-444444444441': 90,
          '44444444-4444-4444-8444-444444444442': 480,
        },
      };

      expect(mockOrdemTesteRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          modeloId: 'modelo-uuid-created',
          plantaId: baseInput.ordem.plantaId,
          criadoPorId: 'usuario-criador-1',
          codigoBarras: expect.stringMatching(/^OT-\d+$/),
          prioridadePcp: 'ALTA',
          status: OrdemTesteStatus.AGUARDANDO_MATERIAL,
          liberadoProducao: false,
          possuiCaixaTeste: true,
          permitirAvancoParcial: false,
          observacoes: 'Ordem piloto da coleção 2026',
          rotaVersao: 1,
          slasPorSetor: expectedSnapshot.slasPorSetor,
          rotaSnapshot: expectedSnapshot,
        }),
      );

      expect(registrarAuditoria).toHaveBeenCalledTimes(2);
      expect(registrarAuditoria).toHaveBeenNthCalledWith(
        1,
        mockManager,
        expect.objectContaining({
          usuarioId: 'usuario-criador-1',
          plantaId: baseInput.ordem.plantaId,
          ipAddress: '10.0.0.15',
          acao: 'MODELO_CRIADO',
          entidadeTipo: 'modelos',
          entidadeId: 'modelo-uuid-created',
        }),
      );
      expect(registrarAuditoria).toHaveBeenNthCalledWith(
        2,
        mockManager,
        expect.objectContaining({
          usuarioId: 'usuario-criador-1',
          plantaId: baseInput.ordem.plantaId,
          ipAddress: '10.0.0.15',
          acao: 'ROTA_CRIADA',
          entidadeTipo: 'modelos',
          entidadeId: 'modelo-uuid-created',
          dadosNovos: {
            versao: 1,
            etapas: expectedSnapshot.etapas,
            slasPorSetor: expectedSnapshot.slasPorSetor,
          },
        }),
      );

      expect(garantirTicketsSetorDaOrdem).toHaveBeenCalledWith(
        mockManager,
        expect.objectContaining({
          id: 'ordem-uuid-created',
          rotaSnapshot: expectedSnapshot,
        }),
      );

      expect(result).toEqual({
        modelo: expect.objectContaining({ id: 'modelo-uuid-created' }),
        ordem: expect.objectContaining({
          id: 'ordem-uuid-created',
          rotaVersao: 1,
          rotaSnapshot: expectedSnapshot,
        }),
        totalPecas: 2,
        totalEtapasRota: 2,
      });
    });
  });
});

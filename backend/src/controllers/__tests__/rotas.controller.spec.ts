import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { RotasController } from '../rotas.controller';
import { AppDataSource } from '../../config/database';
import { RotaModelo, TipoExecucao } from '../../entities/RotaModelo';
import { Modelo } from '../../entities/Modelo';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { Setor } from '../../entities/Setor';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Planta } from '../../entities/Planta';
import { AuditLog } from '../../entities/AuditLog';
import { cacheService } from '../../services/cache.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock('../../services/cache.service', () => ({
  cacheService: {
    remember: vi.fn((_key: string, _ttl: number, fn: () => Promise<unknown>) => fn()),
    del: vi.fn().mockResolvedValue(undefined),
    delByPattern: vi.fn().mockResolvedValue(undefined),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

const PLANTA_ID = '11111111-1111-4111-8111-111111111111';
const MODELO_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

const SETOR_ALMOX = '44444444-4444-4444-8444-444444444401';
const SETOR_NAVALHA = '44444444-4444-4444-8444-444444444402';
const SETOR_TELAS = '44444444-4444-4444-8444-444444444403';
const SETOR_LECTRA = '44444444-4444-4444-8444-444444444404';
const SETOR_PONTE = '44444444-4444-4444-8444-444444444405';
const SETOR_SERIGRAFIA = '44444444-4444-4444-8444-444444444406';
const SETOR_COSTURA = '44444444-4444-4444-8444-444444444407';
const SETOR_MONTAGEM = '44444444-4444-4444-8444-444444444408';
const SETOR_LAB = '44444444-4444-4444-8444-444444444409';

const OP_ALMOX = '55555555-5555-4555-8555-555555555501';
const OP_NAVALHA = '55555555-5555-4555-8555-555555555502';
const OP_TELAS = '55555555-5555-4555-8555-555555555503';
const OP_LECTRA = '55555555-5555-4555-8555-555555555504';
const OP_PONTE = '55555555-5555-4555-8555-555555555505';
const OP_SERIGRAFIA = '55555555-5555-4555-8555-555555555506';
const OP_COSTURA = '55555555-5555-4555-8555-555555555507';
const OP_MONTAGEM = '55555555-5555-4555-8555-555555555508';
const OP_LAB = '55555555-5555-4555-8555-555555555509';

const CORTE_OPT_LECTRA = '66666666-6666-4666-8666-666666666601';
const CORTE_OPT_PONTE = '66666666-6666-4666-8666-666666666602';

describe('RotasController - Sincronização do Construtor de Rota', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/rotas/:modeloId retorna rota, peças com subsetor de corte, slaCorteAutomaticoMin e setores com slaPadraoMin', async () => {
    const rotaRepo = {
      findOne: vi.fn().mockResolvedValue({ versao: 1 }),
      find: vi.fn().mockResolvedValue([
        {
          id: 'rm-1',
          modeloId: MODELO_ID,
          plantaId: PLANTA_ID,
          setorId: SETOR_COSTURA,
          ordem: 3,
          slaAlvoMin: 360,
          obrigatorio: true,
          tipoExecucao: TipoExecucao.SEQUENCIAL,
          bipagemApenasSaida: false,
          versao: 1,
          setor: { id: SETOR_COSTURA, nome: 'Costura', ativo: true },
        },
      ]),
    };
    const modeloRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: MODELO_ID,
        nome: 'Tênis Runner',
        codigoProduto: 'RUN-01',
        slaCorteAutomaticoMin: 90,
      }),
    };
    const ordemRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'ordem-1',
        status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
        slasPorSetor: { CORTE_AUTOMATICO: 95 },
      }),
    };
    const pecaRepo = {
      find: vi.fn().mockResolvedValue([
        {
          id: 'peca-1',
          nome: 'Gáspea',
          codigoBarras: 'PC-1',
          descricao: null,
          catalogoPecaId: null,
          setorCorteOpcaoId: CORTE_OPT_LECTRA,
          setorCorteOpcao: { id: CORTE_OPT_LECTRA, valor: 'LECTRA', label: 'Corte Lectra' },
        },
      ]),
    };
    const setorRepo = {
      find: vi.fn().mockResolvedValue([
        {
          id: SETOR_COSTURA,
          nome: 'Costura',
          plantaId: PLANTA_ID,
          tipoOpcaoId: OP_COSTURA,
          ordemFluxo: 9,
          isCondicional: false,
          slaPadraoMin: 480,
          ativo: true,
        },
      ]),
    };
    const configOpcaoRepo = {
      find: vi.fn().mockResolvedValue([
        { id: OP_COSTURA, valor: 'COSTURA', label: 'Costura' },
      ]),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === RotaModelo) return rotaRepo as never;
      if (entity === Modelo) return modeloRepo as never;
      if (entity === OrdemTeste) return ordemRepo as never;
      if (entity === Peca) return pecaRepo as never;
      if (entity === Setor) return setorRepo as never;
      if (entity === ConfigOpcao) return configOpcaoRepo as never;
      throw new Error(`Unexpected repo: ${(entity as { name?: string })?.name}`);
    });

    const controller = new RotasController();
    const req = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      query: { plantaId: PLANTA_ID },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getRota(req, res);

    expect(rotaRepo.findOne).toHaveBeenCalledWith({
      where: { modeloId: MODELO_ID, plantaId: PLANTA_ID },
      select: { versao: true },
      order: { versao: 'DESC' },
    });
    expect(rotaRepo.find).toHaveBeenCalledWith({
      where: { modeloId: MODELO_ID, plantaId: PLANTA_ID, versao: 1 },
      relations: { setor: true },
      order: { ordem: 'ASC' },
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        modeloId: MODELO_ID,
        plantaId: PLANTA_ID,
        versao: 1,
        slaCorteAutomaticoMin: 95,
        pecas: [
          expect.objectContaining({
            id: 'peca-1',
            nome: 'Gáspea',
            setorCorteOpcaoId: CORTE_OPT_LECTRA,
            setorCorteOpcao: { id: CORTE_OPT_LECTRA, valor: 'LECTRA', label: 'Corte Lectra' },
          }),
        ],
        setores: [
          expect.objectContaining({
            id: SETOR_COSTURA,
            nome: 'Costura',
            tipoOpcaoValor: 'COSTURA',
            slaPadraoMin: 480,
          }),
        ],
      }),
    );
  });

  it('PUT /api/rotas/:modeloId persiste rota normalizada, atualiza modelo.slaCorteAutomaticoMin, sincroniza OrdemTeste AGUARDANDO_MODELAGEM e grava AuditLog', async () => {
    const setoresPlanta = [
      { id: SETOR_ALMOX, nome: 'Almoxarifado', plantaId: PLANTA_ID, tipoOpcaoId: OP_ALMOX, ordemFluxo: 1, isCondicional: false, slaPadraoMin: 120, ativo: true },
      { id: SETOR_NAVALHA, nome: 'Navalha', plantaId: PLANTA_ID, tipoOpcaoId: OP_NAVALHA, ordemFluxo: 1, isCondicional: false, slaPadraoMin: 120, ativo: true },
      { id: SETOR_TELAS, nome: 'Telas', plantaId: PLANTA_ID, tipoOpcaoId: OP_TELAS, ordemFluxo: 1, isCondicional: true, slaPadraoMin: 120, ativo: true },
      { id: SETOR_LECTRA, nome: 'Corte Lectra', plantaId: PLANTA_ID, tipoOpcaoId: OP_LECTRA, ordemFluxo: 5, isCondicional: false, slaPadraoMin: 180, ativo: true },
      { id: SETOR_PONTE, nome: 'Corte Ponte', plantaId: PLANTA_ID, tipoOpcaoId: OP_PONTE, ordemFluxo: 5, isCondicional: false, slaPadraoMin: 180, ativo: true },
      { id: SETOR_SERIGRAFIA, nome: 'Serigrafia', plantaId: PLANTA_ID, tipoOpcaoId: OP_SERIGRAFIA, ordemFluxo: 6, isCondicional: true, slaPadraoMin: 240, ativo: true },
      { id: SETOR_COSTURA, nome: 'Costura', plantaId: PLANTA_ID, tipoOpcaoId: OP_COSTURA, ordemFluxo: 9, isCondicional: false, slaPadraoMin: 480, ativo: true },
      { id: SETOR_MONTAGEM, nome: 'Montagem', plantaId: PLANTA_ID, tipoOpcaoId: OP_MONTAGEM, ordemFluxo: 11, isCondicional: false, slaPadraoMin: 360, ativo: true },
      { id: SETOR_LAB, nome: 'Laboratório', plantaId: PLANTA_ID, tipoOpcaoId: OP_LAB, ordemFluxo: 13, isCondicional: false, slaPadraoMin: 1440, ativo: true },
    ];

    const tiposSetor = [
      { id: OP_ALMOX, valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
      { id: OP_NAVALHA, valor: 'NAVALHA', ativo: true },
      { id: OP_TELAS, valor: 'TELAS', ativo: true },
      { id: OP_LECTRA, valor: 'CORTE_LECTRA', ativo: true },
      { id: OP_PONTE, valor: 'CORTE_PONTE', ativo: true },
      { id: OP_SERIGRAFIA, valor: 'SERIGRAFIA', ativo: true },
      { id: OP_COSTURA, valor: 'COSTURA', ativo: true },
      { id: OP_MONTAGEM, valor: 'MONTAGEM', ativo: true },
      { id: OP_LAB, valor: 'LABORATORIO', ativo: true },
    ];

    const opcoesCorte = [
      { id: CORTE_OPT_LECTRA, valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      { id: CORTE_OPT_PONTE, valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
    ];

    const modelo = {
      id: MODELO_ID,
      nome: 'Tênis Runner',
      codigoProduto: 'RUN-01',
      slaCorteAutomaticoMin: 60,
      ativo: true,
    };

    const ordemAguardando = {
      id: '77777777-7777-4777-8777-777777777777',
      modeloId: MODELO_ID,
      plantaId: PLANTA_ID,
      status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      slasPorSetor: { CORTE_AUTOMATICO: 60 },
    };

    const pecas = [
      { id: 'p-1', modeloId: MODELO_ID, setorCorteOpcaoId: CORTE_OPT_LECTRA },
      { id: 'p-2', modeloId: MODELO_ID, setorCorteOpcaoId: CORTE_OPT_PONTE },
    ];

    const savedRotas: any[] = [];
    const savedAuditLogs: any[] = [];

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === Modelo) return { findOne: vi.fn().mockResolvedValue(modelo) } as never;
      if (entity === Setor) return { find: vi.fn().mockResolvedValue(setoresPlanta.filter((s) => s.id !== SETOR_TELAS)) } as never;
      throw new Error(`Unexpected repo: ${(entity as { name?: string })?.name}`);
    });

    vi.mocked(AppDataSource.transaction).mockImplementation(async (callback: any) => {
      const txRotaRepo = {
        createQueryBuilder: vi.fn(() => ({
          select: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          getRawOne: vi.fn().mockResolvedValue({ versao: '1' }),
        })),
        find: vi.fn().mockResolvedValue([]),
        create: vi.fn((data: any) => data),
        save: vi.fn(async (items: any[]) => {
          savedRotas.push(...items);
          return items;
        }),
      };

      const txModeloRepo = {
        save: vi.fn(async (m: any) => m),
      };

      const txOrdemRepo = {
        find: vi.fn().mockResolvedValue([ordemAguardando]),
        save: vi.fn(async (o: any) => o),
      };

      const txAuditRepo = {
        create: vi.fn((data: any) => data),
        save: vi.fn(async (data: any) => {
          savedAuditLogs.push(data);
          return data;
        }),
      };

      const txConfigOpcaoRepo = {
        find: vi.fn().mockImplementation(async (opts: any) => {
          if (opts?.relations?.categoria) return opcoesCorte;
          return tiposSetor;
        }),
      };

      const manager = {
        query: vi.fn().mockResolvedValue(undefined),
        getRepository: (entity: unknown) => {
          if (entity === RotaModelo) return txRotaRepo;
          if (entity === Peca) return { find: vi.fn().mockResolvedValue(pecas) };
          if (entity === Setor) return { find: vi.fn().mockResolvedValue(setoresPlanta) };
          if (entity === ConfigOpcao) return txConfigOpcaoRepo;
          if (entity === Planta) return { findOne: vi.fn().mockResolvedValue({ id: PLANTA_ID, ativo: true }) };
          if (entity === Modelo) return txModeloRepo;
          if (entity === OrdemTeste) return txOrdemRepo;
          if (entity === AuditLog) return txAuditRepo;
          throw new Error(`Unexpected tx repo: ${(entity as { name?: string })?.name}`);
        },
      };

      return callback(manager);
    });

    const controller = new RotasController();
    const req = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      body: {
        plantaId: PLANTA_ID,
        slaCorteAutomaticoMin: 150,
        rota: [
          { setorId: SETOR_ALMOX, ordem: 1 },
          { setorId: SETOR_NAVALHA, ordem: 1 },
          // TELAS omitido no payload, mas deve ser incluído porque SERIGRAFIA está ativa
          { setorId: SETOR_LECTRA, ordem: 2 },
          { setorId: SETOR_SERIGRAFIA, ordem: 3 },
          { setorId: SETOR_COSTURA, ordem: 4 },
          { setorId: SETOR_MONTAGEM, ordem: 5 },
          { setorId: SETOR_LAB, ordem: 6, obrigatorio: false },
        ],
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.salvarRota(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    // Verifica que TELAS e ambos os sub-setores de corte (LECTRA + PONTE) foram persistidos
    expect(savedRotas.some((r) => r.setorId === SETOR_TELAS && r.ordem === 1)).toBe(true);
    const cutStages = savedRotas.filter((r) => r.setorId === SETOR_LECTRA || r.setorId === SETOR_PONTE);
    expect(cutStages).toHaveLength(2);
    expect(cutStages.every((r) => r.slaAlvoMin === 150 && r.tipoExecucao === TipoExecucao.PARALELO && r.ordem === 2)).toBe(true);
    // Laboratório sempre obrigatório
    const labStage = savedRotas.find((r) => r.setorId === SETOR_LAB);
    expect(labStage?.obrigatorio).toBe(true);

    // Modelo atualizado
    expect(modelo.slaCorteAutomaticoMin).toBe(150);

    // Ordem AGUARDANDO_MODELAGEM sincronizada
    expect(ordemAguardando.slasPorSetor).toMatchObject({
      CORTE_AUTOMATICO: 150,
      [SETOR_LECTRA]: 150,
      [SETOR_PONTE]: 150,
      [SETOR_COSTURA]: 480,
    });

    // AuditLog gravado
    expect(savedAuditLogs).toHaveLength(1);
    expect(savedAuditLogs[0]).toMatchObject({
      acao: 'ROTA_MODELO_ATUALIZADA',
      plantaId: PLANTA_ID,
      usuarioId: USER_ID,
      entidadeTipo: 'modelos',
      entidadeId: MODELO_ID,
    });
    expect(cacheService.del).toHaveBeenCalledWith(`rota:${MODELO_ID}:${PLANTA_ID}`);
    expect(cacheService.delByPattern).toHaveBeenCalledWith(`rota:${MODELO_ID}:${PLANTA_ID}*`);
    expect(cacheService.del).toHaveBeenCalledWith(`modelos:ativos:${PLANTA_ID}`);
  });

  it('PUT seguido de GET preserva SLAs customizados em minutos e sincroniza múltiplas ordens ativas', async () => {
    const setoresPlanta = [
      { id: SETOR_ALMOX, nome: 'Almoxarifado', plantaId: PLANTA_ID, tipoOpcaoId: OP_ALMOX, ordemFluxo: 1, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_NAVALHA, nome: 'Navalha', plantaId: PLANTA_ID, tipoOpcaoId: OP_NAVALHA, ordemFluxo: 1, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_LECTRA, nome: 'Corte Lectra', plantaId: PLANTA_ID, tipoOpcaoId: OP_LECTRA, ordemFluxo: 5, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_COSTURA, nome: 'Costura', plantaId: PLANTA_ID, tipoOpcaoId: OP_COSTURA, ordemFluxo: 9, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_MONTAGEM, nome: 'Montagem', plantaId: PLANTA_ID, tipoOpcaoId: OP_MONTAGEM, ordemFluxo: 11, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_LAB, nome: 'Laboratório', plantaId: PLANTA_ID, tipoOpcaoId: OP_LAB, ordemFluxo: 13, isCondicional: false, slaPadraoMin: 1440, ativo: true },
    ];
    const tiposSetor = [
      { id: OP_ALMOX, valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
      { id: OP_NAVALHA, valor: 'NAVALHA', ativo: true },
      { id: OP_LECTRA, valor: 'CORTE_LECTRA', ativo: true },
      { id: OP_COSTURA, valor: 'COSTURA', ativo: true },
      { id: OP_MONTAGEM, valor: 'MONTAGEM', ativo: true },
      { id: OP_LAB, valor: 'LABORATORIO', ativo: true },
    ];
    const opcoesCorte = [
      { id: CORTE_OPT_LECTRA, valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
    ];
    const modelo = {
      id: MODELO_ID,
      nome: 'Tênis Runner',
      codigoProduto: 'RUN-01',
      slaCorteAutomaticoMin: 1440,
      ativo: true,
    };
    const ordemAguardando = {
      id: '77777777-7777-4777-8777-777777777701',
      modeloId: MODELO_ID,
      plantaId: PLANTA_ID,
      status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      slasPorSetor: { CORTE_AUTOMATICO_PENDENTE: 1440, [SETOR_COSTURA]: 1440 } as Record<string, number>,
    };
    const ordemEmCorte = {
      id: '77777777-7777-4777-8777-777777777702',
      modeloId: MODELO_ID,
      plantaId: PLANTA_ID,
      status: OrdemTesteStatus.EM_CORTE,
      slasPorSetor: { CORTE_AUTOMATICO: 1440, [SETOR_MONTAGEM]: 1440 } as Record<string, number>,
    };
    const pecas = [
      { id: 'p-1', modeloId: MODELO_ID, setorCorteOpcaoId: CORTE_OPT_LECTRA, nome: 'Gáspea', codigoBarras: 'G1', descricao: null, catalogoPecaId: null, setorCorteOpcao: { id: CORTE_OPT_LECTRA, valor: 'LECTRA', label: 'Corte Lectra' } },
    ];
    const savedRotas: any[] = [];

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === RotaModelo) {
        return {
          findOne: vi.fn().mockImplementation(async () => {
            const maxVersao = savedRotas.reduce((max, r) => Math.max(max, r.versao || 1), 0);
            return maxVersao > 0 ? { versao: maxVersao } : null;
          }),
          find: vi.fn().mockImplementation(async () =>
            savedRotas.map((r) => ({
              ...r,
              setor: setoresPlanta.find((s) => s.id === r.setorId),
            })),
          ),
        } as never;
      }
      if (entity === Modelo) return { findOne: vi.fn().mockResolvedValue(modelo) } as never;
      if (entity === OrdemTeste) return { findOne: vi.fn().mockResolvedValue(ordemAguardando) } as never;
      if (entity === Peca) return { find: vi.fn().mockResolvedValue(pecas) } as never;
      if (entity === Setor) return { find: vi.fn().mockResolvedValue(setoresPlanta) } as never;
      if (entity === ConfigOpcao) return { find: vi.fn().mockResolvedValue(tiposSetor) } as never;
      throw new Error(`Unexpected repo: ${(entity as { name?: string })?.name}`);
    });

    vi.mocked(AppDataSource.transaction).mockImplementation(async (callback: any) => {
      const txRotaRepo = {
        createQueryBuilder: vi.fn(() => ({
          select: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          getRawOne: vi.fn().mockResolvedValue({ versao: '0' }),
        })),
        find: vi.fn().mockResolvedValue([]),
        create: vi.fn((data: any) => data),
        save: vi.fn(async (items: any[]) => {
          savedRotas.splice(0, savedRotas.length, ...items);
          return items;
        }),
      };
      const txOrdemRepo = {
        find: vi.fn().mockResolvedValue([ordemAguardando]),
        save: vi.fn(async (items: any) => items),
      };
      const txConfigOpcaoRepo = {
        find: vi.fn().mockImplementation(async (opts: any) =>
          opts?.relations?.categoria ? opcoesCorte : tiposSetor,
        ),
      };
      const manager = {
        query: vi.fn().mockResolvedValue(undefined),
        getRepository: (entity: unknown) => {
          if (entity === RotaModelo) return txRotaRepo;
          if (entity === Peca) return { find: vi.fn().mockResolvedValue(pecas) };
          if (entity === Setor) return { find: vi.fn().mockResolvedValue(setoresPlanta) };
          if (entity === ConfigOpcao) return txConfigOpcaoRepo;
          if (entity === Planta) return { findOne: vi.fn().mockResolvedValue({ id: PLANTA_ID, ativo: true }) };
          if (entity === Modelo) return { save: vi.fn(async (m: any) => m) };
          if (entity === OrdemTeste) return txOrdemRepo;
          if (entity === AuditLog) return { create: vi.fn((d: any) => d), save: vi.fn(async (d: any) => d) };
          throw new Error(`Unexpected tx repo: ${(entity as { name?: string })?.name}`);
        },
      };
      return callback(manager);
    });

    const controller = new RotasController();
    const putReq = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      body: {
        plantaId: PLANTA_ID,
        slasPorSetor: {
          [SETOR_ALMOX]: 1,
          [SETOR_NAVALHA]: 1,
          CORTE_AUTOMATICO: 15,
          [SETOR_LECTRA]: 15,
          [SETOR_COSTURA]: 5,
          [SETOR_MONTAGEM]: 30,
          [SETOR_LAB]: 120,
        },
        rota: [
          { setorId: SETOR_ALMOX, ordem: 1 },
          { setorId: SETOR_NAVALHA, ordem: 1 },
          { setorId: SETOR_LECTRA, ordem: 2 },
          { setorId: SETOR_COSTURA, ordem: 3 },
          { setorId: SETOR_MONTAGEM, ordem: 4 },
          { setorId: SETOR_LAB, ordem: 5 },
        ],
      },
    } as unknown as Request;
    const putRes = criarResponseMock();
    await controller.salvarRota(putReq, putRes);

    expect(putRes.status).toHaveBeenCalledWith(200);
    expect(modelo.slaCorteAutomaticoMin).toBe(15);
    expect(ordemAguardando.slasPorSetor.CORTE_AUTOMATICO).toBe(15);
    expect(ordemAguardando.slasPorSetor.CORTE_AUTOMATICO_PENDENTE).toBeUndefined();
    expect(ordemAguardando.slasPorSetor[SETOR_COSTURA]).toBe(5);
    // Ordem já em produção (EM_CORTE) permanece protegida contra sobrescrita de SLA
    expect(ordemEmCorte.slasPorSetor[SETOR_MONTAGEM]).toBe(1440);

    const getReq = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      query: { plantaId: PLANTA_ID },
    } as unknown as Request;
    const getRes = criarResponseMock();
    await controller.getRota(getReq, getRes);

    expect(getRes.status).toHaveBeenCalledWith(200);
    expect(getRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        slaCorteAutomaticoMin: 15,
        slasPorSetor: expect.objectContaining({
          [SETOR_ALMOX]: 1,
          [SETOR_NAVALHA]: 1,
          CORTE_AUTOMATICO: 15,
          [SETOR_LECTRA]: 15,
          [SETOR_COSTURA]: 5,
          [SETOR_MONTAGEM]: 30,
          [SETOR_LAB]: 120,
        }),
      }),
    );
  });

  it('PUT seguido de GET sem OrdemTeste na planta preserva os minutos salvos na rota e no modelo', async () => {
    const setoresPlanta = [
      { id: SETOR_ALMOX, nome: 'Almoxarifado', plantaId: PLANTA_ID, tipoOpcaoId: OP_ALMOX, ordemFluxo: 1, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_NAVALHA, nome: 'Navalha', plantaId: PLANTA_ID, tipoOpcaoId: OP_NAVALHA, ordemFluxo: 1, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_LECTRA, nome: 'Corte Lectra', plantaId: PLANTA_ID, tipoOpcaoId: OP_LECTRA, ordemFluxo: 5, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_COSTURA, nome: 'Costura', plantaId: PLANTA_ID, tipoOpcaoId: OP_COSTURA, ordemFluxo: 9, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_MONTAGEM, nome: 'Montagem', plantaId: PLANTA_ID, tipoOpcaoId: OP_MONTAGEM, ordemFluxo: 11, isCondicional: false, slaPadraoMin: 1440, ativo: true },
      { id: SETOR_LAB, nome: 'Laboratório', plantaId: PLANTA_ID, tipoOpcaoId: OP_LAB, ordemFluxo: 13, isCondicional: false, slaPadraoMin: 1440, ativo: true },
    ];
    const tiposSetor = [
      { id: OP_ALMOX, valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
      { id: OP_NAVALHA, valor: 'NAVALHA', ativo: true },
      { id: OP_LECTRA, valor: 'CORTE_LECTRA', ativo: true },
      { id: OP_COSTURA, valor: 'COSTURA', ativo: true },
      { id: OP_MONTAGEM, valor: 'MONTAGEM', ativo: true },
      { id: OP_LAB, valor: 'LABORATORIO', ativo: true },
    ];
    const opcoesCorte = [
      { id: CORTE_OPT_LECTRA, valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
    ];
    const modelo = {
      id: MODELO_ID,
      nome: 'Tênis Runner',
      codigoProduto: 'RUN-01',
      slaCorteAutomaticoMin: null as number | null,
      ativo: true,
    };
    const pecas = [
      { id: 'p-1', modeloId: MODELO_ID, setorCorteOpcaoId: CORTE_OPT_LECTRA, nome: 'Gáspea', codigoBarras: 'G1', descricao: null, catalogoPecaId: null, setorCorteOpcao: { id: CORTE_OPT_LECTRA, valor: 'LECTRA', label: 'Corte Lectra' } },
    ];
    const savedRotas: any[] = [];

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === RotaModelo) {
        return {
          findOne: vi.fn().mockImplementation(async () => {
            const maxVersao = savedRotas.reduce((max, r) => Math.max(max, r.versao || 1), 0);
            return maxVersao > 0 ? { versao: maxVersao } : null;
          }),
          find: vi.fn().mockImplementation(async () =>
            savedRotas.map((r) => ({
              ...r,
              setor: setoresPlanta.find((s) => s.id === r.setorId),
            })),
          ),
        } as never;
      }
      if (entity === Modelo) return { findOne: vi.fn().mockResolvedValue(modelo) } as never;
      if (entity === OrdemTeste) return { findOne: vi.fn().mockResolvedValue(null) } as never;
      if (entity === Peca) return { find: vi.fn().mockResolvedValue(pecas) } as never;
      if (entity === Setor) return { find: vi.fn().mockResolvedValue(setoresPlanta) } as never;
      if (entity === ConfigOpcao) return { find: vi.fn().mockResolvedValue(tiposSetor) } as never;
      throw new Error(`Unexpected repo: ${(entity as { name?: string })?.name}`);
    });

    vi.mocked(AppDataSource.transaction).mockImplementation(async (callback: any) => {
      const txRotaRepo = {
        createQueryBuilder: vi.fn(() => ({
          select: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          getRawOne: vi.fn().mockResolvedValue({ versao: '0' }),
        })),
        find: vi.fn().mockResolvedValue([]),
        create: vi.fn((data: any) => data),
        save: vi.fn(async (items: any[]) => {
          savedRotas.splice(0, savedRotas.length, ...items);
          return items;
        }),
      };
      const manager = {
        query: vi.fn().mockResolvedValue(undefined),
        getRepository: (entity: unknown) => {
          if (entity === RotaModelo) return txRotaRepo;
          if (entity === Peca) return { find: vi.fn().mockResolvedValue(pecas) };
          if (entity === Setor) return { find: vi.fn().mockResolvedValue(setoresPlanta) };
          if (entity === ConfigOpcao) {
            return {
              find: vi.fn().mockImplementation(async (opts: any) =>
                opts?.relations?.categoria ? opcoesCorte : tiposSetor,
              ),
            };
          }
          if (entity === Planta) return { findOne: vi.fn().mockResolvedValue({ id: PLANTA_ID, ativo: true }) };
          if (entity === Modelo) return { save: vi.fn(async (m: any) => m) };
          if (entity === OrdemTeste) return { find: vi.fn().mockResolvedValue([]), save: vi.fn() };
          if (entity === AuditLog) return { create: vi.fn((d: any) => d), save: vi.fn(async (d: any) => d) };
          throw new Error(`Unexpected tx repo: ${(entity as { name?: string })?.name}`);
        },
      };
      return callback(manager);
    });

    const controller = new RotasController();
    const putReq = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      body: {
        plantaId: PLANTA_ID,
        slasPorSetor: {
          [SETOR_ALMOX]: 5,
          [SETOR_NAVALHA]: 5,
          CORTE_AUTOMATICO: 25,
          [SETOR_COSTURA]: 10,
          [SETOR_MONTAGEM]: 30,
          [SETOR_LAB]: 60,
        },
        rota: [
          { setorId: SETOR_ALMOX, ordem: 1 },
          { setorId: SETOR_NAVALHA, ordem: 1 },
          { setorId: SETOR_LECTRA, ordem: 2 },
          { setorId: SETOR_COSTURA, ordem: 3 },
          { setorId: SETOR_MONTAGEM, ordem: 4 },
          { setorId: SETOR_LAB, ordem: 5 },
        ],
      },
    } as unknown as Request;
    const putRes = criarResponseMock();
    await controller.salvarRota(putReq, putRes);

    expect(putRes.status).toHaveBeenCalledWith(200);
    expect(modelo.slaCorteAutomaticoMin).toBe(25);

    const getReq = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      query: { plantaId: PLANTA_ID },
    } as unknown as Request;
    const getRes = criarResponseMock();
    await controller.getRota(getReq, getRes);

    expect(getRes.status).toHaveBeenCalledWith(200);
    expect(getRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        slaCorteAutomaticoMin: 25,
        slasPorSetor: expect.objectContaining({
          [SETOR_ALMOX]: 5,
          [SETOR_NAVALHA]: 5,
          CORTE_AUTOMATICO: 25,
          [SETOR_LECTRA]: 25,
          [SETOR_COSTURA]: 10,
          [SETOR_MONTAGEM]: 30,
          [SETOR_LAB]: 60,
        }),
      }),
    );
  });

  it('PUT /api/rotas/:modeloId rejeita com 409 MODELO_INATIVO quando o modelo estiver inativo', async () => {
    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === Modelo) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: MODELO_ID,
            nome: 'Tênis Inativo',
            codigoProduto: 'INAT-01',
            ativo: false,
          }),
        } as never;
      }
      throw new Error(`Unexpected repo: ${(entity as { name?: string })?.name}`);
    });

    const controller = new RotasController();
    const req = {
      user: { userId: USER_ID, perfilNome: 'MODELISTA', plantaId: PLANTA_ID },
      params: { modeloId: MODELO_ID },
      body: {
        plantaId: PLANTA_ID,
        rota: [{ setorId: SETOR_COSTURA, ordem: 1 }],
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.salvarRota(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'MODELO_INATIVO' }),
    );
  });
});

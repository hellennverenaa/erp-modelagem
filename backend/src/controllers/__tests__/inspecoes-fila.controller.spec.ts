import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { InspecoesController } from '../inspecoes.controller';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { Inspecao, ResultadoInspecao, TipoInspecao } from '../../entities/Inspecao';
import { PerfilPermissao } from '../../entities/PerfilPermissao';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { TransicaoFluxo } from '../../entities/TransicaoFluxo';
import { Setor } from '../../entities/Setor';
import { Peca } from '../../entities/Peca';
import { Divergencia } from '../../entities/Divergencia';
import { Retrabalho } from '../../entities/Retrabalho';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { AuditLog } from '../../entities/AuditLog';
import * as rbacService from '../../services/rbac.service';
import * as routeIntegrity from '../../services/route-integrity.service';
import type { EntityManager } from 'typeorm';
import type { RastreamentoPatch, RastreamentoUpdate } from '../../services/rastreamento.persistence';

const atualizarRastreamentoMock = vi.hoisted(() =>
  vi.fn(async (
    _manager: EntityManager,
    rastreamento: Rastreamento,
    patch: RastreamentoPatch,
  ) => {
    Object.assign(rastreamento, patch);
    return rastreamento;
  }),
);
const atualizarRastreamentosMock = vi.hoisted(() =>
  vi.fn(async (
    _manager: EntityManager,
    atualizacoes: RastreamentoUpdate[],
  ) => atualizacoes.map(({ rastreamento, patch }) => Object.assign(rastreamento, patch))),
);

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
    manager: {
      getRepository: vi.fn(),
    },
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiAlgumaPermissao: vi.fn(),
  perfilPossuiPermissao: vi.fn(),
  usuarioPodeInterromperSla: vi.fn(),
}));

vi.mock('../../services/rastreamento.persistence', () => ({
  atualizarRastreamentoExistente: atualizarRastreamentoMock,
  atualizarRastreamentosExistentes: atualizarRastreamentosMock,
}));

vi.mock('../../services/websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

describe('InspecoesController - Fila por Etapa/Setor e Filtro da Inspetora', () => {
  let controller: InspecoesController;
  let qbMock: any;

  const setorCorteId = '11111111-1111-4111-8111-111111111111';
  const setorCosturaId = '22222222-2222-4222-8222-222222222222';
  const setorAlmoxId = '33333333-3333-4333-8333-333333333333';
  const ordemId = '44444444-4444-4444-8444-444444444444';

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new InspecoesController();
    qbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    };
  });

  it('(d) filtra automaticamente a fila pelo setor de lotação/RBAC da inspetora e bloqueia acesso a outro setor (403)', async () => {
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(false);

    const mockPerfilPermRepo = {
      find: vi.fn().mockResolvedValue([{ setorId: setorCosturaId }]),
    };
    const mockInspecaoRepo = { find: vi.fn().mockResolvedValue([]) };
    const mockConfigOpcaoRepo = {
      find: vi.fn().mockResolvedValue([
        { id: 'opt-costura', valor: 'COSTURA' },
        { id: 'opt-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
      ]),
    };
    const mockTransicaoRepo = { find: vi.fn().mockResolvedValue([]) };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === PerfilPermissao) return mockPerfilPermRepo as any;
      if (entity === Rastreamento) return { createQueryBuilder: vi.fn(() => qbMock) } as any;
      if (entity === Inspecao) return mockInspecaoRepo as any;
      if (entity === Setor) return { findOne: vi.fn().mockResolvedValue({ id: setorCorteId, plantaId: 'planta-1' }) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });
    vi.mocked(AppDataSource.manager.getRepository).mockImplementation((entity: any) => {
      if (entity === ConfigOpcao) return mockConfigOpcaoRepo as any;
      if (entity === TransicaoFluxo) return mockTransicaoRepo as any;
      throw new Error(`Manager repositório não mockado: ${entity?.name}`);
    });

    const rastCostura = {
      id: 'rast-costura',
      ordemTesteId: ordemId,
      setorId: setorCosturaId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.CONCLUIDO,
      dataSaida: new Date('2026-12-07T10:00:00Z'),
      setor: { id: setorCosturaId, nome: 'Costura', ativo: true, tipoOpcaoId: 'opt-costura' },
      ordemTeste: { id: ordemId, codigoBarras: 'OP-001', plantaId: 'planta-1' },
    };
    const rastAlmox = {
      id: 'rast-almox',
      ordemTesteId: ordemId,
      setorId: setorAlmoxId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.CONCLUIDO,
      dataSaida: new Date('2026-12-07T08:00:00Z'),
      setor: { id: setorAlmoxId, nome: 'Almoxarifado', ativo: true, tipoOpcaoId: 'opt-almox' },
      ordemTeste: { id: ordemId, codigoBarras: 'OP-001', plantaId: 'planta-1' },
    };
    qbMock.getMany.mockResolvedValue([rastCostura, rastAlmox]);

    const req = {
      user: {
        userId: 'insp-1',
        perfilId: 'perf-insp',
        perfilNome: 'INSPETORA_COSTURA',
        plantaId: 'planta-1',
        setorId: setorCosturaId,
      },
      query: {},
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getPendentes(req, res);

    expect(qbMock.andWhere).toHaveBeenCalledWith('r.setorId IN (:...setoresPermitidos)', {
      setoresPermitidos: [setorCosturaId],
    });
    expect(res.json).toHaveBeenCalledWith([rastCostura]);

    // Tentativa de consultar outro setor via query string -> 403 SETOR_FORA_DO_ESCOPO
    const reqOutroSetor = {
      user: req.user,
      query: { setorId: setorCorteId },
    } as unknown as Request;
    const resOutroSetor = criarResponseMock();

    await controller.getPendentes(reqOutroSetor, resOutroSetor);

    expect(resOutroSetor.status).toHaveBeenCalledWith(403);
    expect(resOutroSetor.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'SETOR_FORA_DO_ESCOPO' }),
    );
  });

  it('perfil administrativo vê todos os setores que exigem qualidade e pode filtrar opcionalmente por setorId', async () => {
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);

    const mockPerfilPermRepo = { find: vi.fn().mockResolvedValue([]) };
    const mockInspecaoRepo = { find: vi.fn().mockResolvedValue([]) };
    const mockConfigOpcaoRepo = {
      find: vi.fn().mockResolvedValue([
        { id: 'opt-corte', valor: 'CORTE_PONTE' },
        { id: 'opt-costura', valor: 'COSTURA' },
      ]),
    };
    const mockTransicaoRepo = { find: vi.fn().mockResolvedValue([]) };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === PerfilPermissao) return mockPerfilPermRepo as any;
      if (entity === Rastreamento) return { createQueryBuilder: vi.fn(() => qbMock) } as any;
      if (entity === Inspecao) return mockInspecaoRepo as any;
      if (entity === Setor) return { findOne: vi.fn().mockResolvedValue({ id: setorCorteId, plantaId: 'planta-1' }) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });
    vi.mocked(AppDataSource.manager.getRepository).mockImplementation((entity: any) => {
      if (entity === ConfigOpcao) return mockConfigOpcaoRepo as any;
      if (entity === TransicaoFluxo) return mockTransicaoRepo as any;
      throw new Error(`Manager repositório não mockado: ${entity?.name}`);
    });

    const rastCorte = {
      id: 'rast-corte',
      ordemTesteId: ordemId,
      setorId: setorCorteId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.CONCLUIDO,
      dataSaida: new Date('2026-12-07T09:00:00Z'),
      setor: { id: setorCorteId, nome: 'Corte Ponte', ativo: true, tipoOpcaoId: 'opt-corte' },
      ordemTeste: { id: ordemId, codigoBarras: 'OP-001', plantaId: 'planta-1' },
    };
    qbMock.getMany.mockResolvedValue([rastCorte]);

    const req = {
      user: {
        userId: 'admin-1',
        perfilId: 'perf-admin',
        perfilNome: 'COORDENADOR',
        plantaId: 'planta-1',
      },
      query: { setorId: setorCorteId },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getPendentes(req, res);

    expect(qbMock.andWhere).toHaveBeenCalledWith('r.setorId IN (:...setoresPermitidos)', {
      setoresPermitidos: [setorCorteId],
    });
    expect(res.json).toHaveBeenCalledWith([rastCorte]);
  });

  describe.each(['individual', 'batch'] as const)('preparação da inspeção %s', (fluxo) => {
    it.each([
      { aguardando: true, cracha: null, code: 'MODELAGEM_REQUIRED', status: 409 },
      { aguardando: false, cracha: null, code: 'ROTA_INVALIDA', status: 409 },
      { aguardando: true, cracha: 'CRACHA-999', code: 'CRACHA_NAO_ENCONTRADO', status: 404 },
    ])('preserva $code e interrompe o fluxo antes de gravar', async ({ aguardando, cracha, code, status }) => {
      const { Usuario } = await import('../../entities/Usuario');
      vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === Setor) {
          return { find: vi.fn().mockResolvedValue([
            { id: setorCorteId, nome: 'Corte', plantaId: 'planta-1' },
          ]) } as any;
        }
        if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const ordem = {
        id: ordemId,
        plantaId: 'planta-1',
        status: aguardando ? OrdemTesteStatus.AGUARDANDO_MODELAGEM : OrdemTesteStatus.EM_CORTE,
      };
      const buscarOrdem = vi.fn().mockResolvedValue(ordem);
      const buscarInspetor = vi.fn().mockResolvedValue(null);
      const manager = {
        getRepository: vi.fn((entity: any) => {
          if (entity === OrdemTeste) return { findOne: buscarOrdem };
          if (entity === Usuario) return { findOne: buscarInspetor };
          throw new Error(`Repositório transacional não mockado: ${entity?.name}`);
        }),
        save: vi.fn(),
      };
      vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));
      const resolverRota = vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute')
        .mockRejectedValue(new routeIntegrity.RouteIntegrityError('Rota incompleta.'));

      const req = {
        user: { userId: 'insp-1', perfilId: 'perf-admin', perfilNome: 'QUALIDADE', plantaId: 'planta-1' },
        body: {
          ordemTesteId: ordemId,
          ...(fluxo === 'individual' ? { setorId: setorCorteId } : { setorIds: [setorCorteId] }),
          tipoInspecao: TipoInspecao.SAIDA_SETOR,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          resultado: ResultadoInspecao.APROVADO,
          codigoCrachao: cracha,
        },
      } as unknown as Request;
      const res = criarResponseMock();

      try {
        const registrar = fluxo === 'individual' ? controller.createInspecao : controller.createInspecoesBatch;
        await registrar(req, res);

        expect(buscarOrdem).toHaveBeenCalledTimes(1);
        expect(buscarOrdem).toHaveBeenCalledWith({
          where: { id: ordemId },
          lock: { mode: 'pessimistic_write' },
        });
        expect(res.status).toHaveBeenCalledWith(status);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code }));
        expect(manager.save).not.toHaveBeenCalled();

        if (cracha) expect(buscarInspetor).toHaveBeenCalledTimes(1);
        if (aguardando) expect(resolverRota).not.toHaveBeenCalled();
        else {
          expect(resolverRota).toHaveBeenCalledTimes(1);
          expect(resolverRota).toHaveBeenCalledWith(manager, ordem);
          expect(res.json).toHaveBeenCalledWith({
            error: 'A ordem não está liberada para inspeção: Rota incompleta.',
            code,
          });
        }
      } finally {
        resolverRota.mockRestore();
      }
    });
  });

  it('createInspecao aprovada vincula inspecaoSaidaId no rastreamento concluído e registra audit_logs', async () => {
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
      if (entity === Setor) return { find: vi.fn().mockResolvedValue([{ id: setorCorteId, nome: 'Corte Ponte' }]) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const rastreamentoConcluido = {
      id: 'rast-corte-1',
      ordemTesteId: ordemId,
      setorId: setorCorteId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.CONCLUIDO,
      inspecaoSaidaId: null as string | null,
    };
    const auditLogSave = vi.fn(async (data: any) => data);
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: ordemId,
              codigoBarras: 'OP-001',
              plantaId: 'planta-1',
              status: OrdemTesteStatus.EM_CORTE,
              permitirAvancoParcial: false,
            }),
          };
        }
        if (entity === AuditLog) {
          return {
            create: vi.fn((d: any) => d),
            save: auditLogSave,
          };
        }
        throw new Error(`Tx Repositório não mockado: ${entity?.name}`);
      }),
      save: vi.fn(async (entity: any, data: any) => {
        if (entity === Inspecao) return { ...data, id: 'insp-aprovada-1' };
        return data;
      }),
      findOne: vi.fn(async () => rastreamentoConcluido),
    };

    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));
    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(true);

    const req = {
      user: { userId: 'insp-1', perfilId: 'perf-admin', perfilNome: 'QUALIDADE', plantaId: 'planta-1' },
      ip: '127.0.0.1',
      body: {
        ordemTesteId: ordemId,
        setorId: setorCorteId,
        tipoInspecao: TipoInspecao.SAIDA_SETOR,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        resultado: ResultadoInspecao.APROVADO,
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createInspecao(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(rastreamentoConcluido.inspecaoSaidaId).toBe('insp-aprovada-1');
    expect(auditLogSave).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'INSPECAO_REGISTRADA',
        entidadeTipo: 'inspecoes',
        entidadeId: 'insp-aprovada-1',
        dadosNovos: expect.objectContaining({
          setorId: setorCorteId,
          setorNome: 'Corte Ponte',
          liberaProximaEtapa: true,
        }),
      }),
    );
  });

  it('createInspecoesBatch aprova múltiplas etapas da mesma OP em uma transação e vincula inspecaoSaidaId', async () => {
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
      if (entity === Setor) {
        return {
          find: vi.fn().mockResolvedValue([
            { id: setorCorteId, nome: 'Corte Ponte' },
            { id: setorCosturaId, nome: 'Costura' },
          ]),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const rastCorte = {
      id: 'rast-corte',
      ordemTesteId: ordemId,
      setorId: setorCorteId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.CONCLUIDO,
      inspecaoSaidaId: null as string | null,
    };
    const rastCostura = {
      id: 'rast-costura',
      ordemTesteId: ordemId,
      setorId: setorCosturaId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.CONCLUIDO,
      inspecaoSaidaId: null as string | null,
    };

    const pecas = [{ id: 'peca-1', setorCorteOpcaoId: 'subsetor-ponte' }];
    const buscarPecas = vi.fn().mockResolvedValue(pecas);
    const buscarOpcoes = vi.fn().mockResolvedValue([
      { id: 'subsetor-ponte', valor: 'PONTE', categoria: { slug: 'subsetor_corte' } },
      { id: 'tipo-ponte', valor: 'CORTE_PONTE', categoria: { slug: 'setor_tipo' } },
    ]);
    const opcoesQuery = {
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: buscarOpcoes,
    };
    const auditLogSave = vi.fn(async (d: any) => d);
    let seq = 0;
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: ordemId,
              codigoBarras: 'OP-001',
              modeloId: 'modelo-1',
              plantaId: 'planta-1',
              status: OrdemTesteStatus.EM_CORTE,
              permitirAvancoParcial: false,
            }),
            save: vi.fn(async (obj: any) => obj),
          };
        }
        if (entity === Peca) return { find: buscarPecas };
        if (entity === ConfigOpcao) return { createQueryBuilder: () => opcoesQuery };
        if (entity === AuditLog) {
          return { create: vi.fn((d: any) => d), save: auditLogSave };
        }
        throw new Error(`Tx Repositório não mockado: ${entity?.name}`);
      }),
      save: vi.fn(async (entity: any, data: any) => {
        if (entity === Inspecao) {
          if (Array.isArray(data)) {
            return data.map((item) => {
              seq += 1;
              return { ...item, id: `insp-batch-${seq}` };
            });
          }
          seq += 1;
          return { ...data, id: `insp-batch-${seq}` };
        }
        return data;
      }),
      find: vi.fn(async (entity: any) => {
        if (entity === Rastreamento) return [rastCorte, rastCostura];
        return [];
      }),
      findOne: vi.fn(async (_entity: any, opts: any) => {
        if (opts?.where?.setorId === setorCorteId) return rastCorte;
        if (opts?.where?.setorId === setorCosturaId) return rastCostura;
        return null;
      }),
    };

    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));
    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [
        {
          setorId: setorCosturaId,
          nome: 'Costura',
          ordem: 2,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        },
        {
          setorId: 'setor-pendente',
          nome: 'Montagem',
          ordem: 3,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        },
      ],
      fromSnapshot: true,
    });
    const validarSetor = vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(true);

    const req = {
      user: { userId: 'insp-1', perfilId: 'perf-admin', perfilNome: 'QUALIDADE', plantaId: 'planta-1' },
      ip: '127.0.0.1',
      body: {
        ordemTesteId: ordemId,
        setorIds: [setorCorteId, setorCosturaId],
        tipoInspecao: TipoInspecao.SAIDA_SETOR,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        resultado: ResultadoInspecao.APROVADO,
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createInspecoesBatch(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(rastCorte.inspecaoSaidaId).toBe('insp-batch-1');
    expect(rastCostura.inspecaoSaidaId).toBe('insp-batch-2');
    expect(auditLogSave).toHaveBeenCalledTimes(2);
    expect(buscarPecas).toHaveBeenCalledTimes(1);
    expect(buscarPecas).toHaveBeenCalledWith({
      where: { modeloId: 'modelo-1', plantaId: 'planta-1' },
      select: { id: true, setorCorteOpcaoId: true },
    });
    expect(buscarOpcoes).toHaveBeenCalledTimes(1);
    expect(validarSetor).toHaveBeenCalledTimes(2);
    expect(validarSetor).toHaveBeenNthCalledWith(
      1, managerMock, expect.objectContaining({ plantaId: 'planta-1' }), setorCorteId,
      expect.any(Array), pecas, expect.objectContaining({ id: setorCorteId }), ['tipo-ponte'],
    );
    expect(validarSetor).toHaveBeenNthCalledWith(
      2, managerMock, expect.objectContaining({ plantaId: 'planta-1' }), setorCosturaId,
      expect.any(Array), pecas, expect.objectContaining({ id: setorCosturaId }), ['tipo-ponte'],
    );
  });

  it('createInspecao REPROVADO reativa o setor destino criando Rastreamento EM_RETRABALHO com dataEntrada null e pecaId null', async () => {
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
      if (entity === Setor) {
        return {
          find: vi.fn().mockResolvedValue([
            { id: setorCosturaId, nome: 'Costura' },
            { id: setorCorteId, nome: 'Corte Ponte' },
          ]),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    let rastreamentoRetrabalhoSalvo: any = null;
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: ordemId,
              codigoBarras: 'OP-001',
              plantaId: 'planta-1',
              modeloId: 'mod-1',
              status: OrdemTesteStatus.COSTURA,
              permitirAvancoParcial: false,
            }),
          };
        }
        if (entity === AuditLog) {
          return { create: vi.fn((d: any) => d), save: vi.fn(async (d: any) => d) };
        }
        throw new Error(`Tx Repositório não mockado: ${entity?.name}`);
      }),
      findOne: vi.fn(async (entity: any) => {
        if (entity === OrdemTeste) return { id: ordemId, modeloId: 'mod-1' };
        if (entity === Peca) return { id: 'peca-1' };
        return null;
      }),
      save: vi.fn(async (entity: any, data: any) => {
        if (entity === Inspecao) return { ...data, id: 'insp-reprovada-1' };
        if (entity === Divergencia) return { ...data, id: 'div-1' };
        if (entity === Retrabalho) return { ...data, id: 'ret-1' };
        if (entity === Rastreamento) {
          rastreamentoRetrabalhoSalvo = data;
          return { ...data, id: 'rast-ret-1' };
        }
        return data;
      }),
    };

    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));
    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(true);

    const req = {
      user: { userId: 'insp-1', perfilId: 'perf-admin', perfilNome: 'QUALIDADE', plantaId: 'planta-1' },
      ip: '127.0.0.1',
      body: {
        ordemTesteId: ordemId,
        setorId: setorCosturaId,
        setorDestinoId: setorCorteId,
        tipoInspecao: TipoInspecao.SAIDA_SETOR,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        resultado: ResultadoInspecao.REPROVADO,
        observacoes: 'Corte fora da medida',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createInspecao(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(rastreamentoRetrabalhoSalvo).toMatchObject({
      ordemTesteId: ordemId,
      setorId: setorCorteId,
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      status: RastreamentoStatus.EM_RETRABALHO,
      dataEntrada: null,
      operadorEntradaId: null,
      pecaId: null,
    });
  });

  it('getPendentes exclui ordens em status finais e suporta paginação opcional', async () => {
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);
    const mockConfigOpcaoRepo = {
      find: vi.fn().mockResolvedValue([{ id: 'opt-costura', valor: 'COSTURA' }]),
    };
    const mockTransicaoRepo = { find: vi.fn().mockResolvedValue([]) };
    const mockInspecaoRepo = { find: vi.fn().mockResolvedValue([]) };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
      if (entity === Rastreamento) return { createQueryBuilder: vi.fn(() => qbMock) } as any;
      if (entity === Inspecao) return mockInspecaoRepo as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });
    vi.mocked(AppDataSource.manager.getRepository).mockImplementation((entity: any) => {
      if (entity === ConfigOpcao) return mockConfigOpcaoRepo as any;
      if (entity === TransicaoFluxo) return mockTransicaoRepo as any;
      throw new Error(`Manager repositório não mockado: ${entity?.name}`);
    });

    qbMock.getMany.mockResolvedValue([
      {
        id: 'rast-1',
        ordemTesteId: ordemId,
        setorId: setorCosturaId,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        status: RastreamentoStatus.CONCLUIDO,
        dataSaida: new Date('2026-12-07T10:00:00Z'),
        setor: { id: setorCosturaId, nome: 'Costura', ativo: true, tipoOpcaoId: 'opt-costura' },
        ordemTeste: { id: ordemId, codigoBarras: 'OP-001', plantaId: 'planta-1' },
      },
      {
        id: 'rast-2',
        ordemTesteId: '55555555-5555-4555-8555-555555555555',
        setorId: setorCosturaId,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        status: RastreamentoStatus.CONCLUIDO,
        dataSaida: new Date('2026-12-07T11:00:00Z'),
        setor: { id: setorCosturaId, nome: 'Costura', ativo: true, tipoOpcaoId: 'opt-costura' },
        ordemTeste: { id: '55555555-5555-4555-8555-555555555555', codigoBarras: 'OP-002', plantaId: 'planta-1' },
      },
    ]);

    const req = {
      user: { userId: 'adm-1', perfilId: 'perfil-adm', plantaId: 'planta-1' },
      query: { page: '2', limit: '1' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getPendentes(req, res);

    expect(qbMock.andWhere).toHaveBeenCalledWith(
      'ordemTeste.status NOT IN (:...statusFinais)',
      expect.objectContaining({
        statusFinais: expect.arrayContaining([OrdemTesteStatus.APROVADO, OrdemTesteStatus.REPROVADO]),
      }),
    );
    expect(res.setHeader).toHaveBeenCalledWith('X-Total-Count', 2);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        total: 2,
        page: 2,
        limit: 1,
        totalPages: 2,
        data: [expect.objectContaining({ id: 'rast-2' })],
      }),
    );
  });

  it('createInspecao resolve inspetorId real via codigoCrachao e bloqueia crachá de outra planta (403)', async () => {
    const { Usuario } = await import('../../entities/Usuario');
    vi.mocked(rbacService.perfilPossuiAlgumaPermissao).mockResolvedValue(true);
    vi.mocked(routeIntegrity.resolveEffectiveOrderRoute).mockResolvedValue({
      etapas: [{ setorId: setorCosturaId, ordem: 1, obrigatorio: true }],
    } as any);
    vi.mocked(routeIntegrity.setorPertenceARotaOuCorte).mockResolvedValue(true);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Setor) return { find: vi.fn().mockResolvedValue([{ id: setorCosturaId, nome: 'Costura', plantaId: 'planta-1', ativo: true }]) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => {
      const txManager = {
        getRepository: vi.fn((entity: any) => {
          if (entity === OrdemTeste) {
            return {
              findOne: vi.fn().mockResolvedValue({
                id: ordemId,
                codigoBarras: 'OP-001',
                plantaId: 'planta-1',
                status: OrdemTesteStatus.EM_CORTE,
              }),
            };
          }
          if (entity === Usuario) {
            return {
              findOne: vi.fn().mockResolvedValue({
                id: 'inspetora-outra-planta',
                plantaId: 'planta-2',
                ativo: true,
              }),
            };
          }
          throw new Error(`TX Repositório não mockado: ${entity?.name}`);
        }),
      };
      return cb(txManager);
    });

    const req = {
      user: { userId: 'kiosk-user', perfilId: 'perfil-adm', plantaId: 'planta-1' },
      body: {
        ordemTesteId: ordemId,
        setorId: setorCosturaId,
        tipoInspecao: TipoInspecao.SAIDA_SETOR,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        resultado: ResultadoInspecao.APROVADO,
        codigoCrachao: 'CRACHA-999',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createInspecao(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
  });
});

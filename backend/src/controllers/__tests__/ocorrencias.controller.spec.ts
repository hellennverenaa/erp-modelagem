import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Anexo } from '../../entities/Anexo';
import { OcorrenciaProducao } from '../../entities/OcorrenciaProducao';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { Rastreamento, RastreamentoStatus } from '../../entities/Rastreamento';
import { Setor } from '../../entities/Setor';
import { OcorrenciasController } from '../ocorrencias.controller';
import { criarOcorrenciaBodySchema } from '../../schemas/ocorrencias.schema';
import { webSocketService } from '../../services/websocket.service';
import * as routeIntegrity from '../../services/route-integrity.service';
import * as ordemPecas from '../../services/ordem-pecas.service';
import * as auditoria from '../../services/auditoria.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
    manager: {},
  },
}));

vi.mock('../../services/rbac.service', () => ({
  usuarioPodeInterromperSla: vi.fn().mockResolvedValue(true),
  perfilPossuiPermissao: vi.fn().mockResolvedValue(true),
  perfilPossuiAlgumaPermissao: vi.fn().mockResolvedValue(true),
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
  } as unknown as Response;
}

describe('OcorrenciasController - peças afetadas e contexto', () => {
  const ordemId = '11111111-1111-4111-8111-111111111111';
  const setorId = '22222222-2222-4222-8222-222222222222';
  const modeloId = '33333333-3333-4333-8333-333333333333';
  const plantaId = '44444444-4444-4444-8444-444444444444';
  const peca1Id = '55555555-5555-4555-8555-555555555551';
  const peca2Id = '55555555-5555-4555-8555-555555555552';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getPecasContexto filtra peças pelo subsetor efetivo (incluindo pecasRemanejadas) em setor de corte', async () => {
    const tipoBalancimId = '66666666-6666-4666-8666-666666666661';
    const tipoLectraId = '66666666-6666-4666-8666-666666666662';
    const subBalancimId = '77777777-7777-4777-8777-777777777771';
    const subLectraId = '77777777-7777-4777-8777-777777777772';

    const pecasMock = [
      {
        id: peca1Id,
        nome: 'GÁSPEA',
        modeloId,
        setorCorteOpcaoId: subLectraId,
        catalogoPeca: { numero: '010' },
        setorCorteOpcao: { id: subLectraId, label: 'Lectra' },
      },
      {
        id: peca2Id,
        nome: 'LINGUETA',
        modeloId,
        setorCorteOpcaoId: subBalancimId,
        catalogoPeca: { numero: '020' },
        setorCorteOpcao: { id: subBalancimId, label: 'Balancim' },
      },
    ];

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: ordemId,
            modeloId,
            plantaId,
            status: OrdemTesteStatus.EM_CORTE,
            pecasRemanejadas: { [peca1Id]: subBalancimId },
          }),
        } as any;
      }
      if (entity === Setor) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: setorId,
            plantaId,
            nome: 'Corte Balancim',
            tipoOpcaoId: tipoBalancimId,
            ativo: true,
          }),
        } as any;
      }
      if (entity === Peca) {
        return {
          find: vi.fn().mockResolvedValue(pecasMock),
        } as any;
      }
      if (entity === ConfigOpcao) {
        return {
          findOne: vi.fn().mockResolvedValue({ id: tipoBalancimId, valor: 'CORTE_BALANCIM' }),
          find: vi.fn().mockResolvedValue([{ id: subBalancimId, label: 'Balancim' }]),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    vi.spyOn(ordemPecas, 'mapearSubsetoresParaTiposDeSetor').mockResolvedValue(
      new Map([
        [subBalancimId, tipoBalancimId],
        [subLectraId, tipoLectraId],
      ]),
    );

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'OPERADOR', plantaId },
      query: { ordemTesteId: ordemId, setorId },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getPecasContexto(req, res);

    expect(res.json).toHaveBeenCalledWith({
      ordemTesteId: ordemId,
      setorId,
      setorNome: 'Corte Balancim',
      filtradoPorSetorCorte: true,
      pecas: [
        { id: peca1Id, nome: 'GÁSPEA', numero: '010', setorCorteLabel: 'Balancim' },
        { id: peca2Id, nome: 'LINGUETA', numero: '020', setorCorteLabel: 'Balancim' },
      ],
    });
  });

  it('getPecasContexto retorna todas as peças do modelo para seleção opcional em setor geral', async () => {
    const tipoCosturaId = '66666666-6666-4666-8666-666666666663';

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: ordemId,
            modeloId,
            plantaId,
            status: OrdemTesteStatus.COSTURA,
            pecasRemanejadas: null,
          }),
        } as any;
      }
      if (entity === Setor) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: setorId,
            plantaId,
            nome: 'Costura',
            tipoOpcaoId: tipoCosturaId,
            ativo: true,
          }),
        } as any;
      }
      if (entity === Peca) {
        return {
          find: vi.fn().mockResolvedValue([
            {
              id: peca1Id,
              nome: 'BIQUEIRA',
              modeloId,
              setorCorteOpcaoId: null,
              catalogoPeca: { numero: '005' },
              setorCorteOpcao: null,
            },
          ]),
        } as any;
      }
      if (entity === ConfigOpcao) {
        return {
          findOne: vi.fn().mockResolvedValue({ id: tipoCosturaId, valor: 'COSTURA' }),
          find: vi.fn().mockResolvedValue([]),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'OPERADOR', plantaId },
      query: { ordemTesteId: ordemId, setorId },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getPecasContexto(req, res);

    expect(res.json).toHaveBeenCalledWith({
      ordemTesteId: ordemId,
      setorId,
      setorNome: 'Costura',
      filtradoPorSetorCorte: false,
      pecas: [{ id: peca1Id, nome: 'BIQUEIRA', numero: '005', setorCorteLabel: null }],
    });
  });

  it('getPecasContexto retorna 403 em acesso cross-planta e 404 quando ordem não existe', async () => {
    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: ordemId,
            modeloId,
            plantaId: '99999999-9999-4999-8999-999999999999',
            status: OrdemTesteStatus.COSTURA,
          }),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    const controller = new OcorrenciasController();
    const reqCross = {
      user: { userId: 'usr-1', perfilNome: 'OPERADOR', plantaId },
      query: { ordemTesteId: ordemId, setorId },
    } as unknown as Request;
    const resCross = criarResponseMock();

    await controller.getPecasContexto(reqCross, resCross);
    expect(resCross.status).toHaveBeenCalledWith(403);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return { findOne: vi.fn().mockResolvedValue(null) } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    const resNotFound = criarResponseMock();
    await controller.getPecasContexto(reqCross, resNotFound);
    expect(resNotFound.status).toHaveBeenCalledWith(404);
    expect(resNotFound.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ORDEM_NOT_FOUND' }));
  });

  it('createOcorrencia persiste pecasAfetadas quando pecasAfetadasIds válidos são enviados', async () => {
    const savedEntities: OcorrenciaProducao[] = [];

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return {
          findOneBy: vi.fn().mockResolvedValue({
            id: ordemId,
            modeloId,
            plantaId,
            codigoBarras: 'OP-100',
            status: OrdemTesteStatus.EM_CORTE,
            pecasRemanejadas: null,
          }),
        } as any;
      }
      if (entity === Setor) {
        return {
          findOneBy: vi.fn().mockResolvedValue({
            id: setorId,
            plantaId,
            nome: 'Corte Balancim',
            ativo: true,
          }),
        } as any;
      }
      if (entity === Peca) {
        return {
          find: vi.fn().mockResolvedValue([
            {
              id: peca1Id,
              nome: 'GÁSPEA',
              modeloId,
              setorCorteOpcaoId: 'sub-1',
              catalogoPeca: { numero: '010' },
              setorCorteOpcao: { id: 'sub-1', label: 'Balancim' },
            },
          ]),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(true);
    vi.spyOn(auditoria, 'registrarAuditoria').mockResolvedValue(undefined as any);

    const managerMock: any = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === OcorrenciaProducao) {
          return {
            save: vi.fn(async (oc: OcorrenciaProducao) => {
              oc.id = '88888888-8888-4888-8888-888888888888';
              savedEntities.push(oc);
              return oc;
            }),
          };
        }
        throw new Error(`Repositório não mockado na transação: ${String(entity)}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'Admin', usuario: 'admin', plantaId },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      body: {
        ordemTesteId: ordemId,
        setorId,
        titulo: 'Navalha sem corte',
        descricao: 'Peça rasgando no corte do balancim',
        tipoOcorrencia: 'GARGALO_MAQUINA',
        gravidade: 'ALTA',
        interrompeSla: false,
        pecasAfetadasIds: [peca1Id, peca1Id],
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createOcorrencia(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(savedEntities[0].pecasAfetadas).toEqual([
      { id: peca1Id, nome: 'GÁSPEA', numero: '010', setorCorte: 'Balancim' },
    ]);
  });

  it('createOcorrencia rejeita 400 PECA_CONTEXTO_INVALIDA quando peça não pertence ao modelo da ordem', async () => {
    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return {
          findOneBy: vi.fn().mockResolvedValue({
            id: ordemId,
            modeloId,
            plantaId,
            codigoBarras: 'OP-100',
            status: OrdemTesteStatus.EM_CORTE,
          }),
        } as any;
      }
      if (entity === Setor) {
        return {
          findOneBy: vi.fn().mockResolvedValue({
            id: setorId,
            plantaId,
            nome: 'Corte Balancim',
            ativo: true,
          }),
        } as any;
      }
      if (entity === Peca) {
        return { find: vi.fn().mockResolvedValue([]) } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(true);

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'Admin', usuario: 'admin', plantaId },
      body: {
        ordemTesteId: ordemId,
        setorId,
        titulo: 'Falta material',
        descricao: 'Material indisponível no setor',
        tipoOcorrencia: 'FALTA_MATERIAL',
        gravidade: 'MEDIA',
        pecasAfetadasIds: [peca1Id],
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createOcorrencia(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'PECA_CONTEXTO_INVALIDA' }));
  });

  it('createOcorrencia vincula rastreamento ativo para pausa de SLA, salva anexo na transação e emite WebSocket por plantaId', async () => {
    const rastreamentoId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const savedOcorrencias: OcorrenciaProducao[] = [];
    const savedAnexos: Anexo[] = [];

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === OrdemTeste) {
        return {
          findOneBy: vi.fn().mockResolvedValue({
            id: ordemId,
            modeloId,
            plantaId,
            codigoBarras: 'OP-200',
            status: OrdemTesteStatus.EM_CORTE,
            pecasRemanejadas: null,
          }),
        } as any;
      }
      if (entity === Rastreamento) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: rastreamentoId,
            createdAt: new Date('2026-12-08T09:00:00Z'),
            status: RastreamentoStatus.EM_PROCESSO,
          }),
        } as any;
      }
      if (entity === Setor) {
        return {
          findOneBy: vi.fn().mockResolvedValue({
            id: setorId,
            plantaId,
            nome: 'Corte Balancim',
            ativo: true,
          }),
        } as any;
      }
      if (entity === Peca) {
        return {
          find: vi.fn().mockResolvedValue([
            {
              id: peca1Id,
              nome: 'GÁSPEA',
              modeloId,
              setorCorteOpcaoId: 'sub-1',
              catalogoPeca: { numero: '010' },
              setorCorteOpcao: { id: 'sub-1', label: 'Balancim' },
            },
          ]),
        } as any;
      }
      throw new Error(`Repositório não mockado: ${String(entity)}`);
    });

    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(true);
    const auditSpy = vi.spyOn(auditoria, 'registrarAuditoria').mockResolvedValue(undefined as any);

    const managerMock: any = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === OcorrenciaProducao) {
          return {
            save: vi.fn(async (oc: OcorrenciaProducao) => {
              oc.id = '88888888-8888-4888-8888-888888888889';
              savedOcorrencias.push(oc);
              return oc;
            }),
          };
        }
        if (entity === Anexo) {
          return {
            save: vi.fn(async (anexo: Anexo) => {
              anexo.id = '99999999-9999-4999-8999-999999999991';
              savedAnexos.push(anexo);
              return anexo;
            }),
          };
        }
        throw new Error(`Repositório não mockado na transação: ${String(entity)}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'Admin', usuario: 'admin', plantaId },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      file: {
        originalname: 'evidencia.jpg',
        filename: '17000000-evidencia.jpg',
        mimetype: 'image/jpeg',
        size: 1024,
        path: '/tmp/17000000-evidencia.jpg',
      },
      body: {
        ordemTesteId: ordemId,
        setorId,
        titulo: 'Faca quebrada',
        descricao: 'Parada imediata por quebra de faca na máquina',
        tipoOcorrencia: 'GARGALO_MAQUINA',
        gravidade: 'CRITICA',
        interrompeSla: true,
        pecasAfetadasIds: [peca1Id],
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createOcorrencia(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(savedOcorrencias[0].rastreamentoId).toBe(rastreamentoId);
    expect(savedOcorrencias[0].interrompeSla).toBe(true);
    expect(savedAnexos).toHaveLength(1);
    expect(savedAnexos[0].caminhoArquivo).toBe('uploads/17000000-evidencia.jpg');
    expect(auditSpy).toHaveBeenCalledWith(
      managerMock,
      expect.objectContaining({
        plantaId,
        acao: 'OCORRENCIA_REGISTRADA',
        dadosNovos: expect.objectContaining({
          evidenciaUrl: 'uploads/17000000-evidencia.jpg',
        }),
      }),
    );
    expect(webSocketService.emit).toHaveBeenCalledWith(
      'gargalo:update',
      expect.objectContaining({ action: 'create' }),
      plantaId,
    );
    expect(webSocketService.emit).toHaveBeenCalledWith(
      'dashboard:update',
      expect.objectContaining({ action: 'ocorrencia:criada', ordemTesteId: ordemId }),
      plantaId,
    );
    expect(webSocketService.emit).toHaveBeenCalledWith(
      'ordem:atualizada',
      expect.objectContaining({ ordemTesteId: ordemId, acao: 'OCORRENCIA_REGISTRADA' }),
      plantaId,
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        evidenciaUrl: 'uploads/17000000-evidencia.jpg',
      }),
    );
  });

  it('criarOcorrenciaBodySchema normaliza campos de FormData (boolean e JSON array de peças)', () => {
    const parsed = criarOcorrenciaBodySchema.parse({
      ordemTesteId: ordemId,
      setorId,
      titulo: 'Falta de matriz',
      descricao: 'Aguardando chegada da matriz correta',
      tipoOcorrencia: 'FALTA_MATERIAL',
      gravidade: 'ALTA',
      interrompeSla: 'true',
      pecasAfetadasIds: JSON.stringify([peca1Id, peca2Id]),
    });

    expect(parsed.interrompeSla).toBe(true);
    expect(parsed.pecasAfetadasIds).toEqual([peca1Id, peca2Id]);
  });
});

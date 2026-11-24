import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrackingStateMachine } from '../tracking-state-machine.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Setor } from '../../entities/Setor';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Inspecao } from '../../entities/Inspecao';
import { TipoExecucao } from '../../entities/RotaModelo';
import * as routeIntegrity from '../route-integrity.service';

describe('TrackingStateMachine - Validações e Regras de Negócio da Bipagem', () => {
  let stateMachine: TrackingStateMachine;
  let mockManager: any;
  let mockTicketRepo: any;
  let mockSetorRepo: any;
  let mockOrdemRepo: any;
  let mockRastreamentoRepo: any;
  let mockConfigOpcaoRepo: any;
  let mockInspecaoRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockTicketRepo = { findOne: vi.fn() };
    mockSetorRepo = { findOne: vi.fn() };
    mockOrdemRepo = { findOne: vi.fn() };
    mockRastreamentoRepo = {
      findOne: vi.fn(),
      createQueryBuilder: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'rastreamento-criado-uuid' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };
    mockConfigOpcaoRepo = { findOne: vi.fn() };
    mockInspecaoRepo = { findOne: vi.fn() };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TicketSetor) return mockTicketRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Rastreamento) return mockRastreamentoRepo;
        if (entity === ConfigOpcao) return mockConfigOpcaoRepo;
        if (entity === Inspecao) return mockInspecaoRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    stateMachine = new TrackingStateMachine();
  });

  describe('validarCodigoTicket', () => {
    it('deve lançar erro 404 se o ticket não for encontrado', async () => {
      mockTicketRepo.findOne.mockResolvedValue(null);

      await expect(
        stateMachine.validarCodigoTicket('TCK-123', 'ordem-1', 'setor-1', TipoLote.LOTE_PRINCIPAL, mockManager)
      ).rejects.toMatchObject({
        code: 'TICKET_SETOR_NOT_FOUND',
        statusCode: 404,
      });
    });

    it('deve lançar erro 400 se o ticket pertencer a outra ordem ou setor', async () => {
      mockTicketRepo.findOne.mockResolvedValue({
        ordemTesteId: 'ordem-OUTRA',
        setorId: 'setor-1',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
      });

      await expect(
        stateMachine.validarCodigoTicket('TCK-123', 'ordem-1', 'setor-1', TipoLote.LOTE_PRINCIPAL, mockManager)
      ).rejects.toMatchObject({
        code: 'TICKET_CONTEXTO_INVALIDO',
        statusCode: 400,
      });
    });
  });

  describe('validarEntrada', () => {
    it('deve rejeitar se o setor estiver inativo', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-1', ativo: false });

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-1', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'SETOR_INATIVO',
        statusCode: 409,
      });
    });

    it('deve rejeitar se a ordem estiver AGUARDANDO_MODELAGEM', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-1', ativo: true });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      });

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-1', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'MODELAGEM_REQUIRED',
        statusCode: 409,
      });
    });

    it('deve rejeitar se o setor não pertencer à rota nem ao corte', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-desconhecido', ativo: true, tipoOpcaoId: 'opt-x' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [{ setorId: 's-outro', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any],
      });

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-desconhecido', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'ROTA_INVALIDA',
        statusCode: 403,
      });
    });

    it('deve barrar retrocesso se lote já avançou para etapas subsequentes', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-corte', ativo: true, tipoOpcaoId: 'opt-corte' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
          { setorId: 's-costura', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue({ id: 'r-costura-ja-entrou' }),
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-corte', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'RETROCESSO_BLOQUEADO',
        statusCode: 400,
      });
    });

    it('deve barrar anti-teletransporte se setor anterior não concluiu saída', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-costura', ativo: true, tipoOpcaoId: 'opt-costura' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
          { setorId: 's-costura', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null), // sem retrocesso
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      // Setor anterior (Corte) não concluiu saída
      mockRastreamentoRepo.findOne.mockResolvedValue(null);

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-costura', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'SEQUENCIA_INVALIDA',
        statusCode: 403,
      });
    });

    it('deve retornar registro pendente se entrada for pré-criada (dataEntrada === null)', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-corte', ativo: true, tipoOpcaoId: 'opt-corte' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.CONFERENCIA_INICIAL,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      const registroPendente = { id: 'r-pendente', dataEntrada: null, status: RastreamentoStatus.EM_PROCESSO };
      mockRastreamentoRepo.findOne.mockResolvedValue(registroPendente);

      const res = await stateMachine.validarEntrada(
        { ordemTesteId: 'ord-1', setorId: 's-corte', tipoLote: TipoLote.LOTE_PRINCIPAL },
        mockManager
      );

      expect(res.registroPendente).toBe(registroPendente);
    });
  });

  describe('validarSaida', () => {
    it('deve rejeitar se não houver registro prévio de entrada (saída sem entrada)', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-1', ativo: true, tipoOpcaoId: 'opt-1' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [{ setorId: 's-1', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any],
      });

      mockRastreamentoRepo.findOne
        .mockResolvedValueOnce(null) // rastreamentoConcluido
        .mockResolvedValueOnce(null); // rastreamentoAtivo

      await expect(
        stateMachine.validarSaida(
          { ordemTesteId: 'ord-1', setorId: 's-1', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'SAIDA_SEM_ENTRADA',
        statusCode: 400,
      });
    });
  });

  describe('calcularSla', () => {
    it('deve calcular tempo de permanência e descontar intervalos de pausas com interrompeSla = true', () => {
      const entrada = new Date('2026-11-17T10:00:00Z');
      const saida = new Date('2026-11-17T11:00:00Z'); // 60 minutos brutos

      const ocorrencias: any[] = [
        {
          dataOcorrencia: new Date('2026-11-17T10:15:00Z'),
          dataResolucao: new Date('2026-11-17T10:35:00Z'), // 20 min pausado
          interrompeSla: true,
        },
      ];

      const sla = stateMachine.calcularSla(entrada, saida, ocorrencias);

      expect(sla.tempoTotalMin).toBe(60);
      expect(sla.tempoPausadoMin).toBe(20);
      expect(sla.tempoPermanenciaMin).toBe(60);
      expect(sla.ocorrenciasPausadoras).toBe(1);
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrackingStateMachine } from '../tracking-state-machine.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Setor } from '../../entities/Setor';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { ConfiguracaoSistema } from '../../entities/ConfiguracaoSistema';
import { Inspecao, ResultadoInspecao } from '../../entities/Inspecao';
import { TransicaoFluxo } from '../../entities/TransicaoFluxo';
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
  let mockConfigSistemaRepo: any;
  let mockTransicaoFluxoRepo: any;
  let mockInspecaoRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockTicketRepo = { findOne: vi.fn() };
    mockSetorRepo = { findOne: vi.fn(), find: vi.fn().mockResolvedValue([]) };
    mockOrdemRepo = { findOne: vi.fn() };
    mockRastreamentoRepo = {
      findOne: vi.fn(),
      find: vi.fn().mockResolvedValue([]),
      createQueryBuilder: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'rastreamento-criado-uuid' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };
    mockConfigOpcaoRepo = { findOne: vi.fn(), find: vi.fn().mockResolvedValue([]) };
    mockConfigSistemaRepo = { find: vi.fn().mockResolvedValue([]) };
    mockTransicaoFluxoRepo = { find: vi.fn().mockResolvedValue([]) };
    mockInspecaoRepo = { findOne: vi.fn(), find: vi.fn().mockResolvedValue([]) };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TicketSetor) return mockTicketRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Rastreamento) return mockRastreamentoRepo;
        if (entity === ConfigOpcao) return mockConfigOpcaoRepo;
        if (entity === ConfiguracaoSistema) return mockConfigSistemaRepo;
        if (entity === TransicaoFluxo) return mockTransicaoFluxoRepo;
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
      mockSetorRepo.findOne
        .mockResolvedValueOnce({ id: 's-costura', nome: 'Costura', ativo: true, tipoOpcaoId: 'opt-costura' })
        .mockResolvedValueOnce({ id: 's-corte', nome: 'Corte Ponte' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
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
      mockRastreamentoRepo.find.mockResolvedValue([]);

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-costura', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'SEQUENCIA_INVALIDA',
        statusCode: 400,
      });
    });

    it('(a) deve bloquear entrada na Etapa 2 (Corte Ponte) quando setor paralelo na Etapa 1 (Navalha) estiver pendente', async () => {
      mockSetorRepo.findOne.mockResolvedValueOnce({
        id: 's-corte-ponte',
        nome: 'Corte Ponte',
        ativo: true,
        tipoOpcaoId: 'opt-corte',
      });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.CONFERENCIA_INICIAL,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-almox', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, setor: { id: 's-almox', nome: 'Almoxarifado da Modelagem', tipoOpcaoId: 'opt-almox' } } as any,
          { setorId: 's-telas', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, setor: { id: 's-telas', nome: 'Telas', tipoOpcaoId: 'opt-telas' } } as any,
          { setorId: 's-navalha', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, setor: { id: 's-navalha', nome: 'Navalha', tipoOpcaoId: 'opt-navalha' } } as any,
          { setorId: 's-corte-ponte', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-corte-ponte', nome: 'Corte Ponte', tipoOpcaoId: 'opt-corte' } } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      // Almoxarifado e Telas concluídos; Navalha ainda pendente
      mockRastreamentoRepo.find.mockResolvedValue([
        { setorId: 's-almox', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
        { setorId: 's-telas', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
      ]);

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-corte-ponte', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'SEQUENCIA_INVALIDA',
        statusCode: 400,
        message: 'Não é possível iniciar Corte Ponte: o setor Navalha (Etapa 1) ainda não teve saída registrada.',
      });
    });

    it('não deve bloquear entrada em setor paralelo da mesma etapa por RETROCESSO_BLOQUEADO', async () => {
      mockSetorRepo.findOne.mockResolvedValueOnce({
        id: 's-navalha',
        nome: 'Navalha',
        ativo: true,
        tipoOpcaoId: 'opt-navalha',
      });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.CONFERENCIA_INICIAL,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-almox', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO } as any,
          { setorId: 's-navalha', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO } as any,
        ],
      });

      mockRastreamentoRepo.findOne.mockResolvedValue(null);

      const res = await stateMachine.validarEntrada(
        { ordemTesteId: 'ord-1', setorId: 's-navalha', tipoLote: TipoLote.LOTE_PRINCIPAL },
        mockManager
      );

      expect(mockRastreamentoRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(res.ordemSetorAtual).toBe(1);
    });

    it('(b) deve bloquear entrada na Etapa 3 (Costura) sem aprovação da Qualidade quando QUALIDADE_CHECKLIST_BLOQUEANTE estiver ativo', async () => {
      mockSetorRepo.findOne.mockResolvedValueOnce({
        id: 's-costura',
        nome: 'Costura',
        ativo: true,
        tipoOpcaoId: 'opt-costura',
      });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-almox', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-almox', nome: 'Almoxarifado', tipoOpcaoId: 'opt-almox' } } as any,
          { setorId: 's-corte-ponte', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-corte-ponte', nome: 'Corte Ponte', tipoOpcaoId: 'opt-corte' } } as any,
          { setorId: 's-costura', ordem: 3, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-costura', nome: 'Costura', tipoOpcaoId: 'opt-costura' } } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      // Etapas 1 e 2 já tiveram saída registrada na produção
      mockRastreamentoRepo.find.mockResolvedValue([
        { setorId: 's-almox', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
        { setorId: 's-corte-ponte', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
      ]);

      mockConfigSistemaRepo.find.mockResolvedValue([
        { chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE', escopo: 'global', valorJson: true, ativo: true },
      ]);
      mockConfigOpcaoRepo.find.mockResolvedValue([
        { id: 'opt-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 'opt-corte', valor: 'CORTE_PONTE' },
      ]);
      // Nenhuma inspeção aprovada para Corte Ponte
      mockInspecaoRepo.find.mockResolvedValue([]);

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-costura', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'AGUARDANDO_INSPECAO_QUALIDADE',
        statusCode: 400,
        message: 'Aguardando aprovação da Inspeção de Qualidade na etapa Corte Ponte.',
      });
    });

    it('(c) deve liberar entrada na Etapa 3 (Costura) após aprovação da Qualidade na etapa anterior', async () => {
      mockSetorRepo.findOne.mockResolvedValueOnce({
        id: 's-costura',
        nome: 'Costura',
        ativo: true,
        tipoOpcaoId: 'opt-costura',
      });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-almox', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-almox', nome: 'Almoxarifado', tipoOpcaoId: 'opt-almox' } } as any,
          { setorId: 's-corte-ponte', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-corte-ponte', nome: 'Corte Ponte', tipoOpcaoId: 'opt-corte' } } as any,
          { setorId: 's-costura', ordem: 3, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-costura', nome: 'Costura', tipoOpcaoId: 'opt-costura' } } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      mockRastreamentoRepo.find.mockResolvedValue([
        { setorId: 's-almox', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
        { setorId: 's-corte-ponte', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
      ]);
      mockConfigSistemaRepo.find.mockResolvedValue([
        { chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE', escopo: 'global', valorJson: true, ativo: true },
      ]);
      mockConfigOpcaoRepo.find.mockResolvedValue([
        { id: 'opt-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 'opt-corte', valor: 'CORTE_PONTE' },
      ]);
      mockInspecaoRepo.find.mockResolvedValue([
        { id: 'insp-1', setorId: 's-corte-ponte', resultado: ResultadoInspecao.APROVADO, dataInspecao: new Date() },
      ]);
      mockRastreamentoRepo.findOne.mockResolvedValue(null);

      const res = await stateMachine.validarEntrada(
        { ordemTesteId: 'ord-1', setorId: 's-costura', tipoLote: TipoLote.LOTE_PRINCIPAL },
        mockManager
      );

      expect(res.ordemSetorAtual).toBe(3);
      expect(res.setor.id).toBe('s-costura');
    });

    it('deve bloquear entrada na etapa seguinte quando etapa opcional (obrigatorio: false) já foi executada sem aprovação da Qualidade', async () => {
      mockSetorRepo.findOne.mockResolvedValueOnce({
        id: 's-apoio',
        nome: 'Apoio',
        ativo: true,
        tipoOpcaoId: 'opt-apoio',
      });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
        modelo: { pecas: [] },
      });

      vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
      vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
        versao: 1,
        etapas: [
          { setorId: 's-corte-ponte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-corte-ponte', nome: 'Corte Ponte', tipoOpcaoId: 'opt-corte' } } as any,
          { setorId: 's-serigrafia', ordem: 2, obrigatorio: false, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-serigrafia', nome: 'Serigrafia', tipoOpcaoId: 'opt-serigrafia' } } as any,
          { setorId: 's-apoio', ordem: 3, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, setor: { id: 's-apoio', nome: 'Apoio', tipoOpcaoId: 'opt-apoio' } } as any,
        ],
      });

      const qbRetrocessoMock: any = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      };
      mockRastreamentoRepo.createQueryBuilder.mockReturnValue(qbRetrocessoMock);

      // Corte Ponte e Serigrafia (opcional) já concluíram saída
      mockRastreamentoRepo.find.mockResolvedValue([
        { setorId: 's-corte-ponte', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
        { setorId: 's-serigrafia', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
      ]);
      mockConfigSistemaRepo.find.mockResolvedValue([
        { chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE', escopo: 'global', valorJson: true, ativo: true },
      ]);
      mockConfigOpcaoRepo.find.mockResolvedValue([
        { id: 'opt-corte', valor: 'CORTE_PONTE' },
        { id: 'opt-serigrafia', valor: 'SERIGRAFIA' },
      ]);
      // Corte Ponte aprovado, mas Serigrafia sem aprovação da Qualidade
      mockInspecaoRepo.find.mockResolvedValue([
        { id: 'insp-corte', setorId: 's-corte-ponte', resultado: ResultadoInspecao.APROVADO, dataInspecao: new Date() },
      ]);

      await expect(
        stateMachine.validarEntrada(
          { ordemTesteId: 'ord-1', setorId: 's-apoio', tipoLote: TipoLote.LOTE_PRINCIPAL },
          mockManager
        )
      ).rejects.toMatchObject({
        code: 'AGUARDANDO_INSPECAO_QUALIDADE',
        statusCode: 400,
        message: 'Aguardando aprovação da Inspeção de Qualidade na etapa Serigrafia.',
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

    it('deve liberar entrada em setor reativado com EM_RETRABALHO e dataEntrada === null sem bloquear por retrocesso ou duplicidade', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-corte', nome: 'Corte Ponte', ativo: true, tipoOpcaoId: 'opt-corte' });
      mockOrdemRepo.findOne.mockResolvedValue({
        id: 'ord-1',
        status: OrdemTesteStatus.EM_CORTE,
        modeloId: 'mod-1',
        plantaId: 'planta-1',
        rotaVersao: 1,
        possuiCaixaTeste: false,
        permitirAvancoParcial: false,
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

      const registroRetrabalho = {
        id: 'r-retrabalho-1',
        dataEntrada: null,
        status: RastreamentoStatus.EM_RETRABALHO,
      };
      mockRastreamentoRepo.findOne.mockResolvedValue(registroRetrabalho);

      const res = await stateMachine.validarEntrada(
        { ordemTesteId: 'ord-1', setorId: 's-corte', tipoLote: TipoLote.LOTE_PRINCIPAL },
        mockManager
      );

      expect(res.registroPendente).toBe(registroRetrabalho);
      expect(mockRastreamentoRepo.createQueryBuilder).not.toHaveBeenCalled();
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

    it('deve permitir saída quando o último rastreamento do setor estiver EM_RETRABALHO com dataEntrada preenchida', async () => {
      mockSetorRepo.findOne.mockResolvedValue({ id: 's-corte', nome: 'Corte Ponte', ativo: true, tipoOpcaoId: 'opt-corte' });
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
        etapas: [{ setorId: 's-corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any],
      });

      const rastreamentoRetrabalho = {
        id: 'r-retrabalho-ativo',
        ordemTesteId: 'ord-1',
        setorId: 's-corte',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        status: RastreamentoStatus.EM_RETRABALHO,
        dataEntrada: new Date('2026-12-07T10:00:00Z'),
        dataSaida: null,
      };
      mockRastreamentoRepo.findOne.mockResolvedValue(rastreamentoRetrabalho);
      mockConfigOpcaoRepo.find.mockResolvedValue([{ id: 'opt-corte', valor: 'CORTE_PONTE' }]);
      mockConfigSistemaRepo.find.mockResolvedValue([
        { chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE', escopo: 'global', valorJson: true, ativo: true },
      ]);
      mockInspecaoRepo.findOne.mockResolvedValue(null);

      const res = await stateMachine.validarSaida(
        { ordemTesteId: 'ord-1', setorId: 's-corte', tipoLote: TipoLote.LOTE_PRINCIPAL },
        mockManager
      );

      expect(res.rastreamento).toBe(rastreamentoRetrabalho);
      expect(res.aguardandoQualidade).toBe(true);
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
      expect(sla.tempoBrutoMin).toBe(60);
      expect(sla.tempoPausadoMin).toBe(20);
      expect(sla.tempoLiquidoMin).toBe(40);
      expect(sla.tempoPermanenciaMin).toBe(60);
      expect(sla.ocorrenciasPausadoras).toBe(1);
    });

    it('deve mesclar intervalos sobrepostos de pausa sem contar o mesmo minuto duas vezes', () => {
      const entrada = new Date('2026-11-17T10:00:00Z');
      const saida = new Date('2026-11-17T11:00:00Z'); // 60 min brutos

      const ocorrencias: any[] = [
        {
          dataOcorrencia: new Date('2026-11-17T10:10:00Z'),
          dataResolucao: new Date('2026-11-17T10:30:00Z'), // 20 min
          interrompeSla: true,
        },
        {
          dataOcorrencia: new Date('2026-11-17T10:20:00Z'),
          dataResolucao: new Date('2026-11-17T10:40:00Z'), // sobrepõe 10 min -> união 10:10..10:40 = 30 min
          interrompeSla: true,
        },
      ];

      const sla = stateMachine.calcularSla(entrada, saida, ocorrencias);

      expect(sla.tempoBrutoMin).toBe(60);
      expect(sla.tempoPausadoMin).toBe(30);
      expect(sla.tempoLiquidoMin).toBe(30);
      expect(sla.ocorrenciasPausadoras).toBe(2);
    });
  });
});

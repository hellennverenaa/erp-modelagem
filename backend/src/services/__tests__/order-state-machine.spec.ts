import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  OrderStateMachine,
  TransicaoInvalidaError,
  PreCondicaoChecklistError,
  PreCondicaoDivergenciaError,
  PermissaoInsuficienteTransicaoError,
} from '../order-state-machine.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Modelo, ModeloStatus } from '../../entities/Modelo';
import { TransicaoFluxo } from '../../entities/TransicaoFluxo';
import { Checklist } from '../../entities/Checklist';
import { Divergencia } from '../../entities/Divergencia';
import * as rbacModule from '../rbac.service';
import { webSocketService } from '../websocket.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    manager: {
      getRepository: vi.fn(),
    },
    transaction: vi.fn(),
  },
}));

vi.mock('../websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
  },
}));

describe('OrderStateMachine - Ciclo de Vida da Ordem e Regras de Transição', () => {
  let stateMachine: OrderStateMachine;
  let mockTransicaoRepo: any;
  let mockOrdemRepo: any;
  let mockModeloRepo: any;
  let mockChecklistRepo: any;
  let mockDivergenciaRepo: any;
  let mockManager: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockTransicaoRepo = {
      find: vi.fn(),
      createQueryBuilder: vi.fn(),
    };

    mockOrdemRepo = {
      findOne: vi.fn(),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockModeloRepo = {
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };

    mockChecklistRepo = {
      findOne: vi.fn(),
    };

    mockDivergenciaRepo = {
      count: vi.fn(),
    };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TransicaoFluxo) return mockTransicaoRepo;
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Modelo) return mockModeloRepo;
        if (entity === Checklist) return mockChecklistRepo;
        if (entity === Divergencia) return mockDivergenciaRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    stateMachine = new OrderStateMachine();
  });

  describe('listarProximasTransicoes', () => {
    it('deve listar transições ativas ordenadas por ordem', async () => {
      const mockTransicoes = [
        { id: '1', statusOrigem: 'EM_CORTE', statusDestino: 'INSPECAO_QUALIDADE', ordem: 1 },
      ];
      mockTransicaoRepo.find.mockResolvedValue(mockTransicoes);

      const res = await stateMachine.listarProximasTransicoes('EM_CORTE', mockManager);

      expect(res).toEqual(mockTransicoes);
      expect(mockTransicaoRepo.find).toHaveBeenCalledWith({
        where: { statusOrigem: 'EM_CORTE', ativo: true },
        order: { ordem: 'ASC' },
      });
    });
  });

  describe('validarTransicao', () => {
    it('deve lançar TransicaoInvalidaError se a transição não estiver cadastrada', async () => {
      const qbMock: any = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      };
      mockTransicaoRepo.createQueryBuilder.mockReturnValue(qbMock);

      const ordem: any = { id: 'ordem-1', status: 'AGUARDANDO_MODELAGEM' };

      await expect(
        stateMachine.validarTransicao(
          ordem,
          'LIBERADO_PRODUCAO',
          'LIBERAR_PCP',
          { usuarioId: 'usr-1' },
          mockManager
        )
      ).rejects.toThrow(TransicaoInvalidaError);
    });

    it('deve validar permissão RBAC e lançar PermissaoInsuficienteTransicaoError se usuário não tiver permissão', async () => {
      const transicaoMock = {
        id: 't-1',
        statusOrigem: 'AGUARDANDO_MODELAGEM',
        statusDestino: 'AGUARDANDO_MATERIAL',
        acaoNecessaria: 'CONFIGURAR_MODELO',
        permissaoNecessaria: 'EDITAR_MODELOS',
        exigeChecklist: false,
        bloqueiaSeDivergencia: false,
      };

      const qbMock: any = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(transicaoMock),
      };
      mockTransicaoRepo.createQueryBuilder.mockReturnValue(qbMock);

      vi.spyOn(rbacModule, 'perfilPossuiPermissao').mockResolvedValue(false);

      const ordem: any = { id: 'ordem-1', status: 'AGUARDANDO_MODELAGEM' };

      await expect(
        stateMachine.validarTransicao(
          ordem,
          'AGUARDANDO_MATERIAL',
          'CONFIGURAR_MODELO',
          { usuarioId: 'usr-1', perfilId: 'perfil-operador' },
          mockManager
        )
      ).rejects.toThrow(PermissaoInsuficienteTransicaoError);
    });

    it('deve ignorar checagem de permissão quando isAutomacao for true', async () => {
      const transicaoMock = {
        id: 't-1',
        statusOrigem: 'AGUARDANDO_MODELAGEM',
        statusDestino: 'AGUARDANDO_MATERIAL',
        acaoNecessaria: 'CONFIGURAR_MODELO',
        permissaoNecessaria: 'EDITAR_MODELOS',
        exigeChecklist: false,
        bloqueiaSeDivergencia: false,
      };

      const qbMock: any = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(transicaoMock),
      };
      mockTransicaoRepo.createQueryBuilder.mockReturnValue(qbMock);

      const spy = vi.spyOn(rbacModule, 'perfilPossuiPermissao');
      const ordem: any = { id: 'ordem-1', status: 'AGUARDANDO_MODELAGEM' };

      const res = await stateMachine.validarTransicao(
        ordem,
        'AGUARDANDO_MATERIAL',
        'CONFIGURAR_MODELO',
        { usuarioId: 'usr-auto', isAutomacao: true },
        mockManager
      );

      expect(res).toEqual(transicaoMock);
      expect(spy).not.toHaveBeenCalled();
    });

    it('deve lançar PreCondicaoChecklistError se exigeChecklist for true e não houver checklist preenchido', async () => {
      const transicaoMock = {
        id: 't-2',
        statusOrigem: 'EM_CORTE',
        statusDestino: 'INSPECAO_QUALIDADE',
        acaoNecessaria: 'CONCLUIR_CORTE',
        permissaoNecessaria: null,
        exigeChecklist: true,
        bloqueiaSeDivergencia: false,
      };

      const qbMock: any = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(transicaoMock),
      };
      mockTransicaoRepo.createQueryBuilder.mockReturnValue(qbMock);
      mockChecklistRepo.findOne.mockResolvedValue(null);

      const ordem: any = { id: 'ordem-1', status: 'EM_CORTE' };

      await expect(
        stateMachine.validarTransicao(
          ordem,
          'INSPECAO_QUALIDADE',
          'CONCLUIR_CORTE',
          { usuarioId: 'usr-1' },
          mockManager
        )
      ).rejects.toThrow(PreCondicaoChecklistError);
    });

    it('deve lançar PreCondicaoDivergenciaError se bloqueiaSeDivergencia for true e houver divergências abertas', async () => {
      const transicaoMock = {
        id: 't-3',
        statusOrigem: 'AGUARDANDO_RESULTADO_FINAL',
        statusDestino: 'APROVADO',
        acaoNecessaria: 'APROVAR_RESULTADO_FINAL',
        permissaoNecessaria: null,
        exigeChecklist: false,
        bloqueiaSeDivergencia: true,
      };

      const qbMock: any = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(transicaoMock),
      };
      mockTransicaoRepo.createQueryBuilder.mockReturnValue(qbMock);
      mockDivergenciaRepo.count.mockResolvedValue(3); // 3 divergências em aberto

      const ordem: any = { id: 'ordem-1', status: 'AGUARDANDO_RESULTADO_FINAL' };

      await expect(
        stateMachine.validarTransicao(
          ordem,
          'APROVADO',
          'APROVAR_RESULTADO_FINAL',
          { usuarioId: 'usr-1' },
          mockManager
        )
      ).rejects.toThrow(PreCondicaoDivergenciaError);
    });
  });

  describe('executarTransicao', () => {
    it('deve aplicar transição com sucesso, setar liberadoProducao e dataFimReal quando LIBERADO_PRODUCAO', async () => {
      const ordem: any = {
        id: 'ordem-1',
        status: OrdemTesteStatus.APROVADO,
        liberadoProducao: false,
        dataFimReal: null,
      };
      mockOrdemRepo.findOne.mockResolvedValue(ordem);

      const transicaoMock = {
        id: 't-4',
        statusOrigem: 'APROVADO',
        statusDestino: 'LIBERADO_PRODUCAO',
        acaoNecessaria: 'LIBERAR_PCP',
        permissaoNecessaria: null,
        exigeChecklist: false,
        bloqueiaSeDivergencia: false,
      };

      const qbMock: any = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(transicaoMock),
      };
      mockTransicaoRepo.createQueryBuilder.mockReturnValue(qbMock);

      const resultado = await stateMachine.executarTransicao(
        'ordem-1',
        OrdemTesteStatus.LIBERADO_PRODUCAO,
        'LIBERAR_PCP',
        { usuarioId: 'usr-pcp' },
        mockManager
      );

      expect(resultado.status).toBe(OrdemTesteStatus.LIBERADO_PRODUCAO);
      expect(resultado.liberadoProducao).toBe(true);
      expect(resultado.dataFimReal).toBeInstanceOf(Date);
      expect(mockOrdemRepo.save).toHaveBeenCalled();
      expect(mockModeloRepo.update).toHaveBeenCalledWith(
        { id: ordem.modeloId, plantaId: ordem.plantaId },
        { status: ModeloStatus.LIBERADO },
      );
      expect(webSocketService.emit).toHaveBeenCalledWith(
        'ordem:status',
        expect.objectContaining({
          ordemId: 'ordem-1',
          statusNovo: OrdemTesteStatus.LIBERADO_PRODUCAO,
        }),
        undefined,
      );
    });
  });
});

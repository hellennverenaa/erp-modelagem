import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrackingStateMachine } from '../tracking-state-machine.service';
import { AprovacaoFinalService } from '../aprovacao-final.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Modelo, ModeloStatus } from '../../entities/Modelo';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { AprovacaoFinal, ResultadoAprovacao } from '../../entities/AprovacaoFinal';
import { DossieModelo, DossieStatus } from '../../entities/DossieModelo';
import { Divergencia } from '../../entities/Divergencia';
import { Retrabalho } from '../../entities/Retrabalho';
import { Setor } from '../../entities/Setor';
import { Peca } from '../../entities/Peca';
import * as auditoriaService from '../auditoria.service';
import * as dossieService from '../dossie.service';
import * as routeIntegrityService from '../route-integrity.service';
import { webSocketService } from '../websocket.service';

vi.mock('../../utils/post-commit', () => ({
  runWithPostCommit: vi.fn(async (fn: (manager: any, onCommit: (cb: () => void) => void) => Promise<any>) => {
    const callbacks: Array<() => void> = [];
    const manager = (globalThis as any).__TEST_MANAGER__;
    const result = await fn(manager, (cb: () => void) => callbacks.push(cb));
    for (const cb of callbacks) cb();
    return result;
  }),
}));

describe('Ciclo Final da Ordem de Teste', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('TrackingStateMachine.avaliarTransicaoAguardandoResultadoFinal', () => {
    it('transiciona para AGUARDANDO_RESULTADO_FINAL na saída da última etapa do Lote Principal', async () => {
      const ordem = {
        id: 'ordem-1',
        codigoBarras: 'OP-100',
        plantaId: 'planta-1',
        status: OrdemTesteStatus.LABORATORIO,
        rotaSnapshot: {
          versao: 1,
          plantaId: 'planta-1',
          etapas: [
            { setorId: 'setor-1', nome: 'Corte', ordem: 1, obrigatorio: true, tipoExecucao: 'SERIAL', bipagemApenasSaida: false },
            { setorId: 'setor-2', nome: 'Laboratório', ordem: 2, obrigatorio: true, tipoExecucao: 'SERIAL', bipagemApenasSaida: false },
          ],
          slasPorSetor: {},
        },
      } as unknown as OrdemTeste;

      const ordemRepo = {
        save: vi.fn().mockImplementation(async (o) => o),
      };
      const manager = {
        getRepository: vi.fn().mockImplementation((entity) => {
          if (entity === OrdemTeste) return ordemRepo;
          return {};
        }),
      } as any;

      const auditSpy = vi.spyOn(auditoriaService, 'registrarAuditoria').mockResolvedValue({} as any);
      const sm = new TrackingStateMachine();

      const res = await sm.avaliarTransicaoAguardandoResultadoFinal({
        ordem,
        setorId: 'setor-2',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        aguardandoQualidade: false,
        operadorId: 'user-1',
        etapasRotaAtiva: [],
        manager,
      });

      expect(res.transicionou).toBe(true);
      expect(res.statusAnterior).toBe(OrdemTesteStatus.LABORATORIO);
      expect(res.statusNovo).toBe(OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL);
      expect(ordem.status).toBe(OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL);
      expect(ordemRepo.save).toHaveBeenCalledWith(ordem);
      expect(auditSpy).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          acao: 'ORDEM_AGUARDANDO_RESULTADO_FINAL',
          entidadeId: 'ordem-1',
        }),
      );
    });

    it('não transiciona quando aguardandoQualidade for true ou tipoLote for CAIXA_TESTE', async () => {
      const ordem = {
        id: 'ordem-2',
        status: OrdemTesteStatus.LABORATORIO,
        rotaSnapshot: {
          versao: 1,
          plantaId: 'planta-1',
          etapas: [{ setorId: 'setor-2', nome: 'Laboratório', ordem: 2 }],
          slasPorSetor: {},
        },
      } as unknown as OrdemTeste;

      const sm = new TrackingStateMachine();
      const resQualidade = await sm.avaliarTransicaoAguardandoResultadoFinal({
        ordem,
        setorId: 'setor-2',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        aguardandoQualidade: true,
        operadorId: 'user-1',
        etapasRotaAtiva: [],
        manager: {} as any,
      });
      expect(resQualidade.transicionou).toBe(false);

      const resCaixa = await sm.avaliarTransicaoAguardandoResultadoFinal({
        ordem,
        setorId: 'setor-2',
        tipoLote: TipoLote.CAIXA_TESTE,
        aguardandoQualidade: false,
        operadorId: 'user-1',
        etapasRotaAtiva: [],
        manager: {} as any,
      });
      expect(resCaixa.transicionou).toBe(false);
    });
  });

  describe('AprovacaoFinalService.registrarVereditoFinal', () => {
    it('aprova a ordem, marca liberadoProducao = true, dispara dossiê PDF e grava audit_logs', async () => {
      const ordem = {
        id: 'ordem-10',
        codigoBarras: 'OP-2026',
        modeloId: 'modelo-1',
        plantaId: 'planta-1',
        status: OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
        liberadoProducao: false,
        dataFimReal: null,
      } as unknown as OrdemTeste;

      const ordemRepo = {
        findOne: vi.fn().mockResolvedValue(ordem),
        save: vi.fn().mockImplementation(async (o) => o),
      };
      const aprovacaoRepo = {
        create: vi.fn().mockImplementation((d) => ({ id: 'ap-1', ...d })),
        save: vi.fn().mockImplementation(async (d) => d),
      };
      const dossieRepo = {
        findOne: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation((d) => ({ id: 'dos-1', ...d })),
        save: vi.fn().mockImplementation(async (d) => d),
      };

      const modeloRepo = {
        update: vi.fn().mockResolvedValue({ affected: 1 }),
      };

      (globalThis as any).__TEST_MANAGER__ = {
        getRepository: vi.fn((entity) => {
          if (entity === OrdemTeste) return ordemRepo;
          if (entity === Modelo) return modeloRepo;
          if (entity === AprovacaoFinal) return aprovacaoRepo;
          if (entity === DossieModelo) return dossieRepo;
          return {};
        }),
      };

      const auditSpy = vi.spyOn(auditoriaService, 'registrarAuditoria').mockResolvedValue({} as any);
      const triggerSpy = vi.spyOn(dossieService, 'triggerGeracaoDossie').mockResolvedValue('job-1');
      const wsSpy = vi.spyOn(webSocketService, 'emit').mockImplementation(() => undefined as any);

      const service = new AprovacaoFinalService();
      const resultado = await service.registrarVereditoFinal({
        ordemTesteId: 'ordem-10',
        resultado: ResultadoAprovacao.APROVADO,
        justificativa: 'Aprovado em reunião de consenso',
        usuarioId: 'gerente-1',
      });

      expect(resultado.ordem.liberadoProducao).toBe(true);
      expect(resultado.ordem.status).toBe(OrdemTesteStatus.LIBERADO_PRODUCAO);
      expect(modeloRepo.update).toHaveBeenCalledWith(
        { id: 'modelo-1', plantaId: 'planta-1' },
        { status: ModeloStatus.LIBERADO },
      );
      expect(resultado.ordem.dataFimReal).toBeInstanceOf(Date);
      expect(resultado.dossie?.status).toBe(DossieStatus.GERANDO);
      expect(triggerSpy).toHaveBeenCalledWith('dos-1', expect.objectContaining({ ordemTesteId: 'ordem-10' }));
      expect(auditSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ acao: 'VEREDITO_FINAL_REGISTRADO', entidadeId: 'ordem-10' }),
      );
      expect(wsSpy).toHaveBeenCalledWith(
        'ordem:status',
        expect.objectContaining({ statusNovo: OrdemTesteStatus.LIBERADO_PRODUCAO }),
        'planta-1',
      );
    });

    it('reprova a ordem e cria retrabalho cirúrgico retornando para o setor de origem da falha', async () => {
      const ordem = {
        id: 'ordem-20',
        codigoBarras: 'OP-2027',
        modeloId: 'modelo-1',
        plantaId: 'planta-1',
        status: OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
        liberadoProducao: false,
      } as unknown as OrdemTeste;

      const ordemRepo = {
        findOne: vi.fn().mockResolvedValue(ordem),
        save: vi.fn().mockImplementation(async (o) => o),
      };
      const aprovacaoRepo = {
        create: vi.fn().mockImplementation((d) => ({ id: 'ap-2', ...d })),
        save: vi.fn().mockImplementation(async (d) => d),
      };
      const setorRepo = {
        findOne: vi.fn().mockResolvedValue({ id: 'setor-costura', nome: 'Costura', ativo: true, plantaId: 'planta-1' }),
      };
      const rastreamentoRepo = {
        findOne: vi.fn().mockResolvedValue({ setorId: 'setor-lab' }),
        create: vi.fn().mockImplementation((d) => ({ id: 'rast-ret', ...d })),
        save: vi.fn().mockImplementation(async (d) => d),
      };
      const pecaRepo = {
        findOne: vi.fn().mockResolvedValue({ id: 'peca-1' }),
      };
      const divergenciaRepo = {
        create: vi.fn().mockImplementation((d) => ({ id: 'div-1', ...d })),
        save: vi.fn().mockImplementation(async (d) => d),
      };
      const retrabalhoRepo = {
        create: vi.fn().mockImplementation((d) => ({ id: 'ret-1', ...d })),
        save: vi.fn().mockImplementation(async (d) => d),
      };

      const modeloRepo = {
        update: vi.fn().mockResolvedValue({ affected: 1 }),
      };

      (globalThis as any).__TEST_MANAGER__ = {
        getRepository: vi.fn((entity) => {
          if (entity === OrdemTeste) return ordemRepo;
          if (entity === Modelo) return modeloRepo;
          if (entity === AprovacaoFinal) return aprovacaoRepo;
          if (entity === Setor) return setorRepo;
          if (entity === Rastreamento) return rastreamentoRepo;
          if (entity === Peca) return pecaRepo;
          if (entity === Divergencia) return divergenciaRepo;
          if (entity === Retrabalho) return retrabalhoRepo;
          return {};
        }),
      };

      vi.spyOn(routeIntegrityService, 'resolveEffectiveOrderRoute').mockResolvedValue({
        etapas: [
          { setorId: 'setor-costura', nome: 'Costura', ordem: 2 } as any,
          { setorId: 'setor-lab', nome: 'Laboratório', ordem: 3 } as any,
        ],
      } as any);
      vi.spyOn(routeIntegrityService, 'setorPertenceARotaOuCorte').mockResolvedValue(true);
      const auditSpy = vi.spyOn(auditoriaService, 'registrarAuditoria').mockResolvedValue({} as any);
      vi.spyOn(webSocketService, 'emit').mockImplementation(() => undefined as any);

      const service = new AprovacaoFinalService();
      const resultado = await service.registrarVereditoFinal({
        ordemTesteId: 'ordem-20',
        resultado: ResultadoAprovacao.REPROVADO,
        justificativa: 'Costura lateral desalinhada no calcanhar',
        setorDestinoId: 'setor-costura',
        usuarioId: 'gerente-1',
      });

      expect(resultado.ordem.status).toBe(OrdemTesteStatus.EM_RETRABALHO);
      expect(resultado.ordem.liberadoProducao).toBe(false);
      expect(resultado.retrabalho?.setorDestinoId).toBe('setor-costura');
      expect(rastreamentoRepo.save).toHaveBeenCalledWith([
        expect.objectContaining({
          setorId: 'setor-costura',
          pecaId: null,
          status: RastreamentoStatus.EM_RETRABALHO,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
        }),
        expect.objectContaining({
          setorId: 'setor-lab',
          pecaId: null,
          status: RastreamentoStatus.EM_RETRABALHO,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
        }),
      ]);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ acao: 'RETRABALHO_REGISTRADO', entidadeId: 'ret-1' }),
      );
    });
  });
});

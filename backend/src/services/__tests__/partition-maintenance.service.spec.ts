import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PartitionMaintenanceService } from '../partition-maintenance.service';
import { AppDataSource } from '../../config/database';
import { logger } from '../../config/logger';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    isInitialized: true,
    query: vi.fn(),
  },
}));

describe('PartitionMaintenanceService - Manutenção Preventiva de Partições', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    PartitionMaintenanceService.pararAgendadorManutencao();
    (AppDataSource as any).isInitialized = true;
  });

  afterEach(() => {
    PartitionMaintenanceService.pararAgendadorManutencao();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('deve chamar garantir_particao_audit_log para ano atual e anos adicionais', async () => {
    const anoAtual = new Date().getFullYear();
    (AppDataSource.query as any)
      .mockResolvedValueOnce([{ garantir_particao_audit_log: `Partição audit_log_y${anoAtual} já existe.` }])
      .mockResolvedValueOnce([{ garantir_particao_audit_log: `Partição audit_log_y${anoAtual + 1} criada com sucesso.` }]);

    const resultado = await PartitionMaintenanceService.garantirParticoesAtivas(1);

    expect(AppDataSource.query).toHaveBeenCalledTimes(2);
    expect(AppDataSource.query).toHaveBeenCalledWith(
      'SELECT erp_modelagem.garantir_particao_audit_log($1)',
      [anoAtual]
    );
    expect(AppDataSource.query).toHaveBeenCalledWith(
      'SELECT erp_modelagem.garantir_particao_audit_log($1)',
      [anoAtual + 1]
    );

    expect(resultado.existentes).toContain(`audit_log_y${anoAtual}`);
    expect(resultado.criadas).toContain(`audit_log_y${anoAtual + 1}`);
  });

  it('deve retornar partições ativas formatadas em obterStatusParticionamentoAuditLog', async () => {
    (AppDataSource.query as any).mockResolvedValueOnce([
      { partition_name: 'audit_log_default', reltuples: '10', size_pretty: '16 kB' },
      { partition_name: 'audit_log_y2026', reltuples: '500', size_pretty: '48 kB' },
    ]);

    const status = await PartitionMaintenanceService.obterStatusParticionamentoAuditLog();

    expect(status.totalParticoes).toBe(2);
    expect(status.estrategia).toContain('RANGE (created_at)');
    expect(status.particoes).toHaveLength(2);
    expect(status.particoes[0]).toEqual({
      nome: 'audit_log_default',
      linhasEstimadas: 10,
      tamanhoFormatado: '16 kB',
    });
    expect(status.particoes[1]).toEqual({
      nome: 'audit_log_y2026',
      linhasEstimadas: 500,
      tamanhoFormatado: '48 kB',
    });
  });

  it('deve retornar estrutura vazia caso o banco não esteja inicializado', async () => {
    (AppDataSource as any).isInitialized = false;

    const status = await PartitionMaintenanceService.obterStatusParticionamentoAuditLog();
    expect(status.totalParticoes).toBe(0);
    expect(status.particoes).toEqual([]);
    expect(AppDataSource.query).not.toHaveBeenCalled();
  });

  describe('garantirParticoesRastreamentos', () => {
    it('deve classificar partições criadas, existentes e alertas e registrar logs apropriados', async () => {
      const infoSpy = vi.spyOn(logger, 'info').mockImplementation(() => undefined as any);
      const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as any);

      (AppDataSource.query as any).mockResolvedValueOnce([
        { particao: 'rastreamentos_y2026m11', resultado: 'Partição rastreamentos_y2026m11 já existe.' },
        { particao: 'rastreamentos_y2026m12', resultado: 'Partição rastreamentos_y2026m12 criada com sucesso.' },
        {
          particao: 'rastreamentos_y2027m01',
          resultado: 'ALERTA: BLOQUEADO_REGISTROS_NA_DEFAULT para intervalo 2027-01.',
        },
        { particao: 'rastreamentos_y2027m02', resultado: 'Partição rastreamentos_y2027m02 criada com sucesso.' },
      ]);

      const resultado = await PartitionMaintenanceService.garantirParticoesRastreamentos(6);

      expect(AppDataSource.query).toHaveBeenCalledTimes(1);
      expect(AppDataSource.query).toHaveBeenCalledWith(
        'SELECT particao, resultado FROM erp_modelagem.garantir_particoes_rastreamentos_futuras($1)',
        [6]
      );
      expect(resultado.existentes).toEqual(['rastreamentos_y2026m11']);
      expect(resultado.criadas).toEqual(['rastreamentos_y2026m12', 'rastreamentos_y2027m02']);
      expect(resultado.alertas).toEqual([
        'rastreamentos_y2027m01: ALERTA: BLOQUEADO_REGISTROS_NA_DEFAULT para intervalo 2027-01.',
      ]);
      expect(infoSpy).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      infoSpy.mockRestore();
      warnSpy.mockRestore();
    });

    it('deve usar 6 meses adicionais como padrão quando omitido', async () => {
      (AppDataSource.query as any).mockResolvedValueOnce([]);

      const resultado = await PartitionMaintenanceService.garantirParticoesRastreamentos();

      expect(AppDataSource.query).toHaveBeenCalledWith(
        'SELECT particao, resultado FROM erp_modelagem.garantir_particoes_rastreamentos_futuras($1)',
        [6]
      );
      expect(resultado).toEqual({ criadas: [], existentes: [], alertas: [] });
    });

    it('deve ser resiliente a erro na query, logar erro e não lançar exceção', async () => {
      const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined as any);
      (AppDataSource.query as any).mockRejectedValueOnce(new Error('lock timeout'));

      const resultado = await PartitionMaintenanceService.garantirParticoesRastreamentos(6);

      expect(resultado).toEqual({ criadas: [], existentes: [], alertas: [] });
      expect(errorSpy).toHaveBeenCalledTimes(1);

      errorSpy.mockRestore();
    });

    it('deve retornar arrays vazios sem consultar o banco quando não inicializado', async () => {
      (AppDataSource as any).isInitialized = false;

      const resultado = await PartitionMaintenanceService.garantirParticoesRastreamentos(6);

      expect(resultado).toEqual({ criadas: [], existentes: [], alertas: [] });
      expect(AppDataSource.query).not.toHaveBeenCalled();
    });
  });

  describe('obterStatusParticionamentoRastreamentos', () => {
    it('deve retornar partições ativas formatadas para erp_modelagem.rastreamentos', async () => {
      (AppDataSource.query as any).mockResolvedValueOnce([
        { partition_name: 'rastreamentos_default', reltuples: '0', size_pretty: '8192 bytes' },
        { partition_name: 'rastreamentos_hist_pre2026', reltuples: '120', size_pretty: '64 kB' },
        { partition_name: 'rastreamentos_y2026m11', reltuples: '4500', size_pretty: '512 kB' },
      ]);

      const status = await PartitionMaintenanceService.obterStatusParticionamentoRastreamentos();

      expect(AppDataSource.query).toHaveBeenCalledTimes(1);
      const [sqlExecutado] = (AppDataSource.query as any).mock.calls[0];
      expect(sqlExecutado).toContain("n.nspname = 'erp_modelagem'");
      expect(sqlExecutado).toContain("i.inhparent = 'erp_modelagem.rastreamentos'::regclass");

      expect(status).toEqual({
        tabelaPrincipal: 'erp_modelagem.rastreamentos',
        estrategia: 'PARTITION BY RANGE (created_at)',
        totalParticoes: 3,
        particoes: [
          { nome: 'rastreamentos_default', linhasEstimadas: 0, tamanhoFormatado: '8192 bytes' },
          { nome: 'rastreamentos_hist_pre2026', linhasEstimadas: 120, tamanhoFormatado: '64 kB' },
          { nome: 'rastreamentos_y2026m11', linhasEstimadas: 4500, tamanhoFormatado: '512 kB' },
        ],
      });
    });

    it('deve retornar estrutura vazia caso o banco não esteja inicializado', async () => {
      (AppDataSource as any).isInitialized = false;

      const status = await PartitionMaintenanceService.obterStatusParticionamentoRastreamentos();

      expect(status).toEqual({
        tabelaPrincipal: 'erp_modelagem.rastreamentos',
        estrategia: 'PARTITION BY RANGE (created_at)',
        totalParticoes: 0,
        particoes: [],
      });
      expect(AppDataSource.query).not.toHaveBeenCalled();
    });
  });

  describe('executarCicloManutencao e agendador periódico', () => {
    it('executarCicloManutencao invoca garantirParticoesAtivas e garantirParticoesRastreamentos e retorna true', async () => {
      const ativasSpy = vi
        .spyOn(PartitionMaintenanceService, 'garantirParticoesAtivas')
        .mockResolvedValueOnce({ criadas: [], existentes: ['audit_log_y2026'] });
      const rastSpy = vi
        .spyOn(PartitionMaintenanceService, 'garantirParticoesRastreamentos')
        .mockResolvedValueOnce({ criadas: [], existentes: ['rastreamentos_y2026m11'], alertas: [] });

      const resultado = await PartitionMaintenanceService.executarCicloManutencao(1, 6);

      expect(resultado).toBe(true);
      expect(ativasSpy).toHaveBeenCalledWith(1);
      expect(rastSpy).toHaveBeenCalledWith(6);
    });

    it('ignora chamada concorrente enquanto ciclo anterior está em execução e libera trava ao concluir', async () => {
      let resolverPrimeiro!: (value: { criadas: string[]; existentes: string[] }) => void;
      const promessaPendente = new Promise<{ criadas: string[]; existentes: string[] }>((resolve) => {
        resolverPrimeiro = resolve;
      });

      const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as any);
      const ativasSpy = vi
        .spyOn(PartitionMaintenanceService, 'garantirParticoesAtivas')
        .mockReturnValueOnce(promessaPendente)
        .mockResolvedValueOnce({ criadas: [], existentes: [] });
      const rastSpy = vi
        .spyOn(PartitionMaintenanceService, 'garantirParticoesRastreamentos')
        .mockResolvedValue({ criadas: [], existentes: [], alertas: [] });

      const ciclo1 = PartitionMaintenanceService.executarCicloManutencao(1, 6);
      const ciclo2 = await PartitionMaintenanceService.executarCicloManutencao(1, 6);

      expect(ciclo2).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        '[PartitionMaintenance] Ciclo periódico anterior ainda em execução; disparo sobreposto ignorado.'
      );
      expect(ativasSpy).toHaveBeenCalledTimes(1);

      resolverPrimeiro({ criadas: [], existentes: [] });
      expect(await ciclo1).toBe(true);
      expect(rastSpy).toHaveBeenCalledTimes(1);

      // Após conclusão do primeiro ciclo, a trava deve estar liberada
      const ciclo3 = await PartitionMaintenanceService.executarCicloManutencao(1, 6);
      expect(ciclo3).toBe(true);
      expect(ativasSpy).toHaveBeenCalledTimes(2);
    });

    it('captura erro inesperado no ciclo, registra no logger.error, retorna false e libera trava no finally', async () => {
      const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined as any);
      const ativasSpy = vi
        .spyOn(PartitionMaintenanceService, 'garantirParticoesAtivas')
        .mockRejectedValueOnce(new Error('Falha transitória de conexão'))
        .mockResolvedValueOnce({ criadas: [], existentes: [] });
      vi.spyOn(PartitionMaintenanceService, 'garantirParticoesRastreamentos').mockResolvedValueOnce({
        criadas: [],
        existentes: [],
        alertas: [],
      });

      const resultadoFalha = await PartitionMaintenanceService.executarCicloManutencao(1, 6);

      expect(resultadoFalha).toBe(false);
      expect(errorSpy).toHaveBeenCalledWith(
        { err: 'Falha transitória de conexão' },
        '[PartitionMaintenance] Falha no ciclo periódico de manutenção de partições:'
      );

      const resultadoRecuperado = await PartitionMaintenanceService.executarCicloManutencao(1, 6);
      expect(resultadoRecuperado).toBe(true);
      expect(ativasSpy).toHaveBeenCalledTimes(2);
    });

    it('iniciarAgendadorManutencao é idempotente, dispara com fake timers e pararAgendadorManutencao interrompe', async () => {
      vi.useFakeTimers();

      const cicloSpy = vi
        .spyOn(PartitionMaintenanceService, 'executarCicloManutencao')
        .mockResolvedValue(true);

      const t1 = PartitionMaintenanceService.iniciarAgendadorManutencao(60_000);
      const t2 = PartitionMaintenanceService.iniciarAgendadorManutencao(60_000);

      expect(t1).toBe(t2);
      expect(typeof t1.unref).toBe('function');

      await vi.advanceTimersByTimeAsync(60_000);
      expect(cicloSpy).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(cicloSpy).toHaveBeenCalledTimes(2);

      PartitionMaintenanceService.pararAgendadorManutencao();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(cicloSpy).toHaveBeenCalledTimes(2);
    });

    it('chama .unref() no handle retornado por setInterval ao iniciar o agendador', () => {
      const unrefSpy = vi.fn();
      const fakeHandle = { unref: unrefSpy } as unknown as ReturnType<typeof setInterval>;
      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval').mockReturnValueOnce(fakeHandle);
      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => undefined);

      const handle = PartitionMaintenanceService.iniciarAgendadorManutencao(1000);

      expect(handle).toBe(fakeHandle);
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(unrefSpy).toHaveBeenCalledTimes(1);

      PartitionMaintenanceService.pararAgendadorManutencao();
      expect(clearIntervalSpy).toHaveBeenCalledWith(fakeHandle);
    });
  });
});

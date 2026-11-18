import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PartitionMaintenanceService } from '../partition-maintenance.service';
import { AppDataSource } from '../../config/database';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    isInitialized: true,
    query: vi.fn(),
  },
}));

describe('PartitionMaintenanceService - Manutenção Preventiva de Partições', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (AppDataSource as any).isInitialized = true;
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
});

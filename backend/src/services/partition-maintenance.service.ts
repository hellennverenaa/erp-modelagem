import { AppDataSource } from '../config/database';
import { logger } from '../config/logger';

export interface ParticaoInfo {
  nome: string;
  linhasEstimadas: number;
  tamanhoFormatado: string;
}

export interface StatusParticionamentoResponse {
  tabelaPrincipal: string;
  estrategia: string;
  totalParticoes: number;
  particoes: ParticaoInfo[];
}

export class PartitionMaintenanceService {
  private static agendadorTimer: ReturnType<typeof setInterval> | null = null;
  private static cicloEmExecucao = false;

  /**
   * Executa um ciclo completo de manutenção preventiva de partições (audit_log e rastreamentos).
   */
  public static async executarCicloManutencao(
    anosAdicionaisAuditLog = 1,
    mesesAdicionaisRastreamentos = 6
  ): Promise<boolean> {
    if (PartitionMaintenanceService.cicloEmExecucao) {
      logger.warn('[PartitionMaintenance] Ciclo periódico anterior ainda em execução; disparo sobreposto ignorado.');
      return false;
    }

    PartitionMaintenanceService.cicloEmExecucao = true;
    try {
      await PartitionMaintenanceService.garantirParticoesAtivas(anosAdicionaisAuditLog);
      await PartitionMaintenanceService.garantirParticoesRastreamentos(mesesAdicionaisRastreamentos);
      return true;
    } catch (err: any) {
      logger.error(
        { err: err?.message ?? String(err) },
        '[PartitionMaintenance] Falha no ciclo periódico de manutenção de partições:'
      );
      return false;
    } finally {
      PartitionMaintenanceService.cicloEmExecucao = false;
    }
  }

  /**
   * Inicia o agendador periódico de manutenção de partições (padrão: a cada 24 horas).
   */
  public static iniciarAgendadorManutencao(
    intervaloMs = 24 * 60 * 60 * 1000
  ): ReturnType<typeof setInterval> {
    if (PartitionMaintenanceService.agendadorTimer) {
      return PartitionMaintenanceService.agendadorTimer;
    }

    const timer = setInterval(async () => {
      try {
        await PartitionMaintenanceService.executarCicloManutencao();
      } catch (err: any) {
        logger.error(
          { err: err?.message ?? String(err) },
          '[PartitionMaintenance] Erro não esperado no agendador periódico:'
        );
      }
    }, intervaloMs);

    timer.unref?.();
    PartitionMaintenanceService.agendadorTimer = timer;
    return timer;
  }

  /**
   * Encerra o agendador periódico de manutenção de partições, se ativo.
   */
  public static pararAgendadorManutencao(): void {
    if (PartitionMaintenanceService.agendadorTimer) {
      clearInterval(PartitionMaintenanceService.agendadorTimer);
      PartitionMaintenanceService.agendadorTimer = null;
    }
  }

  /**
   * Garante que as partições para o ano corrente e próximos anos existam antecipadamente.
   */
  public static async garantirParticoesAtivas(anosAdicionais = 1): Promise<{ criadas: string[]; existentes: string[] }> {
    if (!AppDataSource.isInitialized) {
      return { criadas: [], existentes: [] };
    }

    const anoAtual = new Date().getFullYear();
    const criadas: string[] = [];
    const existentes: string[] = [];

    for (let offset = 0; offset <= anosAdicionais; offset++) {
      const ano = anoAtual + offset;
      try {
        const resultado: Array<{ garantir_particao_audit_log: string }> = await AppDataSource.query(
          'SELECT erp_modelagem.garantir_particao_audit_log($1)',
          [ano]
        );
        const msg = resultado[0]?.garantir_particao_audit_log || '';

        if (msg.includes('criada com sucesso')) {
          criadas.push(`audit_log_y${ano}`);
          logger.info({ ano, msg }, '[PartitionMaintenance] Nova partição de auditoria criada antecipadamente.');
        } else {
          existentes.push(`audit_log_y${ano}`);
        }
      } catch (err: any) {
        logger.error({ err: err.message, ano }, '[PartitionMaintenance] Falha ao verificar/criar partição:');
      }
    }

    return { criadas, existentes };
  }

  /**
   * Garante que as partições mensais de rastreamentos para os próximos meses existam antecipadamente.
   */
  public static async garantirParticoesRastreamentos(
    mesesAdicionais = 6
  ): Promise<{ criadas: string[]; existentes: string[]; alertas: string[] }> {
    if (!AppDataSource.isInitialized) {
      return { criadas: [], existentes: [], alertas: [] };
    }

    const criadas: string[] = [];
    const existentes: string[] = [];
    const alertas: string[] = [];

    try {
      const linhas: Array<{ particao: string; resultado: string }> = await AppDataSource.query(
        'SELECT particao, resultado FROM erp_modelagem.garantir_particoes_rastreamentos_futuras($1)',
        [mesesAdicionais]
      );

      for (const linha of linhas || []) {
        const particao = linha.particao;
        const resultado = linha.resultado || '';

        if (resultado.includes('criada com sucesso')) {
          criadas.push(particao);
          logger.info(
            { particao, resultado },
            '[PartitionMaintenance] Nova partição mensal de rastreamentos criada antecipadamente.'
          );
        } else if (resultado.includes('ALERTA')) {
          const alerta = `${particao}: ${resultado}`;
          alertas.push(alerta);
          logger.warn(
            { particao, resultado },
            '[PartitionMaintenance] Alerta ao verificar/criar partição mensal de rastreamentos.'
          );
        } else {
          existentes.push(particao);
        }
      }
    } catch (err: any) {
      logger.error(
        { err: err?.message ?? String(err), mesesAdicionais },
        '[PartitionMaintenance] Falha ao verificar/criar partições mensais de rastreamentos:'
      );
    }

    return { criadas, existentes, alertas };
  }

  private static async consultarParticoesPorTabela(
    tabelaRegclass: 'erp_modelagem.audit_log' | 'erp_modelagem.rastreamentos'
  ): Promise<ParticaoInfo[]> {
    const partitionsRaw: Array<{
      partition_name: string;
      reltuples: number;
      size_pretty: string;
    }> = await AppDataSource.query(`
      SELECT 
        c.relname AS partition_name,
        COALESCE(c.reltuples, 0)::bigint AS reltuples,
        pg_size_pretty(pg_total_relation_size(c.oid)) AS size_pretty
      FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'erp_modelagem' 
        AND i.inhparent = '${tabelaRegclass}'::regclass
      ORDER BY c.relname ASC;
    `);

    return partitionsRaw.map((p) => ({
      nome: p.partition_name,
      linhasEstimadas: Number(p.reltuples),
      tamanhoFormatado: p.size_pretty,
    }));
  }

  /**
   * Retorna o status das partições ativas de audit_log para monitoramento operacional.
   */
  public static async obterStatusParticionamentoAuditLog(): Promise<StatusParticionamentoResponse> {
    if (!AppDataSource.isInitialized) {
      return {
        tabelaPrincipal: 'audit_log',
        estrategia: 'RANGE (created_at)',
        totalParticoes: 0,
        particoes: [],
      };
    }

    const particoes = await PartitionMaintenanceService.consultarParticoesPorTabela('erp_modelagem.audit_log');

    return {
      tabelaPrincipal: 'erp_modelagem.audit_log',
      estrategia: 'PARTITION BY RANGE (created_at)',
      totalParticoes: particoes.length,
      particoes,
    };
  }

  /**
   * Retorna o status das partições ativas de rastreamentos para monitoramento operacional.
   */
  public static async obterStatusParticionamentoRastreamentos(): Promise<StatusParticionamentoResponse> {
    if (!AppDataSource.isInitialized) {
      return {
        tabelaPrincipal: 'erp_modelagem.rastreamentos',
        estrategia: 'PARTITION BY RANGE (created_at)',
        totalParticoes: 0,
        particoes: [],
      };
    }

    const particoes = await PartitionMaintenanceService.consultarParticoesPorTabela('erp_modelagem.rastreamentos');

    return {
      tabelaPrincipal: 'erp_modelagem.rastreamentos',
      estrategia: 'PARTITION BY RANGE (created_at)',
      totalParticoes: particoes.length,
      particoes,
    };
  }
}

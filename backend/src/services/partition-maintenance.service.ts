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
        AND i.inhparent = 'erp_modelagem.audit_log'::regclass
      ORDER BY c.relname ASC;
    `);

    return {
      tabelaPrincipal: 'erp_modelagem.audit_log',
      estrategia: 'PARTITION BY RANGE (created_at)',
      totalParticoes: partitionsRaw.length,
      particoes: partitionsRaw.map((p) => ({
        nome: p.partition_name,
        linhasEstimadas: Number(p.reltuples),
        tamanhoFormatado: p.size_pretty,
      })),
    };
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration idempotente para otimização de índices compostos do módulo de Produção:
 * 1. inspecoes (ordem_teste_id, setor_id, tipo_lote, data_inspecao DESC)
 * 2. retrabalhos (ordem_teste_id, setor_destino_id, status, created_at DESC)
 * 3. ocorrencias_producao (ordem_teste_id, setor_id) WHERE interrompe_sla = true
 * 4. rastreamentos (planta_id, status, setor_id, data_saida)
 */
export class AdicionaIndicesCompostosProducao1792607000000 implements MigrationInterface {
  name = 'AdicionaIndicesCompostosProducao1792607000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_inspecoes_ordem_setor_lote_data"
      ON "${schema}"."inspecoes" ("ordem_teste_id", "setor_id", "tipoLote", "data_inspecao" DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_retrabalhos_ordem_destino_status_created"
      ON "${schema}"."retrabalhos" ("ordem_teste_id", "setor_destino_id", "status", "created_at" DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_ocorrencias_ordem_setor_interrompe_sla"
      ON "${schema}"."ocorrencias_producao" ("ordem_teste_id", "setor_id")
      WHERE "interrompe_sla" = true;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_planta_status_setor_saida"
      ON "${schema}"."rastreamentos" ("planta_id", "status", "setor_id", "data_saida");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_rastreamentos_planta_status_setor_saida";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_ocorrencias_ordem_setor_interrompe_sla";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_retrabalhos_ordem_destino_status_created";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_inspecoes_ordem_setor_lote_data";`);
  }
}

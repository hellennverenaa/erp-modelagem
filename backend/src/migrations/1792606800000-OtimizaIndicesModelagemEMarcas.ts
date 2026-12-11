import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration idempotente para otimização de índices do módulo de Modelagem:
 * 1. Índice composto em rota_modelo (planta_id, modelo_id, versao) para lookup rápido da última versão.
 * 2. Índice único funcional em marcas (planta_id, LOWER(nome)) para garantir unicidade case-insensitive por unidade.
 */
export class OtimizaIndicesModelagemEMarcas1792606800000 implements MigrationInterface {
  name = 'OtimizaIndicesModelagemEMarcas1792606800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rota_modelo_planta_modelo_versao"
      ON "${schema}"."rota_modelo" ("planta_id", "modelo_id", "versao");
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_marcas_planta_lower_nome"
      ON "${schema}"."marcas" ("planta_id", LOWER("nome"));
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."uq_marcas_planta_lower_nome";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_rota_modelo_planta_modelo_versao";`);
  }
}

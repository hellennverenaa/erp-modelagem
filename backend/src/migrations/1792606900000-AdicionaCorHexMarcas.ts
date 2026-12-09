import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration idempotente para adicionar a coluna `cor_hex` na tabela `marcas`
 * e realizar o backfill padrão inicial para NIKE (#ef4444) e FILA (#2563eb).
 */
export class AdicionaCorHexMarcas1792606900000 implements MigrationInterface {
  name = 'AdicionaCorHexMarcas1792606900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."marcas"
      ADD COLUMN IF NOT EXISTS "cor_hex" varchar(7) NULL;
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."marcas"
      SET "cor_hex" = '#ef4444'
      WHERE "cor_hex" IS NULL AND LOWER(TRIM("nome")) = 'nike';
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."marcas"
      SET "cor_hex" = '#2563eb'
      WHERE "cor_hex" IS NULL AND LOWER(TRIM("nome")) = 'fila';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."marcas"
      DROP COLUMN IF EXISTS "cor_hex";
    `);
  }
}

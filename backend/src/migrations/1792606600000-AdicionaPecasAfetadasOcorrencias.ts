import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaPecasAfetadasOcorrencias1792606600000 implements MigrationInterface {
  name = 'AdicionaPecasAfetadasOcorrencias1792606600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao"
      ADD COLUMN IF NOT EXISTS "pecas_afetadas" jsonb NOT NULL DEFAULT '[]'::jsonb;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao"
      DROP COLUMN IF EXISTS "pecas_afetadas";
    `);
  }
}

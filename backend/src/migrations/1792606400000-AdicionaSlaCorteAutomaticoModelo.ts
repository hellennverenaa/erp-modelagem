import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaSlaCorteAutomaticoModelo1792606400000 implements MigrationInterface {
  name = 'AdicionaSlaCorteAutomaticoModelo1792606400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."modelos"
      ADD COLUMN IF NOT EXISTS "sla_corte_automatico_min" integer NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."modelos"
      DROP COLUMN IF EXISTS "sla_corte_automatico_min";
    `);
  }
}

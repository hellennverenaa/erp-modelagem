import { MigrationInterface, QueryRunner } from 'typeorm';

export class PermiteSetorCorteNuloPecas1792606200000 implements MigrationInterface {
  name = 'PermiteSetorCorteNuloPecas1792606200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."pecas"
      ALTER COLUMN "setor_corte_opcao_id" DROP NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."pecas"
      ALTER COLUMN "setor_corte_opcao_id" SET NOT NULL;
    `);
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaVersaoConcorrenciaOrdemTeste1792605200000 implements MigrationInterface {
  name = 'AdicionaVersaoConcorrenciaOrdemTeste1792605200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    // Adiciona a coluna de controle de concorrência otimista (@VersionColumn)
    await queryRunner.query(`
      ALTER TABLE ${qualified('ordens_teste')} 
      ADD COLUMN IF NOT EXISTS "versao" integer NOT NULL DEFAULT 1
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    await queryRunner.query(`
      ALTER TABLE ${qualified('ordens_teste')} 
      DROP COLUMN IF EXISTS "versao"
    `);
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

export class PadronizaSlaPadraoSetores24h1792606100000 implements MigrationInterface {
  name = 'PadronizaSlaPadraoSetores24h1792606100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."setores"
      ALTER COLUMN "sla_padrao_min" SET DEFAULT 1440;
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."setores"
      SET "sla_padrao_min" = 1440,
          "updated_at" = NOW()
      WHERE "sla_padrao_min" IN (120, 450, 480);
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."rota_modelo"
      ALTER COLUMN "sla_alvo_min" SET DEFAULT 1440;
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."configuracoes_sistema"
      SET "valor_json" = '1440'::jsonb,
          "valor_padrao" = '1440'::jsonb,
          "updated_at" = NOW()
      WHERE "chave" = 'SLA_PADRAO_SETOR_MINUTOS'
        AND "valor_json" IN ('120'::jsonb, '450'::jsonb, '480'::jsonb);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."setores"
      ALTER COLUMN "sla_padrao_min" SET DEFAULT 480;
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."rota_modelo"
      ALTER COLUMN "sla_alvo_min" SET DEFAULT 120;
    `);
  }
}

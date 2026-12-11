import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaCodigoPlantaSlaSetorDefaultPrioridade1792606000000 implements MigrationInterface {
  name = 'AdicionaCodigoPlantaSlaSetorDefaultPrioridade1792606000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    // 1. plantas.codigo (zero-downtime: nullable inicialmente, populada para legado e com constraint única)
    await queryRunner.query(`
      ALTER TABLE "${schema}"."plantas"
      ADD COLUMN IF NOT EXISTS "codigo" varchar(20) NULL;
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."plantas"
      SET "codigo" = 'SEST'
      WHERE "id" = (
        SELECT "id"
        FROM "${schema}"."plantas"
        WHERE "codigo" IS NULL
          AND lower(trim("nome")) IN ('planta padrão', 'planta padrao', 'santo estêvão', 'santo estevao')
        ORDER BY "created_at" ASC
        LIMIT 1
      )
      AND NOT EXISTS (
        SELECT 1 FROM "${schema}"."plantas" WHERE "codigo" = 'SEST'
      );
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE c.conname = 'uq_plantas_codigo'
            AND n.nspname = '${schema}'
        ) THEN
          ALTER TABLE "${schema}"."plantas"
          ADD CONSTRAINT "uq_plantas_codigo" UNIQUE ("codigo");
        END IF;
      END $$;
    `);

    // 2. setores.sla_padrao_min (default 480 e check >= 1)
    await queryRunner.query(`
      ALTER TABLE "${schema}"."setores"
      ADD COLUMN IF NOT EXISTS "sla_padrao_min" integer NOT NULL DEFAULT 480;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE c.conname = 'ck_setores_sla_padrao_min_positivo'
            AND n.nspname = '${schema}'
        ) THEN
          ALTER TABLE "${schema}"."setores"
          ADD CONSTRAINT "ck_setores_sla_padrao_min_positivo" CHECK ("sla_padrao_min" >= 1);
        END IF;
      END $$;
    `);

    // 3. ordens_teste.prioridade_pcp default 'NORMAL'
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ordens_teste"
      ALTER COLUMN "prioridade_pcp" SET DEFAULT 'NORMAL';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      ALTER TABLE "${schema}"."ordens_teste"
      ALTER COLUMN "prioridade_pcp" DROP DEFAULT;
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."setores"
      DROP CONSTRAINT IF EXISTS "ck_setores_sla_padrao_min_positivo";
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."setores"
      DROP COLUMN IF EXISTS "sla_padrao_min";
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."plantas"
      DROP CONSTRAINT IF EXISTS "uq_plantas_codigo";
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."plantas"
      DROP COLUMN IF EXISTS "codigo";
    `);
  }
}

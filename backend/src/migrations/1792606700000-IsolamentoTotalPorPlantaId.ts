import { MigrationInterface, QueryRunner } from 'typeorm';

export class IsolamentoTotalPorPlantaId1792606700000 implements MigrationInterface {
  name = 'IsolamentoTotalPorPlantaId1792606700000';

  private getSchema(queryRunner: QueryRunner): string {
    return String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');
  }

  private async resolveSestPlantaId(queryRunner: QueryRunner, schema: string): Promise<string> {
    const byCodigo = await queryRunner.query(
      `SELECT id FROM "${schema}"."plantas" WHERE codigo = 'SEST' ORDER BY created_at ASC LIMIT 1`,
    );
    if (byCodigo?.[0]?.id) {
      return byCodigo[0].id;
    }

    const firstAny = await queryRunner.query(
      `SELECT id FROM "${schema}"."plantas" ORDER BY created_at ASC LIMIT 1`,
    );
    if (firstAny?.[0]?.id) {
      return firstAny[0].id;
    }

    const inserted = await queryRunner.query(`
      INSERT INTO "${schema}"."plantas" ("codigo", "nome", "cidade", "estado", "ativo")
      VALUES ('SEST', 'Santo Estêvão', 'Santo Estêvão', 'BA', true)
      RETURNING id
    `);
    return inserted[0].id;
  }

  private async ensurePlantaIdColumnAndFk(
    queryRunner: QueryRunner,
    schema: string,
    table: string,
    backfillSql: string,
  ): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "${schema}"."${table}"
      ADD COLUMN IF NOT EXISTS "planta_id" uuid NULL;
    `);

    await queryRunner.query(backfillSql);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."${table}"
      ALTER COLUMN "planta_id" SET NOT NULL;
    `);

    const fkName = `fk_${table}_planta`;
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE c.conname = '${fkName}'
            AND n.nspname = '${schema}'
        ) THEN
          ALTER TABLE "${schema}"."${table}"
          ADD CONSTRAINT "${fkName}"
          FOREIGN KEY ("planta_id") REFERENCES "${schema}"."plantas"("id") ON DELETE RESTRICT;
        END IF;
      END $$;
    `);
  }

  private async dropSingleColumnUniqueConstraints(
    queryRunner: QueryRunner,
    schema: string,
    table: string,
    column: string,
  ): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        r RECORD;
      BEGIN
        FOR r IN
          SELECT c.conname
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
          WHERE n.nspname = '${schema}'
            AND t.relname = '${table}'
            AND c.contype = 'u'
            AND array_length(c.conkey, 1) = 1
            AND a.attname = '${column}'
        LOOP
          EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT IF EXISTS %I', '${schema}', '${table}', r.conname);
        END LOOP;
      END $$;
    `);
  }

  private async ensureCompositeUniqueConstraint(
    queryRunner: QueryRunner,
    schema: string,
    table: string,
    constraintName: string,
    columns: string[],
  ): Promise<void> {
    const colsSql = columns.map((col) => `"${col}"`).join(', ');
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE c.conname = '${constraintName}'
            AND n.nspname = '${schema}'
        ) THEN
          ALTER TABLE "${schema}"."${table}"
          ADD CONSTRAINT "${constraintName}" UNIQUE (${colsSql});
        END IF;
      END $$;
    `);
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = this.getSchema(queryRunner);
    const sestPlantaId = await this.resolveSestPlantaId(queryRunner, schema);

    // 1. marcas
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'marcas',
      `UPDATE "${schema}"."marcas" SET "planta_id" = '${sestPlantaId}' WHERE "planta_id" IS NULL;`,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_marcas_planta_ativo"
      ON "${schema}"."marcas" ("planta_id", "ativo");
    `);

    // 2. modelos
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'modelos',
      `
        UPDATE "${schema}"."modelos" m
        SET "planta_id" = COALESCE(
          (SELECT ma."planta_id" FROM "${schema}"."marcas" ma WHERE ma."id" = m."marca_id"),
          '${sestPlantaId}'
        )
        WHERE m."planta_id" IS NULL;
      `,
    );
    await this.dropSingleColumnUniqueConstraints(queryRunner, schema, 'modelos', 'codigo_produto');
    await this.ensureCompositeUniqueConstraint(
      queryRunner,
      schema,
      'modelos',
      'uq_modelos_planta_codigo_produto',
      ['planta_id', 'codigo_produto'],
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_modelos_planta_ativo"
      ON "${schema}"."modelos" ("planta_id", "ativo");
    `);

    // 3. pecas
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'pecas',
      `
        UPDATE "${schema}"."pecas" p
        SET "planta_id" = COALESCE(
          (SELECT mo."planta_id" FROM "${schema}"."modelos" mo WHERE mo."id" = p."modelo_id"),
          '${sestPlantaId}'
        )
        WHERE p."planta_id" IS NULL;
      `,
    );
    await this.dropSingleColumnUniqueConstraints(queryRunner, schema, 'pecas', 'codigo_barras');
    await this.ensureCompositeUniqueConstraint(
      queryRunner,
      schema,
      'pecas',
      'uq_pecas_planta_codigo_barras',
      ['planta_id', 'codigo_barras'],
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_pecas_planta_modelo"
      ON "${schema}"."pecas" ("planta_id", "modelo_id");
    `);

    // 4. catalogo_pecas
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'catalogo_pecas',
      `UPDATE "${schema}"."catalogo_pecas" SET "planta_id" = '${sestPlantaId}' WHERE "planta_id" IS NULL;`,
    );
    await this.dropSingleColumnUniqueConstraints(queryRunner, schema, 'catalogo_pecas', 'numero');
    await this.ensureCompositeUniqueConstraint(
      queryRunner,
      schema,
      'catalogo_pecas',
      'uq_catalogo_pecas_planta_numero',
      ['planta_id', 'numero'],
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_catalogo_pecas_planta_ativo"
      ON "${schema}"."catalogo_pecas" ("planta_id", "ativo");
    `);

    // 5. catalogo_itens_checklist
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'catalogo_itens_checklist',
      `UPDATE "${schema}"."catalogo_itens_checklist" SET "planta_id" = '${sestPlantaId}' WHERE "planta_id" IS NULL;`,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_catalogo_itens_checklist_planta_setor"
      ON "${schema}"."catalogo_itens_checklist" ("planta_id", "setor_tipo_opcao_id");
    `);

    // 6. checklist_templates
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'checklist_templates',
      `
        UPDATE "${schema}"."checklist_templates" ct
        SET "planta_id" = COALESCE(
          (SELECT ma."planta_id" FROM "${schema}"."marcas" ma WHERE ma."id" = ct."marca_id"),
          '${sestPlantaId}'
        )
        WHERE ct."planta_id" IS NULL;
      `,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_checklist_templates_planta"
      ON "${schema}"."checklist_templates" ("planta_id");
    `);

    // 7. config_opcoes
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'config_opcoes',
      `UPDATE "${schema}"."config_opcoes" SET "planta_id" = '${sestPlantaId}' WHERE "planta_id" IS NULL;`,
    );
    await this.ensureCompositeUniqueConstraint(
      queryRunner,
      schema,
      'config_opcoes',
      'uq_config_opcoes_planta_categoria_valor',
      ['planta_id', 'categoria_id', 'valor'],
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_config_opcoes_planta_categoria"
      ON "${schema}"."config_opcoes" ("planta_id", "categoria_id");
    `);

    // 8. configuracoes_sistema
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'configuracoes_sistema',
      `
        UPDATE "${schema}"."configuracoes_sistema" cs
        SET "planta_id" = COALESCE(
          CASE
            WHEN cs."escopo" = 'planta' AND cs."escopo_id" IS NOT NULL THEN (
              SELECT p."id" FROM "${schema}"."plantas" p WHERE p."id" = cs."escopo_id" LIMIT 1
            )
            WHEN cs."escopo" = 'setor' AND cs."escopo_id" IS NOT NULL THEN (
              SELECT s."planta_id" FROM "${schema}"."setores" s WHERE s."id" = cs."escopo_id" LIMIT 1
            )
            ELSE NULL
          END,
          '${sestPlantaId}'
        )
        WHERE cs."planta_id" IS NULL;
      `,
    );
    await this.dropSingleColumnUniqueConstraints(queryRunner, schema, 'configuracoes_sistema', 'chave');
    await this.ensureCompositeUniqueConstraint(
      queryRunner,
      schema,
      'configuracoes_sistema',
      'uq_configuracoes_sistema_planta_chave',
      ['planta_id', 'chave'],
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_configuracoes_sistema_planta_categoria"
      ON "${schema}"."configuracoes_sistema" ("planta_id", "categoria", "ativo");
    `);

    // 9. transicoes_fluxo
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'transicoes_fluxo',
      `UPDATE "${schema}"."transicoes_fluxo" SET "planta_id" = '${sestPlantaId}' WHERE "planta_id" IS NULL;`,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_transicoes_fluxo_planta_origem_destino"
      ON "${schema}"."transicoes_fluxo" ("planta_id", "status_origem", "status_destino");
    `);

    // 10. estacoes_trabalho
    await this.ensurePlantaIdColumnAndFk(
      queryRunner,
      schema,
      'estacoes_trabalho',
      `
        UPDATE "${schema}"."estacoes_trabalho" et
        SET "planta_id" = COALESCE(
          (SELECT s."planta_id" FROM "${schema}"."setores" s WHERE s."id" = et."setor_id"),
          '${sestPlantaId}'
        )
        WHERE et."planta_id" IS NULL;
      `,
    );
    await this.dropSingleColumnUniqueConstraints(queryRunner, schema, 'estacoes_trabalho', 'codigo');
    await this.ensureCompositeUniqueConstraint(
      queryRunner,
      schema,
      'estacoes_trabalho',
      'uq_estacoes_trabalho_planta_codigo',
      ['planta_id', 'codigo'],
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_estacoes_trabalho_planta_setor"
      ON "${schema}"."estacoes_trabalho" ("planta_id", "setor_id");
    `);

    // 11. Backfill de rastreamentos.planta_id e audit_log.planta_id quando nulos
    await queryRunner.query(`
      UPDATE "${schema}"."rastreamentos" r
      SET "planta_id" = ot."planta_id"
      FROM "${schema}"."ordens_teste" ot
      WHERE r."ordem_teste_id" = ot."id"
        AND r."planta_id" IS NULL;
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."audit_log" al
      SET "planta_id" = COALESCE(
        (SELECT u."planta_id" FROM "${schema}"."usuarios" u WHERE u."id" = al."usuario_id"),
        '${sestPlantaId}'
      )
      WHERE al."planta_id" IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = this.getSchema(queryRunner);

    const dropTableIsolation = async (table: string, indexes: string[], constraints: string[]) => {
      for (const idx of indexes) {
        await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."${idx}";`);
      }
      for (const c of constraints) {
        await queryRunner.query(`ALTER TABLE "${schema}"."${table}" DROP CONSTRAINT IF EXISTS "${c}";`);
      }
      await queryRunner.query(`ALTER TABLE "${schema}"."${table}" DROP CONSTRAINT IF EXISTS "fk_${table}_planta";`);
      await queryRunner.query(`ALTER TABLE "${schema}"."${table}" DROP COLUMN IF EXISTS "planta_id";`);
    };

    await dropTableIsolation('estacoes_trabalho', ['idx_estacoes_trabalho_planta_setor'], ['uq_estacoes_trabalho_planta_codigo']);
    await dropTableIsolation('transicoes_fluxo', ['idx_transicoes_fluxo_planta_origem_destino'], []);
    await dropTableIsolation('configuracoes_sistema', ['idx_configuracoes_sistema_planta_categoria'], ['uq_configuracoes_sistema_planta_chave']);
    await dropTableIsolation('config_opcoes', ['idx_config_opcoes_planta_categoria'], ['uq_config_opcoes_planta_categoria_valor']);
    await dropTableIsolation('checklist_templates', ['idx_checklist_templates_planta'], []);
    await dropTableIsolation('catalogo_itens_checklist', ['idx_catalogo_itens_checklist_planta_setor'], []);
    await dropTableIsolation('catalogo_pecas', ['idx_catalogo_pecas_planta_ativo'], ['uq_catalogo_pecas_planta_numero']);
    await dropTableIsolation('pecas', ['idx_pecas_planta_modelo'], ['uq_pecas_planta_codigo_barras']);
    await dropTableIsolation('modelos', ['idx_modelos_planta_ativo'], ['uq_modelos_planta_codigo_produto']);
    await dropTableIsolation('marcas', ['idx_marcas_planta_ativo'], []);
  }
}

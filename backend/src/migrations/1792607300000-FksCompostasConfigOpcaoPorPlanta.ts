import { MigrationInterface, QueryRunner } from 'typeorm';

type ConfigOpcaoReferenceSpec = {
  table: 'setores' | 'pecas' | 'checklist_templates' | 'catalogo_itens_checklist';
  optionColumn: 'tipo_opcao_id' | 'setor_corte_opcao_id' | 'setor_tipo_opcao_id';
  categorySlug: 'setor_tipo' | 'subsetor_corte';
  nullable: boolean;
  foreignKeyName: string;
  deleteRule: 'RESTRICT' | 'NO ACTION';
};

type InvalidReferenceRow = {
  childId: string;
  plantaId: string;
  optionId: string;
  sourceOptionId: string | null;
  sourcePlantaId: string | null;
  sourceCategoriaId: string | null;
  sourceValor: string | null;
  sourceLabel: string | null;
  sourceOrdem: number | null;
  sourceAtivo: boolean | null;
};

type OptionRow = { id: string };
type ConstraintRow = { conname: string };

type OptionClone = {
  key: string;
  plantaId: string;
  categoriaId: string;
  valor: string;
  label: string;
  ordem: number;
  ativo: boolean;
};

type PlannedCorrection = {
  spec: ConfigOpcaoReferenceSpec;
  childId: string;
  plantaId: string;
  oldOptionId: string;
  targetOptionId?: string;
  targetCloneKey?: string;
};

const REFERENCES: readonly ConfigOpcaoReferenceSpec[] = [
  {
    table: 'setores',
    optionColumn: 'tipo_opcao_id',
    categorySlug: 'setor_tipo',
    nullable: false,
    foreignKeyName: 'fk_setores_planta_tipo_opcao',
    deleteRule: 'RESTRICT',
  },
  {
    table: 'pecas',
    optionColumn: 'setor_corte_opcao_id',
    categorySlug: 'subsetor_corte',
    nullable: true,
    foreignKeyName: 'fk_pecas_planta_setor_corte_opcao',
    deleteRule: 'NO ACTION',
  },
  {
    table: 'checklist_templates',
    optionColumn: 'setor_tipo_opcao_id',
    categorySlug: 'setor_tipo',
    nullable: false,
    foreignKeyName: 'fk_checklist_templates_planta_setor_tipo_opcao',
    deleteRule: 'RESTRICT',
  },
  {
    table: 'catalogo_itens_checklist',
    optionColumn: 'setor_tipo_opcao_id',
    categorySlug: 'setor_tipo',
    nullable: false,
    foreignKeyName: 'fk_catalogo_itens_checklist_planta_setor_tipo_opcao',
    deleteRule: 'RESTRICT',
  },
];

export class FksCompostasConfigOpcaoPorPlanta1792607300000 implements MigrationInterface {
  name = 'FksCompostasConfigOpcaoPorPlanta1792607300000';

  private getSchema(queryRunner: QueryRunner): string {
    return String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
  }

  private quote(identifier: string): string {
    return `"${identifier.replace(/"/g, '""')}"`;
  }

  private normalizeValue(value: string): string {
    return value.trim().toLowerCase();
  }

  private cloneKey(plantaId: string, categoriaId: string, valor: string): string {
    return JSON.stringify([plantaId, categoriaId, this.normalizeValue(valor)]);
  }

  private async lockTables(queryRunner: QueryRunner, schema: string): Promise<void> {
    const tables = [
      'config_opcoes',
      'catalogo_itens_checklist',
      'checklist_templates',
      'pecas',
      'setores',
    ].map((table) => `${this.quote(schema)}.${this.quote(table)}`);

    await queryRunner.query(`LOCK TABLE ${tables.join(', ')} IN SHARE ROW EXCLUSIVE MODE`);
  }

  private async findCategoryId(
    queryRunner: QueryRunner,
    schema: string,
    slug: ConfigOpcaoReferenceSpec['categorySlug'],
  ): Promise<string> {
    const rows = (await queryRunner.query(
      `SELECT id::text AS id FROM ${this.quote(schema)}."config_categorias" WHERE slug = $1`,
      [slug],
    )) as OptionRow[];

    if (rows.length !== 1) {
      throw new Error(
        `[H2.1] Categoria ${slug} ausente ou ambígua em config_categorias; a migration não alterou os vínculos.`,
      );
    }

    return rows[0].id;
  }

  private async planReferenceRepairs(
    queryRunner: QueryRunner,
    schema: string,
    spec: ConfigOpcaoReferenceSpec,
    categoriaId: string,
    clonePlans: Map<string, OptionClone>,
  ): Promise<PlannedCorrection[]> {
    const table = `${this.quote(schema)}.${this.quote(spec.table)}`;
    const optionColumn = this.quote(spec.optionColumn);

    if (!spec.nullable) {
      const missingRows = (await queryRunner.query(
        `SELECT id::text AS id FROM ${table} WHERE ${optionColumn} IS NULL ORDER BY id LIMIT 10`,
      )) as Array<{ id: string }>;
      if (missingRows.length > 0) {
        throw new Error(
          `[H2.1] ${spec.table}.${spec.optionColumn} contém referências nulas em ${missingRows
            .map((row) => row.id)
            .join(', ')}; a migration não removeu nem alterou dados.`,
        );
      }
    }

    const invalidRows = (await queryRunner.query(
      `SELECT
         child.id::text AS "childId",
         child.planta_id::text AS "plantaId",
         child.${optionColumn}::text AS "optionId",
         opcao_origem.id::text AS "sourceOptionId",
         opcao_origem.planta_id::text AS "sourcePlantaId",
         opcao_origem.categoria_id::text AS "sourceCategoriaId",
         opcao_origem.valor AS "sourceValor",
         opcao_origem.label AS "sourceLabel",
         opcao_origem.ordem AS "sourceOrdem",
         opcao_origem.ativo AS "sourceAtivo"
       FROM ${table} child
       LEFT JOIN ${this.quote(schema)}."config_opcoes" opcao_origem
         ON opcao_origem.id = child.${optionColumn}
       WHERE child.${optionColumn} IS NOT NULL
         AND (
           opcao_origem.id IS NULL
           OR opcao_origem.planta_id IS DISTINCT FROM child.planta_id
           OR opcao_origem.categoria_id IS DISTINCT FROM $1::uuid
         )
       ORDER BY child.id`,
      [categoriaId],
    )) as InvalidReferenceRow[];

    const corrections: PlannedCorrection[] = [];
    for (const row of invalidRows) {
      if (!row.sourceOptionId || row.sourceValor === null || !row.sourceCategoriaId) {
        throw new Error(
          `[H2.1] ${spec.table}.id=${row.childId} referencia config_opcoes.id=${row.optionId}, inexistente; sem valor de origem para reparo determinístico.`,
        );
      }

      const candidates = (await queryRunner.query(
        `SELECT id::text AS id
         FROM ${this.quote(schema)}."config_opcoes"
         WHERE planta_id = $1::uuid
           AND categoria_id = $2::uuid
           AND lower(trim(valor)) = lower(trim($3::varchar))
         ORDER BY id`,
        [row.plantaId, categoriaId, row.sourceValor],
      )) as OptionRow[];

      if (candidates.length > 1) {
        throw new Error(
          `[H2.1] Referência ambígua em ${spec.table}.id=${row.childId}: ${candidates.length} opções da planta ${row.plantaId}, categoria ${spec.categorySlug}, valor ${JSON.stringify(row.sourceValor)}. IDs: ${candidates
            .map((candidate) => candidate.id)
            .join(', ')}. Nenhum vínculo foi alterado.`,
        );
      }

      if (candidates.length === 1) {
        corrections.push({
          spec,
          childId: row.childId,
          plantaId: row.plantaId,
          oldOptionId: row.optionId,
          targetOptionId: candidates[0].id,
        });
        continue;
      }

      if (row.sourceCategoriaId !== categoriaId) {
        throw new Error(
          `[H2.1] ${spec.table}.id=${row.childId} referencia a opção da planta ${row.sourcePlantaId} na categoria incorreta (${row.sourceCategoriaId}) e não existe opção ${spec.categorySlug} equivalente na planta ${row.plantaId}; reparo ambíguo/inferência insegura.`,
        );
      }

      const key = this.cloneKey(row.plantaId, categoriaId, row.sourceValor);
      const existingClone = clonePlans.get(key);
      const plannedClone: OptionClone = {
        key,
        plantaId: row.plantaId,
        categoriaId,
        valor: row.sourceValor,
        label: row.sourceLabel ?? row.sourceValor,
        ordem: row.sourceOrdem ?? 0,
        ativo: row.sourceAtivo ?? true,
      };

      if (
        existingClone &&
        (existingClone.valor !== plannedClone.valor ||
          existingClone.label !== plannedClone.label ||
          existingClone.ordem !== plannedClone.ordem ||
          existingClone.ativo !== plannedClone.ativo)
      ) {
        throw new Error(
          `[H2.1] Referências em ${spec.table} exigem opções divergentes para a planta ${row.plantaId}, categoria ${spec.categorySlug}, valor normalizado ${JSON.stringify(this.normalizeValue(row.sourceValor))}; nenhum dado foi alterado.`,
        );
      }

      clonePlans.set(key, existingClone ?? plannedClone);
      corrections.push({
        spec,
        childId: row.childId,
        plantaId: row.plantaId,
        oldOptionId: row.optionId,
        targetCloneKey: key,
      });
    }

    return corrections;
  }

  private async dropSingleColumnOptionForeignKeys(
    queryRunner: QueryRunner,
    schema: string,
    spec: ConfigOpcaoReferenceSpec,
  ): Promise<void> {
    const constraints = (await queryRunner.query(
      `SELECT constraint_row.conname
       FROM pg_constraint constraint_row
       JOIN pg_class child_table ON child_table.oid = constraint_row.conrelid
       JOIN pg_namespace child_schema ON child_schema.oid = child_table.relnamespace
       JOIN pg_class parent_table ON parent_table.oid = constraint_row.confrelid
       JOIN pg_namespace parent_schema ON parent_schema.oid = parent_table.relnamespace
       JOIN pg_attribute option_column
         ON option_column.attrelid = child_table.oid
        AND option_column.attname = $3
       WHERE constraint_row.contype = 'f'
         AND child_schema.nspname = $1
         AND child_table.relname = $2
         AND parent_schema.nspname = $1
         AND parent_table.relname = 'config_opcoes'
         AND constraint_row.conkey = ARRAY[option_column.attnum]::smallint[]`,
      [schema, spec.table, spec.optionColumn],
    )) as ConstraintRow[];

    for (const constraint of constraints) {
      await queryRunner.query(
        `ALTER TABLE ${this.quote(schema)}.${this.quote(spec.table)} DROP CONSTRAINT ${this.quote(constraint.conname)}`,
      );
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = this.getSchema(queryRunner);
    await this.lockTables(queryRunner, schema);

    const categoryIds = new Map<ConfigOpcaoReferenceSpec['categorySlug'], string>();
    for (const spec of REFERENCES) {
      if (!categoryIds.has(spec.categorySlug)) {
        categoryIds.set(
          spec.categorySlug,
          await this.findCategoryId(queryRunner, schema, spec.categorySlug),
        );
      }
    }

    const clonePlans = new Map<string, OptionClone>();
    const corrections: PlannedCorrection[] = [];
    for (const spec of REFERENCES) {
      const categoriaId = categoryIds.get(spec.categorySlug);
      if (!categoriaId) {
        throw new Error(`[H2.1] Categoria ${spec.categorySlug} não resolvida.`);
      }
      corrections.push(
        ...(await this.planReferenceRepairs(queryRunner, schema, spec, categoriaId, clonePlans)),
      );
    }

    const cloneIds = new Map<string, string>();
    for (const clone of clonePlans.values()) {
      const inserted = (await queryRunner.query(
        `INSERT INTO ${this.quote(schema)}."config_opcoes"
           (planta_id, categoria_id, valor, label, ordem, ativo)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
         RETURNING id::text AS id`,
        [clone.plantaId, clone.categoriaId, clone.valor, clone.label, clone.ordem, clone.ativo],
      )) as OptionRow[];
      if (inserted.length !== 1) {
        throw new Error(
          `[H2.1] Não foi possível criar a opção equivalente ${JSON.stringify(clone.valor)} para a planta ${clone.plantaId}.`,
        );
      }
      cloneIds.set(clone.key, inserted[0].id);
    }

    for (const correction of corrections) {
      const targetOptionId =
        correction.targetOptionId ??
        (correction.targetCloneKey ? cloneIds.get(correction.targetCloneKey) : undefined);
      if (!targetOptionId) {
        throw new Error(
          `[H2.1] Destino de reparo não resolvido em ${correction.spec.table}.id=${correction.childId}.`,
        );
      }

      const updateResult = await queryRunner.query(
        `UPDATE ${this.quote(schema)}.${this.quote(correction.spec.table)}
         SET ${this.quote(correction.spec.optionColumn)} = $1::uuid
         WHERE id = $2::uuid
           AND planta_id = $3::uuid
           AND ${this.quote(correction.spec.optionColumn)} = $4::uuid
         RETURNING id::text AS id`,
        [targetOptionId, correction.childId, correction.plantaId, correction.oldOptionId],
        true,
      );
      if (updateResult.affected !== 1 || updateResult.records.length !== 1) {
        throw new Error(
          `[H2.1] O vínculo ${correction.spec.table}.id=${correction.childId} mudou durante a migration; atualização cancelada.`,
        );
      }
    }

    for (const spec of REFERENCES) {
      await this.dropSingleColumnOptionForeignKeys(queryRunner, schema, spec);
    }

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_config_opcoes_planta_id_id"
       ON ${this.quote(schema)}."config_opcoes" (planta_id, id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_setores_planta_tipo_opcao"
       ON ${this.quote(schema)}."setores" (planta_id, tipo_opcao_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pecas_planta_setor_corte_opcao"
       ON ${this.quote(schema)}."pecas" (planta_id, setor_corte_opcao_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_checklist_templates_planta_setor_tipo"
       ON ${this.quote(schema)}."checklist_templates" (planta_id, setor_tipo_opcao_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_catalogo_itens_checklist_planta_setor"
       ON ${this.quote(schema)}."catalogo_itens_checklist" (planta_id, setor_tipo_opcao_id)`,
    );

    for (const spec of REFERENCES) {
      await queryRunner.query(
        `ALTER TABLE ${this.quote(schema)}.${this.quote(spec.table)}
         ADD CONSTRAINT ${this.quote(spec.foreignKeyName)}
         FOREIGN KEY (planta_id, ${this.quote(spec.optionColumn)})
         REFERENCES ${this.quote(schema)}."config_opcoes" (planta_id, id)
         ON DELETE ${spec.deleteRule} ON UPDATE NO ACTION`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = this.getSchema(queryRunner);

    for (const spec of REFERENCES) {
      await queryRunner.query(
        `ALTER TABLE ${this.quote(schema)}.${this.quote(spec.table)}
         DROP CONSTRAINT IF EXISTS ${this.quote(spec.foreignKeyName)}`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE ${this.quote(schema)}."catalogo_itens_checklist"
       ADD CONSTRAINT "fk_catalogo_itens_checklist_setor_tipo_opcao_legacy"
       FOREIGN KEY (setor_tipo_opcao_id)
       REFERENCES ${this.quote(schema)}."config_opcoes" (id)
       ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `DROP INDEX IF EXISTS ${this.quote(schema)}."uq_config_opcoes_planta_id_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS ${this.quote(schema)}."idx_setores_planta_tipo_opcao"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS ${this.quote(schema)}."idx_pecas_planta_setor_corte_opcao"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS ${this.quote(schema)}."idx_checklist_templates_planta_setor_tipo"`,
    );
  }
}

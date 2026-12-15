import { MigrationInterface, QueryRunner } from 'typeorm';

type RelacaoOperacional = {
  tabelaFilha: 'estacoes_trabalho' | 'modelos' | 'pecas' | 'rota_modelo' | 'ordens_teste';
  colunaFilha: 'setor_id' | 'marca_id' | 'modelo_id';
  tabelaPai: 'setores' | 'marcas' | 'modelos';
  constraintName: string;
  legacyConstraintName: string;
  onDelete: 'RESTRICT' | 'CASCADE';
};

const RELACOES: readonly RelacaoOperacional[] = [
  {
    tabelaFilha: 'estacoes_trabalho',
    colunaFilha: 'setor_id',
    tabelaPai: 'setores',
    constraintName: 'fk_estacoes_trabalho_planta_setor',
    legacyConstraintName: 'FK_ab66cf6956b1e15b6319be60102',
    onDelete: 'RESTRICT',
  },
  {
    tabelaFilha: 'modelos',
    colunaFilha: 'marca_id',
    tabelaPai: 'marcas',
    constraintName: 'fk_modelos_planta_marca',
    legacyConstraintName: 'FK_c0e31b1cdff2abf1f9dc0a5937e',
    onDelete: 'RESTRICT',
  },
  {
    tabelaFilha: 'pecas',
    colunaFilha: 'modelo_id',
    tabelaPai: 'modelos',
    constraintName: 'fk_pecas_planta_modelo',
    legacyConstraintName: 'FK_f1f0c9b53475914aa6d30963b5d',
    onDelete: 'RESTRICT',
  },
  {
    tabelaFilha: 'rota_modelo',
    colunaFilha: 'modelo_id',
    tabelaPai: 'modelos',
    constraintName: 'fk_rota_modelo_planta_modelo',
    legacyConstraintName: 'FK_0bf04179ffb14b7f91a801b18a3',
    onDelete: 'CASCADE',
  },
  {
    tabelaFilha: 'rota_modelo',
    colunaFilha: 'setor_id',
    tabelaPai: 'setores',
    constraintName: 'fk_rota_modelo_planta_setor',
    legacyConstraintName: 'FK_913e6348e9e301f48f96a5e5ce4',
    onDelete: 'RESTRICT',
  },
  {
    tabelaFilha: 'ordens_teste',
    colunaFilha: 'modelo_id',
    tabelaPai: 'modelos',
    constraintName: 'fk_ordens_teste_planta_modelo',
    legacyConstraintName: 'FK_b9624e03200c27394e1efee3adb',
    onDelete: 'RESTRICT',
  },
];

const CHAVES_COMPOSTAS = [
  { tabela: 'setores', indice: 'uq_setores_planta_id_id' },
  { tabela: 'marcas', indice: 'uq_marcas_planta_id_id' },
  { tabela: 'modelos', indice: 'uq_modelos_planta_id_id' },
] as const;

const INDICES_FILHOS_NOVOS = [
  { tabela: 'rota_modelo', indice: 'idx_rota_modelo_planta_setor', colunas: 'planta_id, setor_id' },
  { tabela: 'ordens_teste', indice: 'idx_ordens_teste_planta_modelo', colunas: 'planta_id, modelo_id' },
] as const;

type Inconsistencia = {
  id: string;
  plantaId: string;
  parentId: string;
  parentPlantaId: string;
};

export class FksCompostasRelacionamentosOperacionaisPorPlanta1792607400000
  implements MigrationInterface
{
  name = 'FksCompostasRelacionamentosOperacionaisPorPlanta1792607400000';

  private getSchema(queryRunner: QueryRunner): string {
    return String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
  }

  private quote(identifier: string): string {
    return `"${identifier.replace(/"/g, '""')}"`;
  }

  private table(schema: string, tableName: string): string {
    return `${this.quote(schema)}.${this.quote(tableName)}`;
  }

  private async lockTables(queryRunner: QueryRunner, schema: string): Promise<void> {
    const tables = [
      'estacoes_trabalho',
      'marcas',
      'modelos',
      'ordens_teste',
      'pecas',
      'rota_modelo',
      'setores',
    ].map((name) => this.table(schema, name));
    await queryRunner.query(`LOCK TABLE ${tables.join(', ')} IN SHARE ROW EXCLUSIVE MODE`);
  }

  private async validarVinculosPorPlanta(queryRunner: QueryRunner, schema: string): Promise<void> {
    for (const relacao of RELACOES) {
      const inconsistencias = (await queryRunner.query(
        `SELECT filha.id::text AS id,
                filha.planta_id::text AS "plantaId",
                pai.id::text AS "parentId",
                pai.planta_id::text AS "parentPlantaId"
         FROM ${this.table(schema, relacao.tabelaFilha)} filha
         JOIN ${this.table(schema, relacao.tabelaPai)} pai
           ON pai.id = filha.${this.quote(relacao.colunaFilha)}
         WHERE filha.planta_id IS DISTINCT FROM pai.planta_id
         ORDER BY filha.id
         LIMIT 10`,
      )) as Inconsistencia[];

      if (inconsistencias.length > 0) {
        const amostras = inconsistencias
          .map(
            (row) =>
              `${relacao.tabelaFilha}.id=${row.id} planta_id=${row.plantaId} ` +
              `${relacao.tabelaPai}.id=${row.parentId} planta_id=${row.parentPlantaId}`,
          )
          .join('; ');
        throw new Error(
          `[H2.2] Vínculos entre plantas em ${relacao.tabelaFilha}.${relacao.colunaFilha}; ` +
            `a migration não altera planta_id nem repara dados. Amostras: ${amostras}`,
        );
      }
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = this.getSchema(queryRunner);
    await this.lockTables(queryRunner, schema);
    await this.validarVinculosPorPlanta(queryRunner, schema);

    for (const { tabela, indice } of CHAVES_COMPOSTAS) {
      await queryRunner.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${this.quote(indice)}
         ON ${this.table(schema, tabela)} (planta_id, id)`,
      );
    }

    for (const { tabela, indice, colunas } of INDICES_FILHOS_NOVOS) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS ${this.quote(indice)}
         ON ${this.table(schema, tabela)} (${colunas})`,
      );
    }

    for (const relacao of RELACOES) {
      await queryRunner.query(
        `ALTER TABLE ${this.table(schema, relacao.tabelaFilha)}
         ADD CONSTRAINT ${this.quote(relacao.constraintName)}
         FOREIGN KEY (planta_id, ${this.quote(relacao.colunaFilha)})
         REFERENCES ${this.table(schema, relacao.tabelaPai)} (planta_id, id)
         ON DELETE ${relacao.onDelete} ON UPDATE NO ACTION`,
      );
    }

    for (const relacao of RELACOES) {
      await queryRunner.query(
        `ALTER TABLE ${this.table(schema, relacao.tabelaFilha)}
         DROP CONSTRAINT IF EXISTS ${this.quote(relacao.legacyConstraintName)}`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = this.getSchema(queryRunner);

    for (const relacao of RELACOES) {
      await queryRunner.query(
        `ALTER TABLE ${this.table(schema, relacao.tabelaFilha)}
         DROP CONSTRAINT IF EXISTS ${this.quote(relacao.constraintName)}`,
      );
    }

    for (const relacao of RELACOES) {
      await queryRunner.query(
        `ALTER TABLE ${this.table(schema, relacao.tabelaFilha)}
         ADD CONSTRAINT ${this.quote(relacao.legacyConstraintName)}
         FOREIGN KEY (${this.quote(relacao.colunaFilha)})
         REFERENCES ${this.table(schema, relacao.tabelaPai)} (id)
         ON DELETE ${relacao.onDelete} ON UPDATE NO ACTION`,
      );
    }

    for (const { indice } of INDICES_FILHOS_NOVOS) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${this.table(schema, indice)}`);
    }
    for (const { indice } of CHAVES_COMPOSTAS) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${this.table(schema, indice)}`);
    }
  }
}

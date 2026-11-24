import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cria índice GIN trigram parcial composto por expressão sobre
 * `nome`, `numero` e `codigo_original` em `catalogo_pecas` (apenas ativos),
 * permitindo `Bitmap Index Scan` único para buscas filtradas por `ILIKE`.
 */
export class OtimizaIndiceTrigramCatalogoPecas1792605700000 implements MigrationInterface {
  name = 'OtimizaIndiceTrigramCatalogoPecas1792605700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA "${schema}"`);
    const extensionRows: Array<{ schema: string }> = await queryRunner.query(`
      SELECT namespace.nspname AS "schema"
      FROM pg_extension extension
      JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
      WHERE extension.extname = 'pg_trgm'
    `);
    const extensionSchema = extensionRows[0]?.schema;
    if (!extensionSchema) {
      throw new Error('Não foi possível localizar o schema da extensão pg_trgm.');
    }
    const safeExtensionSchema = extensionSchema.replace(/"/g, '""');
    const ginTrgmOpClass = `"${safeExtensionSchema}"."gin_trgm_ops"`;

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_catalogo_pecas_trgm_busca"
      ON "${schema}"."catalogo_pecas"
      USING gin ((COALESCE("nome", '') || ' ' || COALESCE("numero", '') || ' ' || COALESCE("codigo_original", '')) ${ginTrgmOpClass})
      WHERE "ativo" = true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_catalogo_pecas_trgm_busca"`);
  }
}

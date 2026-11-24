import { MigrationInterface, QueryRunner } from 'typeorm';

const HIGH_VOLUME_TABLES = [
  'ordens_teste',
  'rastreamentos',
  'tickets_setor',
  'eventos_transferencia',
  'inspecoes',
  'inspecao_pecas',
  'divergencias',
  'retrabalhos',
  'ocorrencias_producao',
  'etapas_corte',
  'etapa_corte_pecas',
  'etapas_apoio',
  'anexos',
  'checklists',
  'checklist_itens',
  'audit_log',
] as const;

/**
 * Habilita geração nativa de UUIDv7 (RFC 9562) no PostgreSQL via pgcrypto
 * e define `uuid_generate_v7()` como DEFAULT das tabelas de alto volume
 * para eliminar fragmentação aleatória de B-Tree em inserções massivas ou SQL direto.
 */
export class HabilitaUuidv7TabelasAltoVolume1792605600000 implements MigrationInterface {
  name = 'HabilitaUuidv7TabelasAltoVolume1792605600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA "${schema}"`);
    const extensionRows: Array<{ schema: string }> = await queryRunner.query(`
      SELECT namespace.nspname AS "schema"
      FROM pg_extension extension
      JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
      WHERE extension.extname = 'pgcrypto'
    `);
    const extensionSchema = extensionRows[0]?.schema;
    if (!extensionSchema) {
      throw new Error('Não foi possível localizar o schema da extensão pgcrypto.');
    }
    const safeExtensionSchema = extensionSchema.replace(/"/g, '""');

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "${schema}"."uuid_generate_v7"()
      RETURNS uuid
      AS $$
      DECLARE
        unix_ts_ms bytea;
        uuid_bytes bytea;
      BEGIN
        unix_ts_ms := substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3);
        uuid_bytes := unix_ts_ms || "${safeExtensionSchema}".gen_random_bytes(10);
        -- Versão 7 (bits 48..51 = 0111)
        uuid_bytes := set_byte(uuid_bytes, 6, (get_byte(uuid_bytes, 6) & 15) | 112);
        -- Variante RFC 4122/9562 (bits 64..65 = 10)
        uuid_bytes := set_byte(uuid_bytes, 8, (get_byte(uuid_bytes, 8) & 63) | 128);
        RETURN encode(uuid_bytes, 'hex')::uuid;
      END
      $$
      LANGUAGE plpgsql
      VOLATILE;
    `);

    for (const table of HIGH_VOLUME_TABLES) {
      await queryRunner.query(`
        ALTER TABLE "${schema}"."${table}"
        ALTER COLUMN "id" SET DEFAULT "${schema}"."uuid_generate_v7"()
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    const uuidOsspRows: Array<{ schema: string }> = await queryRunner.query(`
      SELECT namespace.nspname AS "schema"
      FROM pg_extension extension
      JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
      WHERE extension.extname = 'uuid-ossp'
    `);
    const safeUuidOsspSchema = (uuidOsspRows[0]?.schema || schema).replace(/"/g, '""');

    for (const table of HIGH_VOLUME_TABLES) {
      if (table === 'audit_log') {
        await queryRunner.query(`
          ALTER TABLE "${schema}"."audit_log"
          ALTER COLUMN "id" DROP DEFAULT
        `);
      } else {
        await queryRunner.query(`
          ALTER TABLE "${schema}"."${table}"
          ALTER COLUMN "id" SET DEFAULT "${safeUuidOsspSchema}".uuid_generate_v4()
        `);
      }
    }

    await queryRunner.query(`DROP FUNCTION IF EXISTS "${schema}"."uuid_generate_v7"()`);
  }
}

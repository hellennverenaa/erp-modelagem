import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration para implementação da estratégia de particionamento declarativo
 * por intervalo de tempo (RANGE por created_at) na tabela de auditoria (audit_log).
 * 
 * Implementa:
 * 1. Tabela particionada declarativamente no PostgreSQL por ano.
 * 2. Criação das partições 2025, 2026, 2027 e DEFAULT (à prova de falhas).
 * 3. Migração atômica de dados legados existentes.
 * 4. Recriação dos índices operacionais em cada partição.
 * 5. Função PL/pgSQL 'garantir_particao_audit_log(ano)' para provisionamento automático contínuo.
 */
export class EstrategiaParticionamentoAuditLog1792605400000 implements MigrationInterface {
  name = 'EstrategiaParticionamentoAuditLog1792605400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    // 1. Cria a estrutura da tabela particionada
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."audit_log_partitioned" (
        "id" uuid NOT NULL,
        "usuario_id" uuid,
        "planta_id" uuid,
        "acao" character varying(150) NOT NULL,
        "entidade_tipo" character varying(100) NOT NULL,
        "entidade_id" uuid NOT NULL,
        "dados_anteriores" jsonb,
        "dados_novos" jsonb,
        "ip_address" character varying(45),
        "created_at" timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT "pk_audit_log_partitioned" PRIMARY KEY ("id", "created_at"),
        CONSTRAINT "fk_audit_log_part_usuario" FOREIGN KEY ("usuario_id") REFERENCES "${schema}"."usuarios"("id") ON DELETE SET NULL
      ) PARTITION BY RANGE ("created_at");
    `);

    // 2. Cria as partições anuais e partição default de contingência
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."audit_log_y2025"
      PARTITION OF "${schema}"."audit_log_partitioned"
      FOR VALUES FROM ('2025-01-01 00:00:00') TO ('2026-01-01 00:00:00');
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."audit_log_y2026"
      PARTITION OF "${schema}"."audit_log_partitioned"
      FOR VALUES FROM ('2026-01-01 00:00:00') TO ('2027-01-01 00:00:00');
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."audit_log_y2027"
      PARTITION OF "${schema}"."audit_log_partitioned"
      FOR VALUES FROM ('2027-01-01 00:00:00') TO ('2028-01-01 00:00:00');
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."audit_log_default"
      PARTITION OF "${schema}"."audit_log_partitioned" DEFAULT;
    `);

    // 3. Migra dados existentes de forma segura e com mapeamento estrito de colunas
    await queryRunner.query(`
      INSERT INTO "${schema}"."audit_log_partitioned" (
        "id", "usuario_id", "planta_id", "acao", "entidade_tipo", "entidade_id",
        "dados_anteriores", "dados_novos", "ip_address", "created_at"
      )
      SELECT
        "id", "usuario_id", "planta_id", "acao", "entidade_tipo", "entidade_id",
        "dados_anteriores", "dados_novos", "ip_address", "created_at"
      FROM "${schema}"."audit_log";
    `);

    // 4. Substituição atômica das tabelas
    await queryRunner.query(`DROP TABLE "${schema}"."audit_log" CASCADE;`);
    await queryRunner.query(`ALTER TABLE "${schema}"."audit_log_partitioned" RENAME TO "audit_log";`);

    // 5. Índices de performance na tabela particionada (herdado automaticamente por todas as partições)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_audit_log_entidade"
      ON "${schema}"."audit_log" ("entidade_tipo", "entidade_id");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_audit_log_planta"
      ON "${schema}"."audit_log" ("planta_id")
      WHERE "planta_id" IS NOT NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_audit_log_created_at"
      ON "${schema}"."audit_log" ("created_at" DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_audit_log_usuario"
      ON "${schema}"."audit_log" ("usuario_id");
    `);

    // 6. Função para criação dinâmica e automática de partições futuras
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "${schema}"."garantir_particao_audit_log"(p_ano INT)
      RETURNS TEXT AS $$
      DECLARE
        v_part_name TEXT;
        v_data_inicio TEXT;
        v_data_fim TEXT;
        v_sql TEXT;
      BEGIN
        v_part_name := 'audit_log_y' || p_ano;
        v_data_inicio := p_ano || '-01-01 00:00:00';
        v_data_fim := (p_ano + 1) || '-01-01 00:00:00';

        IF NOT EXISTS (
          SELECT 1 FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = '${schema}' AND c.relname = v_part_name
        ) THEN
          v_sql := format('CREATE TABLE IF NOT EXISTS "${schema}".%I PARTITION OF "${schema}"."audit_log" FOR VALUES FROM (%L) TO (%L)', v_part_name, v_data_inicio, v_data_fim);
          EXECUTE v_sql;
          RETURN 'Partição ' || v_part_name || ' criada com sucesso.';
        ELSE
          RETURN 'Partição ' || v_part_name || ' já existe.';
        END IF;
      END;
      $$ LANGUAGE plpgsql;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    // Desfaz a função de manutenção
    await queryRunner.query(`DROP FUNCTION IF EXISTS "${schema}"."garantir_particao_audit_log"(INT);`);

    // Recria tabela padrão não particionada
    await queryRunner.query(`
      CREATE TABLE "${schema}"."audit_log_unpart" (
        "id" uuid NOT NULL,
        "usuario_id" uuid,
        "planta_id" uuid,
        "acao" character varying(150) NOT NULL,
        "entidade_tipo" character varying(100) NOT NULL,
        "entidade_id" uuid NOT NULL,
        "dados_anteriores" jsonb,
        "dados_novos" jsonb,
        "ip_address" character varying(45),
        "created_at" timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_log_unpart" PRIMARY KEY ("id"),
        CONSTRAINT "FK_audit_log_usuario_unpart" FOREIGN KEY ("usuario_id") REFERENCES "${schema}"."usuarios"("id") ON DELETE SET NULL
      );
    `);

    await queryRunner.query(`
      INSERT INTO "${schema}"."audit_log_unpart"
      SELECT "id", "usuario_id", "planta_id", "acao", "entidade_tipo", "entidade_id",
             "dados_anteriores", "dados_novos", "ip_address", "created_at"
      FROM "${schema}"."audit_log";
    `);

    await queryRunner.query(`DROP TABLE "${schema}"."audit_log" CASCADE;`);
    await queryRunner.query(`ALTER TABLE "${schema}"."audit_log_unpart" RENAME TO "audit_log";`);
  }
}

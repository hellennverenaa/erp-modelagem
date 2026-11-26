import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration para particionamento declarativo mensal (`RANGE (created_at)`) de `rastreamentos`,
 * adição de `planta_id NOT NULL` com backfill e trigger de compatibilidade, preservação das
 * 3 FKs de entrada via chave composta `("rastreamento_id", "rastreamento_created_at")`,
 * provisionamento automático de partições futuras (+6 meses) e ajuste fino de armazenamento
 * (`gin_pending_list_limit`, `autovacuum`, `fillfactor`) em `catalogo_pecas`.
 */
export class ParticionamentoRastreamentosEStorageTuning1792605800000 implements MigrationInterface {
  name = 'ParticionamentoRastreamentosEStorageTuning1792605800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rawSchema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    );
    const schema = rawSchema.replace(/"/g, '""');
    const sqlSchemaLiteral = rawSchema.replace(/'/g, "''");

    // 1. Validação prévia: garante que todos os rastreamentos existentes possuem planta_id resolvível
    await queryRunner.query(`
      DO $$
      DECLARE
        v_orfaos integer;
      BEGIN
        SELECT COUNT(*)::integer
          INTO v_orfaos
          FROM "${schema}"."rastreamentos" r
          LEFT JOIN "${schema}"."ordens_teste" ot ON ot."id" = r."ordem_teste_id"
          LEFT JOIN "${schema}"."setores" st ON st."id" = r."setor_id"
         WHERE COALESCE(ot."planta_id", st."planta_id") IS NULL;

        IF v_orfaos > 0 THEN
          RAISE EXCEPTION 'Migração abortada: % registro(s) em "${sqlSchemaLiteral}"."rastreamentos" sem planta_id resolvível via ordens_teste ou setores.', v_orfaos;
        END IF;
      END $$;
    `);

    // 2. Cria a tabela pai particionada por RANGE ("created_at") com UUIDv7, planta_id NOT NULL e 7 FKs de saída
    await queryRunner.query(`
      CREATE TABLE "${schema}"."rastreamentos_partitioned" (
        "id" uuid NOT NULL DEFAULT "${schema}"."uuid_generate_v7"(),
        "ordem_teste_id" uuid NOT NULL,
        "planta_id" uuid NOT NULL,
        "peca_id" uuid,
        "setor_id" uuid NOT NULL,
        "estacao_id" uuid,
        "operador_entrada_id" uuid,
        "operador_saida_id" uuid,
        "inspecao_saida_id" uuid,
        "tipoLote" "${schema}"."rastreamentos_tipolote_enum" NOT NULL DEFAULT 'LOTE_PRINCIPAL',
        "data_entrada" timestamp without time zone,
        "data_saida" timestamp without time zone,
        "tempo_permanencia_min" integer,
        "tempo_pausado_min" integer DEFAULT 0,
        "status" "${schema}"."rastreamentos_status_enum" NOT NULL DEFAULT 'EM_PROCESSO',
        "created_at" timestamp without time zone NOT NULL DEFAULT now(),
        "updated_at" timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT "pk_rastreamentos_partitioned" PRIMARY KEY ("id", "created_at"),
        CONSTRAINT "fk_rastreamentos_ordem_teste" FOREIGN KEY ("ordem_teste_id")
          REFERENCES "${schema}"."ordens_teste"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_rastreamentos_planta" FOREIGN KEY ("planta_id")
          REFERENCES "${schema}"."plantas"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_rastreamentos_peca" FOREIGN KEY ("peca_id")
          REFERENCES "${schema}"."pecas"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_rastreamentos_setor" FOREIGN KEY ("setor_id")
          REFERENCES "${schema}"."setores"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_rastreamentos_estacao" FOREIGN KEY ("estacao_id")
          REFERENCES "${schema}"."estacoes_trabalho"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_rastreamentos_operador_entrada" FOREIGN KEY ("operador_entrada_id")
          REFERENCES "${schema}"."usuarios"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_rastreamentos_operador_saida" FOREIGN KEY ("operador_saida_id")
          REFERENCES "${schema}"."usuarios"("id") ON DELETE SET NULL
      ) PARTITION BY RANGE ("created_at");
    `);

    // 3. Cria partições iniciais: histórica (< 2026-01), mensais de 2026-01 até CURRENT_DATE + 6 meses e DEFAULT
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."rastreamentos_hist_pre2026"
      PARTITION OF "${schema}"."rastreamentos_partitioned"
      FOR VALUES FROM (MINVALUE) TO ('2026-01-01 00:00:00');
    `);

    await queryRunner.query(`
      DO $$
      DECLARE
        v_mes_atual DATE := DATE '2026-01-01';
        v_mes_limite DATE := (date_trunc('month', CURRENT_DATE) + INTERVAL '6 months')::date;
        v_mes_proximo DATE;
        v_part_name TEXT;
      BEGIN
        WHILE v_mes_atual <= v_mes_limite LOOP
          v_mes_proximo := (v_mes_atual + INTERVAL '1 month')::date;
          v_part_name := format('rastreamentos_y%sm%s', to_char(v_mes_atual, 'YYYY'), to_char(v_mes_atual, 'MM'));

          EXECUTE format(
            'CREATE TABLE IF NOT EXISTS %I.%I PARTITION OF %I.%I FOR VALUES FROM (%L) TO (%L)',
            '${sqlSchemaLiteral}',
            v_part_name,
            '${sqlSchemaLiteral}',
            'rastreamentos_partitioned',
            to_char(v_mes_atual, 'YYYY-MM-DD 00:00:00'),
            to_char(v_mes_proximo, 'YYYY-MM-DD 00:00:00')
          );

          v_mes_atual := v_mes_proximo;
        END LOOP;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}"."rastreamentos_default"
      PARTITION OF "${schema}"."rastreamentos_partitioned" DEFAULT;
    `);

    // 4. Migra todos os registros existentes com backfill determinístico de planta_id e tempo_pausado_min
    await queryRunner.query(`
      INSERT INTO "${schema}"."rastreamentos_partitioned" (
        "id", "ordem_teste_id", "planta_id", "peca_id", "setor_id", "estacao_id",
        "operador_entrada_id", "operador_saida_id", "inspecao_saida_id",
        "tipoLote", "data_entrada", "data_saida", "tempo_permanencia_min",
        "tempo_pausado_min", "status", "created_at", "updated_at"
      )
      SELECT
        r."id",
        r."ordem_teste_id",
        COALESCE(ot."planta_id", st."planta_id") AS "planta_id",
        r."peca_id",
        r."setor_id",
        r."estacao_id",
        r."operador_entrada_id",
        r."operador_saida_id",
        r."inspecao_saida_id",
        r."tipoLote",
        r."data_entrada",
        r."data_saida",
        r."tempo_permanencia_min",
        COALESCE(r."tempo_pausado_min", 0),
        r."status",
        r."created_at",
        r."updated_at"
      FROM "${schema}"."rastreamentos" r
      LEFT JOIN "${schema}"."ordens_teste" ot ON ot."id" = r."ordem_teste_id"
      LEFT JOIN "${schema}"."setores" st ON st."id" = r."setor_id";
    `);

    // 5. Prepara as 3 tabelas filhas com rastreamento_created_at e remove FKs antigas apontando para rastreamentos(id)
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_corte"
      ADD COLUMN IF NOT EXISTS "rastreamento_created_at" timestamp without time zone;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_apoio"
      ADD COLUMN IF NOT EXISTS "rastreamento_created_at" timestamp without time zone;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao"
      ADD COLUMN IF NOT EXISTS "rastreamento_created_at" timestamp without time zone;
    `);

    await queryRunner.query(`
      UPDATE "${schema}"."etapas_corte" ec
      SET "rastreamento_created_at" = r."created_at"
      FROM "${schema}"."rastreamentos" r
      WHERE ec."rastreamento_id" = r."id";
    `);
    await queryRunner.query(`
      UPDATE "${schema}"."etapas_apoio" ea
      SET "rastreamento_created_at" = r."created_at"
      FROM "${schema}"."rastreamentos" r
      WHERE ea."rastreamento_id" = r."id";
    `);
    await queryRunner.query(`
      UPDATE "${schema}"."ocorrencias_producao" op
      SET "rastreamento_created_at" = r."created_at"
      FROM "${schema}"."rastreamentos" r
      WHERE op."rastreamento_id" = r."id";
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_corte"
      ALTER COLUMN "rastreamento_created_at" SET NOT NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_apoio"
      ALTER COLUMN "rastreamento_created_at" SET NOT NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao"
      ADD CONSTRAINT "chk_ocorrencias_rastreamento_pair"
      CHECK (
        ("rastreamento_id" IS NULL AND "rastreamento_created_at" IS NULL)
        OR ("rastreamento_id" IS NOT NULL AND "rastreamento_created_at" IS NOT NULL)
      );
    `);

    await queryRunner.query(`
      DO $$
      DECLARE
        v_fk RECORD;
      BEGIN
        FOR v_fk IN
          SELECT n.nspname AS table_schema, c.relname AS table_name, con.conname AS constraint_name
          FROM pg_constraint con
          JOIN pg_class c ON c.oid = con.conrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE con.contype = 'f'
            AND con.confrelid = '"${schema}"."rastreamentos"'::regclass
            AND n.nspname = '${sqlSchemaLiteral}'
            AND c.relname IN ('etapas_corte', 'etapas_apoio', 'ocorrencias_producao')
        LOOP
          EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', v_fk.table_schema, v_fk.table_name, v_fk.constraint_name);
        END LOOP;
      END $$;
    `);

    // 6. Swap atômico da tabela antiga pela particionada
    await queryRunner.query(`DROP TABLE "${schema}"."rastreamentos";`);
    await queryRunner.query(`ALTER TABLE "${schema}"."rastreamentos_partitioned" RENAME TO "rastreamentos";`);

    // 7. Índices na tabela pai particionada (propagados automaticamente às partições existentes e futuras)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_planta_created_at"
      ON "${schema}"."rastreamentos" ("planta_id", "created_at" DESC);
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_planta_ordem_setor_lote"
      ON "${schema}"."rastreamentos" ("planta_id", "ordem_teste_id", "setor_id", "tipoLote", "status");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_planta_setor_datas"
      ON "${schema}"."rastreamentos" ("planta_id", "setor_id", "data_entrada", "data_saida");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamento_lookup_esteira"
      ON "${schema}"."rastreamentos" ("ordem_teste_id", "setor_id", "tipoLote", "data_saida");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_ordem_tipo_status"
      ON "${schema}"."rastreamentos" ("ordem_teste_id", "tipoLote", "status");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_setor_datas"
      ON "${schema}"."rastreamentos" ("setor_id", "data_entrada", "data_saida");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_peca_id"
      ON "${schema}"."rastreamentos" ("peca_id")
      WHERE "peca_id" IS NOT NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_estacao_id"
      ON "${schema}"."rastreamentos" ("estacao_id")
      WHERE "estacao_id" IS NOT NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_operador_entrada_id"
      ON "${schema}"."rastreamentos" ("operador_entrada_id")
      WHERE "operador_entrada_id" IS NOT NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_operador_saida_id"
      ON "${schema}"."rastreamentos" ("operador_saida_id")
      WHERE "operador_saida_id" IS NOT NULL;
    `);

    // 8. Índices compostos e FKs compostas nas 3 tabelas filhas
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_etapas_corte_rastreamento";`);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_etapas_corte_rastreamento_comp"
      ON "${schema}"."etapas_corte" ("rastreamento_id", "rastreamento_created_at");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_etapas_apoio_rastreamento_comp"
      ON "${schema}"."etapas_apoio" ("rastreamento_id", "rastreamento_created_at");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_ocorrencias_rastreamento_comp"
      ON "${schema}"."ocorrencias_producao" ("rastreamento_id", "rastreamento_created_at")
      WHERE "rastreamento_id" IS NOT NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_corte"
      ADD CONSTRAINT "fk_etapas_corte_rastreamento"
      FOREIGN KEY ("rastreamento_id", "rastreamento_created_at")
      REFERENCES "${schema}"."rastreamentos"("id", "created_at")
      ON DELETE CASCADE;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_apoio"
      ADD CONSTRAINT "fk_etapas_apoio_rastreamento"
      FOREIGN KEY ("rastreamento_id", "rastreamento_created_at")
      REFERENCES "${schema}"."rastreamentos"("id", "created_at")
      ON DELETE CASCADE;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao"
      ADD CONSTRAINT "fk_ocorrencias_producao_rastreamento"
      FOREIGN KEY ("rastreamento_id", "rastreamento_created_at")
      REFERENCES "${schema}"."rastreamentos"("id", "created_at")
      ON DELETE SET NULL ("rastreamento_id", "rastreamento_created_at");
    `);

    // 9. Funções PL/pgSQL e triggers de salvaguarda (planta_id e sincronização de rastreamento_created_at)
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "${schema}"."fn_rastreamentos_autofill_planta_id"()
      RETURNS TRIGGER AS $$
      DECLARE
        v_planta_id uuid;
      BEGIN
        SELECT o."planta_id"
          INTO v_planta_id
          FROM "${schema}"."ordens_teste" o
         WHERE o."id" = NEW."ordem_teste_id";

        IF v_planta_id IS NULL AND NEW."setor_id" IS NOT NULL THEN
          SELECT s."planta_id"
            INTO v_planta_id
            FROM "${schema}"."setores" s
           WHERE s."id" = NEW."setor_id";
        END IF;

        IF v_planta_id IS NULL THEN
          RAISE EXCEPTION 'Não foi possível resolver planta_id para rastreamento (ordem_teste_id=%, setor_id=%).',
            NEW."ordem_teste_id", NEW."setor_id";
        END IF;

        IF NEW."planta_id" IS NULL OR (
          TG_OP = 'UPDATE'
          AND NEW."ordem_teste_id" IS DISTINCT FROM OLD."ordem_teste_id"
          AND NEW."planta_id" IS NOT DISTINCT FROM OLD."planta_id"
        ) THEN
          NEW."planta_id" := v_planta_id;
        ELSIF NEW."planta_id" IS DISTINCT FROM v_planta_id THEN
          RAISE EXCEPTION 'Violação de isolamento de planta: planta_id (%) diverge da ordem_teste_id (%).',
            NEW."planta_id", NEW."ordem_teste_id";
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_rastreamentos_autofill_planta_id"
      BEFORE INSERT OR UPDATE OF "ordem_teste_id", "planta_id"
      ON "${schema}"."rastreamentos"
      FOR EACH ROW
      EXECUTE FUNCTION "${schema}"."fn_rastreamentos_autofill_planta_id"();
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "${schema}"."fn_sync_rastreamento_created_at"()
      RETURNS TRIGGER AS $$
      DECLARE
        v_created_at timestamp without time zone;
      BEGIN
        IF NEW."rastreamento_id" IS NULL THEN
          NEW."rastreamento_created_at" := NULL;
          RETURN NEW;
        END IF;

        IF NEW."rastreamento_created_at" IS NULL
           OR (TG_OP = 'UPDATE' AND NEW."rastreamento_id" IS DISTINCT FROM OLD."rastreamento_id") THEN
          SELECT r."created_at"
            INTO v_created_at
            FROM "${schema}"."rastreamentos" r
           WHERE r."id" = NEW."rastreamento_id"
           ORDER BY r."created_at" DESC
           LIMIT 1;

          IF v_created_at IS NULL THEN
            RAISE EXCEPTION 'Rastreamento % não encontrado para sincronização de rastreamento_created_at.',
              NEW."rastreamento_id";
          END IF;

          NEW."rastreamento_created_at" := v_created_at;
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_etapas_corte_sync_rastreamento_created_at"
      BEFORE INSERT OR UPDATE OF "rastreamento_id", "rastreamento_created_at"
      ON "${schema}"."etapas_corte"
      FOR EACH ROW
      EXECUTE FUNCTION "${schema}"."fn_sync_rastreamento_created_at"();
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_etapas_apoio_sync_rastreamento_created_at"
      BEFORE INSERT OR UPDATE OF "rastreamento_id", "rastreamento_created_at"
      ON "${schema}"."etapas_apoio"
      FOR EACH ROW
      EXECUTE FUNCTION "${schema}"."fn_sync_rastreamento_created_at"();
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_ocorrencias_sync_rastreamento_created_at"
      BEFORE INSERT OR UPDATE OF "rastreamento_id", "rastreamento_created_at"
      ON "${schema}"."ocorrencias_producao"
      FOR EACH ROW
      EXECUTE FUNCTION "${schema}"."fn_sync_rastreamento_created_at"();
    `);

    // 10. Funções PL/pgSQL para provisionamento idempotente e concorrente de partições mensais (+6 meses)
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "${schema}"."garantir_particao_rastreamentos_mes"(p_data_ref DATE)
      RETURNS TEXT AS $$
      DECLARE
        v_inicio timestamp without time zone;
        v_fim timestamp without time zone;
        v_part_name TEXT;
        v_tem_na_default BOOLEAN;
        v_sql TEXT;
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext('${sqlSchemaLiteral}.rastreamentos.partitions'));

        v_inicio := date_trunc('month', p_data_ref)::timestamp without time zone;
        v_fim := (v_inicio + INTERVAL '1 month')::timestamp without time zone;
        v_part_name := format('rastreamentos_y%sm%s', to_char(v_inicio, 'YYYY'), to_char(v_inicio, 'MM'));

        IF EXISTS (
          SELECT 1
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = '${sqlSchemaLiteral}'
            AND c.relname = v_part_name
        ) THEN
          RETURN 'Partição ' || v_part_name || ' já existe.';
        END IF;

        LOCK TABLE "${schema}"."rastreamentos_default" IN SHARE MODE;

        SELECT EXISTS (
          SELECT 1
          FROM "${schema}"."rastreamentos_default" d
          WHERE d."created_at" >= v_inicio
            AND d."created_at" < v_fim
        ) INTO v_tem_na_default;

        IF v_tem_na_default THEN
          RETURN 'ALERTA: Partição ' || v_part_name || ' bloqueada por registros existentes em rastreamentos_default.';
        END IF;

        v_sql := format(
          'CREATE TABLE IF NOT EXISTS %I.%I PARTITION OF %I.%I FOR VALUES FROM (%L) TO (%L)',
          '${sqlSchemaLiteral}',
          v_part_name,
          '${sqlSchemaLiteral}',
          'rastreamentos',
          to_char(v_inicio, 'YYYY-MM-DD 00:00:00'),
          to_char(v_fim, 'YYYY-MM-DD 00:00:00')
        );
        BEGIN
          EXECUTE v_sql;
        EXCEPTION
          WHEN check_violation THEN
            RETURN 'ALERTA: Partição ' || v_part_name || ' bloqueada por registros existentes em rastreamentos_default.';
        END;

        RETURN 'Partição ' || v_part_name || ' criada com sucesso.';
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "${schema}"."garantir_particoes_rastreamentos_futuras"(
        p_meses_adiante INT DEFAULT 6,
        p_data_base DATE DEFAULT CURRENT_DATE
      )
      RETURNS TABLE ("particao" TEXT, "resultado" TEXT) AS $$
      DECLARE
        v_offset INT;
        v_mes_base DATE;
        v_data_alvo DATE;
      BEGIN
        IF p_meses_adiante IS NULL OR p_meses_adiante < 0 OR p_meses_adiante > 36 THEN
          RAISE EXCEPTION 'Parâmetro p_meses_adiante (%) inválido: deve estar entre 0 e 36.', p_meses_adiante;
        END IF;

        v_mes_base := date_trunc('month', COALESCE(p_data_base, CURRENT_DATE))::date;

        FOR v_offset IN 0 .. p_meses_adiante LOOP
          v_data_alvo := (v_mes_base + make_interval(months => v_offset))::date;
          "particao" := format('rastreamentos_y%sm%s', to_char(v_data_alvo, 'YYYY'), to_char(v_data_alvo, 'MM'));
          "resultado" := "${schema}"."garantir_particao_rastreamentos_mes"(v_data_alvo);
          RETURN NEXT;
        END LOOP;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      SELECT * FROM "${schema}"."garantir_particoes_rastreamentos_futuras"(6, CURRENT_DATE);
    `);

    // 11. Ajuste fino de armazenamento em catalogo_pecas e índices GIN trigram
    await queryRunner.query(`
      ALTER INDEX "${schema}"."idx_catalogo_pecas_trgm_busca"
      SET (fastupdate = on, gin_pending_list_limit = 1024);
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = '${sqlSchemaLiteral}'
            AND c.relname = 'idx_catalogo_pecas_trgm_nome'
            AND c.relkind = 'i'
        ) THEN
          ALTER INDEX "${schema}"."idx_catalogo_pecas_trgm_nome"
            SET (fastupdate = on, gin_pending_list_limit = 1024);
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."catalogo_pecas" SET (
        autovacuum_vacuum_scale_factor = 0.01,
        autovacuum_vacuum_threshold = 50,
        autovacuum_analyze_scale_factor = 0.02,
        autovacuum_analyze_threshold = 50,
        autovacuum_vacuum_cost_delay = 2,
        autovacuum_vacuum_cost_limit = 1000,
        fillfactor = 90
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const rawSchema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    );
    const schema = rawSchema.replace(/"/g, '""');
    const sqlSchemaLiteral = rawSchema.replace(/'/g, "''");

    // 1. Reverte ajustes de armazenamento de catalogo_pecas e índices GIN trigram
    await queryRunner.query(`
      ALTER TABLE "${schema}"."catalogo_pecas" RESET (
        autovacuum_vacuum_scale_factor,
        autovacuum_vacuum_threshold,
        autovacuum_analyze_scale_factor,
        autovacuum_analyze_threshold,
        autovacuum_vacuum_cost_delay,
        autovacuum_vacuum_cost_limit,
        fillfactor
      );
    `);

    await queryRunner.query(`
      ALTER INDEX IF EXISTS "${schema}"."idx_catalogo_pecas_trgm_busca"
      RESET (fastupdate, gin_pending_list_limit);
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = '${sqlSchemaLiteral}'
            AND c.relname = 'idx_catalogo_pecas_trgm_nome'
            AND c.relkind = 'i'
        ) THEN
          ALTER INDEX "${schema}"."idx_catalogo_pecas_trgm_nome"
            RESET (fastupdate, gin_pending_list_limit);
        END IF;
      END $$;
    `);

    // 2. Remove funções de provisionamento de partições
    await queryRunner.query(`DROP FUNCTION IF EXISTS "${schema}"."garantir_particoes_rastreamentos_futuras"(INT, DATE);`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS "${schema}"."garantir_particao_rastreamentos_mes"(DATE);`);

    // 3. Remove FKs compostas, check, triggers e coluna rastreamento_created_at nas 3 tabelas filhas
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_corte" DROP CONSTRAINT IF EXISTS "fk_etapas_corte_rastreamento";
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_apoio" DROP CONSTRAINT IF EXISTS "fk_etapas_apoio_rastreamento";
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao" DROP CONSTRAINT IF EXISTS "fk_ocorrencias_producao_rastreamento";
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao" DROP CONSTRAINT IF EXISTS "chk_ocorrencias_rastreamento_pair";
    `);

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "trg_etapas_corte_sync_rastreamento_created_at" ON "${schema}"."etapas_corte";
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "trg_etapas_apoio_sync_rastreamento_created_at" ON "${schema}"."etapas_apoio";
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "trg_ocorrencias_sync_rastreamento_created_at" ON "${schema}"."ocorrencias_producao";
    `);
    await queryRunner.query(`DROP FUNCTION IF EXISTS "${schema}"."fn_sync_rastreamento_created_at"();`);

    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_etapas_corte_rastreamento_comp";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_etapas_apoio_rastreamento_comp";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_ocorrencias_rastreamento_comp";`);

    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_corte" DROP COLUMN IF EXISTS "rastreamento_created_at";
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_apoio" DROP COLUMN IF EXISTS "rastreamento_created_at";
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao" DROP COLUMN IF EXISTS "rastreamento_created_at";
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_etapas_corte_rastreamento"
      ON "${schema}"."etapas_corte" ("rastreamento_id");
    `);

    // 4. Remove trigger e função de autofill de planta_id
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "trg_rastreamentos_autofill_planta_id" ON "${schema}"."rastreamentos";
    `);
    await queryRunner.query(`DROP FUNCTION IF EXISTS "${schema}"."fn_rastreamentos_autofill_planta_id"();`);

    // 5. Recria tabela rastreamentos não particionada sem planta_id e restaura dados e FKs originais
    await queryRunner.query(`
      CREATE TABLE "${schema}"."rastreamentos_unpart" (
        "id" uuid NOT NULL DEFAULT "${schema}"."uuid_generate_v7"(),
        "ordem_teste_id" uuid NOT NULL,
        "peca_id" uuid,
        "setor_id" uuid NOT NULL,
        "estacao_id" uuid,
        "operador_entrada_id" uuid,
        "operador_saida_id" uuid,
        "inspecao_saida_id" uuid,
        "tipoLote" "${schema}"."rastreamentos_tipolote_enum" NOT NULL DEFAULT 'LOTE_PRINCIPAL',
        "data_entrada" timestamp without time zone,
        "data_saida" timestamp without time zone,
        "tempo_permanencia_min" integer,
        "tempo_pausado_min" integer DEFAULT 0,
        "status" "${schema}"."rastreamentos_status_enum" NOT NULL DEFAULT 'EM_PROCESSO',
        "created_at" timestamp without time zone NOT NULL DEFAULT now(),
        "updated_at" timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_db6df48ed83f097f3b94ee453a7" PRIMARY KEY ("id"),
        CONSTRAINT "FK_b6bfb32ef498b14388769dad25c" FOREIGN KEY ("ordem_teste_id")
          REFERENCES "${schema}"."ordens_teste"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_8c81857cf62a88c9eccff33c31a" FOREIGN KEY ("peca_id")
          REFERENCES "${schema}"."pecas"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_33670fb8568b2df5c2665597f91" FOREIGN KEY ("setor_id")
          REFERENCES "${schema}"."setores"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_ad21a99ce3052add543badcd8d1" FOREIGN KEY ("estacao_id")
          REFERENCES "${schema}"."estacoes_trabalho"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_6aad5acaff24d590d0ee14a2084" FOREIGN KEY ("operador_entrada_id")
          REFERENCES "${schema}"."usuarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_9353d8f5884a7a505bf0fa227d1" FOREIGN KEY ("operador_saida_id")
          REFERENCES "${schema}"."usuarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      );
    `);

    await queryRunner.query(`
      INSERT INTO "${schema}"."rastreamentos_unpart" (
        "id", "ordem_teste_id", "peca_id", "setor_id", "estacao_id",
        "operador_entrada_id", "operador_saida_id", "inspecao_saida_id",
        "tipoLote", "data_entrada", "data_saida", "tempo_permanencia_min",
        "tempo_pausado_min", "status", "created_at", "updated_at"
      )
      SELECT
        "id", "ordem_teste_id", "peca_id", "setor_id", "estacao_id",
        "operador_entrada_id", "operador_saida_id", "inspecao_saida_id",
        "tipoLote", "data_entrada", "data_saida", "tempo_permanencia_min",
        "tempo_pausado_min", "status", "created_at", "updated_at"
      FROM "${schema}"."rastreamentos";
    `);

    await queryRunner.query(`DROP TABLE "${schema}"."rastreamentos";`);
    await queryRunner.query(`ALTER TABLE "${schema}"."rastreamentos_unpart" RENAME TO "rastreamentos";`);

    // 6. Recria os 4 índices originais em rastreamentos
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamento_lookup_esteira"
      ON "${schema}"."rastreamentos" ("ordem_teste_id", "setor_id", "tipoLote", "data_saida");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_ordem_tipo_status"
      ON "${schema}"."rastreamentos" ("ordem_teste_id", "tipoLote", "status");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_setor_datas"
      ON "${schema}"."rastreamentos" ("setor_id", "data_entrada", "data_saida");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamentos_peca_id"
      ON "${schema}"."rastreamentos" ("peca_id")
      WHERE "peca_id" IS NOT NULL;
    `);

    // 7. Restaura as 3 FKs simples nas tabelas filhas
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_apoio"
      ADD CONSTRAINT "FK_8b7d6b50de63a4dd277c92dff0f"
      FOREIGN KEY ("rastreamento_id")
      REFERENCES "${schema}"."rastreamentos"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."etapas_corte"
      ADD CONSTRAINT "FK_439465015bca93b7e033ad488bb"
      FOREIGN KEY ("rastreamento_id")
      REFERENCES "${schema}"."rastreamentos"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
    `);
    await queryRunner.query(`
      ALTER TABLE "${schema}"."ocorrencias_producao"
      ADD CONSTRAINT "FK_962ac85cc8924c93fc265c59f2c"
      FOREIGN KEY ("rastreamento_id")
      REFERENCES "${schema}"."rastreamentos"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
    `);
  }
}

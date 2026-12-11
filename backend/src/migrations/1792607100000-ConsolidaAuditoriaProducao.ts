import { MigrationInterface, QueryRunner } from 'typeorm';

/** Consolida o catálogo global e os ajustes de integridade da auditoria de produção. */
export class ConsolidaAuditoriaProducao1792607100000 implements MigrationInterface {
  name = 'ConsolidaAuditoriaProducao1792607100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      LOCK TABLE erp_modelagem.catalogo_pecas, erp_modelagem.pecas IN SHARE ROW EXCLUSIVE MODE;
      ALTER TABLE erp_modelagem.catalogo_pecas
        DROP CONSTRAINT IF EXISTS fk_catalogo_pecas_planta,
        DROP CONSTRAINT IF EXISTS uq_catalogo_pecas_planta_numero;
      DROP INDEX IF EXISTS erp_modelagem.uq_catalogo_pecas_planta_numero;
      DROP INDEX IF EXISTS erp_modelagem.idx_catalogo_pecas_planta_ativo;

      -- O menor UUID é o sobrevivente determinístico de cada número.
      WITH mapa AS (
        SELECT id, first_value(id) OVER (PARTITION BY numero ORDER BY id) AS mantido
        FROM erp_modelagem.catalogo_pecas
      )
      UPDATE erp_modelagem.pecas p SET catalogo_peca_id = m.mantido
      FROM mapa m WHERE p.catalogo_peca_id = m.id AND m.id <> m.mantido;
      DELETE FROM erp_modelagem.catalogo_pecas c
      USING erp_modelagem.catalogo_pecas mantido
      WHERE c.numero = mantido.numero AND c.id > mantido.id;
      ALTER TABLE erp_modelagem.catalogo_pecas DROP COLUMN IF EXISTS planta_id;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_catalogo_pecas_numero
        ON erp_modelagem.catalogo_pecas (numero);

      ALTER TABLE erp_modelagem.modelos DROP CONSTRAINT IF EXISTS "UQ_modelos_codigo_produto";
      DROP INDEX IF EXISTS erp_modelagem."UQ_modelos_codigo_produto";
      ALTER TABLE erp_modelagem.anexos ADD COLUMN IF NOT EXISTS planta_id UUID NULL;
    `);

    // Tipos de anexo são nomes de tabelas. Somente tabelas reais do schema são consultadas.
    // Entidades sem planta direta podem obter a planta pelo modelo, ordem ou rastreamento.
    await queryRunner.query(`
      DO $$
      DECLARE t record; vinculo record;
      BEGIN
        FOR t IN
          SELECT c.table_name FROM information_schema.columns c
          WHERE c.table_schema = 'erp_modelagem' AND c.column_name = 'planta_id'
            AND c.table_name <> 'anexos'
            AND EXISTS (SELECT 1 FROM information_schema.columns i
              WHERE i.table_schema = c.table_schema AND i.table_name = c.table_name AND i.column_name = 'id')
        LOOP
          EXECUTE format('UPDATE erp_modelagem.anexos a SET planta_id = e.planta_id
            FROM erp_modelagem.%I e WHERE a.planta_id IS NULL
            AND a.entidade_tipo = %L AND a.entidade_id = e.id', t.table_name, t.table_name);
        END LOOP;
        FOR vinculo IN SELECT * FROM (VALUES
          ('ordem_teste_id', 'ordens_teste'), ('rastreamento_id', 'rastreamentos'), ('modelo_id', 'modelos')
        ) AS v(coluna, destino)
        LOOP
          FOR t IN SELECT table_name FROM information_schema.columns
            WHERE table_schema = 'erp_modelagem' AND column_name = vinculo.coluna
          LOOP
            EXECUTE format('UPDATE erp_modelagem.anexos a SET planta_id = p.planta_id
              FROM erp_modelagem.%I e JOIN erp_modelagem.%I p ON p.id = e.%I
              WHERE a.planta_id IS NULL AND a.entidade_tipo = %L AND a.entidade_id = e.id',
              t.table_name, vinculo.destino, vinculo.coluna, t.table_name);
          END LOOP;
        END LOOP;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid = 'erp_modelagem.anexos'::regclass AND contype = 'f'
          AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
            WHERE attrelid = 'erp_modelagem.anexos'::regclass AND attname = 'planta_id')]::smallint[])
        THEN
          ALTER TABLE erp_modelagem.anexos ADD CONSTRAINT fk_anexos_planta
            FOREIGN KEY (planta_id) REFERENCES erp_modelagem.plantas(id) ON DELETE RESTRICT;
        END IF;
      END $$;
      CREATE INDEX IF NOT EXISTS idx_anexos_entidade ON erp_modelagem.anexos (entidade_tipo, entidade_id);
    `);

    await queryRunner.query(`
      DO $$
      DECLARE fk record;
      BEGIN
        FOR fk IN
          SELECT c.conrelid::regclass AS tabela, c.conname, pg_get_constraintdef(c.oid) AS definicao
          FROM pg_constraint c
          JOIN pg_class origem ON origem.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = origem.relnamespace
          JOIN pg_class destino ON destino.oid = c.confrelid
          WHERE n.nspname = 'erp_modelagem' AND c.contype = 'f' AND c.confdeltype = 'c'
            AND c.conparentid = 0
            AND (destino.oid = 'erp_modelagem.ordens_teste'::regclass
              OR (destino.oid = 'erp_modelagem.rastreamentos'::regclass AND origem.relname IN ('etapas_corte', 'etapas_apoio'))
              OR (origem.relname = 'config_opcoes' AND destino.relname = 'config_categorias')
              OR (origem.relname = 'configuracao_historico' AND destino.relname = 'configuracoes_sistema'))
        LOOP
          EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tabela, fk.conname);
          EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.tabela, fk.conname,
            replace(fk.definicao, 'ON DELETE CASCADE', 'ON DELETE RESTRICT'));
        END LOOP;
      END $$;
      UPDATE erp_modelagem.transicoes_fluxo SET exige_checklist = false WHERE exige_checklist = true;
    `);

    for (const index of [
      'idx_catalogo_pecas_trgm_nome', 'idx_config_opcoes_planta_categoria',
      'idx_configuracoes_sistema_categoria_ativo', 'idx_transicoes_origem_destino',
      'idx_tickets_setor_codigo_setor', 'idx_rastreamentos_setor_datas', 'idx_ordens_teste_modelo_planta',
    ]) {
      await queryRunner.query(`DROP INDEX IF EXISTS erp_modelagem."${index}"`);
    }

    for (const [table, columns, index] of [
      ['modelos', 'planta_id, marca_id', 'idx_modelos_planta_marca'],
      ['setores', 'planta_id, ativo', 'idx_setores_planta_ativo'],
      ['usuarios', 'planta_id, ativo', 'idx_usuarios_planta_ativo'],
      ['usuarios', 'perfil_id', 'idx_usuarios_perfil'],
      ['pecas', 'catalogo_peca_id', 'idx_pecas_catalogo_peca'],
      ['divergencias', 'inspecao_id', 'idx_divergencias_inspecao'],
      ['retrabalhos', 'divergencia_id', 'idx_retrabalhos_divergencia'],
      ['aprovacoes_finais', 'ordem_teste_id', 'idx_aprovacoes_finais_ordem_teste'],
      ['checklists', 'ordem_teste_id, status', 'idx_checklists_ordem_status'],
    ]) {
      await queryRunner.query(`CREATE INDEX IF NOT EXISTS "${index}" ON erp_modelagem."${table}" (${columns})`);
    }

    for (const table of [
      'catalogo_pecas', 'catalogo_itens_checklist', 'configuracoes_sistema',
      'configuracao_historico', 'transicoes_fluxo',
    ]) {
      await queryRunner.query(`ALTER TABLE erp_modelagem."${table}" ALTER COLUMN id SET DEFAULT erp_modelagem.uuid_generate_v7()`);
    }
    await queryRunner.query(`
      ALTER TABLE erp_modelagem.plantas ALTER COLUMN codigo SET NOT NULL;
      UPDATE erp_modelagem.ordens_teste SET possui_caixa_teste = false WHERE possui_caixa_teste IS NULL;
      ALTER TABLE erp_modelagem.ordens_teste ALTER COLUMN possui_caixa_teste SET DEFAULT false;
      ALTER TABLE erp_modelagem.ordens_teste ALTER COLUMN possui_caixa_teste SET NOT NULL;
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // A deduplicação perde a associação original por planta; não há reversão fiel.
    throw new Error('Migration irreversível: restaure um backup para recuperar o catálogo por planta e os checklists anteriores.');
  }
}

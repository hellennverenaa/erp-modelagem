import { AppDataSource } from '../config/database';
import { logger } from '../config/logger';

async function limparDadosTeste(): Promise<void> {
  await AppDataSource.initialize();

  try {
    const schema = String(
      (AppDataSource.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');
    const qualified = (table: string) => `"${schema}"."${table}"`;

    await AppDataSource.transaction(async (manager) => {
      await manager.query(
        'CREATE TEMP TABLE IF NOT EXISTS pg_temp.purge_marca_ids (id uuid PRIMARY KEY) ON COMMIT DROP',
      );
      await manager.query(
        'CREATE TEMP TABLE IF NOT EXISTS pg_temp.purge_modelo_ids (id uuid PRIMARY KEY) ON COMMIT DROP',
      );
      await manager.query(
        'CREATE TEMP TABLE IF NOT EXISTS pg_temp.purge_ordem_ids (id uuid PRIMARY KEY) ON COMMIT DROP',
      );
      await manager.query(
        'CREATE TEMP TABLE IF NOT EXISTS pg_temp.purge_peca_ids (id uuid PRIMARY KEY) ON COMMIT DROP',
      );
      await manager.query(
        'CREATE TEMP TABLE IF NOT EXISTS pg_temp.purge_template_ids (id uuid PRIMARY KEY) ON COMMIT DROP',
      );
      await manager.query(
        'CREATE TEMP TABLE IF NOT EXISTS pg_temp.purge_opcao_ids (id uuid PRIMARY KEY) ON COMMIT DROP',
      );

      await manager.query(`
        INSERT INTO pg_temp.purge_marca_ids (id)
        SELECT id
        FROM ${qualified('marcas')}
        WHERE UPPER(TRIM(nome)) IN ('MARCA FINAL_RACE', 'MARCA FK_COMP')
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        INSERT INTO pg_temp.purge_modelo_ids (id)
        SELECT id
        FROM ${qualified('modelos')}
        WHERE marca_id IN (SELECT id FROM pg_temp.purge_marca_ids)
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        INSERT INTO pg_temp.purge_ordem_ids (id)
        SELECT id
        FROM ${qualified('ordens_teste')}
        WHERE modelo_id IN (SELECT id FROM pg_temp.purge_modelo_ids)
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        INSERT INTO pg_temp.purge_peca_ids (id)
        SELECT id
        FROM ${qualified('pecas')}
        WHERE modelo_id IN (SELECT id FROM pg_temp.purge_modelo_ids)
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        INSERT INTO pg_temp.purge_template_ids (id)
        SELECT id
        FROM ${qualified('checklist_templates')}
        WHERE marca_id IN (SELECT id FROM pg_temp.purge_marca_ids)
           OR modelo_id IN (SELECT id FROM pg_temp.purge_modelo_ids)
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        INSERT INTO pg_temp.purge_opcao_ids (id)
        SELECT id
        FROM ${qualified('config_opcoes')}
        WHERE UPPER(TRIM(valor)) IN ('FINAL_RACE', 'FK_COMP', 'IDEMP', 'PRUNING', 'REVERT')
           OR UPPER(TRIM(label)) IN ('FINAL_RACE', 'FK_COMP', 'IDEMP', 'PRUNING', 'REVERT', 'FINAL RACE', 'FK COMP')
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        INSERT INTO pg_temp.purge_template_ids (id)
        SELECT id
        FROM ${qualified('checklist_templates')}
        WHERE setor_tipo_opcao_id IN (SELECT id FROM pg_temp.purge_opcao_ids)
        ON CONFLICT (id) DO NOTHING
      `);

      await manager.query(`
        DELETE FROM ${qualified('inspecao_pecas')}
        WHERE peca_id IN (SELECT id FROM pg_temp.purge_peca_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('retrabalhos')}
        WHERE peca_id IN (SELECT id FROM pg_temp.purge_peca_ids)
           OR ordem_teste_id IN (SELECT id FROM pg_temp.purge_ordem_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('checklists')}
        WHERE ordem_teste_id IN (SELECT id FROM pg_temp.purge_ordem_ids)
           OR template_id IN (SELECT id FROM pg_temp.purge_template_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('dossies_modelo')}
        WHERE modelo_id IN (SELECT id FROM pg_temp.purge_modelo_ids)
           OR ordem_teste_id IN (SELECT id FROM pg_temp.purge_ordem_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('ordens_teste')}
        WHERE id IN (SELECT id FROM pg_temp.purge_ordem_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('rota_modelo')}
        WHERE modelo_id IN (SELECT id FROM pg_temp.purge_modelo_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('pecas')}
        WHERE id IN (SELECT id FROM pg_temp.purge_peca_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('checklist_templates')}
        WHERE id IN (SELECT id FROM pg_temp.purge_template_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('modelos')}
        WHERE id IN (SELECT id FROM pg_temp.purge_modelo_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('marcas')}
        WHERE id IN (SELECT id FROM pg_temp.purge_marca_ids)
      `);

      await manager.query(`
        UPDATE ${qualified('pecas')}
        SET setor_corte_opcao_id = NULL
        WHERE setor_corte_opcao_id IN (SELECT id FROM pg_temp.purge_opcao_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('catalogo_itens_checklist')}
        WHERE setor_tipo_opcao_id IN (SELECT id FROM pg_temp.purge_opcao_ids)
      `);

      await manager.query(`
        DELETE FROM ${qualified('config_opcoes')} o
        WHERE o.id IN (SELECT id FROM pg_temp.purge_opcao_ids)
          AND NOT EXISTS (
            SELECT 1
            FROM ${qualified('setores')} s
            WHERE s.tipo_opcao_id = o.id
          )
      `);
    });

    logger.info({ schema }, 'Limpeza pontual de marcas e opções de teste concluída');
  } finally {
    await AppDataSource.destroy();
  }
}

limparDadosTeste().catch((error) => {
  logger.error(
    { err: error instanceof Error ? error.message : String(error) },
    'Falha ao executar limpeza pontual de dados de teste',
  );
  process.exitCode = 1;
});

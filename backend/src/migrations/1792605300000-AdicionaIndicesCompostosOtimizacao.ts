import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration para aplicação dos índices compostos estratégicos identificados
 * no plano arquitetural (Ponto 3.4 e Etapa 4.1).
 * 
 * Otimiza:
 * 1. Filtros e ordenações da Torre de Controle e Dashboard Gerencial (ordens_teste).
 * 2. Lookup da esteira operacional de bipagens e transferências (rastreamentos).
 * 3. Validação instantânea de tickets físicos de chão de fábrica (tickets_setor).
 * 4. Agregações analíticas de FPY e Qualidade (inspecoes).
 * 5. Agregações de Retrabalhos e gargalos (retrabalhos).
 */
export class AdicionaIndicesCompostosOtimizacao1792605300000 implements MigrationInterface {
  name = 'AdicionaIndicesCompostosOtimizacao1792605300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    // 1. Otimização do Dashboard e Torre de Controle (Ordens de Teste)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_ordem_teste_planta_status_created"
      ON "${schema}"."ordens_teste" ("planta_id", "status", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_ordem_teste_status_data_inicio"
      ON "${schema}"."ordens_teste" ("status", "data_inicio" DESC)
    `);

    // 2. Otimização da Esteira de Bipagem e Rastreamento
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rastreamento_lookup_esteira"
      ON "${schema}"."rastreamentos" ("ordem_teste_id", "setor_id", "tipoLote", "data_saida")
    `);

    // 3. Otimização da Busca e Validação de Tickets de Chão de Fábrica
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_tickets_setor_codigo_setor"
      ON "${schema}"."tickets_setor" ("codigo_barras", "setor_id")
    `);

    // 4. Otimização do KPI C (FPY e Inspeções de Qualidade de Saída)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_inspecoes_tipo_setor_resultado"
      ON "${schema}"."inspecoes" ("tipoInspecao", "setor_id", "resultado", "data_inspecao" DESC)
    `);

    // 5. Otimização do KPI D (Retrabalhos por Setor de Origem)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_retrabalhos_setor_data_inicio"
      ON "${schema}"."retrabalhos" ("setor_origem_id", "data_inicio")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_retrabalhos_setor_data_inicio"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_inspecoes_tipo_setor_resultado"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_tickets_setor_codigo_setor"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_rastreamento_lookup_esteira"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_ordem_teste_status_data_inicio"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "${schema}"."idx_ordem_teste_planta_status_created"`);
  }
}

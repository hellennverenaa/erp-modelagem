import { MigrationInterface, QueryRunner } from 'typeorm';

export class TornaCorteDublagemEApoioCondicionais1792606300000 implements MigrationInterface {
  name = 'TornaCorteDublagemEApoioCondicionais1792606300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      UPDATE "${schema}"."setores" s
      SET "is_condicional" = TRUE,
          "updated_at" = NOW()
      FROM "${schema}"."config_opcoes" co
      INNER JOIN "${schema}"."config_categorias" cc ON cc."id" = co."categoria_id"
      WHERE s."tipo_opcao_id" = co."id"
        AND cc."slug" = 'setor_tipo'
        AND UPPER(TRIM(co."valor")) IN ('CORTE_DUBLAGEM', 'APOIO');
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    await queryRunner.query(`
      UPDATE "${schema}"."setores" s
      SET "is_condicional" = FALSE,
          "updated_at" = NOW()
      FROM "${schema}"."config_opcoes" co
      INNER JOIN "${schema}"."config_categorias" cc ON cc."id" = co."categoria_id"
      WHERE s."tipo_opcao_id" = co."id"
        AND cc."slug" = 'setor_tipo'
        AND UPPER(TRIM(co."valor")) IN ('CORTE_DUBLAGEM', 'APOIO');
    `);
  }
}

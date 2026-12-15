import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaIndicesRelacionamentosChecklist1792607600000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX "idx_checklist_itens_checklist" ON "erp_modelagem"."checklist_itens" ("checklist_id");
      CREATE INDEX "idx_checklist_itens_template_item" ON "erp_modelagem"."checklist_itens" ("template_item_id");
      CREATE INDEX "idx_checklist_template_itens_template" ON "erp_modelagem"."checklist_template_itens" ("template_id");
      CREATE INDEX "idx_checklists_template" ON "erp_modelagem"."checklists" ("template_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX "erp_modelagem"."idx_checklists_template";
      DROP INDEX "erp_modelagem"."idx_checklist_template_itens_template";
      DROP INDEX "erp_modelagem"."idx_checklist_itens_template_item";
      DROP INDEX "erp_modelagem"."idx_checklist_itens_checklist";
    `);
  }
}

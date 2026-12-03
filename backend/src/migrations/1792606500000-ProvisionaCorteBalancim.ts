import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidv7 } from 'uuidv7';

export class ProvisionaCorteBalancim1792606500000 implements MigrationInterface {
  name = 'ProvisionaCorteBalancim1792606500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    ).replace(/"/g, '""');

    const [catSetorTipo] = (await queryRunner.query(
      `SELECT id FROM "${schema}"."config_categorias" WHERE slug = 'setor_tipo' LIMIT 1`,
    )) as Array<{ id: string }>;

    if (catSetorTipo?.id) {
      const existingTipo = (await queryRunner.query(
        `SELECT id FROM "${schema}"."config_opcoes"
         WHERE categoria_id = $1 AND UPPER(TRIM(valor)) = 'CORTE_BALANCIM'
         LIMIT 1`,
        [catSetorTipo.id],
      )) as Array<{ id: string }>;

      let tipoOpcaoId = existingTipo[0]?.id;
      if (!tipoOpcaoId) {
        tipoOpcaoId = uuidv7();
        await queryRunner.query(
          `INSERT INTO "${schema}"."config_opcoes" ("id", "categoria_id", "valor", "label", "ordem", "ativo")
           VALUES ($1, $2, 'CORTE_BALANCIM', 'Corte Balancim', 5, TRUE)`,
          [tipoOpcaoId, catSetorTipo.id],
        );
      } else {
        await queryRunner.query(
          `UPDATE "${schema}"."config_opcoes"
           SET "ativo" = TRUE, "updated_at" = NOW()
           WHERE "id" = $1 AND "ativo" = FALSE`,
          [tipoOpcaoId],
        );
      }

      const plantasAtivas = (await queryRunner.query(
        `SELECT id FROM "${schema}"."plantas" WHERE ativo = TRUE`,
      )) as Array<{ id: string }>;

      for (const planta of plantasAtivas) {
        const existingSetor = (await queryRunner.query(
          `SELECT id FROM "${schema}"."setores"
           WHERE planta_id = $1
             AND (tipo_opcao_id = $2 OR LOWER(TRIM(nome)) = 'corte balancim')
           LIMIT 1`,
          [planta.id, tipoOpcaoId],
        )) as Array<{ id: string }>;

        if (existingSetor.length === 0) {
          await queryRunner.query(
            `INSERT INTO "${schema}"."setores"
               ("id", "planta_id", "nome", "tipo_opcao_id", "ordem_fluxo", "is_condicional", "sla_padrao_min", "ativo")
             VALUES ($1, $2, 'Corte Balancim', $3, 5, TRUE, 1440, TRUE)`,
            [uuidv7(), planta.id, tipoOpcaoId],
          );
        }
      }
    }

    const [catSubsetorCorte] = (await queryRunner.query(
      `SELECT id FROM "${schema}"."config_categorias" WHERE slug = 'subsetor_corte' LIMIT 1`,
    )) as Array<{ id: string }>;

    if (catSubsetorCorte?.id) {
      const existingSub = (await queryRunner.query(
        `SELECT id FROM "${schema}"."config_opcoes"
         WHERE categoria_id = $1 AND LOWER(TRIM(valor)) = 'balancim'
         LIMIT 1`,
        [catSubsetorCorte.id],
      )) as Array<{ id: string }>;

      if (existingSub.length === 0) {
        await queryRunner.query(
          `INSERT INTO "${schema}"."config_opcoes" ("id", "categoria_id", "valor", "label", "ordem", "ativo")
           VALUES ($1, $2, 'Balancim', 'Balancim', 7, TRUE)`,
          [uuidv7(), catSubsetorCorte.id],
        );
      }
    }
  }

  public async down(): Promise<void> {
    // Migration aditiva e idempotente; preservação de integridade referencial impede remoção física.
  }
}

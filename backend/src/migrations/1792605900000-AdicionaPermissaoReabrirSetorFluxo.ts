import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaPermissaoReabrirSetorFluxo1792605900000 implements MigrationInterface {
  name = 'AdicionaPermissaoReabrirSetorFluxo1792605900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    );
    const q = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;
    const table = (name: string) => `${q(schema)}.${q(name)}`;
    const definicao = {
      acao: 'REABRIR_SETOR_FLUXO',
      label: 'Reabrir setor encerrado no fluxo parcial',
    };

    await queryRunner.startTransaction();
    try {
      await queryRunner.query(
        `INSERT INTO ${table('rbac_catalogo')} (chave, tipo, definicao, ordem, ativo)
         VALUES (
           'REABRIR_SETOR_FLUXO',
           'acao_global',
           $1::jsonb,
           COALESCE((SELECT MAX(ordem) + 1 FROM ${table('rbac_catalogo')} WHERE tipo = 'acao_global'), 1),
           TRUE
         )
         ON CONFLICT (chave) DO UPDATE
         SET tipo = EXCLUDED.tipo,
             definicao = EXCLUDED.definicao,
             ativo = TRUE`,
        [JSON.stringify(definicao)],
      );

      await queryRunner.query(
        `INSERT INTO ${table('perfil_permissoes')} (perfil_id, setor_id, acao, permitido)
         SELECT DISTINCT perfil_id, NULL::uuid, 'REABRIR_SETOR_FLUXO', TRUE
         FROM (
           SELECT id AS perfil_id
           FROM ${table('perfis')}
           WHERE ativo = TRUE AND nome IN ('ADMIN', 'ADMIN_AUTOMACAO')
           UNION
           SELECT perfil_id
           FROM ${table('perfil_permissoes')}
           WHERE acao = 'ADMINISTRAR_BIPAGEM'
             AND setor_id IS NULL
             AND permitido = TRUE
         ) perfis_elegiveis
         ON CONFLICT (perfil_id, acao) WHERE setor_id IS NULL
         DO UPDATE SET permitido = TRUE, updated_at = now()`,
      );

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem',
    );
    const q = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;
    const table = (name: string) => `${q(schema)}.${q(name)}`;

    await queryRunner.startTransaction();
    try {
      await queryRunner.query(
        `DELETE FROM ${table('perfil_permissoes')}
         WHERE acao = 'REABRIR_SETOR_FLUXO' AND setor_id IS NULL`,
      );
      await queryRunner.query(
        `DELETE FROM ${table('rbac_catalogo')}
         WHERE chave = 'REABRIR_SETOR_FLUXO'`,
      );

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    }
  }
}

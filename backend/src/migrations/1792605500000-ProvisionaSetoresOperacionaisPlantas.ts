import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration para provisionamento idempotente dos 19 setores operacionais
 * da linha de produção para todas as plantas ativas no sistema.
 * 
 * Corrige o bloqueio de construção e finalização de rotas na Modelagem,
 * onde as plantas recém-criadas ou preexistentes ficavam sem setores no banco.
 */
export class ProvisionaSetoresOperacionaisPlantas1792605500000 implements MigrationInterface {
  name = 'ProvisionaSetoresOperacionaisPlantas1792605500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String(
      (queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem'
    ).replace(/"/g, '""');

    // 1. Garante que exista ao menos a Planta Padrão se nenhuma planta estiver ativa
    await queryRunner.query(`
      INSERT INTO "${schema}"."plantas" ("nome", "endereco", "cidade", "estado", "ativo")
      SELECT 'Planta Padrão', 'Endereço Padrão', 'Cidade Padrão', 'EX', TRUE
      WHERE NOT EXISTS (SELECT 1 FROM "${schema}"."plantas" WHERE "ativo" = TRUE);
    `);

    // 2. Garante a inserção de todos os 19 setores operacionais para cada planta ativa
    await queryRunner.query(`
      INSERT INTO "${schema}"."setores" ("planta_id", "nome", "tipo_opcao_id", "ordem_fluxo", "is_condicional", "ativo")
      SELECT planta.id, config.nome, opcao.id, config.ordem_fluxo, config.is_condicional, TRUE
      FROM "${schema}"."plantas" planta
      CROSS JOIN (
        VALUES
          ('Almoxarifado da Modelagem', 'ALMOXARIFADO_MODELAGEM', 1, FALSE),
          ('Navalha', 'NAVALHA', 1, FALSE),
          ('Telas', 'TELAS', 1, TRUE),
          ('Corte Dublagem', 'CORTE_DUBLAGEM', 4, FALSE),
          ('Corte Ponte', 'CORTE_PONTE', 5, FALSE),
          ('Corte Lectra', 'CORTE_LECTRA', 5, FALSE),
          ('Corte Atom', 'CORTE_ATOM', 5, TRUE),
          ('Corte CN', 'CORTE_CN', 5, TRUE),
          ('Corte Couro', 'CORTE_COURO', 5, TRUE),
          ('Corte Laser', 'CORTE_LASER', 5, TRUE),
          ('Serigrafia', 'SERIGRAFIA', 6, TRUE),
          ('Apoio', 'APOIO', 7, FALSE),
          ('Bordado', 'BORDADO', 8, TRUE),
          ('Costura Programada', 'COSTURA_PROGRAMADA', 8, TRUE),
          ('Costura', 'COSTURA', 9, FALSE),
          ('Pré-Fabricado', 'PRE_FABRICADO', 10, TRUE),
          ('Montagem', 'MONTAGEM', 11, FALSE),
          ('Vulcanizado', 'VULCANIZADO', 11, TRUE),
          ('Laboratório', 'LABORATORIO', 12, FALSE)
      ) AS config(nome, tipo_valor, ordem_fluxo, is_condicional)
      INNER JOIN "${schema}"."config_categorias" cat ON cat.slug = 'setor_tipo'
      INNER JOIN "${schema}"."config_opcoes" opcao ON opcao.categoria_id = cat.id AND upper(opcao.valor) = upper(config.tipo_valor)
      WHERE planta.ativo = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM "${schema}"."setores" s
          WHERE s.planta_id = planta.id
            AND lower(trim(s.nome)) = lower(trim(config.nome))
        );
    `);

    // 3. Atualiza setores preexistentes garantindo alinhamento de tipo e status ativo
    await queryRunner.query(`
      UPDATE "${schema}"."setores" s
      SET ativo = TRUE,
          tipo_opcao_id = opcao.id,
          ordem_fluxo = config.ordem_fluxo,
          is_condicional = config.is_condicional
      FROM "${schema}"."plantas" planta
      CROSS JOIN (
        VALUES
          ('Almoxarifado da Modelagem', 'ALMOXARIFADO_MODELAGEM', 1, FALSE),
          ('Navalha', 'NAVALHA', 1, FALSE),
          ('Telas', 'TELAS', 1, TRUE),
          ('Corte Dublagem', 'CORTE_DUBLAGEM', 4, FALSE),
          ('Corte Ponte', 'CORTE_PONTE', 5, FALSE),
          ('Corte Lectra', 'CORTE_LECTRA', 5, FALSE),
          ('Corte Atom', 'CORTE_ATOM', 5, TRUE),
          ('Corte CN', 'CORTE_CN', 5, TRUE),
          ('Corte Couro', 'CORTE_COURO', 5, TRUE),
          ('Corte Laser', 'CORTE_LASER', 5, TRUE),
          ('Serigrafia', 'SERIGRAFIA', 6, TRUE),
          ('Apoio', 'APOIO', 7, FALSE),
          ('Bordado', 'BORDADO', 8, TRUE),
          ('Costura Programada', 'COSTURA_PROGRAMADA', 8, TRUE),
          ('Costura', 'COSTURA', 9, FALSE),
          ('Pré-Fabricado', 'PRE_FABRICADO', 10, TRUE),
          ('Montagem', 'MONTAGEM', 11, FALSE),
          ('Vulcanizado', 'VULCANIZADO', 11, TRUE),
          ('Laboratório', 'LABORATORIO', 12, FALSE)
      ) AS config(nome, tipo_valor, ordem_fluxo, is_condicional)
      INNER JOIN "${schema}"."config_categorias" cat ON cat.slug = 'setor_tipo'
      INNER JOIN "${schema}"."config_opcoes" opcao ON opcao.categoria_id = cat.id AND upper(opcao.valor) = upper(config.tipo_valor)
      WHERE s.planta_id = planta.id
        AND planta.ativo = TRUE
        AND lower(trim(s.nome)) = lower(trim(config.nome));
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Não remove setores para preservar integridade de dados históricos e rastreabilidade.
  }
}

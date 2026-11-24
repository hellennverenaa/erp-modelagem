import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidv7 } from 'uuidv7';

export class CriaConfiguracoesSistemaEHistorico1792604900000 implements MigrationInterface {
  name = 'CriaConfiguracoesSistemaEHistorico1792604900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    // 1. Tabela de configurações tipadas
    await queryRunner.query(`
      CREATE TABLE ${qualified('configuracoes_sistema')} (
        "id" uuid PRIMARY KEY,
        "chave" varchar(100) NOT NULL UNIQUE,
        "categoria" varchar(100) NOT NULL,
        "tipo" varchar(20) NOT NULL DEFAULT 'string',
        "valor_json" jsonb NOT NULL,
        "escopo" varchar(20) NOT NULL DEFAULT 'global',
        "escopo_id" uuid NULL,
        "descricao" text NOT NULL,
        "valor_padrao" jsonb NOT NULL,
        "schema_validacao" jsonb NULL,
        "editavel" boolean NOT NULL DEFAULT true,
        "ativo" boolean NOT NULL DEFAULT true,
        "versao" integer NOT NULL DEFAULT 1,
        "atualizado_por_id" uuid NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CK_configuracoes_sistema_tipo" CHECK (tipo IN ('string', 'number', 'boolean', 'json')),
        CONSTRAINT "CK_configuracoes_sistema_escopo" CHECK (escopo IN ('global', 'planta', 'setor')),
        CONSTRAINT "FK_configuracoes_sistema_usuario" FOREIGN KEY ("atualizado_por_id") REFERENCES ${qualified('usuarios')} ("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_configuracoes_sistema_categoria_ativo" 
      ON ${qualified('configuracoes_sistema')} ("categoria", "ativo")
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_configuracoes_sistema_escopo" 
      ON ${qualified('configuracoes_sistema')} ("escopo", "escopo_id")
    `);

    // 2. Tabela de histórico e auditoria de configurações
    await queryRunner.query(`
      CREATE TABLE ${qualified('configuracao_historico')} (
        "id" uuid PRIMARY KEY,
        "configuracao_id" uuid NOT NULL,
        "valor_anterior" jsonb NOT NULL,
        "valor_novo" jsonb NOT NULL,
        "usuario_id" uuid NULL,
        "usuario_nome" varchar(150) NOT NULL,
        "justificativa" text NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "FK_configuracao_historico_config" FOREIGN KEY ("configuracao_id") REFERENCES ${qualified('configuracoes_sistema')} ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_configuracao_historico_usuario" FOREIGN KEY ("usuario_id") REFERENCES ${qualified('usuarios')} ("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_configuracao_historico_config_created" 
      ON ${qualified('configuracao_historico')} ("configuracao_id", "created_at" DESC)
    `);

    // 3. Carga inicial de parâmetros essenciais do chão de fábrica
    const defaultConfigs = [
      {
        chave: 'SLA_PADRAO_SETOR_MINUTOS',
        categoria: 'sla',
        tipo: 'number',
        valor: 120,
        descricao: 'Tempo padrão de SLA por etapa fabril em minutos',
      },
      {
        chave: 'SLA_TOLERANCIA_ATRASO_MINUTOS',
        categoria: 'sla',
        tipo: 'number',
        valor: 30,
        descricao: 'Tolerância adicional de SLA antes de considerar lote crítico',
      },
      {
        chave: 'OCORRENCIA_GRAVE_PAUSA_SLA',
        categoria: 'sla',
        tipo: 'boolean',
        valor: true,
        descricao: 'Define se abertura de ocorrência com severidade alta pausa contagem do SLA',
      },
      {
        chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE',
        categoria: 'qualidade',
        tipo: 'boolean',
        valor: true,
        descricao: 'Impede o avanço para o próximo setor caso o checklist de qualidade esteja reprovado',
      },
      {
        chave: 'ETIQUETAS_COPIAS_PADRAO',
        categoria: 'etiquetas',
        tipo: 'number',
        valor: 1,
        descricao: 'Quantidade padrão de etiquetas emitidas por lote ou par piloto',
      },
      {
        chave: 'EXPEDICAO_HABILITADA',
        categoria: 'producao',
        tipo: 'boolean',
        valor: false,
        descricao: 'Habilita etapa de expedição manual de amostras na esteira de modelagem',
      },
    ];

    for (const item of defaultConfigs) {
      await queryRunner.query(
        `INSERT INTO ${qualified('configuracoes_sistema')} 
         ("id", "chave", "categoria", "tipo", "valor_json", "escopo", "descricao", "valor_padrao", "editavel", "ativo", "versao")
         VALUES ($1, $2, $3, $4, $5::jsonb, 'global', $6, $5::jsonb, true, true, 1)`,
        [uuidv7(), item.chave, item.categoria, item.tipo, JSON.stringify(item.valor), item.descricao]
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    await queryRunner.query(`DROP TABLE IF EXISTS ${qualified('configuracao_historico')}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${qualified('configuracoes_sistema')}`);
  }
}

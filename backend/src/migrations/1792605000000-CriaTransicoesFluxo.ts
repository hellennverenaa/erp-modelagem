import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidv7 } from 'uuidv7';

export class CriaTransicoesFluxo1792605000000 implements MigrationInterface {
  name = 'CriaTransicoesFluxo1792605000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    // 1. Criação da tabela de transições de fluxo de produção
    await queryRunner.query(`
      CREATE TABLE ${qualified('transicoes_fluxo')} (
        "id" uuid PRIMARY KEY,
        "status_origem" varchar(50) NOT NULL,
        "status_destino" varchar(50) NOT NULL,
        "acao_necessaria" varchar(100) NOT NULL,
        "permissao_necessaria" varchar(100) NULL,
        "exige_checklist" boolean NOT NULL DEFAULT false,
        "bloqueia_se_divergencia" boolean NOT NULL DEFAULT false,
        "setor_tipo" varchar(50) NULL,
        "descricao" text NULL,
        "ativo" boolean NOT NULL DEFAULT true,
        "ordem" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_transicoes_origem_destino" 
      ON ${qualified('transicoes_fluxo')} ("status_origem", "status_destino")
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_transicoes_acao" 
      ON ${qualified('transicoes_fluxo')} ("acao_necessaria")
    `);

    // 2. Seed das transições padrão de chão de fábrica
    const transicoesPadrao = [
      {
        origem: 'AGUARDANDO_MODELAGEM',
        destino: 'AGUARDANDO_MATERIAL',
        acao: 'CONFIGURAR_MODELO',
        permissao: 'EDITAR_MODELOS',
        checklist: false,
        divergencia: false,
        descricao: 'Finalização do cadastro de peças, rota e Caixa Teste pela Modelagem',
        ordem: 1,
      },
      {
        origem: 'AGUARDANDO_MATERIAL',
        destino: 'CONFERENCIA_INICIAL',
        acao: 'RECEBER_MATERIAL',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Recebimento de tecidos e insumos físicos no almoxarifado',
        ordem: 2,
      },
      {
        origem: 'CONFERENCIA_INICIAL',
        destino: 'EM_CORTE',
        acao: 'BIPAR_ENTRADA_CORTE',
        permissao: 'BIPAR_CORTE',
        checklist: false,
        divergencia: false,
        descricao: 'Início do enfesto e corte das peças nas máquinas',
        ordem: 3,
      },
      {
        origem: 'EM_CORTE',
        destino: 'INSPECAO_QUALIDADE',
        acao: 'CONCLUIR_CORTE',
        permissao: null,
        checklist: true,
        divergencia: false,
        descricao: 'Conclusão do corte e encaminhamento para inspeção de qualidade de corte',
        ordem: 4,
      },
      {
        origem: 'INSPECAO_QUALIDADE',
        destino: 'SERIGRAFIA',
        acao: 'APROVAR_QUALIDADE',
        permissao: 'APROVAR_QUALIDADE',
        checklist: true,
        divergencia: true,
        descricao: 'Aprovação na inspeção e encaminhamento para silk/serigrafia',
        ordem: 5,
      },
      {
        origem: 'INSPECAO_QUALIDADE',
        destino: 'APOIO',
        acao: 'APROVAR_QUALIDADE',
        permissao: 'APROVAR_QUALIDADE',
        checklist: true,
        divergencia: true,
        descricao: 'Aprovação na inspeção e encaminhamento para preparação/apoio',
        ordem: 6,
      },
      {
        origem: 'INSPECAO_QUALIDADE',
        destino: 'COSTURA',
        acao: 'APROVAR_QUALIDADE',
        permissao: 'APROVAR_QUALIDADE',
        checklist: true,
        divergencia: true,
        descricao: 'Aprovação na inspeção e encaminhamento direto para costura',
        ordem: 7,
      },
      {
        origem: 'INSPECAO_QUALIDADE',
        destino: 'EM_RETRABALHO',
        acao: 'REPROVAR_QUALIDADE',
        permissao: 'APROVAR_QUALIDADE',
        checklist: false,
        divergencia: false,
        descricao: 'Reprovação de peça/lote com abertura de ordem de retrabalho cirúrgico',
        ordem: 8,
      },
      {
        origem: 'EM_RETRABALHO',
        destino: 'INSPECAO_QUALIDADE',
        acao: 'CONCLUIR_RETRABALHO',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Retorno do retrabalho para re-inspeção',
        ordem: 9,
      },
      {
        origem: 'SERIGRAFIA',
        destino: 'COSTURA',
        acao: 'BIPAR_SAIDA_SERIGRAFIA',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Conclusão da serigrafia e encaminhamento para costura',
        ordem: 10,
      },
      {
        origem: 'APOIO',
        destino: 'COSTURA',
        acao: 'BIPAR_SAIDA_APOIO',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Conclusão do apoio/preparação e encaminhamento para costura',
        ordem: 11,
      },
      {
        origem: 'COSTURA',
        destino: 'PRE_FABRICADO',
        acao: 'BIPAR_SAIDA_COSTURA',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Conclusão do fechamento do cabedal e envio para pré-fabricado',
        ordem: 12,
      },
      {
        origem: 'PRE_FABRICADO',
        destino: 'MONTAGEM',
        acao: 'BIPAR_SAIDA_PRE_FABRICADO',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Preparação do solado e envio para linha de montagem',
        ordem: 13,
      },
      {
        origem: 'MONTAGEM',
        destino: 'LABORATORIO',
        acao: 'BIPAR_SAIDA_MONTAGEM',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Conclusão da montagem do calçado e envio de amostras ao laboratório',
        ordem: 14,
      },
      {
        origem: 'LABORATORIO',
        destino: 'AGUARDANDO_RESULTADO_FINAL',
        acao: 'CONCLUIR_TESTES_LAB',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Finalização dos testes físico-mecânicos no laboratório',
        ordem: 15,
      },
      {
        origem: 'AGUARDANDO_RESULTADO_FINAL',
        destino: 'APROVADO',
        acao: 'APROVAR_RESULTADO_FINAL',
        permissao: 'APROVAR_QUALIDADE',
        checklist: false,
        divergencia: true,
        descricao: 'Aprovação definitiva do teste de produção na Reunião de Consenso',
        ordem: 16,
      },
      {
        origem: 'AGUARDANDO_RESULTADO_FINAL',
        destino: 'APROVACAO_CONCESSAO',
        acao: 'SOLICITAR_CONCESSAO',
        permissao: null,
        checklist: false,
        divergencia: false,
        descricao: 'Aprovação com ressalva/desvio tolerado pendente de deferimento de concessão',
        ordem: 17,
      },
      {
        origem: 'APROVACAO_CONCESSAO',
        destino: 'APROVADO',
        acao: 'DEFERIR_CONCESSAO',
        permissao: 'APROVAR_CONCESSAO',
        checklist: false,
        divergencia: false,
        descricao: 'Deferimento de concessão pela Gerência Industrial',
        ordem: 18,
      },
      {
        origem: 'AGUARDANDO_RESULTADO_FINAL',
        destino: 'REPROVADO',
        acao: 'REPROVAR_ORDEM',
        permissao: 'APROVAR_QUALIDADE',
        checklist: false,
        divergencia: false,
        descricao: 'Reprovação do teste de produção por não-conformidade crítica',
        ordem: 19,
      },
      {
        origem: 'APROVADO',
        destino: 'LIBERADO_PRODUCAO',
        acao: 'LIBERAR_PCP',
        permissao: 'CRIAR_ORDEM',
        checklist: false,
        divergencia: true,
        descricao: 'Liberação final pelo PCP para produção em escala industrial',
        ordem: 20,
      },
    ];

    for (const t of transicoesPadrao) {
      await queryRunner.query(`
        INSERT INTO ${qualified('transicoes_fluxo')} (
          "id", "status_origem", "status_destino", "acao_necessaria",
          "permissao_necessaria", "exige_checklist", "bloqueia_se_divergencia",
          "descricao", "ativo", "ordem"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, true, $9
        )
      `, [
        uuidv7(),
        t.origem,
        t.destino,
        t.acao,
        t.permissao,
        t.checklist,
        t.divergencia,
        t.descricao,
        t.ordem,
      ]);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    await queryRunner.query(`DROP TABLE IF EXISTS ${qualified('transicoes_fluxo')}`);
  }
}

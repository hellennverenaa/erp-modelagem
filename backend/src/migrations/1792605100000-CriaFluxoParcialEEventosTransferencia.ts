import { MigrationInterface, QueryRunner } from 'typeorm';

export class CriaFluxoParcialEEventosTransferencia1792605100000 implements MigrationInterface {
  name = 'CriaFluxoParcialEEventosTransferencia1792605100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    // 1. Adiciona a coluna de controle do modo da ordem (Total vs Parcial - TASK-048)
    await queryRunner.query(`
      ALTER TABLE ${qualified('ordens_teste')} 
      ADD COLUMN IF NOT EXISTS "permitir_avanco_parcial" boolean NOT NULL DEFAULT false
    `);

    // 2. Cria a tabela de eventos de transferência do avanço parcial
    await queryRunner.query(`
      CREATE TABLE ${qualified('eventos_transferencia')} (
        "id" uuid PRIMARY KEY,
        "chave_idempotencia" varchar(100) NOT NULL UNIQUE,
        "ordem_teste_id" uuid NOT NULL,
        "planta_id" uuid NOT NULL,
        "tipo_lote" varchar(30) NOT NULL DEFAULT 'LOTE_PRINCIPAL',
        "setor_origem_id" uuid NOT NULL,
        "setor_destino_id" uuid NOT NULL,
        "declaracao" varchar(20) NOT NULL,
        "operador_id" uuid NOT NULL,
        "observacao" text NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "FK_eventos_transferencia_ordem" FOREIGN KEY ("ordem_teste_id") REFERENCES ${qualified('ordens_teste')} ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_eventos_transferencia_planta" FOREIGN KEY ("planta_id") REFERENCES ${qualified('plantas')} ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_eventos_transferencia_origem" FOREIGN KEY ("setor_origem_id") REFERENCES ${qualified('setores')} ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_eventos_transferencia_destino" FOREIGN KEY ("setor_destino_id") REFERENCES ${qualified('setores')} ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_eventos_transferencia_operador" FOREIGN KEY ("operador_id") REFERENCES ${qualified('usuarios')} ("id") ON DELETE RESTRICT,
        CONSTRAINT "CK_eventos_transferencia_declaracao" CHECK (declaracao IN ('PARCIAL', 'FINAL'))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_eventos_transferencia_ordem_lote" 
      ON ${qualified('eventos_transferencia')} ("ordem_teste_id", "tipo_lote", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_eventos_transferencia_origem_destino" 
      ON ${qualified('eventos_transferencia')} ("setor_origem_id", "setor_destino_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');
    const qualified = (table: string) => `"${schema.replace(/"/g, '""')}"."${table}"`;

    await queryRunner.query(`DROP TABLE IF EXISTS ${qualified('eventos_transferencia')}`);
    await queryRunner.query(`
      ALTER TABLE ${qualified('ordens_teste')} 
      DROP COLUMN IF EXISTS "permitir_avanco_parcial"
    `);
  }
}

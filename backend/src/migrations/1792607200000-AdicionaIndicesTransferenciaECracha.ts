import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdicionaIndicesTransferenciaECracha1792607200000 implements MigrationInterface {
  name = 'AdicionaIndicesTransferenciaECracha1792607200000';

  private readonly indicesCredenciais = [
    ['rfid', 'idx_usuarios_rfid_upper'],
    ['codigo_barras_cracha', 'idx_usuarios_codigo_barras_cracha_upper'],
    ['codigo_crachao', 'idx_usuarios_codigo_crachao_upper'],
    ['codigo_cracha', 'idx_usuarios_codigo_cracha_upper'],
    ['usuario', 'idx_usuarios_usuario_upper'],
    ['email', 'idx_usuarios_email_upper'],
  ] as const;

  private qualified(schema: string, name: string): string {
    return `"${schema.replace(/"/g, '""')}"."${name.replace(/"/g, '""')}"`;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_eventos_transferencia_planta_created_at"
      ON ${this.qualified(schema, 'eventos_transferencia')} ("planta_id", "created_at")
    `);

    for (const [column, index] of this.indicesCredenciais) {
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS "${index}"
        ON ${this.qualified(schema, 'usuarios')} (UPPER("${column}"))
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem');

    for (const [, index] of [...this.indicesCredenciais].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${this.qualified(schema, index)}`);
    }

    await queryRunner.query(
      `DROP INDEX IF EXISTS ${this.qualified(schema, 'idx_eventos_transferencia_planta_created_at')}`,
    );
  }
}

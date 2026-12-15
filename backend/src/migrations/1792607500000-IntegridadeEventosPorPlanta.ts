import { MigrationInterface, QueryRunner } from 'typeorm';

const RELACOES = [
  { filha: 'rastreamentos', coluna: 'peca_id', pai: 'pecas', antiga: 'fk_rastreamentos_peca', nova: 'fk_rastreamentos_planta_peca', exclusao: 'SET NULL (peca_id)', antigaExclusao: 'SET NULL' },
  { filha: 'rastreamentos', coluna: 'setor_id', pai: 'setores', antiga: 'fk_rastreamentos_setor', nova: 'fk_rastreamentos_planta_setor', exclusao: 'RESTRICT', antigaExclusao: 'RESTRICT' },
  { filha: 'rastreamentos', coluna: 'estacao_id', pai: 'estacoes_trabalho', antiga: 'fk_rastreamentos_estacao', nova: 'fk_rastreamentos_planta_estacao', exclusao: 'SET NULL (estacao_id)', antigaExclusao: 'SET NULL' },
  { filha: 'eventos_transferencia', coluna: 'ordem_teste_id', pai: 'ordens_teste', antiga: 'FK_eventos_transferencia_ordem', nova: 'fk_eventos_planta_ordem', exclusao: 'RESTRICT', antigaExclusao: 'RESTRICT' },
  { filha: 'eventos_transferencia', coluna: 'setor_origem_id', pai: 'setores', antiga: 'FK_eventos_transferencia_origem', nova: 'fk_eventos_planta_origem', exclusao: 'RESTRICT', antigaExclusao: 'RESTRICT' },
  { filha: 'eventos_transferencia', coluna: 'setor_destino_id', pai: 'setores', antiga: 'FK_eventos_transferencia_destino', nova: 'fk_eventos_planta_destino', exclusao: 'RESTRICT', antigaExclusao: 'RESTRICT' },
] as const;

const INDICES_PAI = [
  ['pecas', 'uq_pecas_planta_id_id'],
  ['estacoes_trabalho', 'uq_estacoes_trabalho_planta_id_id'],
  ['ordens_teste', 'uq_ordens_teste_planta_id_id'],
] as const;

export class IntegridadeEventosPorPlanta1792607500000 implements MigrationInterface {
  name = 'IntegridadeEventosPorPlanta1792607500000';

  private quote(value: string): string {
    return `"${value.replace(/"/g, '""')}"`;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const schema = this.quote(String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem'));
    const table = (name: string) => `${schema}.${this.quote(name)}`;
    await queryRunner.query(`LOCK TABLE ${['audit_log', 'estacoes_trabalho', 'eventos_transferencia', 'ordens_teste', 'pecas', 'plantas', 'rastreamentos', 'setores'].map(table).join(', ')} IN SHARE ROW EXCLUSIVE MODE`);

    const auditoriasOrfas = (await queryRunner.query(
      `SELECT a.id::text AS id, a.created_at::text AS "createdAt", a.planta_id::text AS "plantaId"
       FROM ${table('audit_log')} a
       LEFT JOIN ${table('plantas')} p ON p.id = a.planta_id
       WHERE a.planta_id IS NOT NULL AND p.id IS NULL
       ORDER BY a.id, a.created_at LIMIT 10`,
    )) as Array<{ id: string; createdAt: string; plantaId: string }>;
    if (auditoriasOrfas.length > 0) {
      throw new Error(`[H2.3] AuditLog possui referências a plantas inexistentes: ${JSON.stringify(auditoriasOrfas)}. Nenhum dado foi reparado.`);
    }

    for (const relacao of RELACOES) {
      const inconsistencias = (await queryRunner.query(
        `SELECT f.id::text AS id, f.planta_id::text AS planta, p.id::text AS referencia, p.planta_id::text AS "plantaReferencia"
         FROM ${table(relacao.filha)} f JOIN ${table(relacao.pai)} p ON p.id = f.${this.quote(relacao.coluna)}
         WHERE f.planta_id IS DISTINCT FROM p.planta_id ORDER BY f.id LIMIT 10`,
      )) as Array<{ id: string; planta: string; referencia: string; plantaReferencia: string }>;
      if (inconsistencias.length) {
        throw new Error(`[H2.3] Vínculos entre plantas em ${relacao.filha}.${relacao.coluna}: ${JSON.stringify(inconsistencias)}. Nenhum dado foi reparado.`);
      }
    }

    for (const [tabela, indice] of INDICES_PAI) {
      await queryRunner.query(`CREATE UNIQUE INDEX ${this.quote(indice)} ON ${table(tabela)} (planta_id, id)`);
    }
    for (const relacao of RELACOES) {
      await queryRunner.query(`ALTER TABLE ${table(relacao.filha)} ADD CONSTRAINT ${this.quote(relacao.nova)} FOREIGN KEY (planta_id, ${this.quote(relacao.coluna)}) REFERENCES ${table(relacao.pai)} (planta_id, id) ON DELETE ${relacao.exclusao}`);
      await queryRunner.query(`ALTER TABLE ${table(relacao.filha)} DROP CONSTRAINT ${this.quote(relacao.antiga)}`);
    }
    await queryRunner.query(`ALTER TABLE ${table('audit_log')} ADD CONSTRAINT fk_audit_log_planta FOREIGN KEY (planta_id) REFERENCES ${table('plantas')} (id) ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const schema = this.quote(String((queryRunner.connection.options as { schema?: string }).schema || 'erp_modelagem'));
    const table = (name: string) => `${schema}.${this.quote(name)}`;
    await queryRunner.query(`ALTER TABLE ${table('audit_log')} DROP CONSTRAINT fk_audit_log_planta`);
    for (const relacao of RELACOES) {
      await queryRunner.query(`ALTER TABLE ${table(relacao.filha)} DROP CONSTRAINT ${this.quote(relacao.nova)}`);
      await queryRunner.query(`ALTER TABLE ${table(relacao.filha)} ADD CONSTRAINT ${this.quote(relacao.antiga)} FOREIGN KEY (${this.quote(relacao.coluna)}) REFERENCES ${table(relacao.pai)} (id) ON DELETE ${relacao.antigaExclusao}`);
    }
    for (const [, indice] of INDICES_PAI) await queryRunner.query(`DROP INDEX ${schema}.${this.quote(indice)}`);
  }
}

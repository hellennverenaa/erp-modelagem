import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { Rastreamento, RastreamentoStatus } from '../../entities/Rastreamento';
import {
  atualizarRastreamentosExistentes,
  type RastreamentoUpdate,
} from '../rastreamento.persistence';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const CREATED_AT_1 = '2026-11-01 10:20:30.123456';
const CREATED_AT_2 = '2026-11-02 11:21:31.654321';

function criarRastreamento(
  id: string,
  createdAt = new Date('2026-11-01T10:20:30.123Z'),
): Rastreamento {
  return Object.assign(new Rastreamento(), {
    id,
    createdAt,
    updatedAt: new Date('2026-11-01T10:20:30.000Z'),
    dataSaida: new Date('2026-11-01T12:00:00.000Z'),
    status: RastreamentoStatus.EM_PROCESSO,
  });
}

function criarManager(
  identityRows: Array<{ id: string; created_at_exato: string }>,
  updatedRows: Array<{ id: string; created_at_exato: string; updated_at: Date }>,
) {
  const executedQueries: Array<{ sql: string; parameters?: unknown[] }> = [];
  const query = vi.fn(async (sql: string, parameters?: unknown[]) => {
    executedQueries.push({ sql, parameters });
    // EntityManager.query usa o resultado bruto do PostgresQueryRunner:
    // SELECT retorna rows; UPDATE retorna [rows, rowCount].
    return sql.includes('ANY($1::uuid[])')
      ? identityRows
      : [updatedRows, updatedRows.length];
  });
  const names = new Map<string, string>([
    ['id', 'id'],
    ['createdAt', 'created_at'],
    ['updatedAt', 'updated_at'],
    ['ordemTesteId', 'ordem_teste_id'],
    ['plantaId', 'planta_id'],
    ['pecaId', 'peca_id'],
    ['setorId', 'setor_id'],
    ['estacaoId', 'estacao_id'],
    ['operadorEntradaId', 'operador_entrada_id'],
    ['operadorSaidaId', 'operador_saida_id'],
    ['inspecaoSaidaId', 'inspecao_saida_id'],
    ['tipoLote', 'tipoLote'],
    ['dataEntrada', 'data_entrada'],
    ['dataSaida', 'data_saida'],
    ['tempoPermanenciaMin', 'tempo_permanencia_min'],
    ['tempoPausadoMin', 'tempo_pausado_min'],
    ['status', 'status'],
  ]);
  const manager = {
    getRepository: vi.fn(() => ({
      metadata: {
        tablePath: 'erp_modelagem.rastreamentos',
        findColumnWithPropertyName: (propertyName: string) => {
          const databaseName = names.get(propertyName);
          return databaseName ? { databaseName } : undefined;
        },
      },
    })),
    dataSource: {
      driver: {
        escape: (name: string) => `"${name.replace(/"/g, '""')}"`,
      },
    },
    query,
  };

  return { manager: manager as unknown as EntityManager, executedQueries };
}

describe('rastreamento.persistence', () => {
  it('atualiza vários rastreamentos em uma consulta parametrizada e preserva microssegundos e nulos', async () => {
    const rastreamento1 = criarRastreamento(ID_1);
    const rastreamento2 = criarRastreamento(ID_2, new Date('2026-11-02T11:21:31.654Z'));
    const updatedAt1 = new Date('2026-11-03T12:00:00.000Z');
    const updatedAt2 = new Date('2026-11-03T12:00:01.000Z');
    const { manager, executedQueries } = criarManager(
      [
        { id: ID_1, created_at_exato: CREATED_AT_1 },
        { id: ID_2, created_at_exato: CREATED_AT_2 },
      ],
      [
        { id: ID_1, created_at_exato: CREATED_AT_1, updated_at: updatedAt1 },
        { id: ID_2, created_at_exato: CREATED_AT_2, updated_at: updatedAt2 },
      ],
    );

    const updates: RastreamentoUpdate[] = [
      {
        rastreamento: rastreamento1,
        patch: {
          status: RastreamentoStatus.CONCLUIDO,
          dataSaida: new Date('2026-11-03T12:00:00.000Z'),
          operadorSaidaId: null,
        },
      },
      {
        rastreamento: rastreamento2,
        patch: {
          status: RastreamentoStatus.EM_PROCESSO,
          dataSaida: null,
          operadorSaidaId: null,
        },
      },
    ];

    const atualizados = await atualizarRastreamentosExistentes(manager, updates);

    expect(executedQueries).toHaveLength(2);
    expect(executedQueries[0].sql).toContain('ANY($1::uuid[])');
    expect(executedQueries[1].sql.match(/\bUPDATE\b/g)).toHaveLength(1);
    expect(executedQueries[1].sql).toContain('timestamp without time zone');
    expect(executedQueries[1].sql).toContain('CURRENT_TIMESTAMP');
    expect(executedQueries[1].parameters).toContain(CREATED_AT_1);
    expect(executedQueries[1].parameters).toContain(CREATED_AT_2);
    expect(executedQueries[1].parameters).toContain(null);
    expect(atualizados).toEqual(updates.map(({ rastreamento }) => rastreamento));
    expect(rastreamento1.createdAt.getMilliseconds()).toBe(123);
    expect(rastreamento2.createdAt.getMilliseconds()).toBe(654);
    expect(rastreamento1.status).toBe(RastreamentoStatus.CONCLUIDO);
    expect(rastreamento1.operadorSaidaId).toBeNull();
    expect(rastreamento2.dataSaida).toBeNull();
    expect(rastreamento1.updatedAt).toBe(updatedAt1);
    expect(rastreamento2.updatedAt).toBe(updatedAt2);
  });

  it('mantém campos omitidos sem alteração em um UPDATE que combina patches parciais', async () => {
    const rastreamento1 = criarRastreamento(ID_1);
    const rastreamento2 = criarRastreamento(ID_2, new Date('2026-11-02T11:21:31.654Z'));
    const dataSaidaOriginal = rastreamento1.dataSaida;
    const { manager, executedQueries } = criarManager(
      [
        { id: ID_1, created_at_exato: CREATED_AT_1 },
        { id: ID_2, created_at_exato: CREATED_AT_2 },
      ],
      [
        { id: ID_1, created_at_exato: CREATED_AT_1, updated_at: new Date() },
        { id: ID_2, created_at_exato: CREATED_AT_2, updated_at: new Date() },
      ],
    );

    await atualizarRastreamentosExistentes(manager, [
      { rastreamento: rastreamento1, patch: { status: RastreamentoStatus.CONCLUIDO, dataSaida: undefined } },
      { rastreamento: rastreamento2, patch: { dataSaida: null } },
    ]);

    expect(executedQueries).toHaveLength(2);
    expect(executedQueries[1].sql.match(/\bUPDATE\b/g)).toHaveLength(1);
    expect(executedQueries[1].sql).toContain('ELSE "rastreamento"."status" END');
    expect(executedQueries[1].sql).toContain('ELSE "rastreamento"."data_saida" END');
    expect(executedQueries[1].parameters).toContain(null);
    expect(rastreamento1.status).toBe(RastreamentoStatus.CONCLUIDO);
    expect(rastreamento1.dataSaida).toBe(dataSaidaOriginal);
    expect(rastreamento2.dataSaida).toBeNull();
  });
});

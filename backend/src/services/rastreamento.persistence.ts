import type { EntityManager } from 'typeorm';
import { Rastreamento } from '../entities/Rastreamento';

export type RastreamentoPatch = Partial<
  Pick<
    Rastreamento,
    | 'ordemTesteId'
    | 'plantaId'
    | 'pecaId'
    | 'setorId'
    | 'estacaoId'
    | 'operadorEntradaId'
    | 'operadorSaidaId'
    | 'inspecaoSaidaId'
    | 'tipoLote'
    | 'dataEntrada'
    | 'dataSaida'
    | 'tempoPermanenciaMin'
    | 'tempoPausadoMin'
    | 'status'
  >
>;

export interface RastreamentoUpdate {
  rastreamento: Rastreamento;
  patch: RastreamentoPatch;
}

type RastreamentoPatchField = keyof RastreamentoPatch;

const PATCH_FIELDS = [
  'ordemTesteId',
  'plantaId',
  'pecaId',
  'setorId',
  'estacaoId',
  'operadorEntradaId',
  'operadorSaidaId',
  'inspecaoSaidaId',
  'tipoLote',
  'dataEntrada',
  'dataSaida',
  'tempoPermanenciaMin',
  'tempoPausadoMin',
  'status',
] as const satisfies readonly RastreamentoPatchField[];

const MAX_PARAMETERS_PER_QUERY = 60_000;

interface PreparedRastreamentoUpdate extends RastreamentoUpdate {
  createdAtExato: string;
  campos: RastreamentoPatchField[];
}

interface ReturnedUpdate {
  updatedAt: Date | string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/**
 * TypeORM 1.x/PostgresQueryRunner returns UPDATE results as [rows, rowCount]
 * when EntityManager.query uses its default unstructured result mode.
 */
function extrairLinhasAtualizadas(result: unknown): unknown[] {
  if (!isUnknownArray(result) || result.length !== 2) {
    throw new Error('O banco não retornou os rastreamentos atualizados no formato esperado pelo TypeORM.');
  }

  const [rows, rowCount] = result;
  if (
    !isUnknownArray(rows) ||
    typeof rowCount !== 'number' ||
    !Number.isInteger(rowCount) ||
    rowCount < 0
  ) {
    throw new Error('O banco não retornou os rastreamentos atualizados no formato esperado pelo TypeORM.');
  }

  if (rowCount !== rows.length) {
    throw new Error(
      `O UPDATE de rastreamentos afetou ${rowCount} linhas, mas retornou ${rows.length} registros.`,
    );
  }

  return rows;
}

function chaveIdentidade(id: string, createdAtExato: string): string {
  return `${id.toLowerCase()}\u0000${createdAtExato}`;
}

function dividirEmLotes(updates: PreparedRastreamentoUpdate[]): PreparedRastreamentoUpdate[][] {
  const lotes: PreparedRastreamentoUpdate[][] = [];
  let loteAtual: PreparedRastreamentoUpdate[] = [];
  let totalParametros = 0;

  for (const update of updates) {
    const parametrosDoUpdate = 2 + update.campos.length;
    if (loteAtual.length > 0 && totalParametros + parametrosDoUpdate > MAX_PARAMETERS_PER_QUERY) {
      lotes.push(loteAtual);
      loteAtual = [];
      totalParametros = 0;
    }
    loteAtual.push(update);
    totalParametros += parametrosDoUpdate;
  }

  if (loteAtual.length > 0) lotes.push(loteAtual);
  return lotes;
}

function criarSqlAtualizacaoEmLote(
  updates: PreparedRastreamentoUpdate[],
  colunas: {
    tabela: string;
    id: string;
    createdAt: string;
    updatedAt: string;
    patches: Map<RastreamentoPatchField, string>;
  },
  escape: (name: string) => string,
): { sql: string; parametros: unknown[] } {
  const alias = escape('rastreamento');
  const parametros: unknown[] = [];
  const adicionarParametro = (value: unknown): string => {
    parametros.push(value);
    return `$${parametros.length}`;
  };
  const refs = updates.map(({ rastreamento, createdAtExato }) => ({
    id: `${adicionarParametro(rastreamento.id)}::uuid`,
    createdAt: `CAST(${adicionarParametro(createdAtExato)} AS timestamp without time zone)`,
  }));
  const fields = PATCH_FIELDS.filter((field) => updates.some((update) => update.campos.includes(field)));
  const assignments = fields.map((field) => {
    const column = colunas.patches.get(field);
    if (!column) throw new Error(`Coluna de patch não mapeada: ${String(field)}.`);

    const cases = updates.flatMap((update, updateIndex) => {
      if (!update.campos.includes(field)) return [];
      const value = update.patch[field];
      if (value === undefined) {
        throw new Error(`Patch inconsistente para ${String(field)} no update em lote.`);
      }
      return [
        `WHEN ${alias}.${colunas.id} = ${refs[updateIndex].id}` +
        ` AND ${alias}.${colunas.createdAt} = ${refs[updateIndex].createdAt}` +
        ` THEN ${adicionarParametro(value)}`,
      ];
    });

    return `${column} = CASE ${cases.join(' ')} ELSE ${alias}.${column} END`;
  });
  assignments.push(`${colunas.updatedAt} = CURRENT_TIMESTAMP`);

  const where = refs.map(({ id, createdAt }) =>
    `(${alias}.${colunas.id}, ${alias}.${colunas.createdAt}) = (${id}, ${createdAt})`,
  );

  return {
    sql:
      `UPDATE ${colunas.tabela} AS ${alias}\n` +
      `SET ${assignments.join(', ')}\n` +
      `WHERE ${where.join(' OR ')}\n` +
      `RETURNING ${alias}.${colunas.id}::text AS ${escape('id')},\n` +
      `  to_char(${alias}.${colunas.createdAt}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${escape('created_at_exato')},\n` +
      `  ${alias}.${colunas.updatedAt} AS ${escape('updated_at')}`,
    parametros,
  };
}

/**
 * Persiste alterações pela chave temporal exata recuperada do PostgreSQL.
 * O driver converte timestamp em Date e perde precisão abaixo de milissegundos.
 */
export async function atualizarRastreamentoExistente(
  manager: EntityManager,
  rastreamento: Rastreamento,
  patch: RastreamentoPatch,
): Promise<Rastreamento> {
  const atualizados = await atualizarRastreamentosExistentes(manager, [{ rastreamento, patch }]);
  const atualizado = atualizados[0];
  if (!atualizado) throw new Error(`A atualização do rastreamento ${rastreamento.id} não retornou resultado.`);
  return atualizado;
}

export async function atualizarRastreamentosExistentes(
  manager: EntityManager,
  atualizacoes: RastreamentoUpdate[],
): Promise<Rastreamento[]> {
  if (atualizacoes.length === 0) return [];

  const ids = atualizacoes.map(({ rastreamento }) => rastreamento.id.toLowerCase());
  if (new Set(ids).size !== ids.length) {
    throw new Error('A atualização em lote recebeu IDs de rastreamento repetidos.');
  }

  const repository = manager.getRepository(Rastreamento);
  const metadata = repository.metadata;
  const driver = manager.dataSource.driver;
  const tabela = metadata.tablePath.split('.').map((part) => driver.escape(part)).join('.');
  const nomeColuna = (propertyName: string): string => {
    const column = metadata.findColumnWithPropertyName(propertyName);
    if (!column) throw new Error(`Coluna TypeORM ausente em Rastreamento: ${propertyName}.`);
    return driver.escape(column.databaseName);
  };

  const colunasPatch = new Map<RastreamentoPatchField, string>();
  for (const field of PATCH_FIELDS) colunasPatch.set(field, nomeColuna(field));

  const colunas = {
    tabela,
    id: nomeColuna('id'),
    createdAt: nomeColuna('createdAt'),
    updatedAt: nomeColuna('updatedAt'),
    patches: colunasPatch,
  };
  const alias = driver.escape('rastreamento');

  const identityRows: unknown = await manager.query<unknown>(
    `SELECT ${alias}.${colunas.id}::text AS ${driver.escape('id')},\n` +
      `  to_char(${alias}.${colunas.createdAt}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${driver.escape('created_at_exato')}\n` +
      `FROM ${colunas.tabela} AS ${alias}\n` +
      `WHERE ${alias}.${colunas.id} = ANY($1::uuid[])`,
    [ids],
  );
  if (!isUnknownArray(identityRows)) throw new Error('O banco não retornou as identidades dos rastreamentos.');

  const identitiesById = new Map<string, string>();
  for (const row of identityRows) {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.created_at_exato !== 'string') {
      throw new Error('O banco retornou uma identidade inválida de rastreamento.');
    }
    const id = row.id.toLowerCase();
    if (identitiesById.has(id)) {
      throw new Error(`O ID ${row.id} identifica mais de um rastreamento; atualização cancelada.`);
    }
    identitiesById.set(id, row.created_at_exato);
  }

  const updatesPreparados: PreparedRastreamentoUpdate[] = [];
  for (const update of atualizacoes) {
    const createdAtExato = identitiesById.get(update.rastreamento.id.toLowerCase());
    if (!createdAtExato) {
      throw new Error(`Nenhum rastreamento encontrado para o ID ${update.rastreamento.id}.`);
    }
    const campos = PATCH_FIELDS.filter((field) => update.patch[field] !== undefined);
    updatesPreparados.push({ ...update, createdAtExato, campos });
  }

  const lotes = dividirEmLotes(updatesPreparados);
  const updatesRetornados = new Map<string, ReturnedUpdate>();
  const identidadesEsperadas = new Set(
    updatesPreparados.map(({ rastreamento, createdAtExato }) =>
      chaveIdentidade(rastreamento.id, createdAtExato),
    ),
  );

  for (const lote of lotes) {
    const query = criarSqlAtualizacaoEmLote(lote, colunas, (name) => driver.escape(name));
    const rawResult: unknown = await manager.query<unknown>(query.sql, query.parametros);
    const rawRows = extrairLinhasAtualizadas(rawResult);

    for (const row of rawRows) {
      if (
        !isRecord(row) ||
        typeof row.id !== 'string' ||
        typeof row.created_at_exato !== 'string' ||
        !(row.updated_at instanceof Date || typeof row.updated_at === 'string')
      ) {
        throw new Error('O banco retornou dados inválidos de rastreamento atualizado.');
      }
      const key = chaveIdentidade(row.id, row.created_at_exato);
      if (!identidadesEsperadas.has(key)) throw new Error(`Identidade inesperada no retorno do rastreamento ${row.id}.`);
      if (updatesRetornados.has(key)) throw new Error(`Identidade duplicada no retorno do rastreamento ${row.id}.`);
      updatesRetornados.set(key, { updatedAt: row.updated_at });
    }
  }

  const atualizados: Rastreamento[] = [];
  for (const update of atualizacoes) {
    const createdAtExato = identitiesById.get(update.rastreamento.id.toLowerCase());
    if (!createdAtExato) {
      throw new Error(`Chave temporal exata ausente para o rastreamento ${update.rastreamento.id}.`);
    }
    const persisted = updatesRetornados.get(chaveIdentidade(update.rastreamento.id, createdAtExato));
    if (!persisted) {
      throw new Error(`A atualização do rastreamento ${update.rastreamento.id} não afetou uma linha.`);
    }

    const campos = PATCH_FIELDS.filter((field) => update.patch[field] !== undefined);
    for (const field of campos) {
      const value = update.patch[field];
      if (value !== undefined) Object.assign(update.rastreamento, { [field]: value });
    }
    update.rastreamento.updatedAt = persisted.updatedAt instanceof Date
      ? persisted.updatedAt
      : new Date(persisted.updatedAt);
    atualizados.push(update.rastreamento);
  }

  if (updatesRetornados.size !== atualizacoes.length) {
    throw new Error(`Esperadas ${atualizacoes.length} atualizações; retornadas ${updatesRetornados.size}.`);
  }

  return atualizados;
}

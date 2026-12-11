import { DataSource, EntityManager } from 'typeorm';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { logger } from '../../config/logger';
import * as fs from 'fs';
import * as path from 'path';
import { parseCsv } from '../importCatalogoPecas';

export interface ParsedCatalogoPecaRow {
  numero: string;
  nome: string;
  codigoOriginal: string | null;
  descricao: string;
}

export interface SyncCatalogoPecasResult {
  total: number;
  inseridos: number;
  atualizados: number;
  inalterados: number;
}

/** Resolve exclusivamente a fixture canônica, inclusive na distribuição compilada. */
export function resolveCatalogoPecasCsvPath(): string {
  const csvPath = path.resolve(__dirname, 'fixtures', 'Dados.csv');
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Arquivo de catálogo de peças não encontrado: ${csvPath}`);
  }
  return csvPath;
}

export function parseCatalogoPecasCsv(csvPath: string): ParsedCatalogoPecaRow[] {
  const parsed = parseCsv(csvPath);
  for (const rejected of parsed.rejected) {
    logger.warn(rejected, '[CatalogoPecas] Linha rejeitada pelo parser do importador');
  }
  return parsed.rows.map(({ numero, nome, codigoOriginal, descricao }) => ({
    numero, nome, codigoOriginal, descricao,
  }));
}

/**
 * Sincroniza de forma idempotente e em lote o catálogo de peças a partir do CSV oficial.
 */
export async function syncCatalogoPecas(
  manager: EntityManager,
  csvPath = resolveCatalogoPecasCsvPath(),
): Promise<SyncCatalogoPecasResult> {
  const repo = manager.getRepository(CatalogoPeca);
  const parsedRows = parseCatalogoPecasCsv(csvPath);

  const existing = await repo.find();
  const existingByNumber = new Map(existing.map((record) => [record.numero, record]));

  const toInsert: CatalogoPeca[] = [];
  const toUpdate: CatalogoPeca[] = [];
  let inalterados = 0;

  for (const row of parsedRows) {
    const current = existingByNumber.get(row.numero);
    if (!current) {
      toInsert.push(
        repo.create({
          numero: row.numero,
          nome: row.nome,
          codigoOriginal: row.codigoOriginal,
          descricao: row.descricao,
          ativo: true,
        }),
      );
      continue;
    }

    const changed =
      current.nome !== row.nome ||
      current.codigoOriginal !== row.codigoOriginal ||
      current.descricao !== row.descricao;

    if (!changed) {
      inalterados++;
      continue;
    }

    current.nome = row.nome;
    current.codigoOriginal = row.codigoOriginal;
    current.descricao = row.descricao;
    toUpdate.push(current);
  }

  if (toInsert.length > 0) {
    await repo.save(toInsert, { chunk: 200 });
  }
  if (toUpdate.length > 0) {
    await repo.save(toUpdate, { chunk: 200 });
  }

  const result: SyncCatalogoPecasResult = {
    total: parsedRows.length,
    inseridos: toInsert.length,
    atualizados: toUpdate.length,
    inalterados,
  };

  logger.info({ csvPath, ...result }, '[CatalogoPecas] Sincronização concluída.');
  return result;
}

export async function seedCatalogoPecas(dataSource: DataSource): Promise<number> {
  logger.debug('Iniciando Seeder do Catálogo de Peças...');
  const repo = dataSource.getRepository(CatalogoPeca);

  const countExistente = await repo.count();
  if (countExistente >= 500) {
    logger.info(
      { countExistente },
      `[OK] Catálogo de peças já populado no banco (${countExistente} registros). Pulando importação redundante.`,
    );
    return countExistente;
  }

  const result = await syncCatalogoPecas(dataSource.manager);
  return result.total;
}

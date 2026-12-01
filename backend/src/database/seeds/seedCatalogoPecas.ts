import { DataSource, EntityManager } from 'typeorm';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { logger } from '../../config/logger';
import * as fs from 'fs';
import * as path from 'path';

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

/**
 * Resolve o caminho canônico da fixture de peças, com fallback para docs/Dados.csv.
 */
export function resolveCatalogoPecasCsvPath(): string {
  const candidates = [
    path.resolve(__dirname, 'fixtures', 'catalogo-pecas.csv'),
    path.resolve(process.cwd(), 'src', 'database', 'seeds', 'fixtures', 'catalogo-pecas.csv'),
    path.resolve(__dirname, '..', '..', '..', '..', 'docs', 'Dados.csv'),
    path.resolve(process.cwd(), '..', 'docs', 'Dados.csv'),
    path.resolve(process.cwd(), 'docs', 'Dados.csv'),
    path.resolve(__dirname, 'fixtures', 'Dados.csv'),
  ];

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      `Arquivo de catálogo de peças não encontrado. Caminhos verificados: ${candidates.join(', ')}`,
    );
  }
  return found;
}

/**
 * Faz o parsing do CSV canônico de peças técnicas sem duplicar números.
 */
export function parseCatalogoPecasCsv(csvPath: string): ParsedCatalogoPecaRow[] {
  const fileContent = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = fileContent.split(/\r?\n/);
  const rows: ParsedCatalogoPecaRow[] = [];
  const seenNumbers = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) {
      continue;
    }

    const delimiter = rawLine.includes(';') ? ';' : ',';
    const parts = rawLine.split(delimiter).map((p) => p.replace(/^"|"$/g, '').trim());

    // Ignora linha de cabeçalho caso exista
    if (i === 0 && parts[0]?.toLowerCase() === 'col1') {
      continue;
    }

    if (parts.length < 3) {
      logger.warn({ line: i + 1, rawLine }, 'Ignorando linha por formato insuficiente (< 3 colunas)');
      continue;
    }

    const infoVital = parts[2];
    const matchNumero = infoVital ? infoVital.match(/^(\d+)/) : null;
    if (!infoVital || !matchNumero || !matchNumero[1]) {
      logger.warn({ line: i + 1, rawLine }, 'Ignorando linha por falha no Regex de número');
      continue;
    }

    const numero = matchNumero[1];
    if (seenNumbers.has(numero)) {
      continue;
    }
    seenNumbers.add(numero);

    const matchNomeRaw = infoVital.match(/^\d+(.+)$/);
    const rawTextName = matchNomeRaw ? matchNomeRaw[1].trim() : '';

    let nome = parts[4] && !parts[4].endsWith('_') && parts[4] !== `${numero}_` ? parts[4] : '';
    if (!nome && rawTextName) {
      nome = rawTextName;
    }
    if (!nome && parts[3] && !parts[3].endsWith('_')) {
      nome = parts[3];
    }
    if (!nome) {
      nome = `PECA-${numero}`;
    }

    const codigoOriginal = parts[3] || parts[1] || null;

    rows.push({
      numero,
      nome,
      codigoOriginal,
      descricao: `Peça Técnica ${numero} - ${nome}`,
    });
  }

  return rows;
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

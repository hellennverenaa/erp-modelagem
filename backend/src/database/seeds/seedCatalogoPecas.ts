import { DataSource } from 'typeorm';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { logger } from '../../config/logger';
import * as fs from 'fs';
import * as path from 'path';

export async function seedCatalogoPecas(dataSource: DataSource): Promise<number> {
  logger.debug('Iniciando Seeder do Catálogo de Peças via Raw Parsing (Dados.csv)...');
  const repo = dataSource.getRepository(CatalogoPeca);

  const countExistente = await repo.count();
  if (countExistente >= 500) {
    logger.info({ countExistente }, `[OK] Catálogo de peças já populado no banco (${countExistente} registros). Pulando importação redundante.`);
    return countExistente;
  }

  const fixturePath = path.resolve(__dirname, 'fixtures', 'Dados.csv');
  const cwdFixturePath = path.join(process.cwd(), 'src', 'database', 'seeds', 'fixtures', 'Dados.csv');
  const csvPath = fs.existsSync(fixturePath) ? fixturePath : cwdFixturePath;

  if (!fs.existsSync(csvPath)) {
    throw new Error('🛑 ERRO FATAL: ARQUIVO DADOS.CSV NÃO ENCONTRADO NO CAMINHO: ' + csvPath);
  }

  logger.debug({ csvPath }, `Arquivo Dados.csv localizado em: ${csvPath}`);

  // 1. Leitura do arquivo em string UTF-8 (Raw Parsing sem csv-parser)
  const fileContent = fs.readFileSync(csvPath, 'utf8');

  // 2. Quebra do arquivo em um array de linhas
  const lines = fileContent.split(/\r?\n/);

  let totalSalvos = 0;

  // 3. Loop por cada linha
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();

    // Ignore linhas totalmente em branco
    if (!rawLine) {
      continue;
    }

    logger.debug({ preview: rawLine.substring(0, 50) }, 'Lendo linha do catálogo');

    // Suporta separador por ponto e vírgula ou vírgula (trator de dados)
    const delimiter = rawLine.includes(';') ? ';' : ',';
    const parts = rawLine.split(delimiter).map((p) => p.replace(/^"|"$/g, '').trim());

    if (parts.length < 3) {
      logger.warn({ rawLine }, 'Ignorando linha por formato insuficiente (< 3 colunas)');
      continue;
    }

    // A informação vital está no índice 2 do array gerado (ex: 021BIQUEIRA ou 026GASPEA)
    const infoVital = parts[2];
    const matchNumero = infoVital ? infoVital.match(/^(\d+)/) : null;

    if (!infoVital || !matchNumero || !matchNumero[1]) {
      logger.warn({ rawLine }, 'Ignorando linha por falha no Regex');
      continue;
    }

    const numero = matchNumero[1]; // APENAS os dígitos (ex: 021, 026)

    // Extração do nome da peça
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

    logger.debug({ numero, nome }, `Salvando peça: ${numero} - ${nome}`);

    // Salvamento no banco de dados via repositório TypeORM
    let peca = await repo.findOne({ where: { numero } });
    if (!peca) {
      peca = repo.create({
        numero,
        nome,
        codigoOriginal,
        descricao: `Peça Técnica ${numero} - ${nome}`,
        ativo: true,
      });
    } else {
      peca.nome = nome;
      peca.codigoOriginal = codigoOriginal;
    }

    await repo.save(peca);
    totalSalvos++;
  }

  logger.info({ totalSalvos }, `[SUCESSO] Total de ${totalSalvos} peças técnicas salvas no banco de dados.`);
  return totalSalvos;
}

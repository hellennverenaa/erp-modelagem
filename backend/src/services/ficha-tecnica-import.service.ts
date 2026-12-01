import { EntityManager, In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { CatalogoPeca } from '../entities/CatalogoPeca';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Marca } from '../entities/Marca';
import { Modelo } from '../entities/Modelo';
import { Peca } from '../entities/Peca';
import { Planta } from '../entities/Planta';
import { Rastreamento } from '../entities/Rastreamento';
import { RotaModelo, TipoExecucao } from '../entities/RotaModelo';
import { Setor } from '../entities/Setor';
import { PlantaScopeError } from '../middlewares/planta-scope';
import { runWithPostCommit } from '../utils/post-commit';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';
import { lockModelConfiguration } from './route-integrity.service';

export class FichaTecnicaImportError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'FichaTecnicaImportError';
  }
}

export interface FichaTecnicaAlerta {
  tipo: string;
  mensagem: string;
  detalhes?: Record<string, unknown>;
}

export interface FichaTecnicaModeloPreview {
  codigoProduto: string;
  referencia: string | null;
  nome: string;
  cor: string | null;
  existenteId: string | null;
}

export interface FichaTecnicaMarcaPreview {
  id: string;
  nome: string;
}

export interface FichaTecnicaPecaPreview {
  catalogoPecaId: string;
  numero: string;
  codigoPecaErp: string;
  nome: string;
  descricao: string | null;
  camadas: string | null;
  componenteOrigem: string | null;
  setorCorteOpcaoId: string;
  setorCorteOpcaoValor: string;
  setorCorteOpcaoLabel: string;
}

export interface FichaTecnicaRotaEtapaPreview {
  setorId: string;
  setorNome: string;
  setorTipo: string | null;
  ordem: number;
  slaAlvoMin: number;
  obrigatorio: boolean;
  tipoExecucao: TipoExecucao;
  bipagemApenasSaida: boolean;
  origemProcesso: string;
}

export interface FichaTecnicaPreviewResult {
  modelo: FichaTecnicaModeloPreview;
  marca: FichaTecnicaMarcaPreview | null;
  pecas: FichaTecnicaPecaPreview[];
  rotaSugerida: FichaTecnicaRotaEtapaPreview[];
  incluirPreFabricado: boolean;
  incluirVulcanizado: boolean;
  alertas: FichaTecnicaAlerta[];
}

export interface FichaTecnicaPreviewOptions {
  plantaId: string;
  marcaId?: string;
  incluirPreFabricado?: boolean;
  incluirVulcanizado?: boolean;
  pecasOverrides?: Record<string, string>;
  slasPorSetor?: Record<string, number>;
}

export interface ImportarFichaTecnicaCsvInput extends FichaTecnicaPreviewOptions {
  csvBuffer: Buffer | string;
}

export interface ImportarFichaTecnicaPreviaInput {
  plantaId: string;
  marcaId: string;
  modelo: {
    codigoProduto: string;
    nome: string;
    referencia?: string | null;
    cor?: string | null;
  };
  pecas: Array<{
    catalogoPecaId: string;
    setorCorteOpcaoId: string;
    descricao?: string | null;
  }>;
  rota: Array<{
    setorId: string;
    ordem: number;
    slaAlvoMin?: number;
    obrigatorio?: boolean;
    tipoExecucao?: TipoExecucao;
    bipagemApenasSaida?: boolean;
  }>;
  incluirPreFabricado?: boolean;
  incluirVulcanizado?: boolean;
}

export interface FichaTecnicaImportResult {
  operacao: 'CRIADO' | 'ATUALIZADO';
  modelo: {
    id: string;
    codigoProduto: string;
    nome: string;
    marcaId: string;
    marcaNome: string;
  };
  plantaId: string;
  totalPecas: number;
  totalEtapasRota: number;
  rotaVersao: number;
  alertas: FichaTecnicaAlerta[];
}

interface ExtractedPieceCandidate {
  numero: string;
  codigoPecaErp: string;
  componentes: string[];
}

interface ProcessEntry {
  processoOriginal: string;
  processoNormalizado: string;
  seqMin: number;
}

const PECA_CODE_REGEX = /\bP[CÇ]\.?\s*[-]?\s*2(\d{3})\b/gi;
const CAMADAS_HEADER_REGEX = /INFORMA[CÇ][OÕ]ES\s+CORTE\s*\(CAMADAS\)/i;

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Decodifica buffer CSV detectando UTF-8 (com ou sem BOM) e fazendo fallback para Windows-1252 / Latin-1.
 */
export function decodeCsvBuffer(input: Buffer | string): string {
  if (typeof input === 'string') {
    return input.replace(/^\uFEFF/, '');
  }

  if (input.length === 0) {
    return '';
  }

  // BOM UTF-8 explícito
  if (input.length >= 3 && input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) {
    return input.subarray(3).toString('utf8');
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(input).replace(/^\uFEFF/, '');
  } catch {
    try {
      return new TextDecoder('windows-1252').decode(input).replace(/^\uFEFF/, '');
    } catch {
      return input.toString('latin1').replace(/^\uFEFF/, '');
    }
  }
}

/**
 * Faz o parsing RFC-4180 de CSV com delimitador `;`, suportando campos multiline entre aspas e aspas escapadas (`""`).
 */
export function parseRawCsvSemicolon(content: string): Record<string, string>[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < content.length && content[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ';') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (i + 1 < content.length && content[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((row) => row.some((cell) => cell.trim().length > 0));
  if (nonEmptyRows.length < 2) {
    throw new FichaTecnicaImportError(
      400,
      'CSV_EMPTY_OR_NO_DATA',
      'O arquivo CSV não possui cabeçalho e linhas de dados válidas do relatório CTORE002.',
    );
  }

  const headers = nonEmptyRows[0].map((h) => h.trim().toUpperCase());
  const hasProdutoCol = headers.includes('CTO_CODPRODUTO') || headers.includes('CTO_PROESTRUT');
  const requiredCols = ['CTO_NOMEPRODUTO', 'CTO_NOMEPROCESSO', 'CMP_OBS'];
  const missingCols = requiredCols.filter((col) => !headers.includes(col));

  if (!hasProdutoCol || missingCols.length > 0) {
    throw new FichaTecnicaImportError(
      400,
      'CSV_INVALID_FORMAT',
      'O CSV enviado não corresponde ao layout esperado do relatório CTORE002.',
      { missingCols: hasProdutoCol ? missingCols : ['CTO_CODPRODUTO', ...missingCols] },
    );
  }

  const records: Record<string, string>[] = [];
  for (let r = 1; r < nonEmptyRows.length; r++) {
    const rawRow = nonEmptyRows[r];
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      record[key] = (rawRow[c] ?? '').trim();
    }
    records.push(record);
  }

  return records;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function inferirMarca(nomeProduto: string, marcas: Marca[]): Marca | null {
  const nomeNorm = normalizeText(nomeProduto);
  if (!nomeNorm) return null;

  const ordenadas = [...marcas].sort((a, b) => b.nome.length - a.nome.length);

  for (const marca of ordenadas) {
    const marcaNorm = normalizeText(marca.nome);
    if (!marcaNorm) continue;
    const wordRegex = new RegExp(`(^|[^A-Z0-9])${escapeRegex(marcaNorm)}([^A-Z0-9]|$)`);
    if (wordRegex.test(nomeNorm)) {
      return marca;
    }
  }

  for (const marca of ordenadas) {
    const marcaNorm = normalizeText(marca.nome);
    if (marcaNorm && nomeNorm.includes(marcaNorm)) {
      return marca;
    }
  }

  return null;
}

function extractCamadasByNumero(rows: Record<string, string>[]): Map<string, string> {
  const camadasPorNumero = new Map<string, string>();

  for (const row of rows) {
    const ficObs = row.FIC_OBS || '';
    if (!ficObs) continue;

    const matchHeader = CAMADAS_HEADER_REGEX.exec(ficObs);
    if (!matchHeader) continue;

    const afterHeader = ficObs.slice(matchHeader.index + matchHeader[0].length);
    const lines = afterHeader.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (camadasPorNumero.size > 0) break;
        continue;
      }

      // Interrompe se iniciar outro bloco de cabeçalho em maiúsculas com ":" ou parênteses sem código de peça
      if (
        /^(OBSERVA[CÇ][OÕ]ES|INFORMA[CÇ][OÕ]ES|OBS\.?\s*:)/i.test(line) &&
        !/\bP[CÇ]\.?\s*[-]?\s*2\d{3}\b/i.test(line)
      ) {
        break;
      }

      const codeMatch = line.match(/\b(?:P[CÇ]\.?\s*[-]?\s*)?2(\d{3})\b/i) || line.match(/^(\d{3})\b/);
      if (!codeMatch) continue;

      const numero = codeMatch[1];
      const camadasMatch = line.match(/(\d+\s*CAMADAS?(?:\s*[^;|\n]*)?)/i);
      const detalhe = camadasMatch
        ? camadasMatch[1].trim()
        : line
            .replace(codeMatch[0], '')
            .replace(/^[\s\-:–]+/, '')
            .trim();

      if (detalhe && !camadasPorNumero.has(numero)) {
        camadasPorNumero.set(numero, detalhe);
      }
    }
  }

  return camadasPorNumero;
}

function suggestSubsetorCorte(
  componentes: string[],
  opcoesPorValor: Map<string, ConfigOpcao>,
  primeiraOpcaoFallback: ConfigOpcao,
): { opcao: ConfigOpcao; usouDublagem: boolean } {
  const joined = normalizeText(componentes.join(' '));
  const usouDublagem =
    joined.includes('DUBAHIA') ||
    joined.includes('C/COLA') ||
    joined.includes('C/ COLA') ||
    joined.includes('FORRO C/ESP') ||
    joined.includes('FORRO C/ ESP');

  if (usouDublagem) {
    const dublagem = opcoesPorValor.get('DUBLAGEM');
    if (dublagem) {
      return { opcao: dublagem, usouDublagem: true };
    }
  }

  if (joined.includes('LASER')) {
    const laser = opcoesPorValor.get('LASER');
    if (laser) {
      return { opcao: laser, usouDublagem };
    }
  }

  if (joined.includes('COURO')) {
    const couro = opcoesPorValor.get('COURO');
    if (couro) {
      return { opcao: couro, usouDublagem };
    }
  }

  const lectra = opcoesPorValor.get('LECTRA');
  return { opcao: lectra ?? primeiraOpcaoFallback, usouDublagem };
}

function normalizeProcessName(rawProcess: string): string {
  return normalizeText(rawProcess).replace(/\s*-\s*/g, '-');
}

function snapshotPecasModelo(pecas: Peca[]) {
  return pecas
    .map((p) => ({
      id: p.id,
      catalogoPecaId: p.catalogoPecaId,
      nome: p.nome,
      descricao: p.descricao,
      setorCorteOpcaoId: p.setorCorteOpcaoId,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export class FichaTecnicaImportService {
  /**
   * Analisa o CSV bruto (CTORE002) e retorna a prévia estruturada sem persistir dados.
   */
  public async gerarPrevia(
    csvBuffer: Buffer | string,
    options: FichaTecnicaPreviewOptions,
  ): Promise<FichaTecnicaPreviewResult> {
    return this.buildPreviewInternal(AppDataSource.manager, csvBuffer, options);
  }

  /**
   * Importa diretamente a partir do CSV bruto (ideal para RPA/integração direta).
   */
  public async importarDeCsv(
    input: ImportarFichaTecnicaCsvInput,
    auditoria: ContextoAuditoria,
  ): Promise<FichaTecnicaImportResult> {
    return runWithPostCommit(async (manager, onCommit) => {
      const preview = await this.buildPreviewInternal(manager, input.csvBuffer, input);
      if (!preview.marca) {
        throw new FichaTecnicaImportError(
          400,
          'MARCA_NAO_IDENTIFICADA',
          'Não foi possível identificar a marca automaticamente a partir do CSV. Informe o marcaId.',
        );
      }

      const resultado = await this.persistImportTransaction(
        manager,
        {
          plantaId: input.plantaId,
          marcaId: preview.marca.id,
          modelo: {
            codigoProduto: preview.modelo.codigoProduto,
            nome: preview.modelo.nome,
            referencia: preview.modelo.referencia,
            cor: preview.modelo.cor,
          },
          pecas: preview.pecas.map((p) => ({
            catalogoPecaId: p.catalogoPecaId,
            setorCorteOpcaoId: p.setorCorteOpcaoId,
            descricao: p.descricao,
          })),
          rota: preview.rotaSugerida.map((r) => ({
            setorId: r.setorId,
            ordem: r.ordem,
            slaAlvoMin: r.slaAlvoMin,
            obrigatorio: r.obrigatorio,
            tipoExecucao: r.tipoExecucao,
            bipagemApenasSaida: r.bipagemApenasSaida,
          })),
          incluirPreFabricado: preview.incluirPreFabricado,
          incluirVulcanizado: preview.incluirVulcanizado,
        },
        auditoria,
        preview.alertas,
      );

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${resultado.modelo.id}`);
        await cacheService.delByPattern(`rota:${resultado.modelo.id}:*`);
        await cacheService.del('modelos:ativos');
      });

      return resultado;
    });
  }

  /**
   * Persiste a importação a partir do payload JSON confirmado pelo usuário na prévia.
   */
  public async importarDePrevia(
    input: ImportarFichaTecnicaPreviaInput,
    auditoria: ContextoAuditoria,
  ): Promise<FichaTecnicaImportResult> {
    return runWithPostCommit(async (manager, onCommit) => {
      const resultado = await this.persistImportTransaction(manager, input, auditoria, []);

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${resultado.modelo.id}`);
        await cacheService.delByPattern(`rota:${resultado.modelo.id}:*`);
        await cacheService.del('modelos:ativos');
      });

      return resultado;
    });
  }

  private async buildPreviewInternal(
    manager: EntityManager,
    csvBuffer: Buffer | string,
    options: FichaTecnicaPreviewOptions,
  ): Promise<FichaTecnicaPreviewResult> {
    const content = decodeCsvBuffer(csvBuffer);
    const rows = parseRawCsvSemicolon(content);
    const alertas: FichaTecnicaAlerta[] = [];

    const planta = await manager.getRepository(Planta).findOne({
      where: { id: options.plantaId, ativo: true },
      select: { id: true, nome: true },
    });
    if (!planta) {
      throw new FichaTecnicaImportError(404, 'PLANTA_NOT_FOUND', 'Planta não encontrada ou inativa.');
    }

    const firstRowWithProduct =
      rows.find((r) => r.CTO_CODPRODUTO || r.CTO_PROESTRUT || r.CTO_NOMEPRODUTO) ?? rows[0];
    const codigoProduto = (firstRowWithProduct.CTO_CODPRODUTO || firstRowWithProduct.CTO_PROESTRUT || '').trim();
    const referencia = (firstRowWithProduct.CTO_PROESTRUT || '').trim() || null;
    const nome = (firstRowWithProduct.CTO_NOMEPRODUTO || '').trim();
    const cor = (rows.find((r) => r.COR_NOME)?.COR_NOME || '').trim() || null;

    if (!codigoProduto || !nome) {
      throw new FichaTecnicaImportError(
        400,
        'CSV_MISSING_METADATA',
        'O CSV não contém código de produto (CTO_CODPRODUTO) e nome do produto (CTO_NOMEPRODUTO) válidos.',
      );
    }

    const [modeloExistente, marcaResolvida] = await Promise.all([
      manager.getRepository(Modelo).findOne({
        where: { codigoProduto },
        select: { id: true },
      }),
      this.resolveMarca(manager, nome, options.marcaId),
    ]);

    if (!marcaResolvida) {
      alertas.push({
        tipo: 'MARCA_NAO_IDENTIFICADA',
        mensagem: `Não foi possível inferir a marca a partir de "${nome}". Selecione a marca manualmente antes de confirmar.`,
      });
    }

    // Extração de peças APENAS das linhas de CORTE
    const corteRows = rows.filter((row) => normalizeProcessName(row.CTO_NOMEPROCESSO || '') === 'CORTE');
    const candidatosMap = new Map<string, ExtractedPieceCandidate>();

    for (const row of corteRows) {
      const cmpObs = row.CMP_OBS || '';
      const componente = (row.CTO_NOMECOMPONENTE || '').trim();
      PECA_CODE_REGEX.lastIndex = 0;

      let match: RegExpExecArray | null;
      while ((match = PECA_CODE_REGEX.exec(cmpObs)) !== null) {
        const numero = match[1];
        const existing = candidatosMap.get(numero);
        if (existing) {
          if (componente && !existing.componentes.includes(componente)) {
            existing.componentes.push(componente);
          }
        } else {
          candidatosMap.set(numero, {
            numero,
            codigoPecaErp: `2${numero}`,
            componentes: componente ? [componente] : [],
          });
        }
      }
    }

    const opcoesCorte = await manager
      .getRepository(ConfigOpcao)
      .createQueryBuilder('opcao')
      .innerJoin('opcao.categoria', 'categoria')
      .where('opcao.ativo = TRUE')
      .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
      .andWhere('categoria.ativo = TRUE')
      .orderBy('opcao.ordem', 'ASC')
      .getMany();

    if (opcoesCorte.length === 0) {
      throw new FichaTecnicaImportError(
        500,
        'SUBSETOR_CORTE_NOT_CONFIGURED',
        'Nenhum sub-setor de corte ativo encontrado em config_opcoes.',
      );
    }

    const opcoesPorId = new Map(opcoesCorte.map((o) => [o.id, o]));
    const opcoesPorValor = new Map(opcoesCorte.map((o) => [normalizeText(o.valor), o]));
    const primeiraOpcaoCorte = opcoesCorte[0];

    const camadasPorNumero = extractCamadasByNumero(rows);
    const candidateNumbers = [...candidatosMap.keys()];
    const numericVariants = [
      ...new Set(
        candidateNumbers.flatMap((n) => {
          const semZero = String(Number(n));
          return semZero !== n ? [n, semZero] : [n];
        }),
      ),
    ];

    const catalogoPecas =
      numericVariants.length > 0
        ? await manager.getRepository(CatalogoPeca).find({
            where: { ativo: true, numero: In(numericVariants) },
          })
        : [];

    const catalogoPorNumero = new Map<string, CatalogoPeca>();
    for (const cp of catalogoPecas) {
      const normNum = cp.numero.trim();
      catalogoPorNumero.set(normNum, cp);
      catalogoPorNumero.set(normNum.padStart(3, '0'), cp);
    }

    const pecasPreview: FichaTecnicaPecaPreview[] = [];
    let usouDublagem = false;

    for (const candidate of candidatosMap.values()) {
      const catalogoPeca = catalogoPorNumero.get(candidate.numero);
      if (!catalogoPeca) {
        alertas.push({
          tipo: 'PECA_NAO_ENCONTRADA_CATALOGO',
          mensagem: `Peça ERP ${candidate.codigoPecaErp} (número ${candidate.numero}) não encontrada no catálogo oficial e foi ignorada.`,
          detalhes: { numero: candidate.numero, codigoPecaErp: candidate.codigoPecaErp },
        });
        continue;
      }

      const sugestao = suggestSubsetorCorte(candidate.componentes, opcoesPorValor, primeiraOpcaoCorte);
      if (sugestao.usouDublagem) {
        usouDublagem = true;
      }

      const overrideOpcaoId =
        options.pecasOverrides?.[catalogoPeca.id] ?? options.pecasOverrides?.[candidate.numero];
      const opcaoFinal = (overrideOpcaoId ? opcoesPorId.get(overrideOpcaoId) : undefined) ?? sugestao.opcao;
      if (normalizeText(opcaoFinal.valor) === 'DUBLAGEM') {
        usouDublagem = true;
      }

      const camadas = camadasPorNumero.get(candidate.numero) ?? null;
      const descricaoBase = catalogoPeca.descricao ? catalogoPeca.descricao.trim() : null;
      const descricao = camadas
        ? `${descricaoBase ? `${descricaoBase} | ` : ''}Camadas: ${camadas}`
        : descricaoBase;

      pecasPreview.push({
        catalogoPecaId: catalogoPeca.id,
        numero: catalogoPeca.numero,
        codigoPecaErp: candidate.codigoPecaErp,
        nome: catalogoPeca.nome,
        descricao,
        camadas,
        componenteOrigem: candidate.componentes[0] ?? null,
        setorCorteOpcaoId: opcaoFinal.id,
        setorCorteOpcaoValor: opcaoFinal.valor,
        setorCorteOpcaoLabel: opcaoFinal.label,
      });
    }

    if (pecasPreview.length === 0) {
      alertas.push({
        tipo: 'NENHUMA_PECA_VALIDA',
        mensagem: 'Nenhuma peça válida do catálogo foi identificada nas linhas de CORTE deste CSV.',
      });
    }

    // Montagem da rota ordenada por PRC_SEQ ascendente
    const { rotaSugerida, incluirPreFabricado, incluirVulcanizado } = await this.buildRouteSuggestion(
      manager,
      rows,
      options.plantaId,
      pecasPreview,
      usouDublagem,
      options,
      alertas,
    );

    return {
      modelo: {
        codigoProduto,
        referencia,
        nome,
        cor,
        existenteId: modeloExistente?.id ?? null,
      },
      marca: marcaResolvida ? { id: marcaResolvida.id, nome: marcaResolvida.nome } : null,
      pecas: pecasPreview,
      rotaSugerida,
      incluirPreFabricado,
      incluirVulcanizado,
      alertas,
    };
  }

  private async resolveMarca(
    manager: EntityManager,
    nomeProduto: string,
    marcaIdOverride?: string,
  ): Promise<Marca | null> {
    const marcaRepo = manager.getRepository(Marca);
    if (marcaIdOverride) {
      const explicit = await marcaRepo.findOne({ where: { id: marcaIdOverride, ativo: true } });
      if (!explicit) {
        throw new FichaTecnicaImportError(404, 'MARCA_NOT_FOUND', 'Marca informada não encontrada ou inativa.');
      }
      return explicit;
    }

    const marcasAtivas = await marcaRepo.find({ where: { ativo: true } });
    return inferirMarca(nomeProduto, marcasAtivas);
  }

  private async buildRouteSuggestion(
    manager: EntityManager,
    rows: Record<string, string>[],
    plantaId: string,
    pecas: FichaTecnicaPecaPreview[],
    usouDublagem: boolean,
    options: FichaTecnicaPreviewOptions,
    alertas: FichaTecnicaAlerta[],
  ): Promise<{
    rotaSugerida: FichaTecnicaRotaEtapaPreview[];
    incluirPreFabricado: boolean;
    incluirVulcanizado: boolean;
  }> {
    const processMap = new Map<string, ProcessEntry>();
    let detectedPreFabricado = false;
    let detectedVulcanizado = false;

    for (const row of rows) {
      const rawProc = (row.CTO_NOMEPROCESSO || '').trim();
      const procNorm = normalizeProcessName(rawProc);
      const compNorm = normalizeText(row.CTO_NOMECOMPONENTE || '');

      if (
        procNorm === 'PRE-FABRICADO' ||
        procNorm === 'PRE FABRICADO' ||
        compNorm.includes('SOLA') ||
        compNorm.includes('PRE-FABRICADO') ||
        compNorm.includes('PRE FABRICADO')
      ) {
        detectedPreFabricado = true;
      }

      if (
        procNorm === 'VULCANIZADO' ||
        procNorm === 'VULCANIZACAO' ||
        compNorm.includes('VULCANIZAD') ||
        /\bVIRA\b/.test(compNorm)
      ) {
        detectedVulcanizado = true;
      }

      if (!procNorm || procNorm === 'DISTRIBUICAO') {
        continue;
      }

      const seqParsed = Number(String(row.PRC_SEQ ?? '').replace(',', '.').trim());
      const seqNum = Number.isFinite(seqParsed) ? seqParsed : Number.MAX_SAFE_INTEGER;
      const existing = processMap.get(procNorm);
      if (!existing) {
        processMap.set(procNorm, {
          processoOriginal: rawProc,
          processoNormalizado: procNorm,
          seqMin: seqNum,
        });
      } else if (seqNum < existing.seqMin) {
        existing.seqMin = seqNum;
      }
    }

    const incluirPreFabricado = options.incluirPreFabricado ?? detectedPreFabricado;
    const incluirVulcanizado = options.incluirVulcanizado ?? detectedVulcanizado;

    const orderedProcesses = [...processMap.values()].sort((a, b) => a.seqMin - b.seqMin);

    const [setoresPlanta, tiposSetor] = await Promise.all([
      manager.getRepository(Setor).find({
        where: { plantaId, ativo: true },
        order: { ordemFluxo: 'ASC', nome: 'ASC' },
      }),
      manager
        .getRepository(ConfigOpcao)
        .createQueryBuilder('opcao')
        .innerJoin('opcao.categoria', 'categoria')
        .where('categoria.slug = :slug', { slug: 'setor_tipo' })
        .andWhere('opcao.ativo = TRUE')
        .andWhere('categoria.ativo = TRUE')
        .getMany(),
    ]);

    const tipoValorPorId = new Map(tiposSetor.map((t) => [t.id, normalizeText(t.valor)]));
    const setorPorTipo = new Map<string, Setor>();
    const setorPorNome = new Map<string, Setor>();

    for (const setor of setoresPlanta) {
      const tipoValor = tipoValorPorId.get(setor.tipoOpcaoId);
      if (tipoValor && !setorPorTipo.has(tipoValor)) {
        setorPorTipo.set(tipoValor, setor);
      }
      setorPorNome.set(normalizeText(setor.nome), setor);
    }

    const usedCutTypes = [
      ...new Set(
        pecas.map((p) => `CORTE_${normalizeText(p.setorCorteOpcaoValor).replace(/^CORTE_/, '')}`),
      ),
    ];

    const routeDraft: Array<{ setor: Setor; setorTipo: string | null; origemProcesso: string }> = [];
    const addedSetorIds = new Set<string>();

    const pushByTipo = (tipoKey: string, origemProcesso: string, warnIfMissing = true) => {
      const setor = setorPorTipo.get(tipoKey);
      if (!setor) {
        if (warnIfMissing) {
          alertas.push({
            tipo: 'SETOR_PLANTA_NAO_ENCONTRADO',
            mensagem: `Setor "${tipoKey}" não está cadastrado/ativo na planta selecionada.`,
            detalhes: { setorTipo: tipoKey, origemProcesso },
          });
        }
        return;
      }
      if (addedSetorIds.has(setor.id)) return;
      addedSetorIds.add(setor.id);
      routeDraft.push({ setor, setorTipo: tipoValorPorId.get(setor.tipoOpcaoId) ?? tipoKey, origemProcesso });
    };

    for (const proc of orderedProcesses) {
      const p = proc.processoNormalizado;

      if (p === 'CORTE') {
        pushByTipo('ALMOXARIFADO_MODELAGEM', proc.processoOriginal);
        pushByTipo('NAVALHA', proc.processoOriginal);
        if (usouDublagem) {
          pushByTipo('CORTE_DUBLAGEM', proc.processoOriginal);
        }
        for (const cutType of usedCutTypes) {
          pushByTipo(cutType, proc.processoOriginal);
        }
      } else if (p === 'SERIGRAFIA') {
        pushByTipo('TELAS', proc.processoOriginal, false);
        pushByTipo('SERIGRAFIA', proc.processoOriginal);
      } else if (p === 'PREN/FUSE' || p === 'PRENSA' || p === 'FUSE' || p === 'APOIO') {
        pushByTipo('APOIO', proc.processoOriginal);
      } else if (p === 'BORDADO') {
        pushByTipo('BORDADO', proc.processoOriginal);
      } else if (p === 'COSTURA PROGRAMADA') {
        pushByTipo('COSTURA_PROGRAMADA', proc.processoOriginal);
      } else if (p === 'COSTURA') {
        pushByTipo('COSTURA', proc.processoOriginal);
      } else if (p === 'PRE-FABRICADO' || p === 'PRE FABRICADO') {
        if (incluirPreFabricado) {
          pushByTipo('PRE_FABRICADO', proc.processoOriginal);
        }
      } else if (p === 'VULCANIZADO' || p === 'VULCANIZACAO') {
        if (incluirVulcanizado) {
          pushByTipo('VULCANIZADO', proc.processoOriginal);
        }
      } else if (p === 'MONTAGEM') {
        pushByTipo('MONTAGEM', proc.processoOriginal);
      } else {
        const setorFallback = setorPorNome.get(p);
        if (setorFallback && !addedSetorIds.has(setorFallback.id)) {
          addedSetorIds.add(setorFallback.id);
          routeDraft.push({
            setor: setorFallback,
            setorTipo: tipoValorPorId.get(setorFallback.tipoOpcaoId) ?? null,
            origemProcesso: proc.processoOriginal,
          });
        }
      }
    }

    // Garante Pré-Fabricado antes de Montagem quando solicitado/detectado
    if (incluirPreFabricado) {
      const preFabSetor = setorPorTipo.get('PRE_FABRICADO');
      if (preFabSetor && !addedSetorIds.has(preFabSetor.id)) {
        addedSetorIds.add(preFabSetor.id);
        const entry = {
          setor: preFabSetor,
          setorTipo: 'PRE_FABRICADO',
          origemProcesso: 'PRE-FABRICADO (AUTO/FLAG)',
        };
        const montagemIdx = routeDraft.findIndex((item) => item.setorTipo === 'MONTAGEM');
        if (montagemIdx >= 0) {
          routeDraft.splice(montagemIdx, 0, entry);
        } else {
          routeDraft.push(entry);
        }
      }
    }

    // Garante Vulcanizado após Montagem quando solicitado/detectado
    if (incluirVulcanizado) {
      const vulcSetor = setorPorTipo.get('VULCANIZADO');
      if (vulcSetor && !addedSetorIds.has(vulcSetor.id)) {
        addedSetorIds.add(vulcSetor.id);
        const entry = {
          setor: vulcSetor,
          setorTipo: 'VULCANIZADO',
          origemProcesso: 'VULCANIZADO (AUTO/FLAG)',
        };
        const montagemIdx = routeDraft.findIndex((item) => item.setorTipo === 'MONTAGEM');
        if (montagemIdx >= 0) {
          routeDraft.splice(montagemIdx + 1, 0, entry);
        } else {
          routeDraft.push(entry);
        }
      }
    }

    const rotaSugerida: FichaTecnicaRotaEtapaPreview[] = routeDraft.map((item, idx) => ({
      setorId: item.setor.id,
      setorNome: item.setor.nome,
      setorTipo: item.setorTipo,
      ordem: idx + 1,
      slaAlvoMin: options.slasPorSetor?.[item.setor.id] ?? item.setor.slaPadraoMin,
      obrigatorio: !item.setor.isCondicional,
      tipoExecucao: TipoExecucao.SEQUENCIAL,
      bipagemApenasSaida: false,
      origemProcesso: item.origemProcesso,
    }));

    return { rotaSugerida, incluirPreFabricado, incluirVulcanizado };
  }

  private async persistImportTransaction(
    manager: EntityManager,
    input: ImportarFichaTecnicaPreviaInput,
    auditoria: ContextoAuditoria,
    alertasIniciais: FichaTecnicaAlerta[],
  ): Promise<FichaTecnicaImportResult> {
    const alertas = [...alertasIniciais];

    const [planta, marca] = await Promise.all([
      manager.getRepository(Planta).findOne({
        where: { id: input.plantaId, ativo: true },
        select: { id: true, nome: true },
      }),
      manager.getRepository(Marca).findOne({
        where: { id: input.marcaId, ativo: true },
        select: { id: true, nome: true },
      }),
    ]);

    if (!planta) {
      throw new FichaTecnicaImportError(404, 'PLANTA_NOT_FOUND', 'Planta não encontrada ou inativa.');
    }
    if (!marca) {
      throw new FichaTecnicaImportError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
    }

    const codigoProduto = input.modelo.codigoProduto.trim();
    const nomeModelo = input.modelo.nome.trim();
    if (!codigoProduto || !nomeModelo) {
      throw new FichaTecnicaImportError(400, 'MODELO_INVALIDO', 'Código do produto e nome do modelo são obrigatórios.');
    }

    if (input.pecas.length === 0) {
      throw new FichaTecnicaImportError(400, 'PECAS_OBRIGATORIAS', 'Informe ao menos uma peça válida do catálogo.');
    }
    if (input.rota.length === 0) {
      throw new FichaTecnicaImportError(400, 'ROTA_OBRIGATORIA', 'Informe ao menos uma etapa de rota.');
    }

    // Validação em lote de catálogo de peças e sub-setores de corte
    const catalogoIds = [...new Set(input.pecas.map((p) => p.catalogoPecaId))];
    if (catalogoIds.length !== input.pecas.length) {
      throw new FichaTecnicaImportError(400, 'PECAS_DUPLICADAS', 'Não é permitido repetir a mesma peça do catálogo.');
    }

    const opcoesCorteIds = [...new Set(input.pecas.map((p) => p.setorCorteOpcaoId))];
    const setorIds = [...new Set(input.rota.map((r) => r.setorId))];

    const [catalogoPecas, opcoesCorte, setores] = await Promise.all([
      manager.getRepository(CatalogoPeca).find({ where: { id: In(catalogoIds), ativo: true } }),
      manager
        .getRepository(ConfigOpcao)
        .createQueryBuilder('opcao')
        .innerJoin('opcao.categoria', 'categoria')
        .where('opcao.id IN (:...opcoesCorteIds)', { opcoesCorteIds })
        .andWhere('opcao.ativo = TRUE')
        .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
        .andWhere('categoria.ativo = TRUE')
        .getMany(),
      manager.getRepository(Setor).find({ where: { id: In(setorIds), ativo: true } }),
    ]);

    if (catalogoPecas.length !== catalogoIds.length) {
      throw new FichaTecnicaImportError(
        400,
        'CATALOG_PIECES_INVALID',
        'Uma ou mais peças informadas não pertencem ao catálogo oficial ativo.',
      );
    }
    if (opcoesCorte.length !== opcoesCorteIds.length) {
      throw new FichaTecnicaImportError(
        400,
        'CUT_OPTIONS_INVALID',
        'Um ou mais sub-setores de corte informados são inválidos ou inativos.',
      );
    }
    if (setores.length !== setorIds.length) {
      throw new FichaTecnicaImportError(
        400,
        'ROUTE_SECTORS_INVALID',
        'Um ou mais setores da rota não existem ou estão inativos.',
      );
    }

    // Isolamento estrito de planta: todos os setores devem pertencer à planta resolvida
    if (setores.some((s) => s.plantaId !== input.plantaId)) {
      throw new PlantaScopeError('Não é permitido importar rota com setores de outra unidade/planta.');
    }

    const modeloRepo = manager.getRepository(Modelo);
    const existente = await modeloRepo.findOne({ where: { codigoProduto } });
    const operacao: 'CRIADO' | 'ATUALIZADO' = existente ? 'ATUALIZADO' : 'CRIADO';

    if (existente) {
      await lockModelConfiguration(manager, existente.id);
    }

    const pecaRepo = manager.getRepository(Peca);
    const pecasExistentes = existente ? await pecaRepo.find({ where: { modeloId: existente.id } }) : [];
    const snapshotAnterior = existente
      ? {
          modelo: {
            id: existente.id,
            marcaId: existente.marcaId,
            codigoProduto: existente.codigoProduto,
            nome: existente.nome,
            ativo: existente.ativo,
          },
          pecas: snapshotPecasModelo(pecasExistentes),
        }
      : null;

    const modelo = existente
      ? await modeloRepo.save({
          ...existente,
          marcaId: marca.id,
          nome: nomeModelo.slice(0, 150),
          ativo: true,
        })
      : await modeloRepo.save(
          modeloRepo.create({
            marcaId: marca.id,
            codigoProduto: codigoProduto.slice(0, 50),
            nome: nomeModelo.slice(0, 150),
            temporada: null,
            dataCorte: null,
            mfmReferenciaUrl: null,
            fichaTecnicaUrl: null,
            ativo: true,
          }),
        );

    // Verifica rastreamentos históricos em lote antes de remover peças ausentes
    const pecaIdsExistentes = pecasExistentes.map((p) => p.id);
    const rastreamentoPorPeca = new Map<string, number>();
    if (pecaIdsExistentes.length > 0) {
      const counts = await manager
        .getRepository(Rastreamento)
        .createQueryBuilder('r')
        .select('r.pecaId', 'pecaId')
        .addSelect('COUNT(r.id)', 'total')
        .where('r.pecaId IN (:...ids)', { ids: pecaIdsExistentes })
        .groupBy('r.pecaId')
        .getRawMany<{ pecaId: string; total: string }>();

      for (const row of counts) {
        rastreamentoPorPeca.set(row.pecaId, Number(row.total) || 0);
      }
    }

    const catalogoPorId = new Map(catalogoPecas.map((c) => [c.id, c]));
    const pecaExistentePorCatalogo = new Map(
      pecasExistentes
        .filter((p): p is Peca & { catalogoPecaId: string } => Boolean(p.catalogoPecaId))
        .map((p) => [p.catalogoPecaId, p]),
    );
    const incomingCatalogoIds = new Set(input.pecas.map((p) => p.catalogoPecaId));

    const pecasParaSalvar: Peca[] = input.pecas.map((item) => {
      const cat = catalogoPorId.get(item.catalogoPecaId)!;
      const jaExiste = pecaExistentePorCatalogo.get(item.catalogoPecaId);
      const entidade = jaExiste ?? pecaRepo.create({ modeloId: modelo.id });
      entidade.catalogoPecaId = cat.id;
      entidade.nome = cat.nome.slice(0, 150);
      entidade.descricao = item.descricao !== undefined ? item.descricao : cat.descricao;
      entidade.setorCorteOpcaoId = item.setorCorteOpcaoId;
      return entidade;
    });

    const pecasSalvas = await pecaRepo.save(pecasParaSalvar);

    const pecasParaRemover: Peca[] = [];
    let pecasPreservadas = 0;
    for (const oldPeca of pecasExistentes) {
      if (oldPeca.catalogoPecaId && incomingCatalogoIds.has(oldPeca.catalogoPecaId)) {
        continue;
      }
      const totalRast = rastreamentoPorPeca.get(oldPeca.id) ?? 0;
      if (totalRast > 0) {
        pecasPreservadas++;
        alertas.push({
          tipo: 'PECA_PRESERVADA_COM_RASTREAMENTO',
          mensagem: `A peça "${oldPeca.nome}" foi mantida porque possui ${totalRast} rastreamento(s) histórico(s).`,
          detalhes: { pecaId: oldPeca.id, totalRastreamentos: totalRast },
        });
      } else {
        pecasParaRemover.push(oldPeca);
      }
    }

    if (pecasParaRemover.length > 0) {
      await pecaRepo.remove(pecasParaRemover);
    }

    // Persistência da nova versão de RotaModelo na planta do usuário
    const rotaRepo = manager.getRepository(RotaModelo);
    const versaoAnteriorRaw = await rotaRepo
      .createQueryBuilder('rota')
      .select('COALESCE(MAX(rota.versao), 0)', 'versao')
      .where('rota.modeloId = :modeloId AND rota.plantaId = :plantaId', {
        modeloId: modelo.id,
        plantaId: input.plantaId,
      })
      .getRawOne<{ versao: string }>();

    const rotaVersao = Number(versaoAnteriorRaw?.versao || 0) + 1;
    const setorPorId = new Map(setores.map((s) => [s.id, s]));

    const etapasOrdenadas = [...input.rota].sort((a, b) => a.ordem - b.ordem);
    const rotasParaSalvar = etapasOrdenadas.map((etapa, idx) => {
      const setor = setorPorId.get(etapa.setorId)!;
      return rotaRepo.create({
        modeloId: modelo.id,
        plantaId: input.plantaId,
        setorId: setor.id,
        ordem: idx + 1,
        slaAlvoMin: etapa.slaAlvoMin ?? setor.slaPadraoMin,
        obrigatorio: etapa.obrigatorio ?? !setor.isCondicional,
        tipoExecucao: etapa.tipoExecucao ?? TipoExecucao.SEQUENCIAL,
        bipagemApenasSaida: etapa.bipagemApenasSaida ?? false,
        versao: rotaVersao,
      });
    });

    const rotasSalvas = await rotaRepo.save(rotasParaSalvar);

    await registrarAuditoria(manager, {
      usuarioId: auditoria.usuarioId ?? null,
      plantaId: input.plantaId,
      ipAddress: auditoria.ipAddress ?? null,
      acao: 'MODELO_FICHA_TECNICA_IMPORTADA',
      entidadeTipo: 'modelos',
      entidadeId: modelo.id,
      dadosAnteriores: snapshotAnterior,
      dadosNovos: {
        operacao,
        modelo: {
          id: modelo.id,
          marcaId: modelo.marcaId,
          codigoProduto: modelo.codigoProduto,
          nome: modelo.nome,
        },
        pecas: snapshotPecasModelo(pecasSalvas),
        rotaVersao,
        etapas: rotasSalvas.map((r) => ({
          setorId: r.setorId,
          ordem: r.ordem,
          slaAlvoMin: r.slaAlvoMin,
          obrigatorio: r.obrigatorio,
        })),
      },
    });

    return {
      operacao,
      modelo: {
        id: modelo.id,
        codigoProduto: modelo.codigoProduto,
        nome: modelo.nome,
        marcaId: marca.id,
        marcaNome: marca.nome,
      },
      plantaId: input.plantaId,
      totalPecas: pecasSalvas.length + pecasPreservadas,
      totalEtapasRota: rotasSalvas.length,
      rotaVersao,
      alertas,
    };
  }
}

export const fichaTecnicaImportService = new FichaTecnicaImportService();

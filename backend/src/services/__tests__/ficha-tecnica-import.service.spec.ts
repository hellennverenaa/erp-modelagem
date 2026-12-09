import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { AuditLog } from '../../entities/AuditLog';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Marca } from '../../entities/Marca';
import { Modelo } from '../../entities/Modelo';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { Planta } from '../../entities/Planta';
import { Rastreamento } from '../../entities/Rastreamento';
import { RotaModelo } from '../../entities/RotaModelo';
import { Setor } from '../../entities/Setor';
import { PlantaScopeError } from '../../middlewares/planta-scope';
import { cacheService } from '../cache.service';
import {
  CORTE_AUTOMATICO_SLA_KEY,
  decodeCsvBuffer,
  extrairNomeMarcaDoProduto,
  FichaTecnicaImportService,
  parseRawCsvSemicolon,
} from '../ficha-tecnica-import.service';
import * as routeIntegrity from '../route-integrity.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    manager: {},
    transaction: vi.fn(),
  },
}));

vi.mock('../cache.service', () => ({
  cacheService: {
    remember: vi.fn((_k: string, _ttl: number, fn: () => Promise<any>) => fn()),
    del: vi.fn().mockResolvedValue(undefined),
    delByPattern: vi.fn().mockResolvedValue(undefined),
  },
}));

const PLANTA_SEST = '01950f40-0000-7000-8000-000000000001';
const PLANTA_OUTRA = '01950f40-0000-7000-8000-000000000002';

const MARCA_NIKE: Marca = { id: '01950f40-0000-7000-8000-000000000101', nome: 'NIKE', ativo: true } as Marca;
const MARCA_FILA: Marca = { id: '01950f40-0000-7000-8000-000000000102', nome: 'FILA', ativo: true } as Marca;
const MARCA_UMBRO: Marca = { id: '01950f40-0000-7000-8000-000000000103', nome: 'UMBRO', ativo: true } as Marca;

const SUBSETOR_PONTE = {
  id: '01950f40-0000-7000-8000-000000000200',
  valor: 'Ponte',
  label: 'Ponte',
  ordem: 0,
  ativo: true,
} as ConfigOpcao;
const SUBSETOR_LECTRA = {
  id: '01950f40-0000-7000-8000-000000000201',
  valor: 'Lectra',
  label: 'Lectra',
  ordem: 1,
  ativo: true,
} as ConfigOpcao;
const SUBSETOR_COURO = {
  id: '01950f40-0000-7000-8000-000000000202',
  valor: 'Couro',
  label: 'Couro',
  ordem: 2,
  ativo: true,
} as ConfigOpcao;
const SUBSETOR_LASER = {
  id: '01950f40-0000-7000-8000-000000000203',
  valor: 'Laser',
  label: 'Laser',
  ordem: 3,
  ativo: true,
} as ConfigOpcao;
const SUBSETOR_DUBLAGEM = {
  id: '01950f40-0000-7000-8000-000000000204',
  valor: 'Dublagem',
  label: 'Dublagem',
  ordem: 4,
  ativo: true,
} as ConfigOpcao;

const TIPO_SETOR_OPCOES = [
  { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', label: 'Almoxarifado da Modelagem', ativo: true },
  { id: 't-nav', valor: 'NAVALHA', label: 'Navalha', ativo: true },
  { id: 't-telas', valor: 'TELAS', label: 'Telas', ativo: true },
  { id: 't-dub', valor: 'CORTE_DUBLAGEM', label: 'Corte Dublagem', ativo: true },
  { id: 't-ponte', valor: 'CORTE_PONTE', label: 'Corte Ponte', ativo: true },
  { id: 't-lectra', valor: 'CORTE_LECTRA', label: 'Corte Lectra', ativo: true },
  { id: 't-couro', valor: 'CORTE_COURO', label: 'Corte Couro', ativo: true },
  { id: 't-laser', valor: 'CORTE_LASER', label: 'Corte Laser', ativo: true },
  { id: 't-serig', valor: 'SERIGRAFIA', label: 'Serigrafia', ativo: true },
  { id: 't-apoio', valor: 'APOIO', label: 'Apoio', ativo: true },
  { id: 't-bord', valor: 'BORDADO', label: 'Bordado', ativo: true },
  { id: 't-cprog', valor: 'COSTURA_PROGRAMADA', label: 'Costura Programada', ativo: true },
  { id: 't-cost', valor: 'COSTURA', label: 'Costura', ativo: true },
  { id: 't-prefab', valor: 'PRE_FABRICADO', label: 'Pré-Fabricado', ativo: true },
  { id: 't-mont', valor: 'MONTAGEM', label: 'Montagem', ativo: true },
  { id: 't-vulc', valor: 'VULCANIZADO', label: 'Vulcanizado', ativo: true },
  { id: 't-lab', valor: 'LABORATORIO', label: 'Laboratório', ativo: true },
] as ConfigOpcao[];

const SETORES_SEST: Setor[] = [
  { id: 's-almox', plantaId: PLANTA_SEST, nome: 'Almoxarifado da Modelagem', tipoOpcaoId: 't-almox', ordemFluxo: 1, isCondicional: false, slaPadraoMin: 95, ativo: true },
  { id: 's-nav', plantaId: PLANTA_SEST, nome: 'Navalha', tipoOpcaoId: 't-nav', ordemFluxo: 1, isCondicional: false, slaPadraoMin: 210, ativo: true },
  { id: 's-telas', plantaId: PLANTA_SEST, nome: 'Telas', tipoOpcaoId: 't-telas', ordemFluxo: 1, isCondicional: true, slaPadraoMin: 240, ativo: true },
  { id: 's-dub', plantaId: PLANTA_SEST, nome: 'Corte Dublagem', tipoOpcaoId: 't-dub', ordemFluxo: 4, isCondicional: false, slaPadraoMin: 180, ativo: true },
  { id: 's-ponte', plantaId: PLANTA_SEST, nome: 'Corte Ponte', tipoOpcaoId: 't-ponte', ordemFluxo: 5, isCondicional: false, slaPadraoMin: 240, ativo: true },
  { id: 's-lectra', plantaId: PLANTA_SEST, nome: 'Corte Lectra', tipoOpcaoId: 't-lectra', ordemFluxo: 5, isCondicional: false, slaPadraoMin: 240, ativo: true },
  { id: 's-couro', plantaId: PLANTA_SEST, nome: 'Corte Couro', tipoOpcaoId: 't-couro', ordemFluxo: 5, isCondicional: true, slaPadraoMin: 260, ativo: true },
  { id: 's-laser', plantaId: PLANTA_SEST, nome: 'Corte Laser', tipoOpcaoId: 't-laser', ordemFluxo: 5, isCondicional: true, slaPadraoMin: 280, ativo: true },
  { id: 's-serig', plantaId: PLANTA_SEST, nome: 'Serigrafia', tipoOpcaoId: 't-serig', ordemFluxo: 6, isCondicional: true, slaPadraoMin: 480, ativo: true },
  { id: 's-apoio', plantaId: PLANTA_SEST, nome: 'Apoio', tipoOpcaoId: 't-apoio', ordemFluxo: 7, isCondicional: false, slaPadraoMin: 250, ativo: true },
  { id: 's-bord', plantaId: PLANTA_SEST, nome: 'Bordado', tipoOpcaoId: 't-bord', ordemFluxo: 8, isCondicional: true, slaPadraoMin: 480, ativo: true },
  { id: 's-cprog', plantaId: PLANTA_SEST, nome: 'Costura Programada', tipoOpcaoId: 't-cprog', ordemFluxo: 8, isCondicional: true, slaPadraoMin: 420, ativo: true },
  { id: 's-cost', plantaId: PLANTA_SEST, nome: 'Costura', tipoOpcaoId: 't-cost', ordemFluxo: 9, isCondicional: false, slaPadraoMin: 510, ativo: true },
  { id: 's-prefab', plantaId: PLANTA_SEST, nome: 'Pré-Fabricado', tipoOpcaoId: 't-prefab', ordemFluxo: 10, isCondicional: true, slaPadraoMin: 490, ativo: true },
  { id: 's-mont', plantaId: PLANTA_SEST, nome: 'Montagem', tipoOpcaoId: 't-mont', ordemFluxo: 11, isCondicional: false, slaPadraoMin: 530, ativo: true },
  { id: 's-vulc', plantaId: PLANTA_SEST, nome: 'Vulcanizado', tipoOpcaoId: 't-vulc', ordemFluxo: 11, isCondicional: true, slaPadraoMin: 460, ativo: true },
  { id: 's-lab', plantaId: PLANTA_SEST, nome: 'Laboratório', tipoOpcaoId: 't-lab', ordemFluxo: 12, isCondicional: false, slaPadraoMin: 360, ativo: true },
] as Setor[];

const CATALOGO_PECAS: CatalogoPeca[] = [
  { id: 'cat-026', numero: '026', nome: 'GASPEA-1', codigoOriginal: '026_GAS-1', descricao: 'Peça Técnica 026 - GASPEA-1', ativo: true },
  { id: 'cat-027', numero: '027', nome: 'GASPEA-2', codigoOriginal: '027_GAS-2', descricao: 'Peça Técnica 027 - GASPEA-2', ativo: true },
  { id: 'cat-050', numero: '050', nome: 'LINGUETA-1', codigoOriginal: '050_LIN-1', descricao: 'Peça Técnica 050 - LINGUETA-1', ativo: true },
  { id: 'cat-080', numero: '080', nome: 'TRASEIRO-1', codigoOriginal: '080_TRA-1', descricao: 'Peça Técnica 080 - TRASEIRO-1', ativo: true },
  { id: 'cat-110', numero: '110', nome: 'FORRO-1', codigoOriginal: '110_FOR-1', descricao: 'Peça Técnica 110 - FORRO-1', ativo: true },
  { id: 'cat-999', numero: '999', nome: 'FITA-REFORCO', codigoOriginal: '999_FIT-1', descricao: 'Fita de Costura', ativo: true },
] as CatalogoPeca[];

function createMockManager(overrides?: {
  existingModelo?: Modelo | null;
  existingOrdem?: OrdemTeste | null;
  existingPecas?: Peca[];
  existingRotas?: RotaModelo[];
  rastreamentoCounts?: Array<{ pecaId: string; total: string }>;
  setores?: Setor[];
  auditLogs?: any[];
}) {
  const savedAuditLogs = overrides?.auditLogs ?? [];
  const allSetores = overrides?.setores ?? SETORES_SEST;
  const marcasStore: Marca[] = [MARCA_NIKE, MARCA_FILA, MARCA_UMBRO].map((m) => ({ ...m }));
  let removedPecas: Peca[] = [];
  let savedModelo: any = null;
  let savedPecas: any[] = [];
  let savedRotas: any[] = [];
  const savedOrdens: any[] = [];

  const manager: any = {
    __getResult: () => ({ savedModelo, savedPecas, removedPecas, savedRotas, savedAuditLogs, savedOrdens }),
    getRepository: vi.fn((entity: any) => {
      if (entity === Planta) {
        return {
          findOne: vi.fn().mockImplementation(async ({ where }: any) => {
            if (where?.id === PLANTA_SEST) return { id: PLANTA_SEST, nome: 'Santo Estêvão', ativo: true };
            if (where?.id === PLANTA_OUTRA) return { id: PLANTA_OUTRA, nome: 'Itaberaba', ativo: true };
            return null;
          }),
        };
      }
      if (entity === Marca) {
        return {
          find: vi.fn().mockImplementation(async () => marcasStore),
          findOne: vi.fn().mockImplementation(async ({ where }: any) => {
            return marcasStore.find((m) => m.id === where?.id && (where?.ativo === undefined || m.ativo === where.ativo)) ?? null;
          }),
          create: vi.fn((data: any) => ({ id: `marca-auto-${marcasStore.length + 1}`, ...data })),
          save: vi.fn(async (data: any) => {
            const idx = marcasStore.findIndex((m) => m.id === data.id);
            if (idx >= 0) {
              marcasStore[idx] = data;
              return data;
            }
            const created = { id: data.id || `marca-auto-${marcasStore.length + 1}`, ...data };
            marcasStore.push(created);
            return created;
          }),
        };
      }
      if (entity === Modelo) {
        return {
          findOne: vi.fn().mockResolvedValue(overrides?.existingModelo ?? null),
          create: vi.fn((data: any) => ({ id: 'mod-new-1', ...data })),
          save: vi.fn(async (data: any) => {
            savedModelo = data.id ? data : { id: 'mod-new-1', ...data };
            return savedModelo;
          }),
        };
      }
      if (entity === CatalogoPeca) {
        return {
          find: vi.fn().mockImplementation(async ({ where }: any) => {
            const vals: string[] | undefined = where?.numero?._value ?? where?.id?._value;
            if (!vals) return CATALOGO_PECAS;
            return CATALOGO_PECAS.filter((c) => vals.includes(c.numero) || vals.includes(c.id));
          }),
        };
      }
      if (entity === ConfigOpcao) {
        const subsetores = [
          SUBSETOR_PONTE,
          SUBSETOR_LECTRA,
          SUBSETOR_COURO,
          SUBSETOR_LASER,
          SUBSETOR_DUBLAGEM,
        ].map((s) => ({ ...s, categoria: { slug: 'subsetor_corte', ativo: true } }));
        return {
          find: vi.fn().mockImplementation(async ({ where }: any) => {
            const ids: string[] | undefined = where?.id?._value;
            const all = [...subsetores, ...TIPO_SETOR_OPCOES];
            return ids ? all.filter((o) => ids.includes(o.id)) : all;
          }),
          createQueryBuilder: vi.fn(() => {
            let slugFilter: string | null = null;
            let idsFilter: string[] | null = null;
            const qb: any = {
              innerJoin: vi.fn().mockReturnThis(),
              where: vi.fn((_sql: string, params: any) => {
                if (params?.opcoesCorteIds) idsFilter = params.opcoesCorteIds;
                if (params?.slug) slugFilter = params.slug;
                return qb;
              }),
              andWhere: vi.fn((_sql: string, params: any) => {
                if (params?.opcoesCorteIds) idsFilter = params.opcoesCorteIds;
                if (params?.slug) slugFilter = params.slug;
                return qb;
              }),
              orderBy: vi.fn().mockReturnThis(),
              getMany: vi.fn(async () => {
                if (slugFilter === 'setor_tipo') return TIPO_SETOR_OPCOES;
                return idsFilter ? subsetores.filter((s) => idsFilter!.includes(s.id)) : subsetores;
              }),
            };
            return qb;
          }),
        };
      }
      if (entity === Setor) {
        return {
          findOne: vi.fn().mockImplementation(async ({ where }: any) => {
            return (
              allSetores.find(
                (s) =>
                  (!where?.plantaId || s.plantaId === where.plantaId) &&
                  (!where?.tipoOpcaoId || s.tipoOpcaoId === where.tipoOpcaoId) &&
                  (where?.ativo === undefined || s.ativo === where.ativo),
              ) ?? null
            );
          }),
          find: vi.fn().mockImplementation(async ({ where }: any) => {
            if (where?.plantaId) {
              return allSetores.filter((s) => s.plantaId === where.plantaId && s.ativo);
            }
            const ids: string[] | undefined = where?.id?._value;
            if (ids) {
              return allSetores.filter((s) => ids.includes(s.id) && s.ativo);
            }
            return allSetores;
          }),
        };
      }
      if (entity === Peca) {
        return {
          find: vi.fn().mockResolvedValue(overrides?.existingPecas ?? []),
          create: vi.fn((data: any) => ({ ...data })),
          save: vi.fn(async (items: any[]) => {
            savedPecas = items.map((item, idx) => ({ id: item.id || `peca-${idx + 1}`, ...item }));
            return savedPecas;
          }),
          remove: vi.fn(async (items: any[]) => {
            removedPecas = items;
            return items;
          }),
        };
      }
      if (entity === Rastreamento) {
        return {
          createQueryBuilder: vi.fn(() => {
            const qb: any = {
              select: vi.fn().mockReturnThis(),
              addSelect: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              groupBy: vi.fn().mockReturnThis(),
              getRawMany: vi.fn().mockResolvedValue(overrides?.rastreamentoCounts ?? []),
            };
            return qb;
          }),
        };
      }
      if (entity === RotaModelo) {
        return {
          find: vi.fn().mockResolvedValue(overrides?.existingRotas ?? []),
          createQueryBuilder: vi.fn(() => {
            const qb: any = {
              select: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              getRawOne: vi.fn().mockResolvedValue({ versao: '1' }),
            };
            return qb;
          }),
          create: vi.fn((data: any) => ({ ...data })),
          save: vi.fn(async (items: any[]) => {
            savedRotas = items;
            return items;
          }),
        };
      }
      if (entity === AuditLog) {
        return {
          create: vi.fn((d: any) => d),
          save: vi.fn(async (d: any) => {
            savedAuditLogs.push(d);
            return d;
          }),
        };
      }
      if (entity === OrdemTeste) {
        return {
          findOne: vi.fn().mockResolvedValue(overrides?.existingOrdem ?? null),
          save: vi.fn(async (o: any) => {
            savedOrdens.push(o);
            return o;
          }),
        };
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    }),
  };

  return manager;
}

describe('FichaTecnicaImportService (CTORE002)', () => {
  let service: FichaTecnicaImportService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new FichaTecnicaImportService();
    vi.spyOn(routeIntegrity, 'lockModelConfiguration').mockResolvedValue(undefined);
  });

  it('decodifica buffer Windows-1252/Latin-1 e faz parsing de campos multiline entre aspas', () => {
    const latin1Text =
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS\r\n' +
      '1176158;1176158;TENIS NIKE REVOLUTION;PRETO;10;CORTE;GÁSPEA EM COURO;"PÇ 2026 026_GASPEA-1\nPÇ 2027 027_GASPEA-2";"INFORMAÇÕES CORTE (CAMADAS)\n2026 - 2 CAMADAS"\r\n';
    const latin1Buf = Buffer.from(latin1Text, 'latin1');

    const decoded = decodeCsvBuffer(latin1Buf);
    const rows = parseRawCsvSemicolon(decoded);

    expect(rows).toHaveLength(1);
    expect(rows[0].CTO_NOMECOMPONENTE).toBe('GÁSPEA EM COURO');
    expect(rows[0].CMP_OBS).toContain('PÇ 2026 026_GASPEA-1');
    expect(rows[0].CMP_OBS).toContain('PÇ 2027 027_GASPEA-2');
    expect(rows[0].FIC_OBS).toContain('INFORMAÇÕES CORTE (CAMADAS)');
  });

  it('processa CSV estilo Nike (múltiplas peças com sub-setor padrão desacoplado, bloco CAMADAS, PREN/FUSE -> Apoio, Corte Automático padrão e sem DISTRIBUICAO)', async () => {
    const csvNike = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;40;MONTAGEM;CABEDAL MONTAGEM;;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;10;DISTRIBUICAO;DISTRIBUICAO INICIAL;;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;20;CORTE;GASPEA COURO SINTETICO;"PÇ 2026 026_GASPEA-1\nPÇ 2027 027_GASPEA-2";"INFORMAÇÕES CORTE (CAMADAS)\n2026 - 4 CAMADAS\n2027 - 2 CAMADAS"',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;20;CORTE;FORRO C/ESP DUBAHIA;PÇ 2110 110_FORRO-1;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;20;CORTE;TRASEIRO LASER;PÇ 2080 080_TRASEIRO-1;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;25;PREN/FUSE;APLICACAO FUSE;;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM;AZUL/BRANCO;30;COSTURA;COSTURA CABEDAL;PÇ 2999 IGNORAR;',
    ].join('\n');

    const manager = createMockManager();
    (AppDataSource as any).manager = manager;

    const preview = await service.gerarPrevia(Buffer.from(csvNike, 'utf8'), {
      plantaId: PLANTA_SEST,
    });

    expect(preview.modeloJaExiste).toBe(false);
    expect(preview.modeloExistente).toBeNull();
    expect(preview.marca).toEqual({ id: MARCA_NIKE.id, nome: 'NIKE' });
    expect(preview.modelo).toEqual({
      codigoProduto: 'NK-9001',
      referencia: 'REF-9001',
      nome: 'TENIS NIKE AIR ZOOM',
      cor: 'AZUL/BRANCO',
      existenteId: null,
    });

    // PÇ 2999 da Costura NÃO pode aparecer
    expect(preview.pecas.map((p) => p.numero)).toEqual(['026', '027', '110', '080']);

    const p026 = preview.pecas.find((p) => p.numero === '026')!;
    expect(p026.nome).toBe('GASPEA-1');
    expect(p026.camadas).toBe('4 CAMADAS');
    expect(p026.descricao).toContain('Camadas: 4 CAMADAS');
    // Peças importadas do CTORE002 devem nascer com setorCorteOpcaoId = null (sem chute para Lectra)
    expect(
      preview.pecas.every(
        (p) => p.setorCorteOpcaoId === null && p.setorCorteOpcaoValor === null && p.setorCorteOpcaoLabel === null,
      ),
    ).toBe(true);

    // Rota ordenada por PRC_SEQ (20 -> 25 -> 30 -> 40), sem DISTRIBUICAO e sem Corte Lectra inventado;
    // inclui CORTE_DUBLAGEM (por FORRO C/ESP DUBAHIA) e APOIO (por PREN/FUSE) + LABORATORIO obrigatório
    const tiposRota = preview.rotaSugerida.map((r) => r.setorTipo);
    expect(tiposRota).not.toContain('DISTRIBUICAO');
    expect(tiposRota).not.toContain('CORTE_LECTRA');
    expect(tiposRota).toEqual([
      'ALMOXARIFADO_MODELAGEM',
      'NAVALHA',
      'CORTE_DUBLAGEM',
      'CORTE_AUTOMATICO_PENDENTE',
      'APOIO',
      'COSTURA',
      'MONTAGEM',
      'LABORATORIO',
    ]);
    const etapaCortePendente = preview.rotaSugerida.find((r) => r.setorTipo === 'CORTE_AUTOMATICO_PENDENTE')!;
    expect(etapaCortePendente.setorId).toBeNull();
    expect(etapaCortePendente.setorNome).toBe('Corte Automático — a definir na Modelagem');
    expect(etapaCortePendente.pendenteModelagem).toBe(true);
    expect(etapaCortePendente.slaPadraoMin).toBe(240);
    expect(etapaCortePendente.slaAlvoMin).toBe(240);

    // Setores em paralelo (mesma ordem) preservam o slaPadraoMin real de cada setor sem médias
    const etapaAlmox = preview.rotaSugerida.find((r) => r.setorTipo === 'ALMOXARIFADO_MODELAGEM')!;
    const etapaNavalha = preview.rotaSugerida.find((r) => r.setorTipo === 'NAVALHA')!;
    expect(etapaAlmox.ordem).toBe(etapaNavalha.ordem);
    expect(etapaAlmox.slaPadraoMin).toBe(95);
    expect(etapaNavalha.slaPadraoMin).toBe(210);

    const etapaApoio = preview.rotaSugerida.find((r) => r.setorTipo === 'APOIO')!;
    expect(etapaApoio.bipagemApenasSaida).toBe(true);
    expect(etapaApoio.origemProcesso).toBe('PREN/FUSE');

    const etapaCostura = preview.rotaSugerida.find((r) => r.setorTipo === 'COSTURA')!;
    expect(etapaCostura.slaPadraoMin).toBe(510);
    expect(etapaCostura.slaAlvoMin).toBe(510); // SLA do banco
    const etapaMontagem = preview.rotaSugerida.find((r) => r.setorTipo === 'MONTAGEM')!;
    expect(etapaMontagem.slaPadraoMin).toBe(530);
    expect(etapaMontagem.slaAlvoMin).toBe(530);
    expect(preview.subsetoresCorte).toEqual([
      { id: SUBSETOR_PONTE.id, valor: SUBSETOR_PONTE.valor, label: SUBSETOR_PONTE.label, ordem: SUBSETOR_PONTE.ordem },
      { id: SUBSETOR_LECTRA.id, valor: SUBSETOR_LECTRA.valor, label: SUBSETOR_LECTRA.label, ordem: SUBSETOR_LECTRA.ordem },
      { id: SUBSETOR_COURO.id, valor: SUBSETOR_COURO.valor, label: SUBSETOR_COURO.label, ordem: SUBSETOR_COURO.ordem },
      { id: SUBSETOR_LASER.id, valor: SUBSETOR_LASER.valor, label: SUBSETOR_LASER.label, ordem: SUBSETOR_LASER.ordem },
      { id: SUBSETOR_DUBLAGEM.id, valor: SUBSETOR_DUBLAGEM.valor, label: SUBSETOR_DUBLAGEM.label, ordem: SUBSETOR_DUBLAGEM.ordem },
    ]);
  });

  it('processa CSV estilo Fila (apenas PÇ 2XXX sem camadas, ignora fitas na COSTURA e inclui Telas com Serigrafia)', async () => {
    const csvFila = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'FL-2025;F01;TENIS FILA KR6;LARANJA;1;CORTE;GASPEA MESH;PÇ 2026;',
      'FL-2025;F01;TENIS FILA KR6;LARANJA;1;CORTE;LINGUETA TECIDO;PC 2050;',
      'FL-2025;F01;TENIS FILA KR6;LARANJA;2;SERIGRAFIA;SILK LATERAL;;',
      'FL-2025;F01;TENIS FILA KR6;LARANJA;3;COSTURA PROGRAMADA;FITA REFORCO;PÇ 2999;',
      'FL-2025;F01;TENIS FILA KR6;LARANJA;4;COSTURA;FITA CALCANHAR;PÇ 2999;',
      'FL-2025;F01;TENIS FILA KR6;LARANJA;5;MONTAGEM;MONTAGEM FINAL;;',
    ].join('\n');

    const manager = createMockManager();
    (AppDataSource as any).manager = manager;

    const preview = await service.gerarPrevia(csvFila, { plantaId: PLANTA_SEST });

    expect(preview.marca).toEqual({ id: MARCA_FILA.id, nome: 'FILA' });
    expect(preview.pecas.map((p) => p.numero)).toEqual(['026', '050']);
    expect(preview.pecas.every((p) => p.camadas === null)).toBe(true);
    expect(preview.pecas.every((p) => p.setorCorteOpcaoId === null)).toBe(true);

    const tiposRota = preview.rotaSugerida.map((r) => r.setorTipo);
    expect(tiposRota).toEqual([
      'ALMOXARIFADO_MODELAGEM',
      'NAVALHA',
      'TELAS',
      'CORTE_AUTOMATICO_PENDENTE',
      'SERIGRAFIA',
      'COSTURA_PROGRAMADA',
      'COSTURA',
      'MONTAGEM',
      'LABORATORIO',
    ]);
  });

  it('inclui Pré-Fabricado e Vulcanizado via flags explícitas, suporta SLA em minutos (ex: 5 min) e não cria vínculos falsos de corte na importação', async () => {
    const csvBase = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'UMB-10;U10;CHUTEIRA UMBRO PRO;PRETO;1;CORTE;CABEDAL;PÇ 2026;',
      'UMB-10;U10;CHUTEIRA UMBRO PRO;PRETO;1;CORTE;SOLADO;PÇ 2050;',
      'UMB-10;U10;CHUTEIRA UMBRO PRO;PRETO;2;COSTURA;COSTURA;PÇ 2999;',
      'UMB-10;U10;CHUTEIRA UMBRO PRO;PRETO;3;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const manager = createMockManager();
    (AppDataSource as any).manager = manager;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));

    const preview = await service.gerarPrevia(csvBase, {
      plantaId: PLANTA_SEST,
      incluirPreFabricado: true,
      incluirVulcanizado: true,
      slasPorSetor: { 's-mont': 720, 's-cost': 5 },
    });

    expect(preview.incluirPreFabricado).toBe(true);
    expect(preview.incluirVulcanizado).toBe(true);
    expect(preview.pecas.every((p) => p.setorCorteOpcaoId === null)).toBe(true);

    const tiposRota = preview.rotaSugerida.map((r) => r.setorTipo);
    expect(tiposRota).toEqual([
      'ALMOXARIFADO_MODELAGEM',
      'NAVALHA',
      'CORTE_AUTOMATICO_PENDENTE',
      'COSTURA',
      'PRE_FABRICADO',
      'MONTAGEM',
      'VULCANIZADO',
      'LABORATORIO',
    ]);
    expect(preview.rotaSugerida.find((r) => r.setorId === 's-mont')?.slaAlvoMin).toBe(720);
    expect(preview.rotaSugerida.find((r) => r.setorId === 's-cost')?.slaAlvoMin).toBe(5);
    expect(preview.rotaSugerida.find((r) => r.setorId === 's-mont')?.slaPadraoMin).toBe(530);

    await service.importarDeCsv(
      {
        csvBuffer: csvBase,
        plantaId: PLANTA_SEST,
        incluirPreFabricado: true,
        incluirVulcanizado: true,
        slasPorSetor: { 's-cost': 5, 's-mont': 15 },
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    const txState = manager.__getResult();
    expect(txState.savedPecas.every((p: Peca) => p.setorCorteOpcaoId === null)).toBe(true);
    expect(txState.savedRotas.some((r: RotaModelo) => r.setorId === 's-lect' || r.setorId === 's-dub')).toBe(false);
    expect(txState.savedRotas.find((r: RotaModelo) => r.setorId === 's-cost')?.slaAlvoMin).toBe(5);
    expect(txState.savedRotas.find((r: RotaModelo) => r.setorId === 's-mont')?.slaAlvoMin).toBe(15);
  });

  it('mapeia variações de PREN/FUSE (PREN, FUSE, PRENSA, PREN / FUSE, APOIO) para Apoio sem capturar Pré-Fabricado', async () => {
    for (const proc of ['PREN/FUSE', 'PREN / FUSE', 'PREN', 'FUSE', 'PRENSA', 'APOIO']) {
      const csv = [
        'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
        `NK-PREN;REF-P;TENIS NIKE TESTE;PRETO;10;CORTE;CABEDAL;PÇ 2026;`,
        `NK-PREN;REF-P;TENIS NIKE TESTE;PRETO;20;${proc};PROCESSO APOIO;;`,
        `NK-PREN;REF-P;TENIS NIKE TESTE;PRETO;30;COSTURA;COSTURA;;`,
        `NK-PREN;REF-P;TENIS NIKE TESTE;PRETO;40;MONTAGEM;MONTAGEM;;`,
      ].join('\n');

      const manager = createMockManager();
      (AppDataSource as any).manager = manager;

      const preview = await service.gerarPrevia(csv, { plantaId: PLANTA_SEST });
      const apoioEtapas = preview.rotaSugerida.filter((r) => r.setorTipo === 'APOIO');
      expect(apoioEtapas).toHaveLength(1);
      expect(apoioEtapas[0].bipagemApenasSaida).toBe(true);
      expect(apoioEtapas[0].origemProcesso).toBe(proc);
    }
  });

  it('usa SLA padrão de 24h (1440 min) como fallback e aceita peças sem setorCorteOpcaoId na importação', async () => {
    const setoresSemSla = SETORES_SEST.map((s) =>
      s.id === 's-cost' || s.id === 's-mont' ? { ...s, slaPadraoMin: 0 } : s,
    );
    const manager = createMockManager({ setores: setoresSemSla });
    (AppDataSource as any).manager = manager;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));

    const csvBase = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'NK-SLA;REF-SLA;TENIS NIKE SLA;PRETO;10;CORTE;CABEDAL;PÇ 2026;',
      'NK-SLA;REF-SLA;TENIS NIKE SLA;PRETO;20;COSTURA;COSTURA;;',
      'NK-SLA;REF-SLA;TENIS NIKE SLA;PRETO;30;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const preview = await service.gerarPrevia(csvBase, { plantaId: PLANTA_SEST });
    expect(preview.rotaSugerida.find((r) => r.setorTipo === 'COSTURA')?.slaAlvoMin).toBe(1440);
    expect(preview.rotaSugerida.find((r) => r.setorTipo === 'MONTAGEM')?.slaAlvoMin).toBe(1440);

    await service.importarDePrevia(
      {
        plantaId: PLANTA_SEST,
        marcaId: MARCA_NIKE.id,
        modelo: { codigoProduto: 'NK-SLA', nome: 'TENIS NIKE SLA' },
        pecas: [{ catalogoPecaId: 'cat-026' }],
        rota: [
          { setorId: 's-almox', ordem: 1, tipoExecucao: 'PARALELO' as any },
          { setorId: 's-nav', ordem: 1, tipoExecucao: 'PARALELO' as any },
          { setorId: 's-cost', ordem: 2 },
        ],
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    const txState = manager.__getResult();
    expect(txState.savedPecas[0].setorCorteOpcaoId).toBeNull();
    expect(txState.savedRotas[0].ordem).toBe(1);
    expect(txState.savedRotas[1].ordem).toBe(1);
    expect(txState.savedRotas[2].ordem).toBe(2);
    expect(txState.savedRotas[2].slaAlvoMin).toBe(1440);
  });

  it('rejeita importação de prévia quando a rota contém setor de outra planta (isolamento de planta)', async () => {
    const setorOutraPlanta = {
      id: 's-outra-planta',
      plantaId: PLANTA_OUTRA,
      nome: 'Costura Outra Planta',
      tipoOpcaoId: 't-cost',
      ordemFluxo: 9,
      isCondicional: false,
      slaPadraoMin: 480,
      ativo: true,
    } as Setor;

    const manager = createMockManager({
      setores: [...SETORES_SEST, setorOutraPlanta],
    });
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));

    await expect(
      service.importarDePrevia(
        {
          plantaId: PLANTA_SEST,
          marcaId: MARCA_NIKE.id,
          modelo: { codigoProduto: 'NK-CROSS', nome: 'NIKE CROSS PLANT' },
          pecas: [{ catalogoPecaId: 'cat-026', setorCorteOpcaoId: SUBSETOR_LECTRA.id }],
          rota: [{ setorId: 's-outra-planta', ordem: 1 }],
        },
        { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
      ),
    ).rejects.toThrow(PlantaScopeError);
  });

  it('bloqueia reimportação de ficha já cadastrada com 409 MODELO_JA_CADASTRADO e permite atualização restrita com ATUALIZAR_PERMITIDOS preservando corte da Modelagem', async () => {
    const existingModelo = {
      id: 'mod-exist-1',
      marcaId: MARCA_NIKE.id,
      marca: MARCA_NIKE,
      codigoProduto: 'NK-9001',
      nome: 'NIKE OLD',
      status: 'EM_TESTE',
      ativo: true,
    } as Modelo;

    const existingPeca = {
      id: 'peca-old-050',
      modeloId: 'mod-exist-1',
      catalogoPecaId: 'cat-050',
      nome: 'LINGUETA-1',
      descricao: null,
      setorCorteOpcaoId: SUBSETOR_COURO.id,
    } as Peca;

    const setorDub = SETORES_SEST.find((s) => s.id === 's-dub')!;
    const setorCouro = SETORES_SEST.find((s) => s.id === 's-couro')!;
    const setorCost = SETORES_SEST.find((s) => s.id === 's-cost')!;
    const setorMont = SETORES_SEST.find((s) => s.id === 's-mont')!;

    const existingRotas = [
      { id: 'r-1', modeloId: 'mod-exist-1', plantaId: PLANTA_SEST, setorId: setorDub.id, setor: setorDub, ordem: 1, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false, versao: 1 },
      { id: 'r-2', modeloId: 'mod-exist-1', plantaId: PLANTA_SEST, setorId: setorCouro.id, setor: setorCouro, ordem: 2, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false, versao: 1 },
      { id: 'r-3', modeloId: 'mod-exist-1', plantaId: PLANTA_SEST, setorId: setorCost.id, setor: setorCost, ordem: 3, slaAlvoMin: 510, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false, versao: 1 },
      { id: 'r-4', modeloId: 'mod-exist-1', plantaId: PLANTA_SEST, setorId: setorMont.id, setor: setorMont, ordem: 4, slaAlvoMin: 530, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false, versao: 1 },
    ] as unknown as RotaModelo[];

    const csvExistente = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM V2;VERMELHO;10;CORTE;CABEDAL;PÇ 2026;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM V2;VERMELHO;20;COSTURA;COSTURA;;',
      'NK-9001;REF-9001;TENIS NIKE AIR ZOOM V2;VERMELHO;30;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const manager = createMockManager({
      existingModelo,
      existingPecas: [existingPeca],
      existingRotas,
    });
    (AppDataSource as any).manager = manager;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));

    // 1. Prévia avisa que o modelo já existe
    const preview = await service.gerarPrevia(csvExistente, { plantaId: PLANTA_SEST });
    expect(preview.modeloJaExiste).toBe(true);
    expect(preview.modeloExistente).toEqual({
      id: 'mod-exist-1',
      codigoProduto: 'NK-9001',
      nome: 'NIKE OLD',
      marcaId: MARCA_NIKE.id,
      marcaNome: 'NIKE',
      status: 'EM_TESTE',
      ativo: true,
    });
    expect(preview.alertas.some((a) => a.tipo === 'MODELO_JA_CADASTRADO')).toBe(true);

    // 2. Confirmação padrão (sem modoAtualizacao) bloqueia com 409 MODELO_JA_CADASTRADO
    await expect(
      service.importarDePrevia(
        {
          plantaId: PLANTA_SEST,
          marcaId: MARCA_NIKE.id,
          modelo: { codigoProduto: 'NK-9001', nome: 'TENIS NIKE AIR ZOOM V2' },
          pecas: [{ catalogoPecaId: 'cat-026' }],
          rota: [{ setorId: 's-cost', ordem: 1 }],
        },
        { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '10.0.0.1' },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'MODELO_JA_CADASTRADO',
    });

    await expect(
      service.importarDeCsv(
        { csvBuffer: csvExistente, plantaId: PLANTA_SEST },
        { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '10.0.0.1' },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'MODELO_JA_CADASTRADO',
    });

    // 3. Com modoAtualizacao: 'ATUALIZAR_PERMITIDOS', atualiza apenas campos seguros sem recriar modelo/peças
    const result = await service.importarDePrevia(
      {
        plantaId: PLANTA_SEST,
        marcaId: MARCA_NIKE.id,
        modoAtualizacao: 'ATUALIZAR_PERMITIDOS',
        incluirPreFabricado: true,
        incluirVulcanizado: true,
        slasPorSetor: { [setorCost.id]: 5 },
        modelo: { codigoProduto: 'NK-9001', nome: 'TENIS NIKE AIR ZOOM V2', cor: 'VERMELHO' },
        pecas: [{ catalogoPecaId: 'cat-026', setorCorteOpcaoId: null }],
        rota: [
          { setorId: setorCost.id, ordem: 1, slaAlvoMin: 5 },
          { setorId: setorMont.id, ordem: 2 },
        ],
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '10.0.0.1' },
    );

    expect(result.operacao).toBe('ATUALIZADO');
    expect(result.rotaVersao).toBe(2);
    expect(result.totalPecas).toBe(1);
    expect(existingPeca.setorCorteOpcaoId).toBe(SUBSETOR_COURO.id);

    const txState = manager.__getResult();
    expect(txState.savedPecas).toHaveLength(0);
    expect(txState.removedPecas).toHaveLength(0);
    // Preserva CORTE_DUBLAGEM e CORTE_COURO configurados pela Modelagem, inclui PRE_FABRICADO e VULCANIZADO, e salva SLA de 5 min
    const savedSetorIds = txState.savedRotas.map((r: RotaModelo) => r.setorId);
    expect(savedSetorIds).toEqual(['s-dub', 's-couro', 's-cost', 's-prefab', 's-mont', 's-vulc']);
    expect(txState.savedRotas.find((r: RotaModelo) => r.setorId === 's-cost')?.slaAlvoMin).toBe(5);
    expect(txState.savedAuditLogs).toHaveLength(1);
    expect(txState.savedAuditLogs[0].acao).toBe('MODELO_FICHA_TECNICA_IMPORTADA');
    expect(cacheService.del).toHaveBeenCalledWith(`pecas:modelo:${PLANTA_SEST}:mod-exist-1`);
    expect(cacheService.del).toHaveBeenCalledWith(`modelos:ativos:${PLANTA_SEST}`);
    expect(cacheService.delByPattern).toHaveBeenCalledWith(`rota:mod-exist-1:${PLANTA_SEST}*`);
  });

  it('infere marca não cadastrada em CTO_NOMEPRODUTO e cria automaticamente na confirmação com AuditLog', async () => {
    expect(extrairNomeMarcaDoProduto('TENIS ASICS GEL-KAYANO 30')).toBe('ASICS');
    expect(extrairNomeMarcaDoProduto('CHUTEIRA SOCIETY PENALTY MAX')).toBe('PENALTY');
    expect(extrairNomeMarcaDoProduto('TENIS NEW BALANCE 574')).toBe('NEW BALANCE');

    const csvAsics = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'AS-100;REF-AS;TENIS ASICS GEL-KAYANO 30;AZUL;10;CORTE;CABEDAL;PÇ 2026;',
      'AS-100;REF-AS;TENIS ASICS GEL-KAYANO 30;AZUL;20;COSTURA;COSTURA;;',
      'AS-100;REF-AS;TENIS ASICS GEL-KAYANO 30;AZUL;30;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const manager = createMockManager();
    (AppDataSource as any).manager = manager;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));

    const preview = await service.gerarPrevia(csvAsics, { plantaId: PLANTA_SEST });
    expect(preview.marca).toBeNull();
    expect(preview.marcaInferidaNome).toBe('ASICS');
    expect(preview.marcaSeraCriadaAutomaticamente).toBe(true);
    expect(preview.alertas.some((a) => a.tipo === 'MARCA_SERA_CRIADA_AUTOMATICAMENTE')).toBe(true);

    const importado = await service.importarDeCsv(
      { csvBuffer: csvAsics, plantaId: PLANTA_SEST },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    expect(importado.marcaCriadaAutomaticamente).toBe(true);
    expect(importado.slasConfiguradosNaImportacao).toBe(true);
    expect(importado.modelo.marcaNome).toBe('ASICS');

    const txState = manager.__getResult();
    expect(txState.savedAuditLogs.some((log: any) => log.acao === 'MARCA_CRIADA_AUTOMATICAMENTE')).toBe(true);

    // Segunda importação com a mesma marca em minúsculas não duplica registro
    const importadoDup = await service.importarDePrevia(
      {
        plantaId: PLANTA_SEST,
        marcaNome: 'asics',
        modelo: { codigoProduto: 'AS-101', nome: 'TENIS ASICS NIMBUS' },
        pecas: [{ catalogoPecaId: 'cat-026' }],
        rota: [{ setorId: 's-cost', ordem: 1 }],
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    expect(importadoDup.marcaCriadaAutomaticamente).toBe(false);
    expect(importadoDup.modelo.marcaId).toBe(importado.modelo.marcaId);
  });

  it('gera rota estilo Osklen com material simples sem APOIO, sem CORTE_DUBLAGEM e sem Corte Lectra, mas com LABORATORIO obrigatório', async () => {
    const csvOsklen = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'OSK-001;REF-OSK;TENIS OSKLEN RIVA COURO;BRANCO;10;CORTE;GASPEA COURO NATURAL;PÇ 2026;',
      'OSK-001;REF-OSK;TENIS OSKLEN RIVA COURO;BRANCO;10;CORTE;FORRO COURO;PÇ 2110;',
      'OSK-001;REF-OSK;TENIS OSKLEN RIVA COURO;BRANCO;20;COSTURA;COSTURA CABEDAL;;',
      'OSK-001;REF-OSK;TENIS OSKLEN RIVA COURO;BRANCO;30;MONTAGEM;MONTAGEM FINAL;;',
    ].join('\n');

    const manager = createMockManager();
    (AppDataSource as any).manager = manager;

    const preview = await service.gerarPrevia(csvOsklen, { plantaId: PLANTA_SEST });

    expect(preview.pecas.every((p) => p.setorCorteOpcaoId === null)).toBe(true);
    const tiposRota = preview.rotaSugerida.map((r) => r.setorTipo);
    expect(tiposRota).toEqual([
      'ALMOXARIFADO_MODELAGEM',
      'NAVALHA',
      'CORTE_AUTOMATICO_PENDENTE',
      'COSTURA',
      'MONTAGEM',
      'LABORATORIO',
    ]);
    expect(tiposRota).not.toContain('APOIO');
    expect(tiposRota).not.toContain('CORTE_DUBLAGEM');
    expect(tiposRota).not.toContain('CORTE_LECTRA');

    const etapaLab = preview.rotaSugerida.find((r) => r.setorTipo === 'LABORATORIO')!;
    expect(etapaLab.setorId).toBe('s-lab');
    expect(etapaLab.obrigatorio).toBe(true);
    expect(etapaLab.slaPadraoMin).toBe(360);
    expect(etapaLab.slaAlvoMin).toBe(360);
  });

  it('preserva o SLA único de CORTE_AUTOMATICO na prévia, importação CSV/Prévia e atualização permitida mantendo setorCorteOpcaoId = null', async () => {
    const csvCorte = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'NK-CA-01;REF-CA;TENIS NIKE CORTE AUTO;PRETO;10;CORTE;GASPEA;PÇ 2026;',
      'NK-CA-01;REF-CA;TENIS NIKE CORTE AUTO;PRETO;20;COSTURA;COSTURA;;',
      'NK-CA-01;REF-CA;TENIS NIKE CORTE AUTO;PRETO;30;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const manager = createMockManager();
    (AppDataSource as any).manager = manager;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(manager));

    const preview = await service.gerarPrevia(csvCorte, {
      plantaId: PLANTA_SEST,
      slasPorSetor: { CORTE_AUTOMATICO_PENDENTE: 315 },
    });
    const etapaCortePreview = preview.rotaSugerida.find((r) => r.setorTipo === 'CORTE_AUTOMATICO_PENDENTE')!;
    expect(etapaCortePreview.slaPadraoMin).toBe(240);
    expect(etapaCortePreview.slaAlvoMin).toBe(315);

    const importCsv = await service.importarDeCsv(
      {
        csvBuffer: csvCorte,
        plantaId: PLANTA_SEST,
        slasPorSetor: { CORTE_AUTOMATICO_PENDENTE: 315 },
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    expect(importCsv.slaCorteAutomaticoMin).toBe(315);
    const txCsv = manager.__getResult();
    expect(txCsv.savedModelo.slaCorteAutomaticoMin).toBe(315);
    expect(txCsv.savedPecas.every((p: Peca) => p.setorCorteOpcaoId === null)).toBe(true);

    // Importação via prévia com etapa pendenteModelagem carregando slaAlvoMin
    const managerPrevia = createMockManager();
    (AppDataSource as any).manager = managerPrevia;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerPrevia));

    const importPrevia = await service.importarDePrevia(
      {
        plantaId: PLANTA_SEST,
        marcaId: MARCA_NIKE.id,
        modelo: { codigoProduto: 'NK-CA-02', nome: 'TENIS NIKE CORTE AUTO 2' },
        pecas: [{ catalogoPecaId: 'cat-026' }],
        rota: [
          { setorId: 's-almox', ordem: 1 },
          { setorId: 's-nav', ordem: 1 },
          { setorId: null, ordem: 2, slaAlvoMin: 420, pendenteModelagem: true },
          { setorId: 's-cost', ordem: 3, slaAlvoMin: 510 },
          { setorId: 's-mont', ordem: 4, slaAlvoMin: 530 },
          { setorId: 's-lab', ordem: 5, slaAlvoMin: 360 },
        ],
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    expect(importPrevia.slaCorteAutomaticoMin).toBe(420);
    expect(managerPrevia.__getResult().savedModelo.slaCorteAutomaticoMin).toBe(420);
    expect(managerPrevia.__getResult().savedPecas[0].setorCorteOpcaoId).toBeNull();

    // Atualização permitida propaga novo CORTE_AUTOMATICO para modelo e ordem existente
    const existingModelo = {
      id: 'mod-ca-1',
      marcaId: MARCA_NIKE.id,
      marca: MARCA_NIKE,
      codigoProduto: 'NK-CA-01',
      nome: 'TENIS NIKE CORTE AUTO',
      slaCorteAutomaticoMin: 315,
      status: 'CADASTRADO',
      ativo: true,
    } as Modelo;
    const existingOrdem = {
      id: 'ord-ca-1',
      modeloId: 'mod-ca-1',
      plantaId: PLANTA_SEST,
      slasPorSetor: { [CORTE_AUTOMATICO_SLA_KEY]: 315 },
    } as unknown as OrdemTeste;

    const managerUpdate = createMockManager({
      existingModelo,
      existingOrdem,
      existingPecas: [{ id: 'p-1', modeloId: 'mod-ca-1', catalogoPecaId: 'cat-026', setorCorteOpcaoId: null } as Peca],
    });
    (AppDataSource as any).manager = managerUpdate;
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerUpdate));

    const updated = await service.importarDePrevia(
      {
        plantaId: PLANTA_SEST,
        marcaId: MARCA_NIKE.id,
        modoAtualizacao: 'ATUALIZAR_PERMITIDOS',
        slasPorSetor: { [CORTE_AUTOMATICO_SLA_KEY]: 375 },
        modelo: { codigoProduto: 'NK-CA-01', nome: 'TENIS NIKE CORTE AUTO' },
        pecas: [{ catalogoPecaId: 'cat-026' }],
        rota: [
          { setorId: 's-cost', ordem: 1, slaAlvoMin: 510 },
          { setorId: 's-mont', ordem: 2, slaAlvoMin: 530 },
        ],
      },
      { usuarioId: 'usr-1', plantaId: PLANTA_SEST, ipAddress: '127.0.0.1' },
    );

    expect(updated.slaCorteAutomaticoMin).toBe(375);
    expect(existingModelo.slaCorteAutomaticoMin).toBe(375);
    expect(existingOrdem.slasPorSetor?.[CORTE_AUTOMATICO_SLA_KEY]).toBe(375);
  });
});

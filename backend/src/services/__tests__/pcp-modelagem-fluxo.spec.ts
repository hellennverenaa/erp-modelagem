import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { LoteCommandError, LoteCommandService } from '../lote-command.service';
import { FichaTecnicaImportService } from '../ficha-tecnica-import.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Modelo } from '../../entities/Modelo';
import { Planta } from '../../entities/Planta';
import { Marca } from '../../entities/Marca';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Setor } from '../../entities/Setor';
import { Peca } from '../../entities/Peca';
import { Rastreamento } from '../../entities/Rastreamento';
import { RotaModelo, TipoExecucao } from '../../entities/RotaModelo';
import { AuditLog } from '../../entities/AuditLog';
import { PlantaScopeError } from '../../middlewares/planta-scope';
import { garantirTicketsSetorDaOrdem } from '../ticket-setor.service';
import { lockModelConfiguration, validateRouteIntegrity, getPersistedModelRoute } from '../route-integrity.service';
import { registrarAuditoria } from '../auditoria.service';
import { cacheService } from '../cache.service';
import { webSocketService } from '../websocket.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    transaction: vi.fn(),
    getRepository: vi.fn(),
    manager: {},
  },
}));

vi.mock('../ticket-setor.service', () => ({
  garantirTicketsSetorDaOrdem: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../route-integrity.service', () => ({
  RouteIntegrityError: class RouteIntegrityError extends Error {
    constructor(message: string, public readonly code = 'ROUTE_INCOMPLETE') {
      super(message);
      this.name = 'RouteIntegrityError';
    }
  },
  lockModelConfiguration: vi.fn().mockResolvedValue(undefined),
  validatePersistedModelRoute: vi.fn().mockResolvedValue(undefined),
  validateRouteIntegrity: vi.fn().mockResolvedValue(undefined),
  getPersistedModelRoute: vi.fn(),
}));

vi.mock('../auditoria.service', () => ({
  registrarAuditoria: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../cache.service', () => ({
  cacheService: {
    del: vi.fn().mockResolvedValue(undefined),
    delByPattern: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
  },
}));

const PLANTA_SEST = '11111111-1111-4111-8111-111111111111';
const PLANTA_ITAB = '11111111-1111-4111-8111-222222222222';
const MARCA_NIKE_ID = '22222222-2222-4222-8222-111111111111';
const USER_PCP_ID = '33333333-3333-4333-8333-111111111111';
const USER_MOD_ID = '33333333-3333-4333-8333-222222222222';

const SUBSETOR_LECTRA = { id: '44444444-4444-4444-8444-111111111111', valor: 'LECTRA', label: 'Corte Lectra', ordem: 1, ativo: true };
const SUBSETOR_PONTE = { id: '44444444-4444-4444-8444-222222222222', valor: 'PONTE', label: 'Corte Ponte', ordem: 2, ativo: true };
const SUBSETOR_COURO = { id: '44444444-4444-4444-8444-333333333333', valor: 'COURO', label: 'Corte Couro', ordem: 3, ativo: true };
const SUBSETOR_ATOM = { id: '44444444-4444-4444-8444-444444444444', valor: 'ATOM', label: 'Corte Atom', ordem: 4, ativo: true };
const SUBSETOR_CN = { id: '44444444-4444-4444-8444-555555555555', valor: 'CN', label: 'Corte CN', ordem: 5, ativo: true };

const CAT_PECA_026 = { id: '55555555-5555-4555-8555-111111111111', numero: '026', nome: 'Gáspea', descricao: 'Cabedal', ativo: true };
const CAT_PECA_027 = { id: '55555555-5555-4555-8555-222222222222', numero: '027', nome: 'Forro', descricao: 'Interno', ativo: true };
const CAT_PECA_050 = { id: '55555555-5555-4555-8555-333333333333', numero: '050', nome: 'Lingueta', descricao: 'Lingueta', ativo: true };
const CAT_PECA_080 = { id: '55555555-5555-4555-8555-444444444444', numero: '080', nome: 'Traseiro', descricao: 'Traseiro', ativo: true };

const SETOR_ALMOX = {
  id: '66666666-6666-4666-8666-000000000010',
  plantaId: PLANTA_SEST,
  nome: 'Almoxarifado da Modelagem',
  tipoOpcaoId: 't-almox',
  ordemFluxo: 1,
  isCondicional: false,
  slaPadraoMin: 95,
  ativo: true,
};
const SETOR_NAVALHA = {
  id: '66666666-6666-4666-8666-000000000011',
  plantaId: PLANTA_SEST,
  nome: 'Navalha',
  tipoOpcaoId: 't-nav',
  ordemFluxo: 1,
  isCondicional: false,
  slaPadraoMin: 210,
  ativo: true,
};
const SETOR_CORTE_DUBLAGEM = {
  id: '66666666-6666-4666-8666-000000000001',
  plantaId: PLANTA_SEST,
  nome: 'Corte Dublagem',
  tipoOpcaoId: 't-dub',
  ordemFluxo: 4,
  isCondicional: true,
  slaPadraoMin: 180,
  ativo: true,
};
const SETOR_CORTE_COURO = {
  id: '66666666-6666-4666-8666-000000000004',
  plantaId: PLANTA_SEST,
  nome: 'Corte Couro',
  tipoOpcaoId: 't-couro',
  ordemFluxo: 5,
  isCondicional: true,
  slaPadraoMin: 290,
  ativo: true,
};
const SETOR_CORTE_LECTRA = {
  id: '66666666-6666-4666-8666-000000000002',
  plantaId: PLANTA_SEST,
  nome: 'Corte Lectra',
  tipoOpcaoId: 't-lectra',
  ordemFluxo: 5,
  isCondicional: false,
  slaPadraoMin: 240,
  ativo: true,
};
const SETOR_CORTE_PONTE = {
  id: '66666666-6666-4666-8666-000000000003',
  plantaId: PLANTA_SEST,
  nome: 'Corte Ponte',
  tipoOpcaoId: 't-ponte',
  ordemFluxo: 5,
  isCondicional: false,
  slaPadraoMin: 260,
  ativo: true,
};
const SETOR_CORTE_ATOM = {
  id: '66666666-6666-4666-8666-000000000005',
  plantaId: PLANTA_SEST,
  nome: 'Corte Atom',
  tipoOpcaoId: 't-atom',
  ordemFluxo: 5,
  isCondicional: true,
  slaPadraoMin: 270,
  ativo: true,
};
const SETOR_CORTE_CN = {
  id: '66666666-6666-4666-8666-000000000006',
  plantaId: PLANTA_SEST,
  nome: 'Corte CN',
  tipoOpcaoId: 't-cn',
  ordemFluxo: 5,
  isCondicional: true,
  slaPadraoMin: 280,
  ativo: true,
};
const SETOR_PRE_FABRICADO = {
  id: '66666666-6666-4666-8666-000000000013',
  plantaId: PLANTA_SEST,
  nome: 'Pré-Fabricado',
  tipoOpcaoId: 't-prefab',
  ordemFluxo: 10,
  isCondicional: true,
  slaPadraoMin: 490,
  ativo: true,
};
const SETOR_APOIO = {
  id: '66666666-6666-4666-8666-000000000012',
  plantaId: PLANTA_SEST,
  nome: 'Apoio',
  tipoOpcaoId: 't-apoio',
  ordemFluxo: 7,
  isCondicional: true,
  slaPadraoMin: 250,
  ativo: true,
};
const SETOR_COSTURA = {
  id: '66666666-6666-4666-8666-111111111111',
  plantaId: PLANTA_SEST,
  nome: 'Costura',
  tipoOpcaoId: 't-cost',
  ordemFluxo: 9,
  isCondicional: false,
  slaPadraoMin: 510,
  ativo: true,
};
const SETOR_MONTAGEM = {
  id: '66666666-6666-4666-8666-222222222222',
  plantaId: PLANTA_SEST,
  nome: 'Montagem',
  tipoOpcaoId: 't-mont',
  ordemFluxo: 11,
  isCondicional: false,
  slaPadraoMin: 530,
  ativo: true,
};
const SETOR_LABORATORIO = {
  id: '66666666-6666-4666-8666-333333333333',
  plantaId: PLANTA_SEST,
  nome: 'Laboratório',
  tipoOpcaoId: 't-lab',
  ordemFluxo: 12,
  isCondicional: false,
  slaPadraoMin: 360,
  ativo: true,
};

describe('Fluxo Conectado PCP (CTORE002) → Modelagem (conclusão em lote)', () => {
  const loteService = new LoteCommandService();
  const fichaService = new FichaTecnicaImportService();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('executa fluxo completo: PCP importa CTORE002 + cria ordem AGUARDANDO_MODELAGEM → Modelagem vincula sub-setor, ajusta SLA/Caixa Teste e libera ordem', async () => {
    const csvNike = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      '10620-00399;99212;NIKE AIR;PRETO;1;CORTE;GASPEA;PÇ 2026;"INFORMACOES CORTE (CAMADAS)\n2026 2 CAMADAS"',
      '10620-00399;99212;NIKE AIR;PRETO;1;CORTE;FORRO;PÇ 2027;;',
      '10620-00399;99212;NIKE AIR;PRETO;2;COSTURA;COSTURA;;',
      '10620-00399;99212;NIKE AIR;PRETO;3;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const dbState = {
      modelos: [] as any[],
      pecas: [] as any[],
      rotas: [] as any[],
      ordens: [] as any[],
    };

    const makeImportManager = () => {
      const modeloRepo = {
        findOne: vi.fn(async ({ where }: any) => {
          if (where?.codigoProduto) return dbState.modelos.find((m) => m.codigoProduto === where.codigoProduto) ?? null;
          if (where?.id) return dbState.modelos.find((m) => m.id === where.id) ?? null;
          return null;
        }),
        create: vi.fn((data: any) => ({ id: '77777777-7777-4777-8777-111111111111', ...data })),
        save: vi.fn(async (m: any) => {
          const idx = dbState.modelos.findIndex((x) => x.id === m.id);
          if (idx >= 0) dbState.modelos[idx] = m;
          else dbState.modelos.push(m);
          return m;
        }),
        update: vi.fn(async () => ({ affected: 1 })),
      };
      let pecaSeq = 0;
      const pecaRepo = {
        find: vi.fn(async ({ where }: any) => dbState.pecas.filter((p) => p.modeloId === where.modeloId)),
        create: vi.fn((data: any) => ({ id: `88888888-8888-4888-8888-00000000000${++pecaSeq}`, ...data })),
        save: vi.fn(async (items: any[]) => {
          const arr = Array.isArray(items) ? items : [items];
          for (const item of arr) {
            if (!item.id) item.id = `88888888-8888-4888-8888-00000000000${++pecaSeq}`;
            const idx = dbState.pecas.findIndex((x) => x.id === item.id);
            if (idx >= 0) dbState.pecas[idx] = item;
            else dbState.pecas.push(item);
          }
          return arr;
        }),
        remove: vi.fn(async () => undefined),
      };
      const rotaRepo = {
        createQueryBuilder: vi.fn(() => ({
          select: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          getRawOne: vi.fn(async () => ({ versao: String(dbState.rotas.reduce((m, r) => Math.max(m, r.versao || 0), 0)) })),
        })),
        create: vi.fn((data: any) => ({ id: `rota-${data.setorId}`, ...data })),
        save: vi.fn(async (items: any[]) => {
          for (const item of items) {
            const idx = dbState.rotas.findIndex((x) => x.id === item.id);
            if (idx >= 0) dbState.rotas[idx] = item;
            else dbState.rotas.push(item);
          }
          return items;
        }),
      };
      const ordemRepo = {
        findOne: vi.fn(async ({ where }: any) => {
          if (where?.id) return dbState.ordens.find((o) => o.id === where.id) ?? null;
          if (where?.modeloId) return dbState.ordens.find((o) => o.modeloId === where.modeloId) ?? null;
          return null;
        }),
        create: vi.fn((data: any) => ({ id: '99999999-9999-4999-8999-111111111111', ...data })),
        save: vi.fn(async (ordem: any) => {
          const idx = dbState.ordens.findIndex((x) => x.id === ordem.id);
          if (idx >= 0) dbState.ordens[idx] = ordem;
          else dbState.ordens.push(ordem);
          return ordem;
        }),
      };

      const configOpcaoRepo = {
        createQueryBuilder: vi.fn(() => {
          let slug = '';
          let idsFilter: string[] | null = null;
          const qb: any = {
            innerJoin: vi.fn().mockReturnThis(),
            where: vi.fn((_sql: string, params: any) => {
              if (params?.slug) slug = params.slug;
              if (params?.opcaoIds) idsFilter = params.opcaoIds;
              return qb;
            }),
            andWhere: vi.fn((_sql: string, params: any) => {
              if (params?.slug) slug = params.slug;
              if (params?.opcoesCorteIds) idsFilter = params.opcoesCorteIds;
              if (params?.opcaoIds) idsFilter = params.opcaoIds;
              return qb;
            }),
            orderBy: vi.fn().mockReturnThis(),
            getMany: vi.fn(async () => {
              if (slug === 'setor_tipo') {
                return [
                  { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
                  { id: 't-nav', valor: 'NAVALHA', ativo: true },
                  { id: 't-dub', valor: 'CORTE_DUBLAGEM', ativo: true },
                  { id: 't-couro', valor: 'CORTE_COURO', ativo: true },
                  { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
                  { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
                  { id: 't-apoio', valor: 'APOIO', ativo: true },
                  { id: 't-cost', valor: 'COSTURA', ativo: true },
                  { id: 't-mont', valor: 'MONTAGEM', ativo: true },
                  { id: 't-lab', valor: 'LABORATORIO', ativo: true },
                ];
              }
              const subsetores = [SUBSETOR_LECTRA, SUBSETOR_PONTE, SUBSETOR_COURO];
              return idsFilter ? subsetores.filter((s) => idsFilter!.includes(s.id)) : subsetores;
            }),
          };
          return qb;
        }),
      };

      return {
        getRepository: vi.fn((entity: any) => {
          if (entity === Planta) return { findOne: vi.fn(async () => ({ id: PLANTA_SEST, nome: 'SEST', ativo: true })) };
          if (entity === Marca) {
            return {
              findOne: vi.fn(async () => ({ id: MARCA_NIKE_ID, nome: 'NIKE', ativo: true })),
              find: vi.fn(async () => [{ id: MARCA_NIKE_ID, nome: 'NIKE', ativo: true }]),
            };
          }
          if (entity === Modelo) return modeloRepo;
          if (entity === CatalogoPeca) {
            const allCat = [CAT_PECA_026, CAT_PECA_027, CAT_PECA_050];
            return {
              find: vi.fn(async ({ where }: any = {}) => {
                const vals: string[] | undefined = where?.numero?._value ?? where?.id?._value;
                return vals ? allCat.filter((c) => vals.includes(c.numero) || vals.includes(c.id)) : allCat;
              }),
            };
          }
          if (entity === ConfigOpcao) return configOpcaoRepo;
          if (entity === Setor) {
            const allSetores = [
              SETOR_ALMOX,
              SETOR_NAVALHA,
              SETOR_CORTE_DUBLAGEM,
              SETOR_CORTE_COURO,
              SETOR_CORTE_LECTRA,
              SETOR_CORTE_PONTE,
              SETOR_APOIO,
              SETOR_COSTURA,
              SETOR_MONTAGEM,
              SETOR_LABORATORIO,
            ];
            return {
              findOne: vi.fn(async ({ where }: any = {}) => {
                return (
                  allSetores.find(
                    (s) =>
                      (!where?.plantaId || s.plantaId === where.plantaId) &&
                      (!where?.tipoOpcaoId || s.tipoOpcaoId === where.tipoOpcaoId) &&
                      (where?.ativo === undefined || s.ativo === where.ativo),
                  ) ?? null
                );
              }),
              find: vi.fn(async ({ where }: any = {}) => {
                let res = allSetores;
                const ids: string[] | undefined = where?.id?._value;
                if (ids) res = res.filter((s) => ids.includes(s.id));
                const tipoIds: string[] | undefined = where?.tipoOpcaoId?._value;
                if (tipoIds) res = res.filter((s) => tipoIds.includes(s.tipoOpcaoId));
                return res;
              }),
            };
          }
          if (entity === Peca) return pecaRepo;
          if (entity === Rastreamento) return { createQueryBuilder: vi.fn() };
          if (entity === RotaModelo) return rotaRepo;
          if (entity === OrdemTeste) return ordemRepo;
          if (entity === AuditLog) return { create: vi.fn((x: any) => x), save: vi.fn(async () => []) };
          throw new Error(`Repositório não mockado: ${entity?.name}`);
        }),
      };
    };

    const manager = makeImportManager();
    (AppDataSource as any).manager = manager;
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));

    // 1. PCP gera prévia do CTORE002
    const preview = await fichaService.gerarPrevia(csvNike, { plantaId: PLANTA_SEST });
    expect(preview.subsetoresCorte).toHaveLength(3);
    expect(preview.rotaSugerida.find((r) => r.setorId === SETOR_COSTURA.id)?.slaPadraoMin).toBe(510);
    expect(preview.rotaSugerida.find((r) => r.setorId === SETOR_MONTAGEM.id)?.slaPadraoMin).toBe(530);

    // 2. PCP confirma importação do modelo, peças e rota na planta do usuário
    const importado = await fichaService.importarDePrevia(
      {
        plantaId: PLANTA_SEST,
        marcaId: MARCA_NIKE_ID,
        modelo: {
          codigoProduto: preview.modelo.codigoProduto,
          nome: preview.modelo.nome,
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
      },
      { usuarioId: USER_PCP_ID, plantaId: PLANTA_SEST },
    );

    expect(importado.totalPecas).toBe(2);
    // Na importação inicial sem PREN/FUSE nem material dublado: Almox + Navalha + Costura + Montagem + Laboratório (sem Lectra, Dublagem ou Apoio)
    expect(importado.totalEtapasRota).toBe(5);
    expect(dbState.pecas.every((p) => p.setorCorteOpcaoId === null)).toBe(true);
    expect(dbState.pecas[0].descricao).toContain('Camadas: 2 CAMADAS');

    // 3. PCP tenta criar ordem em outra planta -> bloqueado por PlantaScopeError
    await expect(
      loteService.criarOrdemPcp(
        { modeloId: importado.modelo.id, plantaId: PLANTA_ITAB, dataCorte: '2026-12-20' },
        { userId: USER_PCP_ID, perfilId: 'pcp', plantaId: PLANTA_SEST },
        false,
      ),
    ).rejects.toBeInstanceOf(PlantaScopeError);

    // 4. PCP cria ordem na própria planta -> gravada em AGUARDANDO_MODELAGEM
    const ordemCriada = await loteService.criarOrdemPcp(
      {
        modeloId: importado.modelo.id,
        plantaId: PLANTA_SEST,
        prioridadePcp: 'ALTA',
        dataCorte: '2026-12-20',
      },
      { userId: USER_PCP_ID, perfilId: 'pcp', plantaId: PLANTA_SEST },
      false,
    );

    expect(ordemCriada.status).toBe(OrdemTesteStatus.AGUARDANDO_MODELAGEM);
    expect(ordemCriada.modeloId).toBe(importado.modelo.id);
    expect(ordemCriada.plantaId).toBe(PLANTA_SEST);
    expect(ordemCriada.possuiCaixaTeste).toBeNull();

    // Prepara retorno de getPersistedModelRoute para a etapa de finalização da Modelagem
    const setorMap = new Map(
      [
        SETOR_ALMOX,
        SETOR_NAVALHA,
        SETOR_CORTE_DUBLAGEM,
        SETOR_CORTE_COURO,
        SETOR_CORTE_LECTRA,
        SETOR_CORTE_PONTE,
        SETOR_APOIO,
        SETOR_COSTURA,
        SETOR_MONTAGEM,
        SETOR_LABORATORIO,
      ].map((s) => [s.id, s]),
    );
    (getPersistedModelRoute as any).mockImplementation(async () => ({
      versao: 1,
      etapas: dbState.rotas.map((r) => ({
        ...r,
        setor: setorMap.get(r.setorId),
      })),
    }));

    // 4b. Modelagem NÃO consegue finalizar enquanto houver peça com setorCorteOpcaoId = null
    await expect(
      loteService.finalizarConfiguracaoModelagem(
        ordemCriada.id,
        { possuiCaixaTeste: true },
        PLANTA_SEST,
        false,
      ),
    ).rejects.toMatchObject({ code: 'PECAS_SEM_SETOR_CORTE' });

    // 5. Modelagem conclui a pendência em chamada única: atualiza subsetor de corte das peças existentes, define possuiCaixaTeste, ajusta SLA (em minutos) e libera
    const pecaForro = dbState.pecas.find((p) => p.catalogoPecaId === CAT_PECA_027.id)!;
    const pecaGaspea = dbState.pecas.find((p) => p.catalogoPecaId === CAT_PECA_026.id)!;

    const ordemLiberada = await loteService.finalizarConfiguracaoModelagem(
      ordemCriada.id,
      {
        possuiCaixaTeste: true,
        pecas: [
          { id: pecaGaspea.id, setorCorteOpcaoId: SUBSETOR_LECTRA.id },
          { id: pecaForro.id, setorCorteOpcaoId: SUBSETOR_PONTE.id },
        ],
        slasPorSetor: {
          [SETOR_COSTURA.id]: 5,
        },
      },
      PLANTA_SEST,
      false,
      { usuarioId: USER_MOD_ID, ipAddress: '10.0.0.2' },
    );

    expect(lockModelConfiguration).toHaveBeenCalledWith(manager, importado.modelo.id);
    expect(validateRouteIntegrity).toHaveBeenCalled();
    expect(pecaForro.setorCorteOpcaoId).toBe(SUBSETOR_PONTE.id);
    expect(pecaGaspea.descricao).toContain('Camadas: 2 CAMADAS'); // Preserva descrição importada
    expect(ordemLiberada.possuiCaixaTeste).toBe(true);
    expect(ordemLiberada.status).toBe(OrdemTesteStatus.AGUARDANDO_MATERIAL);
    expect(ordemLiberada.liberadoProducao).toBe(true);
    expect(ordemLiberada.slasPorSetor).toEqual({
      [SETOR_ALMOX.id]: 95,
      [SETOR_NAVALHA.id]: 210,
      [SETOR_CORTE_PONTE.id]: 240,
      [SETOR_CORTE_LECTRA.id]: 240,
      CORTE_AUTOMATICO: 240,
      [SETOR_COSTURA.id]: 5,
      [SETOR_MONTAGEM.id]: 530,
      [SETOR_LABORATORIO.id]: 360,
    });
    expect(ordemLiberada.rotaSnapshot?.etapas.map((e) => e.setorId)).not.toContain(SETOR_CORTE_DUBLAGEM.id);
    expect(ordemLiberada.rotaSnapshot?.etapas.map((e) => e.setorId)).not.toContain(SETOR_APOIO.id);
    const etapasCorteSnapshot = ordemLiberada.rotaSnapshot?.etapas.filter((e) =>
      [SETOR_CORTE_PONTE.id, SETOR_CORTE_LECTRA.id].includes(e.setorId),
    ) ?? [];
    expect(etapasCorteSnapshot).toHaveLength(2);
    expect(new Set(etapasCorteSnapshot.map((e) => e.ordem)).size).toBe(1);
    expect(etapasCorteSnapshot.every((e) => e.tipoExecucao === TipoExecucao.PARALELO)).toBe(true);
    expect(ordemLiberada.rotaSnapshot?.slasPorSetor).toEqual(ordemLiberada.slasPorSetor);
    expect(garantirTicketsSetorDaOrdem).toHaveBeenCalledWith(manager, ordemLiberada);
    expect(cacheService.del).toHaveBeenCalledWith(`pecas:modelo:${PLANTA_SEST}:${importado.modelo.id}`);
    expect(cacheService.delByPattern).toHaveBeenCalledWith(`rota:${importado.modelo.id}:${PLANTA_SEST}*`);
    expect(webSocketService.emit).toHaveBeenCalledWith('dashboard:update', {
      action: 'ordem:modelagem_finalizada',
      ordemTesteId: ordemLiberada.id,
    }, ordemLiberada.plantaId);
    expect(registrarAuditoria).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ acao: 'PECAS_MODELO_ALTERADAS', entidadeId: importado.modelo.id }),
    );
  });

  it('permite atualização opcional da rota durante finalizarConfiguracaoModelagem e bloqueia outra planta', async () => {
    const ordemId = '99999999-9999-4999-8999-222222222222';
    const modeloId = '77777777-7777-4777-8777-222222222222';
    const ordemObj: any = {
      id: ordemId,
      modeloId,
      plantaId: PLANTA_SEST,
      status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      possuiCaixaTeste: null,
      liberadoProducao: false,
    };
    const rotasSalvas: any[] = [];

    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn(async () => ordemObj),
            save: vi.fn(async (o: any) => o),
          };
        }
        if (entity === Peca) {
          return {
            find: vi.fn(async () => [
              { id: 'p-1', modeloId, catalogoPecaId: CAT_PECA_026.id, setorCorteOpcaoId: SUBSETOR_LECTRA.id },
              { id: 'p-2', modeloId, catalogoPecaId: CAT_PECA_027.id, setorCorteOpcaoId: SUBSETOR_PONTE.id },
            ]),
          };
        }
        if (entity === ConfigOpcao) {
          return {
            createQueryBuilder: vi.fn(() => {
              let slug = '';
              let idsFilter: string[] | null = null;
              const qb: any = {
                innerJoin: vi.fn().mockReturnThis(),
                where: vi.fn((_sql: string, params: any) => {
                  if (params?.slug) slug = params.slug;
                  if (params?.opcaoIds) idsFilter = params.opcaoIds;
                  return qb;
                }),
                andWhere: vi.fn((_sql: string, params: any) => {
                  if (params?.slug) slug = params.slug;
                  if (params?.opcaoIds) idsFilter = params.opcaoIds;
                  return qb;
                }),
                getMany: vi.fn(async () => {
                  if (slug === 'setor_tipo') {
                    return [
                      { id: 't-dub', valor: 'CORTE_DUBLAGEM', ativo: true },
                      { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
                      { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
                    ];
                  }
                  const subsetores = [SUBSETOR_LECTRA, SUBSETOR_PONTE];
                  return idsFilter ? subsetores.filter((s) => idsFilter!.includes(s.id)) : subsetores;
                }),
              };
              return qb;
            }),
          };
        }
        if (entity === Setor) {
          const allSetores = [SETOR_CORTE_DUBLAGEM, SETOR_CORTE_LECTRA, SETOR_CORTE_PONTE, SETOR_COSTURA, SETOR_MONTAGEM];
          return {
            findOne: vi.fn(async ({ where }: any = {}) =>
              allSetores.find(
                (s) =>
                  (!where?.plantaId || s.plantaId === where.plantaId) &&
                  (!where?.tipoOpcaoId || s.tipoOpcaoId === where.tipoOpcaoId),
              ) ?? null,
            ),
            find: vi.fn(async ({ where }: any = {}) => {
              let res = allSetores;
              const ids: string[] | undefined = where?.id?._value;
              if (ids) res = res.filter((s) => ids.includes(s.id));
              const tipoIds: string[] | undefined = where?.tipoOpcaoId?._value;
              if (tipoIds) res = res.filter((s) => tipoIds.includes(s.tipoOpcaoId));
              return res;
            }),
          };
        }
        if (entity === RotaModelo) {
          return {
            createQueryBuilder: vi.fn(() => ({
              select: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              getRawOne: vi.fn(async () => ({ versao: '1' })),
            })),
            create: vi.fn((d: any) => d),
            save: vi.fn(async (items: any[]) => {
              rotasSalvas.push(...items);
              return items;
            }),
          };
        }
        if (entity === Modelo) {
          return { update: vi.fn(async () => ({ affected: 1 })) };
        }
        throw new Error(`Unexpected repo: ${entity?.name}`);
      }),
    };

    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));
    (getPersistedModelRoute as any).mockResolvedValue({
      versao: 2,
      etapas: [
        { setorId: SETOR_COSTURA.id, ordem: 1, slaAlvoMin: 400, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_COSTURA },
        { setorId: SETOR_MONTAGEM.id, ordem: 2, slaAlvoMin: 530, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_MONTAGEM },
      ],
    });

    // Bloqueia usuário de outra planta
    await expect(
      loteService.finalizarConfiguracaoModelagem(ordemId, { possuiCaixaTeste: false }, PLANTA_ITAB, false),
    ).rejects.toBeInstanceOf(PlantaScopeError);

    // Atualiza rota opcional na mesma planta
    const res = await loteService.finalizarConfiguracaoModelagem(
      ordemId,
      {
        possuiCaixaTeste: false,
        rota: [
          { setorId: SETOR_COSTURA.id, ordem: 1, slaAlvoMin: 400 },
          { setorId: SETOR_MONTAGEM.id, ordem: 2 },
        ],
      },
      PLANTA_SEST,
      false,
      { usuarioId: USER_MOD_ID },
    );

    expect(validateRouteIntegrity).toHaveBeenCalled();
    expect(rotasSalvas.length).toBeGreaterThanOrEqual(4);
    expect(rotasSalvas.find((r) => r.setorId === SETOR_COSTURA.id)).toMatchObject({ setorId: SETOR_COSTURA.id, versao: 2, slaAlvoMin: 400 });
    expect(rotasSalvas.find((r) => r.setorId === SETOR_MONTAGEM.id)).toMatchObject({ setorId: SETOR_MONTAGEM.id, versao: 2, slaAlvoMin: 530 });
    expect(res.rotaVersao).toBe(2);
    expect(res.status).toBe(OrdemTesteStatus.AGUARDANDO_MATERIAL);
  });

  it('rejeita peça fora do modelo, opção de corte inválida, caixa teste indefinida e ordem já liberada', async () => {
    const ordemId = '99999999-9999-4999-8999-333333333333';
    const modeloId = '77777777-7777-4777-8777-333333333333';
    let ordemObj: any = {
      id: ordemId,
      modeloId,
      plantaId: PLANTA_SEST,
      status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      possuiCaixaTeste: null,
    };

    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) return { findOne: vi.fn(async () => ordemObj) };
        if (entity === Peca) {
          return { find: vi.fn(async () => [{ id: 'peca-valida', modeloId, catalogoPecaId: CAT_PECA_026.id, setorCorteOpcaoId: SUBSETOR_LECTRA.id }]) };
        }
        if (entity === ConfigOpcao) {
          return {
            createQueryBuilder: vi.fn(() => ({
              innerJoin: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              andWhere: vi.fn().mockReturnThis(),
              getMany: vi.fn(async () => []),
            })),
          };
        }
        throw new Error(`Unexpected repo: ${entity?.name}`);
      }),
    };
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));

    // Caixa teste ausente
    await expect(
      loteService.finalizarConfiguracaoModelagem(ordemId, {}, PLANTA_SEST, false),
    ).rejects.toMatchObject({ code: 'CAIXA_TESTE_NOT_DEFINED' } satisfies Partial<LoteCommandError>);

    // Peça fora do modelo
    await expect(
      loteService.finalizarConfiguracaoModelagem(
        ordemId,
        { possuiCaixaTeste: true, pecas: [{ id: 'peca-inexistente', setorCorteOpcaoId: SUBSETOR_PONTE.id }] },
        PLANTA_SEST,
        false,
      ),
    ).rejects.toMatchObject({ code: 'PECA_FORA_DO_MODELO' });

    // Opção de corte inválida
    await expect(
      loteService.finalizarConfiguracaoModelagem(
        ordemId,
        { possuiCaixaTeste: true, pecas: [{ id: 'peca-valida', setorCorteOpcaoId: 'invalida' }] },
        PLANTA_SEST,
        false,
      ),
    ).rejects.toMatchObject({ code: 'OPCAO_CORTE_INVALIDA' });

    // Ordem já liberada
    ordemObj = { ...ordemObj, status: OrdemTesteStatus.AGUARDANDO_MATERIAL };
    await expect(
      loteService.finalizarConfiguracaoModelagem(ordemId, { possuiCaixaTeste: true }, PLANTA_SEST, false),
    ).rejects.toMatchObject({ code: 'MODELAGEM_ALREADY_COMPLETED' });
  });

  it('modelo Osklen sem APOIO e sem CORTE_DUBLAGEM (e ordem prévia sem LABORATORIO): insere LABORATORIO do banco e agrupa Couro + Ponte + Lectra em paralelo na mesma ordem', async () => {
    const ordemId = '99999999-9999-4999-8999-444444444444';
    const modeloId = '77777777-7777-4777-8777-444444444444';
    const ordemObj: any = {
      id: ordemId,
      modeloId,
      plantaId: PLANTA_SEST,
      status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      possuiCaixaTeste: false,
      liberadoProducao: false,
    };
    const rotasSalvas: any[] = [];

    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn(async () => ordemObj),
            save: vi.fn(async (o: any) => Object.assign(ordemObj, o)),
          };
        }
        if (entity === Peca) {
          return {
            find: vi.fn(async () => [
              { id: 'p-1', modeloId, catalogoPecaId: CAT_PECA_026.id, setorCorteOpcaoId: null },
              { id: 'p-2', modeloId, catalogoPecaId: CAT_PECA_027.id, setorCorteOpcaoId: null },
              { id: 'p-3', modeloId, catalogoPecaId: CAT_PECA_050.id, setorCorteOpcaoId: null },
            ]),
            save: vi.fn(async (items: any[]) => items),
          };
        }
        if (entity === ConfigOpcao) {
          return {
            createQueryBuilder: vi.fn(() => {
              let slug = '';
              let idsFilter: string[] | null = null;
              const qb: any = {
                innerJoin: vi.fn().mockReturnThis(),
                where: vi.fn((_sql: string, params: any) => {
                  if (params?.slug) slug = params.slug;
                  if (params?.opcaoIds) idsFilter = params.opcaoIds;
                  return qb;
                }),
                andWhere: vi.fn((_sql: string, params: any) => {
                  if (params?.slug) slug = params.slug;
                  if (params?.opcaoIds) idsFilter = params.opcaoIds;
                  return qb;
                }),
                getMany: vi.fn(async () => {
                  if (slug === 'setor_tipo') {
                    return [
                      { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
                      { id: 't-nav', valor: 'NAVALHA', ativo: true },
                      { id: 't-dub', valor: 'CORTE_DUBLAGEM', ativo: true },
                      { id: 't-couro', valor: 'CORTE_COURO', ativo: true },
                      { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
                      { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
                      { id: 't-cost', valor: 'COSTURA', ativo: true },
                      { id: 't-mont', valor: 'MONTAGEM', ativo: true },
                      { id: 't-lab', valor: 'LABORATORIO', ativo: true },
                    ];
                  }
                  const subsetores = [SUBSETOR_LECTRA, SUBSETOR_PONTE, SUBSETOR_COURO];
                  return idsFilter ? subsetores.filter((s) => idsFilter!.includes(s.id)) : subsetores;
                }),
              };
              return qb;
            }),
          };
        }
        if (entity === Setor) {
          const allSetores = [
            SETOR_ALMOX,
            SETOR_NAVALHA,
            SETOR_CORTE_DUBLAGEM,
            SETOR_CORTE_COURO,
            SETOR_CORTE_PONTE,
            SETOR_CORTE_LECTRA,
            SETOR_APOIO,
            SETOR_COSTURA,
            SETOR_MONTAGEM,
            SETOR_LABORATORIO,
          ];
          return {
            find: vi.fn(async ({ where }: any = {}) => {
              let res = allSetores;
              const tipoIds: string[] | undefined = where?.tipoOpcaoId?._value;
              if (tipoIds) res = res.filter((s) => tipoIds.includes(s.tipoOpcaoId));
              return res;
            }),
          };
        }
        if (entity === RotaModelo) {
          return {
            createQueryBuilder: vi.fn(() => ({
              select: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              getRawOne: vi.fn(async () => ({ versao: '1' })),
            })),
            create: vi.fn((d: any) => d),
            save: vi.fn(async (items: any[]) => {
              rotasSalvas.push(...items);
              return items;
            }),
          };
        }
        if (entity === Modelo) {
          return { update: vi.fn(async () => ({ affected: 1 })) };
        }
        throw new Error(`Unexpected repo: ${entity?.name}`);
      }),
    };

    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));
    (getPersistedModelRoute as any).mockResolvedValue({
      versao: 1,
      // Ordem prévia sem LABORATORIO, sem APOIO e sem CORTE_DUBLAGEM
      etapas: [
        { setorId: SETOR_ALMOX.id, ordem: 1, slaAlvoMin: 95, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, setor: SETOR_ALMOX },
        { setorId: SETOR_NAVALHA.id, ordem: 1, slaAlvoMin: 210, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, setor: SETOR_NAVALHA },
        { setorId: SETOR_COSTURA.id, ordem: 2, slaAlvoMin: 510, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_COSTURA },
        { setorId: SETOR_MONTAGEM.id, ordem: 3, slaAlvoMin: 530, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_MONTAGEM },
      ],
    });

    const res = await loteService.finalizarConfiguracaoModelagem(
      ordemId,
      {
        possuiCaixaTeste: false,
        pecas: [
          { id: 'p-1', setorCorteOpcaoId: SUBSETOR_COURO.id },
          { id: 'p-2', setorCorteOpcaoId: SUBSETOR_PONTE.id },
          { id: 'p-3', setorCorteOpcaoId: SUBSETOR_LECTRA.id },
        ],
      },
      PLANTA_SEST,
      false,
      { usuarioId: USER_MOD_ID },
    );

    const setorIds = rotasSalvas.map((r) => r.setorId);
    expect(setorIds).not.toContain(SETOR_CORTE_DUBLAGEM.id);
    expect(setorIds).not.toContain(SETOR_APOIO.id);
    expect(setorIds).toContain(SETOR_LABORATORIO.id);

    const cutStages = rotasSalvas.filter((r) =>
      [SETOR_CORTE_COURO.id, SETOR_CORTE_PONTE.id, SETOR_CORTE_LECTRA.id].includes(r.setorId),
    );
    expect(cutStages).toHaveLength(3);
    expect(new Set(cutStages.map((c) => c.ordem)).size).toBe(1);
    expect(cutStages.every((c) => c.tipoExecucao === TipoExecucao.PARALELO)).toBe(true);

    const labStage = rotasSalvas.find((r) => r.setorId === SETOR_LABORATORIO.id)!;
    expect(labStage.slaAlvoMin).toBe(SETOR_LABORATORIO.slaPadraoMin);
    expect(labStage.ordem).toBeGreaterThan(rotasSalvas.find((r) => r.setorId === SETOR_MONTAGEM.id)!.ordem);
    expect(res.rotaSnapshot?.etapas.map((e) => e.setorId)).toEqual(setorIds);
    expect(garantirTicketsSetorDaOrdem).toHaveBeenCalledWith(manager, res);
  });

  it('modelo com PREN/FUSE e material dublado (DUBAHIA/C/ESP) inclui APOIO e CORTE_DUBLAGEM na importação e os preserva na finalização com corte paralelo', async () => {
    const csvComDublagemEApoio = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'NK-DUB-01;REF-D1;TENIS NIKE DUBLADO;PRETO;10;CORTE;FORRO C/ESP DUBAHIA;PÇ 2026;',
      'NK-DUB-01;REF-D1;TENIS NIKE DUBLADO;PRETO;10;CORTE;GASPEA;PÇ 2027;',
      'NK-DUB-01;REF-D1;TENIS NIKE DUBLADO;PRETO;20;PREN/FUSE;APLICACAO FUSE;;',
      'NK-DUB-01;REF-D1;TENIS NIKE DUBLADO;PRETO;30;COSTURA;COSTURA;;',
      'NK-DUB-01;REF-D1;TENIS NIKE DUBLADO;PRETO;40;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const dbState = { modelos: [] as any[], pecas: [] as any[], rotas: [] as any[], ordens: [] as any[] };
    const setorMap = new Map(
      [
        SETOR_ALMOX,
        SETOR_NAVALHA,
        SETOR_CORTE_DUBLAGEM,
        SETOR_CORTE_COURO,
        SETOR_CORTE_PONTE,
        SETOR_CORTE_LECTRA,
        SETOR_APOIO,
        SETOR_COSTURA,
        SETOR_MONTAGEM,
        SETOR_LABORATORIO,
      ].map((s) => [s.id, s]),
    );
    const allSetores = Array.from(setorMap.values());

    let pecaSeq = 0;
    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Planta) return { findOne: vi.fn(async () => ({ id: PLANTA_SEST, nome: 'SEST', ativo: true })) };
        if (entity === Marca) {
          return {
            findOne: vi.fn(async () => ({ id: MARCA_NIKE_ID, nome: 'NIKE', ativo: true })),
            find: vi.fn(async () => [{ id: MARCA_NIKE_ID, nome: 'NIKE', ativo: true }]),
          };
        }
        if (entity === Modelo) {
          return {
            findOne: vi.fn(async ({ where }: any) =>
              where?.codigoProduto
                ? dbState.modelos.find((m) => m.codigoProduto === where.codigoProduto) ?? null
                : dbState.modelos.find((m) => m.id === where?.id) ?? null,
            ),
            create: vi.fn((d: any) => ({ id: '77777777-7777-4777-8777-555555555555', ...d })),
            save: vi.fn(async (m: any) => {
              dbState.modelos.push(m);
              return m;
            }),
            update: vi.fn(async () => ({ affected: 1 })),
          };
        }
        if (entity === CatalogoPeca) return { find: vi.fn(async () => [CAT_PECA_026, CAT_PECA_027]) };
        if (entity === ConfigOpcao) {
          return {
            createQueryBuilder: vi.fn(() => {
              let slug = '';
              let idsFilter: string[] | null = null;
              const qb: any = {
                innerJoin: vi.fn().mockReturnThis(),
                where: vi.fn((_s: string, p: any) => {
                  if (p?.slug) slug = p.slug;
                  if (p?.opcaoIds) idsFilter = p.opcaoIds;
                  return qb;
                }),
                andWhere: vi.fn((_s: string, p: any) => {
                  if (p?.slug) slug = p.slug;
                  if (p?.opcaoIds) idsFilter = p.opcaoIds;
                  if (p?.opcoesCorteIds) idsFilter = p.opcoesCorteIds;
                  return qb;
                }),
                orderBy: vi.fn().mockReturnThis(),
                getMany: vi.fn(async () => {
                  if (slug === 'setor_tipo') {
                    return [
                      { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
                      { id: 't-nav', valor: 'NAVALHA', ativo: true },
                      { id: 't-dub', valor: 'CORTE_DUBLAGEM', ativo: true },
                      { id: 't-couro', valor: 'CORTE_COURO', ativo: true },
                      { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
                      { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
                      { id: 't-apoio', valor: 'APOIO', ativo: true },
                      { id: 't-cost', valor: 'COSTURA', ativo: true },
                      { id: 't-mont', valor: 'MONTAGEM', ativo: true },
                      { id: 't-lab', valor: 'LABORATORIO', ativo: true },
                    ];
                  }
                  const sub = [SUBSETOR_LECTRA, SUBSETOR_PONTE, SUBSETOR_COURO];
                  return idsFilter ? sub.filter((x) => idsFilter!.includes(x.id)) : sub;
                }),
              };
              return qb;
            }),
          };
        }
        if (entity === Setor) {
          return {
            findOne: vi.fn(async ({ where }: any) =>
              allSetores.find((s) => s.tipoOpcaoId === where?.tipoOpcaoId) ?? null,
            ),
            find: vi.fn(async ({ where }: any = {}) => {
              const ids: string[] | undefined = where?.id?._value;
              const tipoIds: string[] | undefined = where?.tipoOpcaoId?._value;
              let res = allSetores;
              if (ids) res = res.filter((s) => ids.includes(s.id));
              if (tipoIds) res = res.filter((s) => tipoIds.includes(s.tipoOpcaoId));
              return res;
            }),
          };
        }
        if (entity === Peca) {
          return {
            find: vi.fn(async () => dbState.pecas),
            create: vi.fn((d: any) => ({ id: `peca-dub-${++pecaSeq}`, ...d })),
            save: vi.fn(async (items: any[]) => {
              for (const it of items) {
                const idx = dbState.pecas.findIndex((p) => p.id === it.id);
                if (idx >= 0) dbState.pecas[idx] = it;
                else dbState.pecas.push(it);
              }
              return items;
            }),
          };
        }
        if (entity === RotaModelo) {
          return {
            createQueryBuilder: vi.fn(() => ({
              select: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              getRawOne: vi.fn(async () => ({ versao: String(dbState.rotas.reduce((m, r) => Math.max(m, r.versao || 0), 0)) })),
            })),
            create: vi.fn((d: any) => ({ id: `rota-${d.versao}-${d.setorId}`, ...d })),
            save: vi.fn(async (items: any[]) => {
              dbState.rotas.push(...items);
              return items;
            }),
          };
        }
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn(async ({ where }: any) =>
              where?.id ? dbState.ordens.find((o) => o.id === where.id) ?? null : null,
            ),
            create: vi.fn((d: any) => ({ id: '99999999-9999-4999-8999-555555555555', ...d })),
            save: vi.fn(async (o: any) => {
              const idx = dbState.ordens.findIndex((x) => x.id === o.id);
              if (idx >= 0) dbState.ordens[idx] = o;
              else dbState.ordens.push(o);
              return o;
            }),
          };
        }
        if (entity === AuditLog) return { create: vi.fn((x: any) => x), save: vi.fn(async () => []) };
        throw new Error(`Unexpected repo: ${entity?.name}`);
      }),
    };

    (AppDataSource as any).manager = manager;
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));
    (getPersistedModelRoute as any).mockImplementation(async () => ({
      versao: 1,
      etapas: dbState.rotas.filter((r) => r.versao === 1).map((r) => ({ ...r, setor: setorMap.get(r.setorId) })),
    }));

    const importado = await fichaService.importarDeCsv(
      { csvBuffer: csvComDublagemEApoio, plantaId: PLANTA_SEST },
      { usuarioId: USER_PCP_ID, plantaId: PLANTA_SEST },
    );

    const ordemCriada = await loteService.criarOrdemPcp(
      { modeloId: importado.modelo.id, plantaId: PLANTA_SEST, dataCorte: '2026-12-20' },
      { userId: USER_PCP_ID, perfilId: 'pcp', plantaId: PLANTA_SEST },
      false,
    );

    const ordemFinalizada = await loteService.finalizarConfiguracaoModelagem(
      ordemCriada.id,
      {
        possuiCaixaTeste: true,
        pecas: [
          { id: dbState.pecas[0].id, setorCorteOpcaoId: SUBSETOR_COURO.id },
          { id: dbState.pecas[1].id, setorCorteOpcaoId: SUBSETOR_PONTE.id },
        ],
      },
      PLANTA_SEST,
      false,
      { usuarioId: USER_MOD_ID },
    );

    const snapshotSetorIds = ordemFinalizada.rotaSnapshot!.etapas.map((e) => e.setorId);
    expect(snapshotSetorIds).toEqual([
      SETOR_ALMOX.id,
      SETOR_NAVALHA.id,
      SETOR_CORTE_DUBLAGEM.id,
      SETOR_CORTE_PONTE.id,
      SETOR_CORTE_COURO.id,
      SETOR_APOIO.id,
      SETOR_COSTURA.id,
      SETOR_MONTAGEM.id,
      SETOR_LABORATORIO.id,
    ]);
    const cutEtapas = ordemFinalizada.rotaSnapshot!.etapas.filter((e) =>
      [SETOR_CORTE_PONTE.id, SETOR_CORTE_COURO.id].includes(e.setorId),
    );
    expect(new Set(cutEtapas.map((e) => e.ordem)).size).toBe(1);
    expect(cutEtapas.every((e) => e.tipoExecucao === TipoExecucao.PARALELO)).toBe(true);
  });

  it('modelo com Pré-Fabricado e peças distribuídas em Lectra, Atom, Ponte e CN posiciona Corte Automático após Conferência Inicial (nunca agrupado com Pré-Fabricado) e aplica o mesmo SLA único em todos os 4 sub-setores', async () => {
    const csvPreFab = [
      'CTO_CODPRODUTO;CTO_PROESTRUT;CTO_NOMEPRODUTO;COR_NOME;PRC_SEQ;CTO_NOMEPROCESSO;CTO_NOMECOMPONENTE;CMP_OBS;FIC_OBS',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;10;CORTE;GASPEA;PÇ 2026;',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;10;CORTE;FORRO;PÇ 2027;',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;10;CORTE;LINGUETA;PÇ 2050;',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;10;CORTE;TRASEIRO;PÇ 2080;',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;20;COSTURA;COSTURA;;',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;30;PRE-FABRICADO;SOLA;;',
      'NK-PF-01;REF-PF1;TENIS NIKE PREFAB;PRETO;40;MONTAGEM;MONTAGEM;;',
    ].join('\n');

    const dbState = { modelos: [] as any[], pecas: [] as any[], rotas: [] as any[], ordens: [] as any[] };
    const allSetores = [
      SETOR_ALMOX,
      SETOR_NAVALHA,
      SETOR_CORTE_LECTRA,
      SETOR_CORTE_ATOM,
      SETOR_CORTE_PONTE,
      SETOR_CORTE_CN,
      SETOR_COSTURA,
      SETOR_PRE_FABRICADO,
      SETOR_MONTAGEM,
      SETOR_LABORATORIO,
    ];
    const setorMap = new Map(allSetores.map((s) => [s.id, s]));

    let pecaSeq = 0;
    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Planta) return { findOne: vi.fn(async () => ({ id: PLANTA_SEST, nome: 'SEST', ativo: true })) };
        if (entity === Marca) {
          return {
            findOne: vi.fn(async () => ({ id: MARCA_NIKE_ID, nome: 'NIKE', ativo: true })),
            find: vi.fn(async () => [{ id: MARCA_NIKE_ID, nome: 'NIKE', ativo: true }]),
          };
        }
        if (entity === Modelo) {
          return {
            findOne: vi.fn(async ({ where }: any) =>
              where?.codigoProduto
                ? dbState.modelos.find((m) => m.codigoProduto === where.codigoProduto) ?? null
                : dbState.modelos.find((m) => m.id === where?.id) ?? null,
            ),
            create: vi.fn((d: any) => ({ id: '77777777-7777-4777-8777-666666666666', ...d })),
            save: vi.fn(async (m: any) => {
              dbState.modelos.push(m);
              return m;
            }),
            update: vi.fn(async () => ({ affected: 1 })),
          };
        }
        if (entity === CatalogoPeca) {
          return {
            find: vi.fn(async () => [CAT_PECA_026, CAT_PECA_027, CAT_PECA_050, CAT_PECA_080]),
          };
        }
        if (entity === ConfigOpcao) {
          return {
            createQueryBuilder: vi.fn(() => {
              let slug = '';
              let idsFilter: string[] | null = null;
              const qb: any = {
                innerJoin: vi.fn().mockReturnThis(),
                where: vi.fn((_s: string, p: any) => {
                  if (p?.slug) slug = p.slug;
                  if (p?.opcaoIds) idsFilter = p.opcaoIds;
                  return qb;
                }),
                andWhere: vi.fn((_s: string, p: any) => {
                  if (p?.slug) slug = p.slug;
                  if (p?.opcaoIds) idsFilter = p.opcaoIds;
                  if (p?.opcoesCorteIds) idsFilter = p.opcoesCorteIds;
                  return qb;
                }),
                orderBy: vi.fn().mockReturnThis(),
                getMany: vi.fn(async () => {
                  if (slug === 'setor_tipo') {
                    return [
                      { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
                      { id: 't-nav', valor: 'NAVALHA', ativo: true },
                      { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
                      { id: 't-atom', valor: 'CORTE_ATOM', ativo: true },
                      { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
                      { id: 't-cn', valor: 'CORTE_CN', ativo: true },
                      { id: 't-cost', valor: 'COSTURA', ativo: true },
                      { id: 't-prefab', valor: 'PRE_FABRICADO', ativo: true },
                      { id: 't-mont', valor: 'MONTAGEM', ativo: true },
                      { id: 't-lab', valor: 'LABORATORIO', ativo: true },
                    ];
                  }
                  const sub = [SUBSETOR_LECTRA, SUBSETOR_ATOM, SUBSETOR_PONTE, SUBSETOR_CN];
                  return idsFilter ? sub.filter((x) => idsFilter!.includes(x.id)) : sub;
                }),
              };
              return qb;
            }),
          };
        }
        if (entity === Setor) {
          return {
            findOne: vi.fn(async ({ where }: any) =>
              allSetores.find((s) => s.tipoOpcaoId === where?.tipoOpcaoId) ?? null,
            ),
            find: vi.fn(async ({ where }: any = {}) => {
              const ids: string[] | undefined = where?.id?._value;
              const tipoIds: string[] | undefined = where?.tipoOpcaoId?._value;
              let res = allSetores;
              if (ids) res = res.filter((s) => ids.includes(s.id));
              if (tipoIds) res = res.filter((s) => tipoIds.includes(s.tipoOpcaoId));
              return res;
            }),
          };
        }
        if (entity === Peca) {
          return {
            find: vi.fn(async () => dbState.pecas),
            create: vi.fn((d: any) => ({ id: `peca-pf-${++pecaSeq}`, ...d })),
            save: vi.fn(async (items: any[]) => {
              for (const it of items) {
                const idx = dbState.pecas.findIndex((p) => p.id === it.id);
                if (idx >= 0) dbState.pecas[idx] = it;
                else dbState.pecas.push(it);
              }
              return items;
            }),
          };
        }
        if (entity === RotaModelo) {
          return {
            createQueryBuilder: vi.fn(() => ({
              select: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              getRawOne: vi.fn(async () => ({
                versao: String(dbState.rotas.reduce((m, r) => Math.max(m, r.versao || 0), 0)),
              })),
            })),
            create: vi.fn((d: any) => ({ id: `rota-${d.versao}-${d.setorId}`, ...d })),
            save: vi.fn(async (items: any[]) => {
              dbState.rotas.push(...items);
              return items;
            }),
          };
        }
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn(async ({ where }: any) =>
              where?.id ? dbState.ordens.find((o) => o.id === where.id) ?? null : null,
            ),
            create: vi.fn((d: any) => ({ id: '99999999-9999-4999-8999-666666666666', ...d })),
            save: vi.fn(async (o: any) => {
              const idx = dbState.ordens.findIndex((x) => x.id === o.id);
              if (idx >= 0) dbState.ordens[idx] = o;
              else dbState.ordens.push(o);
              return o;
            }),
          };
        }
        if (entity === AuditLog) return { create: vi.fn((x: any) => x), save: vi.fn(async () => []) };
        throw new Error(`Unexpected repo: ${entity?.name}`);
      }),
    };

    (AppDataSource as any).manager = manager;
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));
    (getPersistedModelRoute as any).mockImplementation(async () => ({
      versao: 1,
      etapas: dbState.rotas.filter((r) => r.versao === 1).map((r) => ({ ...r, setor: setorMap.get(r.setorId) })),
    }));

    const importado = await fichaService.importarDeCsv(
      {
        csvBuffer: csvPreFab,
        plantaId: PLANTA_SEST,
        slasPorSetor: { CORTE_AUTOMATICO_PENDENTE: 300 },
      },
      { usuarioId: USER_PCP_ID, plantaId: PLANTA_SEST },
    );

    expect(importado.slaCorteAutomaticoMin).toBe(300);
    expect(dbState.pecas.every((p) => p.setorCorteOpcaoId === null)).toBe(true);

    const ordemCriada = await loteService.criarOrdemPcp(
      { modeloId: importado.modelo.id, plantaId: PLANTA_SEST, dataCorte: '2026-12-20' },
      { userId: USER_PCP_ID, perfilId: 'pcp', plantaId: PLANTA_SEST },
      false,
    );

    expect(ordemCriada.slasPorSetor).toEqual({ CORTE_AUTOMATICO: 300 });

    const ordemFinalizada = await loteService.finalizarConfiguracaoModelagem(
      ordemCriada.id,
      {
        possuiCaixaTeste: true,
        pecas: [
          { id: dbState.pecas[0].id, setorCorteOpcaoId: SUBSETOR_LECTRA.id },
          { id: dbState.pecas[1].id, setorCorteOpcaoId: SUBSETOR_ATOM.id },
          { id: dbState.pecas[2].id, setorCorteOpcaoId: SUBSETOR_PONTE.id },
          { id: dbState.pecas[3].id, setorCorteOpcaoId: SUBSETOR_CN.id },
        ],
      },
      PLANTA_SEST,
      false,
      { usuarioId: USER_MOD_ID },
    );

    const etapasSnapshot = ordemFinalizada.rotaSnapshot!.etapas;
    expect(etapasSnapshot.map((e) => ({ setorId: e.setorId, ordem: e.ordem, tipoExecucao: e.tipoExecucao }))).toEqual([
      { setorId: SETOR_ALMOX.id, ordem: 1, tipoExecucao: TipoExecucao.PARALELO },
      { setorId: SETOR_NAVALHA.id, ordem: 1, tipoExecucao: TipoExecucao.PARALELO },
      { setorId: SETOR_CORTE_PONTE.id, ordem: 2, tipoExecucao: TipoExecucao.PARALELO },
      { setorId: SETOR_CORTE_LECTRA.id, ordem: 2, tipoExecucao: TipoExecucao.PARALELO },
      { setorId: SETOR_CORTE_ATOM.id, ordem: 2, tipoExecucao: TipoExecucao.PARALELO },
      { setorId: SETOR_CORTE_CN.id, ordem: 2, tipoExecucao: TipoExecucao.PARALELO },
      { setorId: SETOR_COSTURA.id, ordem: 3, tipoExecucao: TipoExecucao.SEQUENCIAL },
      { setorId: SETOR_PRE_FABRICADO.id, ordem: 4, tipoExecucao: TipoExecucao.SEQUENCIAL },
      { setorId: SETOR_MONTAGEM.id, ordem: 5, tipoExecucao: TipoExecucao.SEQUENCIAL },
      { setorId: SETOR_LABORATORIO.id, ordem: 6, tipoExecucao: TipoExecucao.SEQUENCIAL },
    ]);

    const rotasV2 = dbState.rotas.filter((r) => r.versao === 2);
    const cutIds = [SETOR_CORTE_LECTRA.id, SETOR_CORTE_ATOM.id, SETOR_CORTE_PONTE.id, SETOR_CORTE_CN.id];
    for (const cutId of cutIds) {
      expect(rotasV2.find((r) => r.setorId === cutId)?.slaAlvoMin).toBe(300);
      expect(ordemFinalizada.slasPorSetor?.[cutId]).toBe(300);
      expect(ordemFinalizada.rotaSnapshot?.slasPorSetor?.[cutId]).toBe(300);
    }
    expect(ordemFinalizada.slasPorSetor?.CORTE_AUTOMATICO).toBe(300);
    expect(ordemFinalizada.rotaSnapshot?.slasPorSetor?.CORTE_AUTOMATICO).toBe(300);
    expect(validateRouteIntegrity).toHaveBeenCalled();
    expect(garantirTicketsSetorDaOrdem).toHaveBeenCalledWith(manager, ordemFinalizada);
  });

  it('vincula peças em Atom, Lectra, Ponte, Couro, Laser e Balancim simultaneamente e finaliza Modelagem com rotaSnapshot e tickets sem erro', async () => {
    const SUBSETOR_LASER = { id: '44444444-4444-4444-8444-666666666666', valor: 'Laser', label: 'Corte Laser', ordem: 6, ativo: true };
    const SUBSETOR_BALANCIM = { id: '44444444-4444-4444-8444-777777777777', valor: 'Balancim', label: 'Balancim', ordem: 7, ativo: true };
    const SETOR_CORTE_LASER = {
      id: '66666666-6666-4666-8666-000000000007',
      plantaId: PLANTA_SEST,
      nome: 'Corte Laser',
      tipoOpcaoId: 't-laser',
      ordemFluxo: 5,
      isCondicional: true,
      slaPadraoMin: 1440,
      ativo: true,
    };
    const SETOR_CORTE_BALANCIM = {
      id: '66666666-6666-4666-8666-000000000008',
      plantaId: PLANTA_SEST,
      nome: 'Corte Balancim',
      tipoOpcaoId: 't-balancim',
      ordemFluxo: 5,
      isCondicional: true,
      slaPadraoMin: 1440,
      ativo: true,
    };

    const allSetores = [
      SETOR_ALMOX,
      SETOR_NAVALHA,
      SETOR_CORTE_PONTE,
      SETOR_CORTE_LECTRA,
      SETOR_CORTE_ATOM,
      SETOR_CORTE_COURO,
      SETOR_CORTE_LASER,
      SETOR_CORTE_BALANCIM,
      SETOR_COSTURA,
      SETOR_MONTAGEM,
      SETOR_LABORATORIO,
    ];

    const ordemId = '99999999-9999-4999-8999-777777777777';
    const modeloId = '77777777-7777-4777-8777-777777777777';
    const pecas = [
      { id: 'p-atom', modeloId, catalogoPecaId: 'cat-1', nome: 'Gáspea', setorCorteOpcaoId: null },
      { id: 'p-lectra', modeloId, catalogoPecaId: 'cat-2', nome: 'Forro', setorCorteOpcaoId: null },
      { id: 'p-ponte', modeloId, catalogoPecaId: 'cat-3', nome: 'Lingueta', setorCorteOpcaoId: null },
      { id: 'p-couro', modeloId, catalogoPecaId: 'cat-4', nome: 'Traseiro', setorCorteOpcaoId: null },
      { id: 'p-laser', modeloId, catalogoPecaId: 'cat-5', nome: 'Detalhe', setorCorteOpcaoId: null },
      { id: 'p-balancim', modeloId, catalogoPecaId: 'cat-6', nome: 'Palmilha', setorCorteOpcaoId: null },
    ];
    const ordemDb: any = {
      id: ordemId,
      modeloId,
      plantaId: PLANTA_SEST,
      status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
      possuiCaixaTeste: null,
      slasPorSetor: { CORTE_AUTOMATICO: 360 },
    };
    const rotasSalvas: any[] = [];

    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn(async () => ordemDb),
            save: vi.fn(async (o: any) => o),
          };
        }
        if (entity === Peca) {
          return {
            find: vi.fn(async () => pecas),
            save: vi.fn(async (items: any[]) => items),
          };
        }
        if (entity === ConfigOpcao) {
          return {
            createQueryBuilder: vi.fn(() => {
              let slug = '';
              let idsFilter: string[] | null = null;
              const qb: any = {
                innerJoin: vi.fn().mockReturnThis(),
                where: vi.fn((_s: string, p: any) => {
                  if (p?.slug) slug = p.slug;
                  if (p?.opcaoIds) idsFilter = p.opcaoIds;
                  return qb;
                }),
                andWhere: vi.fn((_s: string, p: any) => {
                  if (p?.slug) slug = p.slug;
                  if (p?.opcaoIds) idsFilter = p.opcaoIds;
                  return qb;
                }),
                getMany: vi.fn(async () => {
                  if (slug === 'setor_tipo') {
                    return [
                      { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
                      { id: 't-nav', valor: 'NAVALHA', ativo: true },
                      { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
                      { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
                      { id: 't-atom', valor: 'CORTE_ATOM', ativo: true },
                      { id: 't-couro', valor: 'CORTE_COURO', ativo: true },
                      { id: 't-laser', valor: 'CORTE_LASER', ativo: true },
                      { id: 't-balancim', valor: 'CORTE_BALANCIM', ativo: true },
                      { id: 't-cost', valor: 'COSTURA', ativo: true },
                      { id: 't-mont', valor: 'MONTAGEM', ativo: true },
                      { id: 't-lab', valor: 'LABORATORIO', ativo: true },
                    ];
                  }
                  const subs = [
                    SUBSETOR_ATOM,
                    SUBSETOR_LECTRA,
                    SUBSETOR_PONTE,
                    SUBSETOR_COURO,
                    SUBSETOR_LASER,
                    SUBSETOR_BALANCIM,
                  ];
                  return idsFilter ? subs.filter((s) => idsFilter!.includes(s.id)) : subs;
                }),
              };
              return qb;
            }),
          };
        }
        if (entity === Setor) {
          return {
            find: vi.fn(async () => allSetores),
          };
        }
        if (entity === RotaModelo) {
          return {
            createQueryBuilder: vi.fn(() => ({
              select: vi.fn().mockReturnThis(),
              where: vi.fn().mockReturnThis(),
              getRawOne: vi.fn(async () => ({ versao: '1' })),
            })),
            create: vi.fn((d: any) => d),
            save: vi.fn(async (items: any[]) => {
              rotasSalvas.push(...items);
              return items;
            }),
          };
        }
        if (entity === Modelo) {
          return { update: vi.fn(async () => ({ affected: 1 })) };
        }
        throw new Error(`Unexpected repo: ${entity?.name}`);
      }),
    };

    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));
    (getPersistedModelRoute as any).mockResolvedValue({
      versao: 1,
      etapas: [
        { setorId: SETOR_ALMOX.id, ordem: 1, slaAlvoMin: 95, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, setor: SETOR_ALMOX },
        { setorId: SETOR_NAVALHA.id, ordem: 1, slaAlvoMin: 210, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, setor: SETOR_NAVALHA },
        { setorId: SETOR_COSTURA.id, ordem: 2, slaAlvoMin: 510, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_COSTURA },
        { setorId: SETOR_MONTAGEM.id, ordem: 3, slaAlvoMin: 530, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_MONTAGEM },
        { setorId: SETOR_LABORATORIO.id, ordem: 4, slaAlvoMin: 360, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, setor: SETOR_LABORATORIO },
      ],
    });

    const res = await loteService.finalizarConfiguracaoModelagem(
      ordemId,
      {
        possuiCaixaTeste: true,
        pecas: [
          { id: 'p-atom', setorCorteOpcaoId: SUBSETOR_ATOM.id },
          { id: 'p-lectra', setorCorteOpcaoId: SUBSETOR_LECTRA.id },
          { id: 'p-ponte', setorCorteOpcaoId: SUBSETOR_PONTE.id },
          { id: 'p-couro', setorCorteOpcaoId: SUBSETOR_COURO.id },
          { id: 'p-laser', setorCorteOpcaoId: SUBSETOR_LASER.id },
          { id: 'p-balancim', setorCorteOpcaoId: SUBSETOR_BALANCIM.id },
        ],
      },
      PLANTA_SEST,
      false,
      { usuarioId: USER_MOD_ID },
    );

    const cutIds = [
      SETOR_CORTE_PONTE.id,
      SETOR_CORTE_LECTRA.id,
      SETOR_CORTE_ATOM.id,
      SETOR_CORTE_COURO.id,
      SETOR_CORTE_LASER.id,
      SETOR_CORTE_BALANCIM.id,
    ];
    const cutSnapshotEtapas = res.rotaSnapshot!.etapas.filter((e) => cutIds.includes(e.setorId));
    expect(cutSnapshotEtapas).toHaveLength(6);
    expect(cutSnapshotEtapas.every((e) => e.ordem === 2 && e.tipoExecucao === TipoExecucao.PARALELO)).toBe(true);
    for (const cutId of cutIds) {
      expect(res.slasPorSetor?.[cutId]).toBe(360);
      expect(rotasSalvas.find((r) => r.setorId === cutId)?.slaAlvoMin).toBe(360);
    }
    expect(res.rotaSnapshot?.etapas.map((e) => e.setorId)).toEqual([
      SETOR_ALMOX.id,
      SETOR_NAVALHA.id,
      ...cutIds,
      SETOR_COSTURA.id,
      SETOR_MONTAGEM.id,
      SETOR_LABORATORIO.id,
    ]);
    expect(garantirTicketsSetorDaOrdem).toHaveBeenCalledWith(manager, res);
  });
});

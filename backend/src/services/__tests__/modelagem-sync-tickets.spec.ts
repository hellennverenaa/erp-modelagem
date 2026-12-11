import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { AuditLog } from '../../entities/AuditLog';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Modelo } from '../../entities/Modelo';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { Planta } from '../../entities/Planta';
import { TipoLote } from '../../entities/Rastreamento';
import { RotaModelo, TipoExecucao } from '../../entities/RotaModelo';
import { Setor } from '../../entities/Setor';
import { TicketSetor } from '../../entities/TicketSetor';
import { LoteCommandService } from '../lote-command.service';
import * as routeIntegrity from '../route-integrity.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    transaction: vi.fn(),
    getRepository: vi.fn(),
    manager: {},
  },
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

const PLANTA_ID = '11111111-1111-4111-8111-111111111111';
const MODELO_ID = '22222222-2222-4222-8222-222222222222';
const ORDEM_ID = '33333333-3333-4333-8333-333333333333';

const SUBSETOR_PONTE = {
  id: 'sub-ponte',
  valor: 'PONTE',
  label: 'Corte Ponte',
  ativo: true,
  categoria: { slug: 'subsetor_corte', ativo: true },
} as ConfigOpcao;

const SUBSETOR_LECTRA = {
  id: 'sub-lectra',
  valor: 'LECTRA',
  label: 'Corte Lectra',
  ativo: true,
  categoria: { slug: 'subsetor_corte', ativo: true },
} as ConfigOpcao;

const SUBSETOR_ATOM = {
  id: 'sub-atom',
  valor: 'ATOM',
  label: 'Corte Atom',
  ativo: true,
  categoria: { slug: 'subsetor_corte', ativo: true },
} as ConfigOpcao;

const SUBSETOR_COURO = {
  id: 'sub-couro',
  valor: 'COURO',
  label: 'Corte Couro',
  ativo: true,
  categoria: { slug: 'subsetor_corte', ativo: true },
} as ConfigOpcao;

const ALL_SUBSETORES = [SUBSETOR_PONTE, SUBSETOR_LECTRA, SUBSETOR_ATOM, SUBSETOR_COURO];

const TIPO_SETOR_OPCOES = [
  { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM', ativo: true },
  { id: 't-nav', valor: 'NAVALHA', ativo: true },
  { id: 't-dub', valor: 'CORTE_DUBLAGEM', ativo: true },
  { id: 't-ponte', valor: 'CORTE_PONTE', ativo: true },
  { id: 't-lectra', valor: 'CORTE_LECTRA', ativo: true },
  { id: 't-atom', valor: 'CORTE_ATOM', ativo: true },
  { id: 't-couro', valor: 'CORTE_COURO', ativo: true },
  { id: 't-apoio', valor: 'APOIO', ativo: true },
  { id: 't-cost', valor: 'COSTURA', ativo: true },
  { id: 't-mont', valor: 'MONTAGEM', ativo: true },
  { id: 't-lab', valor: 'LABORATORIO', ativo: true },
] as ConfigOpcao[];

const SETORES: Setor[] = [
  { id: 's-almox', plantaId: PLANTA_ID, nome: 'Almoxarifado da Modelagem', tipoOpcaoId: 't-almox', slaPadraoMin: 95, isCondicional: false, ativo: true },
  { id: 's-nav', plantaId: PLANTA_ID, nome: 'Navalha', tipoOpcaoId: 't-nav', slaPadraoMin: 210, isCondicional: false, ativo: true },
  { id: 's-dub', plantaId: PLANTA_ID, nome: 'Corte Dublagem', tipoOpcaoId: 't-dub', slaPadraoMin: 180, isCondicional: false, ativo: true },
  { id: 's-ponte', plantaId: PLANTA_ID, nome: 'Corte Ponte', tipoOpcaoId: 't-ponte', slaPadraoMin: 250, isCondicional: false, ativo: true },
  { id: 's-lectra', plantaId: PLANTA_ID, nome: 'Corte Lectra', tipoOpcaoId: 't-lectra', slaPadraoMin: 240, isCondicional: false, ativo: true },
  { id: 's-atom', plantaId: PLANTA_ID, nome: 'Corte Atom', tipoOpcaoId: 't-atom', slaPadraoMin: 270, isCondicional: false, ativo: true },
  { id: 's-couro', plantaId: PLANTA_ID, nome: 'Corte Couro', tipoOpcaoId: 't-couro', slaPadraoMin: 290, isCondicional: true, ativo: true },
  { id: 's-apoio', plantaId: PLANTA_ID, nome: 'Apoio', tipoOpcaoId: 't-apoio', slaPadraoMin: 250, isCondicional: false, ativo: true },
  { id: 's-cost', plantaId: PLANTA_ID, nome: 'Costura', tipoOpcaoId: 't-cost', slaPadraoMin: 510, isCondicional: false, ativo: true },
  { id: 's-mont', plantaId: PLANTA_ID, nome: 'Montagem', tipoOpcaoId: 't-mont', slaPadraoMin: 530, isCondicional: false, ativo: true },
  { id: 's-lab', plantaId: PLANTA_ID, nome: 'Laboratório', tipoOpcaoId: 't-lab', slaPadraoMin: 360, isCondicional: false, ativo: true },
] as Setor[];

function createInMemoryManager(possuiCaixaTesteInicial: boolean | null = null) {
  const setorPorId = new Map(SETORES.map((s) => [s.id, s]));

  const ordem: OrdemTeste = {
    id: ORDEM_ID,
    modeloId: MODELO_ID,
    plantaId: PLANTA_ID,
    codigoBarras: 'OT-SYNC-001',
    status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
    possuiCaixaTeste: possuiCaixaTesteInicial,
    liberadoProducao: false,
    rotaVersao: null,
    rotaSnapshot: null,
    slasPorSetor: null,
  } as OrdemTeste;

  const pecas: Peca[] = [
    { id: 'peca-1', modeloId: MODELO_ID, catalogoPecaId: 'cat-1', nome: 'GASPEA', setorCorteOpcaoId: SUBSETOR_LECTRA.id } as Peca,
    { id: 'peca-2', modeloId: MODELO_ID, catalogoPecaId: 'cat-2', nome: 'LINGUETA', setorCorteOpcaoId: SUBSETOR_LECTRA.id } as Peca,
    { id: 'peca-3', modeloId: MODELO_ID, catalogoPecaId: 'cat-3', nome: 'TRASEIRO', setorCorteOpcaoId: SUBSETOR_LECTRA.id } as Peca,
  ];

  // Rota inicial importada do CTORE002 com fallback Corte Lectra e SLAs personalizados em Costura (600) e Montagem (700)
  const rotas: RotaModelo[] = [
    { id: 'r-1', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-almox', ordem: 1, slaAlvoMin: 95, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-almox')! },
    { id: 'r-2', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-nav', ordem: 1, slaAlvoMin: 210, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-nav')! },
    { id: 'r-3', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-dub', ordem: 2, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-dub')! },
    { id: 'r-4', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-lectra', ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: TipoExecucao.PARALELO, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-lectra')! },
    { id: 'r-5', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-apoio', ordem: 4, slaAlvoMin: 250, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: true, versao: 1, setor: setorPorId.get('s-apoio')! },
    { id: 'r-6', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-cost', ordem: 5, slaAlvoMin: 600, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-cost')! },
    { id: 'r-7', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-mont', ordem: 6, slaAlvoMin: 700, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-mont')! },
    { id: 'r-8', modeloId: MODELO_ID, plantaId: PLANTA_ID, setorId: 's-lab', ordem: 7, slaAlvoMin: 360, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false, versao: 1, setor: setorPorId.get('s-lab')! },
  ] as RotaModelo[];

  const tickets: TicketSetor[] = [];
  const auditLogs: AuditLog[] = [];

  const manager: any = {
    __state: { ordem, pecas, rotas, tickets, auditLogs },
    getRepository: vi.fn((entity: any) => {
      if (entity === Planta) {
        return {
          findOne: vi.fn(async ({ where }: any) => (where?.id === PLANTA_ID ? { id: PLANTA_ID, ativo: true } : null)),
        };
      }
      if (entity === OrdemTeste) {
        return {
          findOne: vi.fn(async () => ordem),
          save: vi.fn(async (o: OrdemTeste) => Object.assign(ordem, o)),
        };
      }
      if (entity === Peca) {
        return {
          find: vi.fn(async () => pecas),
          save: vi.fn(async (items: Peca[]) => items),
        };
      }
      if (entity === ConfigOpcao) {
        const allOpcoes = [...ALL_SUBSETORES, ...TIPO_SETOR_OPCOES];
        return {
          find: vi.fn(async ({ where }: any) => {
            const ids: string[] | undefined = where?.id?._value;
            return ids ? allOpcoes.filter((o) => ids.includes(o.id)) : allOpcoes;
          }),
          createQueryBuilder: vi.fn(() => {
            let slugFilter: string | null = null;
            let idsFilter: string[] | null = null;
            let valoresFilter: string[] | null = null;
            const qb: any = {
              innerJoin: vi.fn().mockReturnThis(),
              where: vi.fn((_sql: string, params: any) => {
                if (params?.slug) slugFilter = params.slug;
                if (params?.opcaoIds) idsFilter = params.opcaoIds;
                if (params?.valores) valoresFilter = params.valores;
                return qb;
              }),
              andWhere: vi.fn((_sql: string, params: any) => {
                if (params?.slug) slugFilter = params.slug;
                if (params?.opcaoIds) idsFilter = params.opcaoIds;
                if (params?.valores) valoresFilter = params.valores;
                return qb;
              }),
              getMany: vi.fn(async () => {
                if (slugFilter === 'setor_tipo') {
                  return valoresFilter
                    ? TIPO_SETOR_OPCOES.filter((t) => valoresFilter!.includes(t.valor))
                    : TIPO_SETOR_OPCOES;
                }
                return idsFilter ? ALL_SUBSETORES.filter((s) => idsFilter!.includes(s.id)) : ALL_SUBSETORES;
              }),
            };
            return qb;
          }),
        };
      }
      if (entity === Setor) {
        return {
          find: vi.fn(async ({ where }: any) => {
            let res = SETORES.filter((s) => s.ativo);
            if (where?.plantaId) res = res.filter((s) => s.plantaId === where.plantaId);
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
          findOne: vi.fn(async () => {
            const maxVersao = rotas.reduce((max, r) => Math.max(max, r.versao || 1), 0);
            return maxVersao > 0 ? { versao: maxVersao } : null;
          }),
          find: vi.fn(async (opts?: any) => {
            const versaoFiltro = opts?.where?.versao;
            return versaoFiltro !== undefined
              ? rotas.filter((r) => (r.versao || 1) === versaoFiltro)
              : rotas;
          }),
          createQueryBuilder: vi.fn(() => ({
            select: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            getRawOne: vi.fn(async () => ({
              versao: String(rotas.reduce((max, r) => Math.max(max, r.versao || 1), 0)),
            })),
          })),
          create: vi.fn((d: any) => ({ id: `r-new-${Math.random()}`, ...d })),
          save: vi.fn(async (items: RotaModelo[]) => {
            for (const item of items) {
              rotas.push(item);
            }
            return items;
          }),
        };
      }
      if (entity === TicketSetor) {
        return {
          find: vi.fn(async () => tickets),
          create: vi.fn((d: any) => d),
          createQueryBuilder: vi.fn(() => ({
            insert: vi.fn().mockReturnThis(),
            values: vi.fn((vals: TicketSetor[]) => {
              tickets.push(...vals);
              return {
                orIgnore: vi.fn().mockReturnThis(),
                execute: vi.fn().mockResolvedValue(undefined),
              };
            }),
          })),
        };
      }
      if (entity === Modelo) {
        return {
          update: vi.fn().mockResolvedValue({ affected: 1 }),
        };
      }
      if (entity === AuditLog) {
        return {
          create: vi.fn((d: any) => d),
          save: vi.fn(async (d: any) => {
            auditLogs.push(d);
            return d;
          }),
        };
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    }),
  };

  return manager;
}

describe('Sincronização de sub-setores de corte, rotaSnapshot e tickets (Modelagem)', () => {
  const service = new LoteCommandService();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(routeIntegrity, 'lockModelConfiguration').mockResolvedValue(undefined);
  });

  it('substitui Corte Lectra provisório por Ponte + Atom + Couro, preserva Corte Dublagem e SLAs anteriores e gera tickets LOTE_PRINCIPAL + CAIXA_TESTE', async () => {
    const manager = createInMemoryManager();
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));

    const ordemFinalizada = await service.finalizarConfiguracaoModelagem(
      ORDEM_ID,
      {
        possuiCaixaTeste: true,
        pecas: [
          { id: 'peca-1', setorCorteOpcaoId: SUBSETOR_PONTE.id },
          { id: 'peca-2', setorCorteOpcaoId: SUBSETOR_ATOM.id },
          { id: 'peca-3', setorCorteOpcaoId: SUBSETOR_COURO.id },
        ],
      },
      PLANTA_ID,
      false,
      { usuarioId: 'usr-mod', ipAddress: '10.0.0.5' },
    );

    const { rotas, tickets } = manager.__state;
    const rotasV2 = rotas.filter((r: RotaModelo) => r.versao === 2);
    const setoresV2 = rotasV2.map((r: RotaModelo) => r.setorId);

    // Rota v2 contém Corte Dublagem + Ponte + Atom + Couro (e NÃO contém Corte Lectra)
    expect(setoresV2).toEqual([
      's-almox',
      's-nav',
      's-dub',
      's-ponte',
      's-atom',
      's-couro',
      's-apoio',
      's-cost',
      's-mont',
      's-lab',
    ]);
    expect(setoresV2).not.toContain('s-lectra');

    // SLAs já configurados na importação (Costura 600, Montagem 700) são preservados;
    // novos sub-setores de corte usam slaPadraoMin do banco (250, 270, 290)
    expect(ordemFinalizada.rotaVersao).toBe(2);
    expect(ordemFinalizada.slasPorSetor).toEqual({
      's-almox': 95,
      's-nav': 210,
      's-dub': 180,
      's-ponte': 250,
      's-atom': 270,
      's-couro': 290,
      's-apoio': 250,
      's-cost': 600,
      's-mont': 700,
      's-lab': 360,
    });
    expect(ordemFinalizada.rotaSnapshot?.etapas.map((e) => e.setorId)).toEqual(setoresV2);

    // 10 setores * 2 tipos de lote (LOTE_PRINCIPAL + CAIXA_TESTE) = 20 tickets
    expect(ordemFinalizada.possuiCaixaTeste).toBe(true);
    expect(tickets).toHaveLength(20);
    expect(tickets.filter((t: TicketSetor) => t.tipoLote === TipoLote.LOTE_PRINCIPAL).map((t: TicketSetor) => t.setorId)).toEqual(setoresV2);
    expect(tickets.filter((t: TicketSetor) => t.tipoLote === TipoLote.CAIXA_TESTE).map((t: TicketSetor) => t.setorId)).toEqual(setoresV2);
    expect(tickets.every((t: TicketSetor) => /^(LP|CX)-[A-Z0-9]{6}-E\d+-[A-Z0-9]{3}$/.test(t.codigoBarras))).toBe(true);
    expect(new Set(tickets.map((t: TicketSetor) => t.codigoBarras)).size).toBe(20);
  });

  it('gera apenas tickets LOTE_PRINCIPAL quando possuiCaixaTeste é false', async () => {
    const manager = createInMemoryManager();
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb(manager));

    const ordemFinalizada = await service.finalizarConfiguracaoModelagem(
      ORDEM_ID,
      {
        possuiCaixaTeste: false,
        pecas: [
          { id: 'peca-1', setorCorteOpcaoId: SUBSETOR_PONTE.id },
          { id: 'peca-2', setorCorteOpcaoId: SUBSETOR_PONTE.id },
          { id: 'peca-3', setorCorteOpcaoId: SUBSETOR_COURO.id },
        ],
      },
      PLANTA_ID,
      false,
      { usuarioId: 'usr-mod', ipAddress: '10.0.0.5' },
    );

    const { tickets } = manager.__state;
    // 9 setores (almox, nav, dub, ponte, couro, apoio, cost, mont, lab) * 1 tipo (LOTE_PRINCIPAL) = 9 tickets
    expect(ordemFinalizada.possuiCaixaTeste).toBe(false);
    expect(tickets).toHaveLength(9);
    expect(tickets.every((t: TicketSetor) => t.tipoLote === TipoLote.LOTE_PRINCIPAL)).toBe(true);
    expect(tickets.some((t: TicketSetor) => t.tipoLote === TipoLote.CAIXA_TESTE)).toBe(false);
  });
});

import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { uuidv7 } from 'uuidv7';
import type { DataSource } from 'typeorm';

const DEFAULT_TEST_DB_URL =
  'postgres://postgres:postgres@127.0.0.1:5439/erp_modelagem_test?schema=erp_modelagem';

process.env.DATABASE_URL = process.env.DATABASE_URL || DEFAULT_TEST_DB_URL;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-jwt-secret-key-min-32-chars';

async function loadCompiledMigrations(): Promise<Array<new () => any>> {
  const migrationsDir = path.resolve(__dirname, '../../migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
    .sort((a, b) => a.localeCompare(b));

  const classes: Array<new () => any> = [];
  for (const file of files) {
    const mod = (await import(path.join(migrationsDir, file))) as Record<string, unknown>;
    for (const exp of Object.values(mod)) {
      if (typeof exp === 'function') {
        classes.push(exp as new () => any);
      }
    }
  }
  return classes;
}

import { Planta } from '../../entities/Planta';
import { ConfigCategoria } from '../../entities/ConfigCategoria';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Setor } from '../../entities/Setor';
import { Perfil } from '../../entities/Perfil';
import { Usuario } from '../../entities/Usuario';
import { Marca } from '../../entities/Marca';
import { Modelo, ModeloStatus } from '../../entities/Modelo';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { EventoTransferencia, DeclaracaoTransferencia } from '../../entities/EventoTransferencia';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { EstacaoTrabalho } from '../../entities/EstacaoTrabalho';
import { AuditLog } from '../../entities/AuditLog';
import { EtapaCorte, EtapaCorteTipo } from '../../entities/EtapaCorte';
import { EtapaApoio, EtapaApoioStatus, EtapaApoioTipo } from '../../entities/EtapaApoio';
import { AdicionaPermissaoReabrirSetorFluxo1792605900000 } from '../../migrations/1792605900000-AdicionaPermissaoReabrirSetorFluxo';
import { ParticionamentoRastreamentosEStorageTuning1792605800000 } from '../../migrations/1792605800000-ParticionamentoRastreamentosEStorageTuning';
import {
  GravidadeOcorrencia,
  OcorrenciaProducao,
  StatusOcorrencia,
  TipoOcorrencia,
} from '../../entities/OcorrenciaProducao';
import { PartitionMaintenanceService } from '../partition-maintenance.service';
import { DashboardKpiService } from '../dashboard-kpi.service';
import { atualizarRastreamentosExistentes } from '../rastreamento.persistence';
import type { TransferenciaFluxoService } from '../transferencia-fluxo.service';

const SCHEMA = 'erp_modelagem';
const UUIDV7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function collectPlanNodeTypes(
  node: any,
  out: Array<{
    nodeType: string;
    indexName?: string;
    relationName?: string;
    sharedHitBlocks?: number;
    sharedReadBlocks?: number;
  }> = [],
) {
  if (!node || typeof node !== 'object') return out;
  if (typeof node['Node Type'] === 'string') {
    out.push({
      nodeType: node['Node Type'],
      indexName: typeof node['Index Name'] === 'string' ? node['Index Name'] : undefined,
      relationName: typeof node['Relation Name'] === 'string' ? node['Relation Name'] : undefined,
      sharedHitBlocks: typeof node['Shared Hit Blocks'] === 'number' ? node['Shared Hit Blocks'] : undefined,
      sharedReadBlocks: typeof node['Shared Read Blocks'] === 'number' ? node['Shared Read Blocks'] : undefined,
    });
  }
  if (Array.isArray(node.Plans)) {
    for (const child of node.Plans) {
      collectPlanNodeTypes(child, out);
    }
  }
  return out;
}

describe('Integração Real PostgreSQL — Migrations UUIDv7, Trigram GIN e Concorrência TASK-048', () => {
  let AppDataSource: DataSource;
  let transferenciaService: TransferenciaFluxoService;

  beforeAll(async () => {
    const rawUrl = new URL(process.env.DATABASE_URL!);
    rawUrl.searchParams.delete('schema');

    const adminClient = new Client({ connectionString: rawUrl.toString() });
    await adminClient.connect();
    try {
      await adminClient.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await adminClient.query(`CREATE SCHEMA "${SCHEMA}"`);
      await adminClient.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "${SCHEMA}"`);
    } finally {
      await adminClient.end();
    }

    const compiledMigrations = await loadCompiledMigrations();
    const dbMod = await import('../../config/database');
    AppDataSource = dbMod.AppDataSource;
    AppDataSource.setOptions({ migrations: compiledMigrations });

    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    await AppDataSource.runMigrations();

    const tfMod = await import('../transferencia-fluxo.service');
    transferenciaService = new tfMod.TransferenciaFluxoService();
  });

  afterAll(async () => {
    if (AppDataSource?.isInitialized) {
      await AppDataSource.destroy();
    }
  });

  it('gera UUIDv7 válido e monotonicamente crescente no banco de dados (função uuid_generate_v7 e default de coluna)', async () => {
    const rows: Array<{ u1: string; u2: string }> = await AppDataSource.query(`
      SELECT
        "${SCHEMA}".uuid_generate_v7()::text AS u1,
        "${SCHEMA}".uuid_generate_v7()::text AS u2
    `);

    expect(rows).toHaveLength(1);
    expect(rows[0].u1).toMatch(UUIDV7_REGEX);
    expect(rows[0].u2).toMatch(UUIDV7_REGEX);

    const catRepo = AppDataSource.getRepository(CatalogoPeca);
    const p1 = await catRepo.save(catRepo.create({ numero: '9001', nome: 'SOLADO TESTE V7', ativo: true }));
    await new Promise((r) => setTimeout(r, 5));
    const p2 = await catRepo.save(catRepo.create({ numero: '9002', nome: 'PALMILHA TESTE V7', ativo: true }));

    expect(p1.id).toMatch(UUIDV7_REGEX);
    expect(p2.id).toMatch(UUIDV7_REGEX);
    expect(p1.id < p2.id).toBe(true);
  });

  it('valida com EXPLAIN (ANALYZE, BUFFERS) que a busca em catalogo_pecas usa índice trigram GIN', async () => {
    await AppDataSource.query(`
      INSERT INTO "${SCHEMA}"."catalogo_pecas" ("id", "numero", "nome", "codigo_original", "ativo")
      SELECT
        "${SCHEMA}".uuid_generate_v7(),
        (10000 + g)::text,
        CASE WHEN g = 1337 THEN 'GASPEA ESPECIAL TRIGRAM' ELSE 'COMPONENTE CALCADISTA PADRAO ' || g END,
        'REF-' || g || '-ORIG',
        true
      FROM generate_series(1, 25000) AS g
      ON CONFLICT DO NOTHING
    `);

    await AppDataSource.query(`VACUUM ANALYZE "${SCHEMA}"."catalogo_pecas"`);

    const explainRows: Array<{ 'QUERY PLAN': Array<{ Plan: any; 'Execution Time'?: number }> }> =
      await AppDataSource.query(`
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT p.id, p.numero, p.nome
        FROM "${SCHEMA}"."catalogo_pecas" p
        WHERE p.ativo = true
          AND (COALESCE(p.nome, '') || ' ' || COALESCE(p.numero, '') || ' ' || COALESCE(p.codigo_original, '')) ILIKE '%GASPEA%'
        ORDER BY p.numero ASC, p.nome ASC
        LIMIT 50
      `);

    const planRoot = explainRows[0]['QUERY PLAN'][0];
    const nodes = collectPlanNodeTypes(planRoot.Plan);

    expect(nodes.some((n) => n.nodeType === 'Bitmap Index Scan' || n.nodeType === 'Index Scan')).toBe(true);
    expect(nodes.some((n) => n.indexName === 'idx_catalogo_pecas_trgm_busca')).toBe(true);
    expect(planRoot['Execution Time']).toBeLessThan(200);
  });

  async function seedCenarioTransferencia(suffix: string) {
    return AppDataSource.transaction(async (manager) => {
      const planta = await manager.getRepository(Planta).save(
        manager.getRepository(Planta).create({
          codigo: `T${uuidv7().replace(/-/g, '').slice(0, 19)}`,
          nome: `Planta Teste ${suffix}`,
          ativo: true,
        }),
      );

      let cat = await manager.getRepository(ConfigCategoria).findOne({
        where: { slug: `setor_tipo_${suffix}` },
      });
      if (!cat) {
        cat = await manager.getRepository(ConfigCategoria).save(
          manager.getRepository(ConfigCategoria).create({
            slug: `setor_tipo_${suffix}`,
            nomeExibicao: `Tipo Setor ${suffix}`,
            ativo: true,
          }),
        );
      }

      const opcaoHandoffAuto = await manager.getRepository(ConfigOpcao).save(
        manager.getRepository(ConfigOpcao).create({
          plantaId: planta.id,
          categoriaId: cat.id,
          valor: 'ALMOXARIFADO_MODELAGEM',
          label: 'Almoxarifado da Modelagem',
          ordem: 1,
          ativo: true,
        }),
      );

      const setor1 = await manager.getRepository(Setor).save(
        manager.getRepository(Setor).create({
          plantaId: planta.id,
          nome: `Setor Origem ${suffix}`,
          tipoOpcaoId: opcaoHandoffAuto.id,
          ordemFluxo: 1,
          isCondicional: false,
          ativo: true,
        }),
      );

      const setor2 = await manager.getRepository(Setor).save(
        manager.getRepository(Setor).create({
          plantaId: planta.id,
          nome: `Setor Destino ${suffix}`,
          tipoOpcaoId: opcaoHandoffAuto.id,
          ordemFluxo: 2,
          isCondicional: false,
          ativo: true,
        }),
      );

      const perfil = await manager.getRepository(Perfil).save(
        manager.getRepository(Perfil).create({
          nome: `PERFIL_TEST_${suffix}`.slice(0, 50),
          ativo: true,
        }),
      );

      const usuario = await manager.getRepository(Usuario).save(
        manager.getRepository(Usuario).create({
          perfilId: perfil.id,
          plantaId: planta.id,
          setorId: setor2.id,
          nomeCompleto: `Operador Teste ${suffix}`,
          usuario: `op_${suffix}_${Date.now()}`.slice(0, 50),
          senhaHash: 'hash_integracao',
          cargo: 'Operador',
          codigoCrachao: `CR-${suffix}-${Date.now()}`.slice(0, 50),
          ativo: true,
        }),
      );

      const marca = await manager.getRepository(Marca).save(
        manager.getRepository(Marca).create({
          plantaId: planta.id,
          nome: `Marca ${suffix}`,
          ativo: true,
        }),
      );

      const modelo = await manager.getRepository(Modelo).save(
        manager.getRepository(Modelo).create({
          plantaId: planta.id,
          marcaId: marca.id,
          codigoProduto: `${Math.floor(100000 + Math.random() * 899999)}`,
          nome: `Modelo Integração ${suffix}`,
          status: ModeloStatus.EM_TESTE,
          ativo: true,
        }),
      );

      const ordem = await manager.getRepository(OrdemTeste).save(
        manager.getRepository(OrdemTeste).create({
          modeloId: modelo.id,
          plantaId: planta.id,
          criadoPorId: usuario.id,
          codigoBarras: `OP-INT-${suffix}-${Date.now()}`,
          dataInicio: new Date(),
          prioridadePcp: 'NORMAL',
          status: OrdemTesteStatus.EM_CORTE,
          permitirAvancoParcial: true,
          possuiCaixaTeste: false,
          rotaVersao: 1,
          rotaSnapshot: {
            versao: 1,
            plantaId: planta.id,
            etapas: [
              {
                setorId: setor1.id,
                nome: setor1.nome,
                ordem: 1,
                obrigatorio: true,
                tipoExecucao: 'SEQUENCIAL',
                bipagemApenasSaida: false,
              },
              {
                setorId: setor2.id,
                nome: setor2.nome,
                ordem: 2,
                obrigatorio: true,
                tipoExecucao: 'SEQUENCIAL',
                bipagemApenasSaida: false,
              },
            ],
            slasPorSetor: {},
          },
        }),
      );

      await manager.getRepository(Rastreamento).save(
        manager.getRepository(Rastreamento).create({
          ordemTesteId: ordem.id,
          plantaId: planta.id,
          setorId: setor1.id,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          operadorEntradaId: usuario.id,
          dataEntrada: new Date(Date.now() - 15 * 60_000),
          status: RastreamentoStatus.EM_PROCESSO,
        }),
      );

      const ticketInfo = TicketSetor.criarCodigoBarras(uuidv7(), TipoLote.LOTE_PRINCIPAL);
      const ticketDestino = await manager.getRepository(TicketSetor).save(
        manager.getRepository(TicketSetor).create({
          id: ticketInfo.id,
          codigoBarras: ticketInfo.codigoBarras,
          ordemTesteId: ordem.id,
          setorId: setor2.id,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          rotaVersao: 1,
          ordemEtapa: 2,
          setorNomeSnapshot: setor2.nome,
        }),
      );

      return { planta, perfil, modelo, ordem, setor1, setor2, usuario, ticketDestino };
    });
  }

  it('garante idempotência sob corrida concorrente real com a mesma chaveIdempotencia (TASK-048)', async () => {
    const cenario = await seedCenarioTransferencia('IDEMP');
    const chaveIdempotencia = `kiosk-${uuidv7()}`;

    const [res1, res2] = await Promise.all([
      AppDataSource.transaction((manager) =>
        transferenciaService.processarTransferencia(
          {
            codigoTicket: cenario.ticketDestino.codigoBarras,
            setorDestinoId: cenario.setor2.id,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            declaracao: DeclaracaoTransferencia.PARCIAL,
            observacao: 'Envio parcial concorrente com retry',
            chaveIdempotencia,
            operadorId: cenario.usuario.id,
          },
          manager,
        ),
      ),
      AppDataSource.transaction((manager) =>
        transferenciaService.processarTransferencia(
          {
            codigoTicket: cenario.ticketDestino.codigoBarras,
            setorDestinoId: cenario.setor2.id,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            declaracao: DeclaracaoTransferencia.PARCIAL,
            observacao: 'Envio parcial concorrente com retry',
            chaveIdempotencia,
            operadorId: cenario.usuario.id,
          },
          manager,
        ),
      ),
    ]);

    expect([res1.idempotente, res2.idempotente].filter(Boolean)).toHaveLength(1);
    expect(res1.evento.id).toBe(res2.evento.id);

    const eventosCount = await AppDataSource.getRepository(EventoTransferencia).count({
      where: { ordemTesteId: cenario.ordem.id },
    });
    const rastDestinoCount = await AppDataSource.getRepository(Rastreamento).count({
      where: { ordemTesteId: cenario.ordem.id, setorId: cenario.setor2.id },
    });

    expect(eventosCount).toBe(1);
    expect(rastDestinoCount).toBe(1);
  });

  it('serializa transferências FINAL concorrentes com chaves distintas via lock pessimista FOR UPDATE (TASK-048)', async () => {
    const cenario = await seedCenarioTransferencia('FINAL_RACE');

    const resultados = await Promise.allSettled([
      AppDataSource.transaction((manager) =>
        transferenciaService.processarTransferencia(
          {
            codigoTicket: cenario.ticketDestino.codigoBarras,
            setorDestinoId: cenario.setor2.id,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            declaracao: DeclaracaoTransferencia.FINAL,
            chaveIdempotencia: `final-a-${uuidv7()}`,
            operadorId: cenario.usuario.id,
          },
          manager,
        ),
      ),
      AppDataSource.transaction((manager) =>
        transferenciaService.processarTransferencia(
          {
            codigoTicket: cenario.ticketDestino.codigoBarras,
            setorDestinoId: cenario.setor2.id,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            declaracao: DeclaracaoTransferencia.FINAL,
            chaveIdempotencia: `final-b-${uuidv7()}`,
            operadorId: cenario.usuario.id,
          },
          manager,
        ),
      ),
    ]);

    const fulfilled = resultados.filter((r) => r.status === 'fulfilled');
    const rejected = resultados.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason?.code).toBe('ORIGEM_JA_CONCLUIDA');

    const rastOrigem = await AppDataSource.getRepository(Rastreamento).findOneOrFail({
      where: { ordemTesteId: cenario.ordem.id, setorId: cenario.setor1.id },
    });
    expect(rastOrigem.status).toBe(RastreamentoStatus.CONCLUIDO);

    const eventosCount = await AppDataSource.getRepository(EventoTransferencia).count({
      where: { ordemTesteId: cenario.ordem.id },
    });
    expect(eventosCount).toBe(1);
  });

  it('valida Partition Pruning mensal em rastreamentos com EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)', async () => {
    const cenario = await seedCenarioTransferencia('PRUNING');
    const datasMensais = [
      '2025-11-10 10:00:00',
      '2026-09-15 10:00:00',
      '2026-10-15 10:00:00',
      '2026-11-15 10:00:00',
      '2026-12-15 10:00:00',
    ];

    for (const createdAtStr of datasMensais) {
      await AppDataSource.query(
        `INSERT INTO "${SCHEMA}"."rastreamentos" (
          "id", "ordem_teste_id", "planta_id", "setor_id", "tipoLote", "status", "created_at", "updated_at"
        ) VALUES (
          "${SCHEMA}".uuid_generate_v7(), $1, $2, $3, 'LOTE_PRINCIPAL', 'EM_PROCESSO', $4::timestamp, $4::timestamp
        )`,
        [cenario.ordem.id, cenario.planta.id, cenario.setor1.id, createdAtStr],
      );
    }

    await AppDataSource.query(`ANALYZE "${SCHEMA}"."rastreamentos"`);

    const explainRows: Array<{ 'QUERY PLAN': Array<{ Plan: any }> }> = await AppDataSource.query(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
       SELECT r.id, r.planta_id, r.created_at
       FROM "${SCHEMA}"."rastreamentos" r
       WHERE r.planta_id = $1
         AND r.created_at >= '2026-11-01 00:00:00'
         AND r.created_at < '2026-12-01 00:00:00'`,
      [cenario.planta.id],
    );

    const planRoot = explainRows[0]['QUERY PLAN'][0];
    const nodes = collectPlanNodeTypes(planRoot.Plan);
    const relationNames = nodes.map((n) => n.relationName).filter((name): name is string => Boolean(name));

    expect(relationNames).toContain('rastreamentos_y2026m11');
    expect(relationNames).not.toContain('rastreamentos_hist_pre2026');
    expect(relationNames).not.toContain('rastreamentos_y2026m09');
    expect(relationNames).not.toContain('rastreamentos_y2026m10');
    expect(relationNames).not.toContain('rastreamentos_y2026m12');
    expect(relationNames).not.toContain('rastreamentos_default');
    expect(
      nodes.some((n) => typeof n.sharedHitBlocks === 'number' && typeof n.sharedReadBlocks === 'number'),
    ).toBe(true);
  });

  it('valida provisionamento automático (+6 meses) via pg_inherits e PartitionMaintenanceService', async () => {
    const mesesEsperadosRows: Array<{ particao: string }> = await AppDataSource.query(`
      SELECT format(
        'rastreamentos_y%sm%s',
        to_char((date_trunc('month', CURRENT_DATE) + make_interval(months => g))::date, 'YYYY'),
        to_char((date_trunc('month', CURRENT_DATE) + make_interval(months => g))::date, 'MM')
      ) AS particao
      FROM generate_series(0, 6) AS g
    `);
    const particoesMensaisEsperadas = mesesEsperadosRows.map((r) => r.particao);

    const pgInheritsRows: Array<{ relname: string }> = await AppDataSource.query(`
      SELECT c.relname
      FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = '${SCHEMA}'
        AND i.inhparent = '"${SCHEMA}"."rastreamentos"'::regclass
    `);
    const nomesPgInherits = pgInheritsRows.map((r) => r.relname);

    expect(nomesPgInherits).toContain('rastreamentos_hist_pre2026');
    expect(nomesPgInherits).toContain('rastreamentos_default');
    for (const particaoMensal of particoesMensaisEsperadas) {
      expect(nomesPgInherits).toContain(particaoMensal);
    }

    const resultadoGarantia = await PartitionMaintenanceService.garantirParticoesRastreamentos(6);
    expect(resultadoGarantia.alertas).toEqual([]);
    const todasVerificadas = [...resultadoGarantia.criadas, ...resultadoGarantia.existentes];
    for (const particaoMensal of particoesMensaisEsperadas) {
      expect(todasVerificadas).toContain(particaoMensal);
    }

    const status = await PartitionMaintenanceService.obterStatusParticionamentoRastreamentos();
    expect(status.tabelaPrincipal).toBe('erp_modelagem.rastreamentos');
    expect(status.estrategia).toBe('PARTITION BY RANGE (created_at)');
    expect(status.totalParticoes).toBeGreaterThanOrEqual(9);
    const nomesStatus = status.particoes.map((p) => p.nome);
    expect(nomesStatus).toContain('rastreamentos_hist_pre2026');
    expect(nomesStatus).toContain('rastreamentos_default');
    for (const particaoMensal of particoesMensaisEsperadas) {
      expect(nomesStatus).toContain(particaoMensal);
    }
  });

  it('valida UUIDv7 monotônico, triggers de retrocompatibilidade, FKs compostas e DashboardKpiService', async () => {
    const cenario = await seedCenarioTransferencia('FK_COMP');

    const estacao = await AppDataSource.getRepository(EstacaoTrabalho).save(
      AppDataSource.getRepository(EstacaoTrabalho).create({
        plantaId: cenario.planta.id,
        setorId: cenario.setor1.id,
        codigo: `EST-INT-${Date.now()}`,
        descricao: 'Estação Teste Integração',
        ativo: true,
      }),
    );

    const [rast1] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."rastreamentos" (
        "ordem_teste_id", "setor_id", "tipoLote", "status"
      ) VALUES ($1, $2, 'LOTE_PRINCIPAL', 'EM_PROCESSO')
      RETURNING "id"::text AS id, "planta_id"::text AS planta_id, "created_at"::text AS created_at`,
      [cenario.ordem.id, cenario.setor1.id],
    )) as Array<{ id: string; planta_id: string; created_at: string }>;

    await new Promise((r) => setTimeout(r, 5));

    const [rast2] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."rastreamentos" (
        "ordem_teste_id", "setor_id", "tipoLote", "status"
      ) VALUES ($1, $2, 'CAIXA_TESTE', 'EM_PROCESSO')
      RETURNING "id"::text AS id, "planta_id"::text AS planta_id, "created_at"::text AS created_at`,
      [cenario.ordem.id, cenario.setor2.id],
    )) as Array<{ id: string; planta_id: string; created_at: string }>;

    expect(rast1.id).toMatch(UUIDV7_REGEX);
    expect(rast2.id).toMatch(UUIDV7_REGEX);
    expect(rast1.id < rast2.id).toBe(true);
    expect(rast1.planta_id).toBe(cenario.planta.id);
    expect(rast2.planta_id).toBe(cenario.planta.id);

    const [etapaCorteRow] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."etapas_corte" (
        "rastreamento_id", "estacao_id", "etapa", "operador_id", "data_bip"
      ) VALUES ($1, $2, $3, $4, NOW())
      RETURNING "id"::text AS id, "rastreamento_created_at"::text AS rastreamento_created_at`,
      [rast1.id, estacao.id, EtapaCorteTipo.REVISAO_MAQUINA, cenario.usuario.id],
    )) as Array<{ id: string; rastreamento_created_at: string }>;

    const [etapaApoioRow] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."etapas_apoio" (
        "rastreamento_id", "etapa", "status"
      ) VALUES ($1, $2, $3)
      RETURNING "id"::text AS id, "rastreamento_created_at"::text AS rastreamento_created_at`,
      [rast1.id, EtapaApoioTipo.CORTE_APOIO, EtapaApoioStatus.PENDENTE],
    )) as Array<{ id: string; rastreamento_created_at: string }>;

    const [ocorrenciaRow] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."ocorrencias_producao" (
        "ordem_teste_id", "rastreamento_id", "setor_id", "reportado_por_id",
        "titulo", "descricao", "tipo_ocorrencia", "gravidade", "status", "data_ocorrencia"
      ) VALUES ($1, $2, $3, $4, 'Ocorrência FK Composta', 'Teste de sincronização e ON DELETE SET NULL', $5, $6, $7, NOW())
      RETURNING "id"::text AS id, "rastreamento_created_at"::text AS rastreamento_created_at`,
      [
        cenario.ordem.id,
        rast2.id,
        cenario.setor2.id,
        cenario.usuario.id,
        TipoOcorrencia.OUTRO,
        GravidadeOcorrencia.MEDIA,
        StatusOcorrencia.ABERTA,
      ],
    )) as Array<{ id: string; rastreamento_created_at: string }>;

    expect(etapaCorteRow.rastreamento_created_at).toBe(rast1.created_at);
    expect(etapaApoioRow.rastreamento_created_at).toBe(rast1.created_at);
    expect(ocorrenciaRow.rastreamento_created_at).toBe(rast2.created_at);

    const rastInexistenteId = uuidv7();
    await expect(
      AppDataSource.query(
        `INSERT INTO "${SCHEMA}"."etapas_apoio" (
          "rastreamento_id", "etapa", "status"
        ) VALUES ($1, $2, $3)`,
        [rastInexistenteId, EtapaApoioTipo.CORTE_APOIO, EtapaApoioStatus.PENDENTE],
      ),
    ).rejects.toThrow();

    await expect(
      AppDataSource.query(
        `INSERT INTO "${SCHEMA}"."etapas_apoio" (
          "rastreamento_id", "rastreamento_created_at", "etapa", "status"
        ) VALUES ($1, NOW(), $2, $3)`,
        [rastInexistenteId, EtapaApoioTipo.CORTE_APOIO, EtapaApoioStatus.PENDENTE],
      ),
    ).rejects.toMatchObject({ code: '23503' });

    await expect(
      AppDataSource.query(
        `DELETE FROM "${SCHEMA}"."rastreamentos" WHERE "id" = $1 AND "created_at" = $2::timestamp`,
        [rast1.id, rast1.created_at],
      ),
    ).rejects.toMatchObject({ code: '23503' });

    // As FKs históricas agora usam RESTRICT: remova os registros filhos explicitamente.
    await AppDataSource.query(`DELETE FROM "${SCHEMA}"."etapas_corte" WHERE "id" = $1`, [etapaCorteRow.id]);
    await AppDataSource.query(`DELETE FROM "${SCHEMA}"."etapas_apoio" WHERE "id" = $1`, [etapaApoioRow.id]);
    await AppDataSource.query(
      `DELETE FROM "${SCHEMA}"."rastreamentos" WHERE "id" = $1 AND "created_at" = $2::timestamp`,
      [rast1.id, rast1.created_at],
    );

    const etapasCorteRestantes = await AppDataSource.getRepository(EtapaCorte).count({
      where: { id: etapaCorteRow.id },
    });
    const etapasApoioRestantes = await AppDataSource.getRepository(EtapaApoio).count({
      where: { id: etapaApoioRow.id },
    });
    expect(etapasCorteRestantes).toBe(0);
    expect(etapasApoioRestantes).toBe(0);

    await AppDataSource.query(
      `DELETE FROM "${SCHEMA}"."rastreamentos" WHERE "id" = $1 AND "created_at" = $2::timestamp`,
      [rast2.id, rast2.created_at],
    );

    const ocorrenciaPosDelete = await AppDataSource.getRepository(OcorrenciaProducao).findOneOrFail({
      where: { id: ocorrenciaRow.id },
    });
    expect(ocorrenciaPosDelete.rastreamentoId).toBeNull();
    expect(ocorrenciaPosDelete.rastreamentoCreatedAt).toBeNull();

    const modeloSemSnapshot = await AppDataSource.getRepository(Modelo).save(
      AppDataSource.getRepository(Modelo).create({
        plantaId: cenario.planta.id,
        marcaId: cenario.modelo.marcaId,
        codigoProduto: `${Math.floor(100000 + Math.random() * 899999)}`,
        nome: `Modelo KPI Sem Snapshot ${Date.now()}`,
        status: ModeloStatus.EM_TESTE,
        ativo: true,
      }),
    );

    const ordemSemSnapshot = await AppDataSource.getRepository(OrdemTeste).save(
      AppDataSource.getRepository(OrdemTeste).create({
        modeloId: modeloSemSnapshot.id,
        plantaId: cenario.planta.id,
        criadoPorId: cenario.usuario.id,
        codigoBarras: `OP-KPI-${Date.now()}`,
        dataInicio: new Date(),
        prioridadePcp: 'NORMAL',
        status: OrdemTesteStatus.EM_CORTE,
        permitirAvancoParcial: false,
        possuiCaixaTeste: false,
        rotaVersao: 1,
        rotaSnapshot: null,
      }),
    );

    await AppDataSource.getRepository(Rastreamento).save(
      AppDataSource.getRepository(Rastreamento).create({
        ordemTesteId: ordemSemSnapshot.id,
        plantaId: cenario.planta.id,
        setorId: cenario.setor1.id,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        operadorEntradaId: cenario.usuario.id,
        dataEntrada: new Date(Date.now() - 10 * 60_000),
        status: RastreamentoStatus.EM_PROCESSO,
      }),
    );

    const dashboardService = new DashboardKpiService();
    const kpis = await dashboardService.carregarKpis(
      { perfilId: cenario.perfil.id, plantaId: cenario.planta.id },
      { plantaId: cenario.planta.id, setorId: cenario.setor1.id },
    );

    expect(kpis.kpiA.totalOrdensAtivas).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(kpis.kpiA.grafico)).toBe(true);
    expect(Array.isArray(kpis.kpiB)).toBe(true);
    expect(kpis.kpiC).toBeDefined();
    expect(kpis.kpiD).toBeDefined();
  });

  it('mapeia e persiste identidade temporal e relações compostas pelo TypeORM', async () => {
    const metadataRastreamento = AppDataSource.getMetadata(Rastreamento);
    const metadataAuditLog = AppDataSource.getMetadata(AuditLog);
    expect(metadataRastreamento.primaryColumns.map((column) => column.propertyName).sort()).toEqual([
      'createdAt',
      'id',
    ]);
    expect(metadataAuditLog.primaryColumns.map((column) => column.propertyName).sort()).toEqual([
      'createdAt',
      'id',
    ]);
    expect(metadataRastreamento.columns.filter((column) => column.databaseName === 'created_at')).toHaveLength(1);
    expect(metadataAuditLog.columns.filter((column) => column.databaseName === 'created_at')).toHaveLength(1);

    const expectedJoinColumns = ['rastreamento_id:id', 'rastreamento_created_at:createdAt'];
    const metadataEtapaCorte = AppDataSource.getMetadata(EtapaCorte);
    const metadataEtapaApoio = AppDataSource.getMetadata(EtapaApoio);
    const metadataOcorrencia = AppDataSource.getMetadata(OcorrenciaProducao);
    for (const metadata of [metadataEtapaCorte, metadataEtapaApoio, metadataOcorrencia]) {
      const relation = metadata.relations.find((item) => item.propertyName === 'rastreamento');
      expect(relation?.joinColumns.map(
        (column) => `${column.databaseName}:${column.referencedColumn?.propertyName}`,
      )).toEqual(expectedJoinColumns);
      expect(metadata.columns.filter((column) => column.databaseName === 'rastreamento_created_at')).toHaveLength(1);
    }
    expect(metadataEtapaCorte.columns.find((column) => column.databaseName === 'rastreamento_created_at')?.isNullable).toBe(false);
    expect(metadataEtapaApoio.columns.find((column) => column.databaseName === 'rastreamento_created_at')?.isNullable).toBe(false);
    expect(metadataOcorrencia.columns.find((column) => column.databaseName === 'rastreamento_created_at')?.isNullable).toBe(true);
    expect(metadataEtapaCorte.relations.find((item) => item.propertyName === 'rastreamento')?.onDelete).toBe('RESTRICT');
    expect(metadataEtapaApoio.relations.find((item) => item.propertyName === 'rastreamento')?.onDelete).toBe('RESTRICT');
    expect(metadataOcorrencia.relations.find((item) => item.propertyName === 'rastreamento')?.onDelete).toBe('SET NULL');

    const cenario = await seedCenarioTransferencia('ORM_COMPOSITE');
    const estacao = await AppDataSource.getRepository(EstacaoTrabalho).save(
      AppDataSource.getRepository(EstacaoTrabalho).create({
        plantaId: cenario.planta.id,
        setorId: cenario.setor1.id,
        codigo: `EST-ORM-${uuidv7().slice(0, 8)}`,
        descricao: 'Estação teste de relação composta TypeORM',
        ativo: true,
      }),
    );
    const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);
    const rastreamentoSalvo = await rastreamentoRepo.save(
      rastreamentoRepo.create({
        ordemTesteId: cenario.ordem.id,
        plantaId: cenario.planta.id,
        setorId: cenario.setor1.id,
        operadorEntradaId: cenario.usuario.id,
        operadorSaidaId: cenario.usuario.id,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        dataEntrada: new Date(),
        status: RastreamentoStatus.EM_PROCESSO,
      }),
    );
    const rastreamentoSegundoSalvo = await rastreamentoRepo.save(
      rastreamentoRepo.create({
        ordemTesteId: cenario.ordem.id,
        plantaId: cenario.planta.id,
        setorId: cenario.setor2.id,
        operadorEntradaId: cenario.usuario.id,
        operadorSaidaId: cenario.usuario.id,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        dataEntrada: new Date(),
        dataSaida: new Date(),
        status: RastreamentoStatus.CONCLUIDO,
      }),
    );
    const idsParaAtualizar = [rastreamentoSalvo.id, rastreamentoSegundoSalvo.id];

    // Simula a precisão de microssegundos existente em registros produzidos pelo PostgreSQL.
    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."rastreamentos"
       SET "created_at" = date_trunc('milliseconds', "created_at") + interval '456 microseconds'
       WHERE "id" = ANY($1::uuid[])`,
      [idsParaAtualizar],
    );
    const rastreamentoLido = await rastreamentoRepo.findOneByOrFail({ id: rastreamentoSalvo.id });
    const rastreamentoSegundoLido = await rastreamentoRepo.findOneByOrFail({ id: rastreamentoSegundoSalvo.id });
    const identidadesAntes = await AppDataSource.query<Array<{ id: string; created_at: string }>>(
      `SELECT "id"::text AS id, "created_at"::text AS created_at
       FROM "${SCHEMA}"."rastreamentos" WHERE "id" = ANY($1::uuid[])`,
      [idsParaAtualizar],
    );
    expect(identidadesAntes).toHaveLength(2);
    expect(identidadesAntes.every((row) => /\.\d{6}$/.test(row.created_at))).toBe(true);

    await atualizarRastreamentosExistentes(AppDataSource.manager, [
      {
        rastreamento: rastreamentoLido,
        patch: {
          status: RastreamentoStatus.CONCLUIDO,
          dataSaida: new Date(),
          operadorSaidaId: null,
        },
      },
      {
        rastreamento: rastreamentoSegundoLido,
        patch: {
          status: RastreamentoStatus.EM_PROCESSO,
          dataSaida: null,
        },
      },
    ]);
    const rastreamentosPersistidos = await AppDataSource.query<Array<{
      id: string;
      created_at: string;
      status: RastreamentoStatus;
      data_saida: Date | null;
      operador_saida_id: string | null;
      updated_at: Date;
    }>>(
      `SELECT "id"::text AS id, "created_at"::text AS created_at, "status", "data_saida",
              "operador_saida_id"::text AS operador_saida_id, "updated_at"
       FROM "${SCHEMA}"."rastreamentos" WHERE "id" = ANY($1::uuid[])`,
      [idsParaAtualizar],
    );
    const persistidoPorId = new Map(rastreamentosPersistidos.map((row) => [row.id, row]));
    const primeiroAntes = identidadesAntes.find((row) => row.id === rastreamentoSalvo.id);
    const segundoAntes = identidadesAntes.find((row) => row.id === rastreamentoSegundoSalvo.id);
    const primeiroPersistido = persistidoPorId.get(rastreamentoSalvo.id);
    const segundoPersistido = persistidoPorId.get(rastreamentoSegundoSalvo.id);
    expect(primeiroPersistido?.created_at).toBe(primeiroAntes?.created_at);
    expect(primeiroPersistido?.status).toBe(RastreamentoStatus.CONCLUIDO);
    expect(primeiroPersistido?.data_saida).toBeInstanceOf(Date);
    expect(primeiroPersistido?.operador_saida_id).toBeNull();
    expect(primeiroPersistido?.updated_at).toBeInstanceOf(Date);
    expect(segundoPersistido?.created_at).toBe(segundoAntes?.created_at);
    expect(segundoPersistido?.status).toBe(RastreamentoStatus.EM_PROCESSO);
    expect(segundoPersistido?.data_saida).toBeNull();
    expect(segundoPersistido?.operador_saida_id).toBe(cenario.usuario.id);

    const etapaCorteRepo = AppDataSource.getRepository(EtapaCorte);
    const etapaCorte = await etapaCorteRepo.save(
      etapaCorteRepo.create({
        rastreamentoId: rastreamentoSalvo.id,
        estacaoId: estacao.id,
        etapa: EtapaCorteTipo.REVISAO_MAQUINA,
        operadorId: cenario.usuario.id,
        dataBip: new Date(),
      }),
    );
    const etapaApoioRepo = AppDataSource.getRepository(EtapaApoio);
    const etapaApoio = await etapaApoioRepo.save(
      etapaApoioRepo.create({
        rastreamentoId: rastreamentoSalvo.id,
        etapa: EtapaApoioTipo.CORTE_APOIO,
        operadorId: cenario.usuario.id,
        status: EtapaApoioStatus.PENDENTE,
      }),
    );
    const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
    const ocorrencia = await ocorrenciaRepo.save(
      ocorrenciaRepo.create({
        ordemTesteId: cenario.ordem.id,
        rastreamentoId: rastreamentoSalvo.id,
        rastreamentoCreatedAt: null,
        setorId: cenario.setor1.id,
        reportadoPorId: cenario.usuario.id,
        titulo: 'Relação composta TypeORM',
        descricao: 'Validação da FK composta e do trigger de sincronização.',
        tipoOcorrencia: TipoOcorrencia.OUTRO,
        gravidade: GravidadeOcorrencia.BAIXA,
        status: StatusOcorrencia.ABERTA,
        interrompeSla: false,
        dataOcorrencia: new Date(),
      }),
    );

    const etapaCorteComRastreamento = await etapaCorteRepo
      .createQueryBuilder('etapa')
      .innerJoinAndSelect('etapa.rastreamento', 'rastreamento')
      .where('etapa.id = :id', { id: etapaCorte.id })
      .getOne();
    const etapaApoioComRastreamento = await etapaApoioRepo
      .createQueryBuilder('etapa')
      .innerJoinAndSelect('etapa.rastreamento', 'rastreamento')
      .where('etapa.id = :id', { id: etapaApoio.id })
      .getOne();
    const ocorrenciaComRastreamento = await ocorrenciaRepo
      .createQueryBuilder('ocorrencia')
      .innerJoinAndSelect('ocorrencia.rastreamento', 'rastreamento')
      .where('ocorrencia.id = :id', { id: ocorrencia.id })
      .getOne();
    expect(etapaCorteComRastreamento?.rastreamento.id).toBe(rastreamentoSalvo.id);
    expect(etapaApoioComRastreamento?.rastreamento.id).toBe(rastreamentoSalvo.id);
    expect(ocorrenciaComRastreamento?.rastreamento?.id).toBe(rastreamentoSalvo.id);

    const auditLog = await AppDataSource.getRepository(AuditLog).save(
      AppDataSource.getRepository(AuditLog).create({
        usuarioId: cenario.usuario.id,
        plantaId: cenario.planta.id,
        acao: 'QC03_TYPEORM_COMPOSITE_KEY',
        entidadeTipo: 'rastreamentos',
        entidadeId: rastreamentoSalvo.id,
        dadosAnteriores: null,
        dadosNovos: { status: RastreamentoStatus.CONCLUIDO },
        ipAddress: null,
      }),
    );
    const auditLogPersistido = await AppDataSource.getRepository(AuditLog).findOneBy({ id: auditLog.id });
    expect(auditLogPersistido?.createdAt).toBeInstanceOf(Date);
  });

  it('valida reloptions de armazenamento em catalogo_pecas e idx_catalogo_pecas_trgm_busca', async () => {
    const rows: Array<{ relname: string; reloptions: string[] | null }> = await AppDataSource.query(`
      SELECT c.relname, c.reloptions
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = '${SCHEMA}'
        AND c.relname IN ('catalogo_pecas', 'idx_catalogo_pecas_trgm_busca')
    `);

    const porNome = new Map(rows.map((r) => [r.relname, r.reloptions ?? []]));

    expect(porNome.get('idx_catalogo_pecas_trgm_busca')).toEqual(
      expect.arrayContaining(['fastupdate=on', 'gin_pending_list_limit=1024']),
    );
    expect(porNome.get('catalogo_pecas')).toEqual(
      expect.arrayContaining([
        'autovacuum_vacuum_scale_factor=0.01',
        'autovacuum_vacuum_threshold=50',
        'autovacuum_analyze_scale_factor=0.02',
        'autovacuum_analyze_threshold=50',
        'autovacuum_vacuum_cost_delay=2',
        'autovacuum_vacuum_cost_limit=1000',
        'fillfactor=90',
      ]),
    );
  });

  it('valida reversibilidade da migration 1792605800000 preservando registros', async () => {
    const cenario = await seedCenarioTransferencia('REVERT');

    const estacao = await AppDataSource.getRepository(EstacaoTrabalho).save(
      AppDataSource.getRepository(EstacaoTrabalho).create({
        plantaId: cenario.planta.id,
        setorId: cenario.setor1.id,
        codigo: `EST-REV-${Date.now()}`,
        descricao: 'Estação Reversibilidade',
        ativo: true,
      }),
    );

    const rastReversivel = await AppDataSource.getRepository(Rastreamento).save(
      AppDataSource.getRepository(Rastreamento).create({
        ordemTesteId: cenario.ordem.id,
        plantaId: cenario.planta.id,
        setorId: cenario.setor2.id,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        operadorEntradaId: cenario.usuario.id,
        dataEntrada: new Date(),
        status: RastreamentoStatus.EM_PROCESSO,
      }),
    );

    const [etapaCorte] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."etapas_corte" (
        "rastreamento_id", "estacao_id", "etapa", "operador_id", "data_bip"
      ) VALUES ($1, $2, $3, $4, NOW())
      RETURNING "id"::text AS id`,
      [rastReversivel.id, estacao.id, EtapaCorteTipo.REVISAO_MAQUINA, cenario.usuario.id],
    )) as Array<{ id: string }>;

    const [etapaApoio] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."etapas_apoio" (
        "rastreamento_id", "etapa", "status"
      ) VALUES ($1, $2, $3)
      RETURNING "id"::text AS id`,
      [rastReversivel.id, EtapaApoioTipo.CORTE_APOIO, EtapaApoioStatus.PENDENTE],
    )) as Array<{ id: string }>;

    const [ocorrenciaComRast] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."ocorrencias_producao" (
        "ordem_teste_id", "rastreamento_id", "setor_id", "reportado_por_id",
        "titulo", "descricao", "tipo_ocorrencia", "gravidade", "status", "data_ocorrencia"
      ) VALUES ($1, $2, $3, $4, 'Ocorrência Reversível', 'Teste undo/redo migration', $5, $6, $7, NOW())
      RETURNING "id"::text AS id`,
      [
        cenario.ordem.id,
        rastReversivel.id,
        cenario.setor2.id,
        cenario.usuario.id,
        TipoOcorrencia.OUTRO,
        GravidadeOcorrencia.BAIXA,
        StatusOcorrencia.ABERTA,
      ],
    )) as Array<{ id: string }>;

    const [contagemAntes] = (await AppDataSource.query(`
      SELECT
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."rastreamentos") AS rast_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."etapas_corte") AS ec_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."etapas_apoio") AS ea_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."ocorrencias_producao") AS oc_count
    `)) as Array<{ rast_count: number; ec_count: number; ea_count: number; oc_count: number }>;

    const [rbacCatalogoAntes] = (await AppDataSource.query(
      `SELECT "chave" FROM "${SCHEMA}"."rbac_catalogo" WHERE "chave" = 'REABRIR_SETOR_FLUXO'`,
    )) as Array<{ chave: string }>;
    expect(rbacCatalogoAntes?.chave).toBe('REABRIR_SETOR_FLUXO');

    const reversibilityRunner = AppDataSource.createQueryRunner();
    await reversibilityRunner.connect();
    const migration590 = new AdicionaPermissaoReabrirSetorFluxo1792605900000();
    const migration580 = new ParticionamentoRastreamentosEStorageTuning1792605800000();

    // Executa diretamente as duas migrations alvo sem alterar o histórico mais recente.
    await migration590.down(reversibilityRunner);

    const [rbacCatalogoPosUndo] = (await AppDataSource.query(
      `SELECT "chave" FROM "${SCHEMA}"."rbac_catalogo" WHERE "chave" = 'REABRIR_SETOR_FLUXO'`,
    )) as Array<{ chave: string }>;
    const [perfilPermissaoPosUndo] = (await AppDataSource.query(
      `SELECT COUNT(*)::int AS total FROM "${SCHEMA}"."perfil_permissoes" WHERE "acao" = 'REABRIR_SETOR_FLUXO'`,
    )) as Array<{ total: number }>;
    expect(rbacCatalogoPosUndo).toBeUndefined();
    expect(perfilPermissaoPosUndo.total).toBe(0);

    // Reverte a migration de particionamento em teste, sem desfazer a migration 1792607100000.
    await migration580.down(reversibilityRunner);

    const [relkindPosUndo] = (await AppDataSource.query(`
      SELECT c.relkind::text AS relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = '${SCHEMA}' AND c.relname = 'rastreamentos'
    `)) as Array<{ relkind: string }>;
    expect(relkindPosUndo.relkind).toBe('r');

    const [contagemPosUndo] = (await AppDataSource.query(`
      SELECT
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."rastreamentos") AS rast_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."etapas_corte") AS ec_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."etapas_apoio") AS ea_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."ocorrencias_producao") AS oc_count
    `)) as Array<{ rast_count: number; ec_count: number; ea_count: number; oc_count: number }>;
    expect(contagemPosUndo).toEqual(contagemAntes);

    await migration580.up(reversibilityRunner);
    await migration590.up(reversibilityRunner);
    await reversibilityRunner.release();

    const [relkindPosRedo] = (await AppDataSource.query(`
      SELECT c.relkind::text AS relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = '${SCHEMA}' AND c.relname = 'rastreamentos'
    `)) as Array<{ relkind: string }>;
    expect(relkindPosRedo.relkind).toBe('p');

    const [contagemPosRedo] = (await AppDataSource.query(`
      SELECT
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."rastreamentos") AS rast_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."etapas_corte") AS ec_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."etapas_apoio") AS ea_count,
        (SELECT COUNT(*)::int FROM "${SCHEMA}"."ocorrencias_producao") AS oc_count
    `)) as Array<{ rast_count: number; ec_count: number; ea_count: number; oc_count: number }>;
    expect(contagemPosRedo).toEqual(contagemAntes);

    const [rastPreservado] = (await AppDataSource.query(
      `SELECT "id"::text AS id, "planta_id"::text AS planta_id, "created_at"
       FROM "${SCHEMA}"."rastreamentos" WHERE "id" = $1`,
      [rastReversivel.id],
    )) as Array<{ id: string; planta_id: string; created_at: Date }>;
    expect(rastPreservado.id).toBe(rastReversivel.id);
    expect(rastPreservado.planta_id).toBe(cenario.planta.id);

    const [ecPreservado] = (await AppDataSource.query(
      `SELECT "id"::text AS id, "rastreamento_created_at" FROM "${SCHEMA}"."etapas_corte" WHERE "id" = $1`,
      [etapaCorte.id],
    )) as Array<{ id: string; rastreamento_created_at: Date }>;
    const [eaPreservado] = (await AppDataSource.query(
      `SELECT "id"::text AS id, "rastreamento_created_at" FROM "${SCHEMA}"."etapas_apoio" WHERE "id" = $1`,
      [etapaApoio.id],
    )) as Array<{ id: string; rastreamento_created_at: Date }>;
    const [ocPreservado] = (await AppDataSource.query(
      `SELECT "id"::text AS id, "rastreamento_created_at" FROM "${SCHEMA}"."ocorrencias_producao" WHERE "id" = $1`,
      [ocorrenciaComRast.id],
    )) as Array<{ id: string; rastreamento_created_at: Date }>;

    expect(new Date(ecPreservado.rastreamento_created_at).getTime()).toBe(new Date(rastPreservado.created_at).getTime());
    expect(new Date(eaPreservado.rastreamento_created_at).getTime()).toBe(new Date(rastPreservado.created_at).getTime());
    expect(new Date(ocPreservado.rastreamento_created_at).getTime()).toBe(new Date(rastPreservado.created_at).getTime());

    const [rbacCatalogoPosRedo] = (await AppDataSource.query(
      `SELECT "chave" FROM "${SCHEMA}"."rbac_catalogo" WHERE "chave" = 'REABRIR_SETOR_FLUXO'`,
    )) as Array<{ chave: string }>;
    expect(rbacCatalogoPosRedo?.chave).toBe('REABRIR_SETOR_FLUXO');
  });
});

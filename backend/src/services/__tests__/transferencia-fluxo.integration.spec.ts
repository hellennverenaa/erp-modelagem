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
import { RotaModelo } from '../../entities/RotaModelo';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { EventoTransferencia, DeclaracaoTransferencia } from '../../entities/EventoTransferencia';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { EstacaoTrabalho } from '../../entities/EstacaoTrabalho';
import { AuditLog } from '../../entities/AuditLog';
import { Peca } from '../../entities/Peca';
import { ChecklistTemplate } from '../../entities/ChecklistTemplate';
import { CatalogoItemChecklist } from '../../entities/CatalogoItemChecklist';
import { EtapaCorte, EtapaCorteTipo } from '../../entities/EtapaCorte';
import { EtapaApoio, EtapaApoioStatus, EtapaApoioTipo } from '../../entities/EtapaApoio';
import { AdicionaPermissaoReabrirSetorFluxo1792605900000 } from '../../migrations/1792605900000-AdicionaPermissaoReabrirSetorFluxo';
import { ParticionamentoRastreamentosEStorageTuning1792605800000 } from '../../migrations/1792605800000-ParticionamentoRastreamentosEStorageTuning';
import { FksCompostasConfigOpcaoPorPlanta1792607300000 } from '../../migrations/1792607300000-FksCompostasConfigOpcaoPorPlanta';
import { FksCompostasRelacionamentosOperacionaisPorPlanta1792607400000 } from '../../migrations/1792607400000-FksCompostasRelacionamentosOperacionaisPorPlanta';
import { IntegridadeEventosPorPlanta1792607500000 } from '../../migrations/1792607500000-IntegridadeEventosPorPlanta';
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

      const cat = await manager.getRepository(ConfigCategoria).findOneByOrFail({ slug: 'setor_tipo' });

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

      return { planta, perfil, marca, modelo, ordem, setor1, setor2, usuario, ticketDestino };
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

    // H2.3 depende da tabela particionada que será recriada neste cenário.
    const migrationH23 = new IntegridadeEventosPorPlanta1792607500000();
    await migrationH23.down(reversibilityRunner);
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
    await reversibilityRunner.startTransaction();
    await migrationH23.up(reversibilityRunner);
    await reversibilityRunner.commitTransaction();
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

  it('isola referências a ConfigOpcao por planta e repara vínculos legados sem perder registros', async () => {
    const relationMappings = [
      {
        entity: Setor,
        property: 'tipoOpcao',
        optionColumn: 'tipo_opcao_id',
      },
      {
        entity: Peca,
        property: 'setorCorteOpcao',
        optionColumn: 'setor_corte_opcao_id',
      },
      {
        entity: ChecklistTemplate,
        property: 'setorTipoOpcao',
        optionColumn: 'setor_tipo_opcao_id',
      },
      {
        entity: CatalogoItemChecklist,
        property: 'setorTipoOpcao',
        optionColumn: 'setor_tipo_opcao_id',
      },
    ] as const;

    for (const mapping of relationMappings) {
      const metadata = AppDataSource.getMetadata(mapping.entity);
      const relation = metadata.relations.find((item) => item.propertyName === mapping.property);
      const joinColumnPairs = relation?.joinColumns.map((column) => ({
        local: column.databaseName,
        referenced: column.referencedColumn?.propertyName,
      })) ?? [];
      expect(metadata.columns.filter((column) => column.databaseName === 'planta_id')).toHaveLength(1);
      expect(joinColumnPairs).toHaveLength(2);
      expect(joinColumnPairs).toContainEqual({ local: 'planta_id', referenced: 'plantaId' });
      expect(joinColumnPairs).toContainEqual({ local: mapping.optionColumn, referenced: 'id' });
      expect(relation?.persistenceEnabled).toBe(false);
    }
    expect(AppDataSource.getMetadata(ConfigOpcao).indices.map((index) => index.name)).toContain(
      'uq_config_opcoes_planta_id_id',
    );

    const [setorCategoria] = (await AppDataSource.query(
      `SELECT id::text AS id FROM "${SCHEMA}"."config_categorias" WHERE slug = 'setor_tipo'`,
    )) as Array<{ id: string }>;
    const [corteCategoria] = (await AppDataSource.query(
      `SELECT id::text AS id FROM "${SCHEMA}"."config_categorias" WHERE slug = 'subsetor_corte'`,
    )) as Array<{ id: string }>;

    const plantaA = uuidv7();
    const plantaB = uuidv7();
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."plantas" (id, codigo, nome, ativo)
       VALUES ($1, 'H2A', 'Planta H2 A', TRUE), ($2, 'H2B', 'Planta H2 B', TRUE)`,
      [plantaA, plantaB],
    );

    const optionIds = {
      setorLocal: uuidv7(),
      setorLocalAlternativa: uuidv7(),
      setorOutraPlanta: uuidv7(),
      setorCategoriaIncorreta: uuidv7(),
      corteLocal: uuidv7(),
      corteLocalAlternativa: uuidv7(),
      corteSemDestinoLocal: uuidv7(),
      templateLocal: uuidv7(),
      templateLocalAlternativa: uuidv7(),
      templateOutraPlanta: uuidv7(),
      catalogoLocal: uuidv7(),
      catalogoLocalAlternativa: uuidv7(),
      catalogoOutraPlanta: uuidv7(),
    };
    const options = [
      {
        id: optionIds.setorLocal,
        plantaId: plantaA,
        categoriaId: setorCategoria.id,
        valor: 'H2_SETOR',
        label: 'Setor local preservado',
        ordem: 41,
        ativo: false,
      },
      {
        id: optionIds.setorLocalAlternativa,
        plantaId: plantaA,
        categoriaId: setorCategoria.id,
        valor: 'H2_SETOR_ALTERNATIVA',
        label: 'Setor alternativo local',
        ordem: 42,
        ativo: true,
      },
      {
        id: optionIds.setorOutraPlanta,
        plantaId: plantaB,
        categoriaId: setorCategoria.id,
        valor: 'H2_SETOR',
        label: 'Setor de outra planta',
        ordem: 3,
        ativo: true,
      },
      {
        id: optionIds.setorCategoriaIncorreta,
        plantaId: plantaB,
        categoriaId: corteCategoria.id,
        valor: 'H2_SETOR',
        label: 'Categoria incorreta',
        ordem: 4,
        ativo: true,
      },
      {
        id: optionIds.corteLocal,
        plantaId: plantaA,
        categoriaId: corteCategoria.id,
        valor: 'H2_CORTE_EXISTENTE',
        label: 'Corte local preservado',
        ordem: 51,
        ativo: false,
      },
      {
        id: optionIds.corteLocalAlternativa,
        plantaId: plantaA,
        categoriaId: corteCategoria.id,
        valor: 'H2_CORTE_ALTERNATIVA',
        label: 'Corte alternativo local',
        ordem: 52,
        ativo: true,
      },
      {
        id: optionIds.corteSemDestinoLocal,
        plantaId: plantaB,
        categoriaId: corteCategoria.id,
        valor: 'H2_CORTE_CLONAR',
        label: 'Subsetor copiado da origem',
        ordem: 27,
        ativo: false,
      },
      {
        id: optionIds.templateLocal,
        plantaId: plantaA,
        categoriaId: setorCategoria.id,
        valor: 'H2_TEMPLATE',
        label: 'Template local preservado',
        ordem: 61,
        ativo: false,
      },
      {
        id: optionIds.templateLocalAlternativa,
        plantaId: plantaA,
        categoriaId: setorCategoria.id,
        valor: 'H2_TEMPLATE_ALTERNATIVA',
        label: 'Template alternativo local',
        ordem: 62,
        ativo: true,
      },
      {
        id: optionIds.templateOutraPlanta,
        plantaId: plantaB,
        categoriaId: setorCategoria.id,
        valor: 'H2_TEMPLATE',
        label: 'Template de outra planta',
        ordem: 5,
        ativo: true,
      },
      {
        id: optionIds.catalogoLocal,
        plantaId: plantaA,
        categoriaId: setorCategoria.id,
        valor: 'H2_CATALOGO',
        label: 'Catálogo local preservado',
        ordem: 71,
        ativo: false,
      },
      {
        id: optionIds.catalogoLocalAlternativa,
        plantaId: plantaA,
        categoriaId: setorCategoria.id,
        valor: 'H2_CATALOGO_ALTERNATIVA',
        label: 'Catálogo alternativo local',
        ordem: 72,
        ativo: true,
      },
      {
        id: optionIds.catalogoOutraPlanta,
        plantaId: plantaB,
        categoriaId: setorCategoria.id,
        valor: 'H2_CATALOGO',
        label: 'Catálogo de outra planta',
        ordem: 6,
        ativo: true,
      },
    ];
    for (const option of options) {
      await AppDataSource.query(
        `INSERT INTO "${SCHEMA}"."config_opcoes"
           (id, planta_id, categoria_id, valor, label, ordem, ativo)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [option.id, option.plantaId, option.categoriaId, option.valor, option.label, option.ordem, option.ativo],
      );
    }

    const marcaId = uuidv7();
    const modeloId = uuidv7();
    const setorId = uuidv7();
    const pecaId = uuidv7();
    const templateId = uuidv7();
    const itemCatalogoId = uuidv7();
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."marcas" (id, planta_id, nome) VALUES ($1, $2, 'Marca H2')`,
      [marcaId, plantaA],
    );
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."modelos" (id, planta_id, marca_id, codigo_produto, nome)
       VALUES ($1, $2, $3, '987654321', 'Modelo H2')`,
      [modeloId, plantaA, marcaId],
    );
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."setores"
         (id, planta_id, nome, tipo_opcao_id, ordem_fluxo, is_condicional, ativo)
       VALUES ($1, $2, 'Setor H2', $3, 1, FALSE, TRUE)`,
      [setorId, plantaA, optionIds.setorLocal],
    );
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."pecas"
         (id, planta_id, modelo_id, nome, setor_corte_opcao_id)
       VALUES ($1, $2, $3, 'Peça H2', $4)`,
      [pecaId, plantaA, modeloId, optionIds.corteLocal],
    );
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."checklist_templates"
         (id, planta_id, marca_id, setor_tipo_opcao_id, nome)
       VALUES ($1, $2, $3, $4, 'Template H2')`,
      [templateId, plantaA, marcaId, optionIds.templateLocal],
    );
    await AppDataSource.query(
      `INSERT INTO "${SCHEMA}"."catalogo_itens_checklist"
         (id, planta_id, setor_tipo_opcao_id, numero_item, descricao)
       VALUES ($1, $2, $3, 1, 'Item H2')`,
      [itemCatalogoId, plantaA, optionIds.catalogoLocal],
    );

    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = NULL WHERE id = $1`,
      [pecaId],
    );
    const [pecaNula] = (await AppDataSource.query(
      `SELECT setor_corte_opcao_id FROM "${SCHEMA}"."pecas" WHERE id = $1`,
      [pecaId],
    )) as Array<{ setor_corte_opcao_id: string | null }>;
    expect(pecaNula.setor_corte_opcao_id).toBeNull();
    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
      [optionIds.corteLocal, pecaId],
    );

    const configOpcaoRepo = AppDataSource.getRepository(ConfigOpcao);
    const setorRepo = AppDataSource.getRepository(Setor);
    const pecaRepo = AppDataSource.getRepository(Peca);
    const templateRepo = AppDataSource.getRepository(ChecklistTemplate);
    const catalogoItemRepo = AppDataSource.getRepository(CatalogoItemChecklist);
    const [setorAlternativo, setorCruzado, corteAlternativo, corteCruzado, templateAlternativo,
      templateCruzado, catalogoAlternativo, catalogoCruzado] = await Promise.all([
      configOpcaoRepo.findOneByOrFail({ id: optionIds.setorLocalAlternativa }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.setorOutraPlanta }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.corteLocalAlternativa }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.corteSemDestinoLocal }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.templateLocalAlternativa }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.templateOutraPlanta }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.catalogoLocalAlternativa }),
      configOpcaoRepo.findOneByOrFail({ id: optionIds.catalogoOutraPlanta }),
    ]);
    const expectCompositeFkRejection = async (save: () => Promise<unknown>, constraint: string) => {
      await expect(save()).rejects.toMatchObject({
        driverError: expect.objectContaining({ constraint }),
      });
    };

    const setorParaSalvar = await setorRepo.findOneByOrFail({ id: setorId });
    setorParaSalvar.tipoOpcaoId = setorAlternativo.id;
    setorParaSalvar.tipoOpcao = setorAlternativo;
    await setorRepo.save(setorParaSalvar);
    const [setorSalvo] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, tipo_opcao_id::text AS option_id
       FROM "${SCHEMA}"."setores" WHERE id = $1`,
      [setorId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(setorSalvo).toEqual({ planta_id: plantaA, option_id: optionIds.setorLocalAlternativa });

    const setorCruzadoParaSalvar = await setorRepo.findOneByOrFail({ id: setorId });
    setorCruzadoParaSalvar.tipoOpcaoId = setorCruzado.id;
    setorCruzadoParaSalvar.tipoOpcao = setorCruzado;
    await expectCompositeFkRejection(
      () => setorRepo.save(setorCruzadoParaSalvar),
      'fk_setores_planta_tipo_opcao',
    );
    const [setorAposRejeicao] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, tipo_opcao_id::text AS option_id
       FROM "${SCHEMA}"."setores" WHERE id = $1`,
      [setorId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(setorAposRejeicao).toEqual({ planta_id: plantaA, option_id: optionIds.setorLocalAlternativa });

    const pecaParaSalvar = await pecaRepo.findOneByOrFail({ id: pecaId });
    pecaParaSalvar.setorCorteOpcaoId = corteAlternativo.id;
    pecaParaSalvar.setorCorteOpcao = corteAlternativo;
    await pecaRepo.save(pecaParaSalvar);
    const [pecaSalva] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, setor_corte_opcao_id::text AS option_id
       FROM "${SCHEMA}"."pecas" WHERE id = $1`,
      [pecaId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(pecaSalva).toEqual({ planta_id: plantaA, option_id: optionIds.corteLocalAlternativa });

    const pecaCruzadaParaSalvar = await pecaRepo.findOneByOrFail({ id: pecaId });
    pecaCruzadaParaSalvar.setorCorteOpcaoId = corteCruzado.id;
    pecaCruzadaParaSalvar.setorCorteOpcao = corteCruzado;
    await expectCompositeFkRejection(
      () => pecaRepo.save(pecaCruzadaParaSalvar),
      'fk_pecas_planta_setor_corte_opcao',
    );
    const [pecaAposRejeicao] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, setor_corte_opcao_id::text AS option_id
       FROM "${SCHEMA}"."pecas" WHERE id = $1`,
      [pecaId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(pecaAposRejeicao).toEqual({ planta_id: plantaA, option_id: optionIds.corteLocalAlternativa });

    const templateParaSalvar = await templateRepo.findOneByOrFail({ id: templateId });
    templateParaSalvar.setorTipoOpcaoId = templateAlternativo.id;
    templateParaSalvar.setorTipoOpcao = templateAlternativo;
    await templateRepo.save(templateParaSalvar);
    const [templateSalvo] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, setor_tipo_opcao_id::text AS option_id
       FROM "${SCHEMA}"."checklist_templates" WHERE id = $1`,
      [templateId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(templateSalvo).toEqual({ planta_id: plantaA, option_id: optionIds.templateLocalAlternativa });

    const templateCruzadoParaSalvar = await templateRepo.findOneByOrFail({ id: templateId });
    templateCruzadoParaSalvar.setorTipoOpcaoId = templateCruzado.id;
    templateCruzadoParaSalvar.setorTipoOpcao = templateCruzado;
    await expectCompositeFkRejection(
      () => templateRepo.save(templateCruzadoParaSalvar),
      'fk_checklist_templates_planta_setor_tipo_opcao',
    );
    const [templateAposRejeicao] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, setor_tipo_opcao_id::text AS option_id
       FROM "${SCHEMA}"."checklist_templates" WHERE id = $1`,
      [templateId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(templateAposRejeicao).toEqual({
      planta_id: plantaA,
      option_id: optionIds.templateLocalAlternativa,
    });

    const catalogoItemParaSalvar = await catalogoItemRepo.findOneByOrFail({ id: itemCatalogoId });
    catalogoItemParaSalvar.setorTipoOpcaoId = catalogoAlternativo.id;
    catalogoItemParaSalvar.setorTipoOpcao = catalogoAlternativo;
    await catalogoItemRepo.save(catalogoItemParaSalvar);
    const [catalogoItemSalvo] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, setor_tipo_opcao_id::text AS option_id
       FROM "${SCHEMA}"."catalogo_itens_checklist" WHERE id = $1`,
      [itemCatalogoId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(catalogoItemSalvo).toEqual({
      planta_id: plantaA,
      option_id: optionIds.catalogoLocalAlternativa,
    });

    const catalogoItemCruzadoParaSalvar = await catalogoItemRepo.findOneByOrFail({ id: itemCatalogoId });
    catalogoItemCruzadoParaSalvar.setorTipoOpcaoId = catalogoCruzado.id;
    catalogoItemCruzadoParaSalvar.setorTipoOpcao = catalogoCruzado;
    await expectCompositeFkRejection(
      () => catalogoItemRepo.save(catalogoItemCruzadoParaSalvar),
      'fk_catalogo_itens_checklist_planta_setor_tipo_opcao',
    );
    const [catalogoItemAposRejeicao] = (await AppDataSource.query(
      `SELECT planta_id::text AS planta_id, setor_tipo_opcao_id::text AS option_id
       FROM "${SCHEMA}"."catalogo_itens_checklist" WHERE id = $1`,
      [itemCatalogoId],
    )) as Array<{ planta_id: string; option_id: string }>;
    expect(catalogoItemAposRejeicao).toEqual({
      planta_id: plantaA,
      option_id: optionIds.catalogoLocalAlternativa,
    });

    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."setores" SET tipo_opcao_id = $1 WHERE id = $2`,
      [optionIds.setorLocal, setorId],
    );
    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
      [optionIds.corteLocal, pecaId],
    );
    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."checklist_templates" SET setor_tipo_opcao_id = $1 WHERE id = $2`,
      [optionIds.templateLocal, templateId],
    );
    await AppDataSource.query(
      `UPDATE "${SCHEMA}"."catalogo_itens_checklist" SET setor_tipo_opcao_id = $1 WHERE id = $2`,
      [optionIds.catalogoLocal, itemCatalogoId],
    );

    const invalidCrossPlantUpdates = [
      [`UPDATE "${SCHEMA}"."setores" SET tipo_opcao_id = $1 WHERE id = $2`, optionIds.setorOutraPlanta, setorId],
      [
        `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
        optionIds.corteSemDestinoLocal,
        pecaId,
      ],
      [
        `UPDATE "${SCHEMA}"."checklist_templates" SET setor_tipo_opcao_id = $1 WHERE id = $2`,
        optionIds.templateOutraPlanta,
        templateId,
      ],
      [
        `UPDATE "${SCHEMA}"."catalogo_itens_checklist" SET setor_tipo_opcao_id = $1 WHERE id = $2`,
        optionIds.catalogoOutraPlanta,
        itemCatalogoId,
      ],
    ] as const;
    for (const [sql, crossPlantOptionId, entityId] of invalidCrossPlantUpdates) {
      await expect(AppDataSource.query(sql, [crossPlantOptionId, entityId])).rejects.toThrow();
    }

    const migration = new FksCompostasConfigOpcaoPorPlanta1792607300000();
    const queryRunner = AppDataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.startTransaction();
      await migration.down(queryRunner);
      await queryRunner.commitTransaction();

      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."setores" SET tipo_opcao_id = $1 WHERE id = $2`,
        [optionIds.setorCategoriaIncorreta, setorId],
      );
      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
        [optionIds.corteSemDestinoLocal, pecaId],
      );
      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."checklist_templates" SET setor_tipo_opcao_id = $1 WHERE id = $2`,
        [optionIds.templateOutraPlanta, templateId],
      );
      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."catalogo_itens_checklist" SET setor_tipo_opcao_id = $1 WHERE id = $2`,
        [optionIds.catalogoOutraPlanta, itemCatalogoId],
      );

      await queryRunner.startTransaction();
      await migration.up(queryRunner);
      await queryRunner.commitTransaction();

      const [repairedSetor] = (await AppDataSource.query(
        `SELECT tipo_opcao_id::text AS option_id FROM "${SCHEMA}"."setores" WHERE id = $1`,
        [setorId],
      )) as Array<{ option_id: string }>;
      expect(repairedSetor.option_id).toBe(optionIds.setorLocal);

      const [repairedPeca] = (await AppDataSource.query(
        `SELECT o.id::text AS option_id, o.planta_id::text AS planta_id,
                o.categoria_id::text AS categoria_id, o.valor, o.label, o.ordem, o.ativo
         FROM "${SCHEMA}"."pecas" p
         JOIN "${SCHEMA}"."config_opcoes" o ON o.id = p.setor_corte_opcao_id
         WHERE p.id = $1`,
        [pecaId],
      )) as Array<{
        option_id: string;
        planta_id: string;
        categoria_id: string;
        valor: string;
        label: string;
        ordem: number;
        ativo: boolean;
      }>;
      expect(repairedPeca.planta_id).toBe(plantaA);
      expect(repairedPeca.categoria_id).toBe(corteCategoria.id);
      expect(repairedPeca.valor).toBe('H2_CORTE_CLONAR');
      expect(repairedPeca.label).toBe('Subsetor copiado da origem');
      expect(repairedPeca.ordem).toBe(27);
      expect(repairedPeca.ativo).toBe(false);
      expect(repairedPeca.option_id).not.toBe(optionIds.corteSemDestinoLocal);

      const [configuracaoLocalPreservada] = (await AppDataSource.query(
        `SELECT label, ordem, ativo FROM "${SCHEMA}"."config_opcoes" WHERE id = $1`,
        [optionIds.setorLocal],
      )) as Array<{ label: string; ordem: number; ativo: boolean }>;
      expect(configuracaoLocalPreservada).toEqual({
        label: 'Setor local preservado',
        ordem: 41,
        ativo: false,
      });

      const [repairedTemplate] = (await AppDataSource.query(
        `SELECT setor_tipo_opcao_id::text AS option_id FROM "${SCHEMA}"."checklist_templates" WHERE id = $1`,
        [templateId],
      )) as Array<{ option_id: string }>;
      const [repairedCatalogItem] = (await AppDataSource.query(
        `SELECT setor_tipo_opcao_id::text AS option_id FROM "${SCHEMA}"."catalogo_itens_checklist" WHERE id = $1`,
        [itemCatalogoId],
      )) as Array<{ option_id: string }>;
      expect(repairedTemplate.option_id).toBe(optionIds.templateLocal);
      expect(repairedCatalogItem.option_id).toBe(optionIds.catalogoLocal);

      const [preservedRows] = (await AppDataSource.query(
        `SELECT
           (SELECT count(*)::int FROM "${SCHEMA}"."setores" WHERE id = $1) AS setores,
           (SELECT count(*)::int FROM "${SCHEMA}"."pecas" WHERE id = $2) AS pecas,
           (SELECT count(*)::int FROM "${SCHEMA}"."checklist_templates" WHERE id = $3) AS templates,
           (SELECT count(*)::int FROM "${SCHEMA}"."catalogo_itens_checklist" WHERE id = $4) AS catalogo`,
        [setorId, pecaId, templateId, itemCatalogoId],
      )) as Array<{ setores: number; pecas: number; templates: number; catalogo: number }>;
      expect(preservedRows).toEqual({ setores: 1, pecas: 1, templates: 1, catalogo: 1 });

      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = NULL WHERE id = $1`,
        [pecaId],
      );
      const [nullStillAllowed] = (await AppDataSource.query(
        `SELECT setor_corte_opcao_id FROM "${SCHEMA}"."pecas" WHERE id = $1`,
        [pecaId],
      )) as Array<{ setor_corte_opcao_id: string | null }>;
      expect(nullStillAllowed.setor_corte_opcao_id).toBeNull();
      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
        [repairedPeca.option_id, pecaId],
      );

      await queryRunner.startTransaction();
      await migration.down(queryRunner);
      await queryRunner.commitTransaction();

      const [downStructure] = (await AppDataSource.query(
        `SELECT
           (SELECT count(*)::int FROM pg_catalog.pg_constraint c
            JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = '${SCHEMA}' AND c.conname IN (
              'fk_setores_planta_tipo_opcao',
              'fk_pecas_planta_setor_corte_opcao',
              'fk_checklist_templates_planta_setor_tipo_opcao',
              'fk_catalogo_itens_checklist_planta_setor_tipo_opcao'
            )) AS composite_fks,
           (SELECT count(*)::int FROM pg_catalog.pg_constraint c
            JOIN pg_catalog.pg_class child_table ON child_table.oid = c.conrelid
            JOIN pg_catalog.pg_namespace child_schema ON child_schema.oid = child_table.relnamespace
            JOIN pg_catalog.pg_attribute child_option
              ON child_option.attrelid = child_table.oid AND child_option.attname = 'setor_tipo_opcao_id'
            JOIN pg_catalog.pg_class parent_table ON parent_table.oid = c.confrelid
            JOIN pg_catalog.pg_namespace parent_schema ON parent_schema.oid = parent_table.relnamespace
            JOIN pg_catalog.pg_attribute parent_id
              ON parent_id.attrelid = parent_table.oid AND parent_id.attname = 'id'
            WHERE c.contype = 'f'
              AND c.conname = 'fk_catalogo_itens_checklist_setor_tipo_opcao_legacy'
              AND child_schema.nspname = '${SCHEMA}'
              AND child_table.relname = 'catalogo_itens_checklist'
              AND parent_schema.nspname = '${SCHEMA}'
              AND parent_table.relname = 'config_opcoes'
              AND cardinality(c.conkey) = 1 AND c.conkey[1] = child_option.attnum
              AND cardinality(c.confkey) = 1 AND c.confkey[1] = parent_id.attnum
              AND c.confdeltype = 'r' AND c.confupdtype = 'a') AS legacy_catalog_fk,
           (SELECT count(*)::int FROM pg_catalog.pg_class i
            JOIN pg_catalog.pg_namespace n ON n.oid = i.relnamespace
            WHERE n.nspname = '${SCHEMA}' AND i.relkind = 'i' AND i.relname IN (
              'uq_config_opcoes_planta_id_id',
              'idx_setores_planta_tipo_opcao',
              'idx_pecas_planta_setor_corte_opcao',
              'idx_checklist_templates_planta_setor_tipo'
            )) AS new_indexes,
           (SELECT count(*)::int FROM pg_catalog.pg_class i
            JOIN pg_catalog.pg_namespace n ON n.oid = i.relnamespace
            WHERE n.nspname = '${SCHEMA}' AND i.relkind = 'i'
              AND i.relname = 'idx_catalogo_itens_checklist_planta_setor')
             AS retained_catalog_index`,
      )) as Array<{
        composite_fks: number;
        legacy_catalog_fk: number;
        new_indexes: number;
        retained_catalog_index: number;
      }>;
      expect(downStructure).toEqual({
        composite_fks: 0,
        legacy_catalog_fk: 1,
        new_indexes: 0,
        retained_catalog_index: 1,
      });

      const [repairedDataAfterDown] = (await AppDataSource.query(
        `SELECT
           (SELECT tipo_opcao_id::text FROM "${SCHEMA}"."setores" WHERE id = $1) AS setor_option_id,
           (SELECT setor_corte_opcao_id::text FROM "${SCHEMA}"."pecas" WHERE id = $2) AS peca_option_id,
           (SELECT setor_tipo_opcao_id::text FROM "${SCHEMA}"."checklist_templates" WHERE id = $3) AS template_option_id,
           (SELECT setor_tipo_opcao_id::text FROM "${SCHEMA}"."catalogo_itens_checklist" WHERE id = $4) AS catalogo_option_id,
           (SELECT planta_id::text FROM "${SCHEMA}"."pecas" WHERE id = $2) AS peca_planta_id`,
        [setorId, pecaId, templateId, itemCatalogoId],
      )) as Array<{
        setor_option_id: string;
        peca_option_id: string;
        template_option_id: string;
        catalogo_option_id: string;
        peca_planta_id: string;
      }>;
      expect(repairedDataAfterDown).toEqual({
        setor_option_id: optionIds.setorLocal,
        peca_option_id: repairedPeca.option_id,
        template_option_id: optionIds.templateLocal,
        catalogo_option_id: optionIds.catalogoLocal,
        peca_planta_id: plantaA,
      });

      const [cloneAfterDown] = (await AppDataSource.query(
        `SELECT planta_id::text AS planta_id, categoria_id::text AS categoria_id,
                valor, label, ordem, ativo
         FROM "${SCHEMA}"."config_opcoes" WHERE id = $1`,
        [repairedPeca.option_id],
      )) as Array<{
        planta_id: string;
        categoria_id: string;
        valor: string;
        label: string;
        ordem: number;
        ativo: boolean;
      }>;
      expect(cloneAfterDown).toEqual({
        planta_id: plantaA,
        categoria_id: corteCategoria.id,
        valor: 'H2_CORTE_CLONAR',
        label: 'Subsetor copiado da origem',
        ordem: 27,
        ativo: false,
      });

      await AppDataSource.query(
        `INSERT INTO "${SCHEMA}"."config_opcoes"
           (id, planta_id, categoria_id, valor, label, ordem, ativo)
         VALUES ($1, $2, $3, ' h2_corte_clonar ', 'Ambíguo', 2, TRUE)`,
        [uuidv7(), plantaA, corteCategoria.id],
      );
      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
        [optionIds.corteSemDestinoLocal, pecaId],
      );
      const [opcaoCountBeforeAmbiguity] = (await AppDataSource.query(
        `SELECT count(*)::int AS count FROM "${SCHEMA}"."config_opcoes" WHERE planta_id = $1`,
        [plantaA],
      )) as Array<{ count: number }>;

      await queryRunner.startTransaction();
      try {
        await expect(migration.up(queryRunner)).rejects.toThrow('ambígua');
      } finally {
        if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      }

      const [opcaoCountAfterAmbiguity] = (await AppDataSource.query(
        `SELECT count(*)::int AS count FROM "${SCHEMA}"."config_opcoes" WHERE planta_id = $1`,
        [plantaA],
      )) as Array<{ count: number }>;
      const [unmodifiedAmbiguousReference] = (await AppDataSource.query(
        `SELECT setor_corte_opcao_id::text AS option_id FROM "${SCHEMA}"."pecas" WHERE id = $1`,
        [pecaId],
      )) as Array<{ option_id: string }>;
      expect(opcaoCountAfterAmbiguity.count).toBe(opcaoCountBeforeAmbiguity.count);
      expect(unmodifiedAmbiguousReference.option_id).toBe(optionIds.corteSemDestinoLocal);

      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."pecas" SET setor_corte_opcao_id = $1 WHERE id = $2`,
        [repairedPeca.option_id, pecaId],
      );
      await queryRunner.startTransaction();
      await migration.up(queryRunner);
      await queryRunner.commitTransaction();
    } catch (error) {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  });

  it('impõe integridade por planta nos vínculos operacionais sem reparar dados automaticamente', async () => {
    const relationMappings = [
      {
        entity: EstacaoTrabalho,
        property: 'setor',
        foreignKeyColumn: 'setor_id',
        onDelete: 'RESTRICT',
      },
      {
        entity: Modelo,
        property: 'marca',
        foreignKeyColumn: 'marca_id',
        onDelete: 'RESTRICT',
      },
      {
        entity: Peca,
        property: 'modelo',
        foreignKeyColumn: 'modelo_id',
        onDelete: 'RESTRICT',
      },
      {
        entity: RotaModelo,
        property: 'modelo',
        foreignKeyColumn: 'modelo_id',
        onDelete: 'CASCADE',
      },
      {
        entity: RotaModelo,
        property: 'setor',
        foreignKeyColumn: 'setor_id',
        onDelete: 'RESTRICT',
      },
      {
        entity: OrdemTeste,
        property: 'modelo',
        foreignKeyColumn: 'modelo_id',
        onDelete: 'RESTRICT',
      },
    ] as const;

    for (const mapping of relationMappings) {
      const metadata = AppDataSource.getMetadata(mapping.entity);
      const relation = metadata.relations.find((item) => item.propertyName === mapping.property);
      const joinColumnPairs = relation?.joinColumns.map((column) => ({
        local: column.databaseName,
        referenced: column.referencedColumn?.propertyName,
      })) ?? [];
      expect(metadata.columns.filter((column) => column.databaseName === 'planta_id')).toHaveLength(1);
      expect(joinColumnPairs).toHaveLength(2);
      expect(joinColumnPairs).toContainEqual({ local: 'planta_id', referenced: 'plantaId' });
      expect(joinColumnPairs).toContainEqual({ local: mapping.foreignKeyColumn, referenced: 'id' });
      expect(relation?.persistenceEnabled).toBe(false);
      expect(relation?.isNullable).toBe(false);
      expect(relation?.onDelete).toBe(mapping.onDelete);

      const [column] = (await AppDataSource.query(
        `SELECT is_nullable FROM information_schema.columns
         WHERE table_schema = $1 AND table_name = $2 AND column_name = $3`,
        [SCHEMA, metadata.tableName, mapping.foreignKeyColumn],
      )) as Array<{ is_nullable: string }>;
      expect(column.is_nullable).toBe('NO');
    }

    const requiredUniqueIndexes = [
      { entity: Setor, name: 'uq_setores_planta_id_id' },
      { entity: Marca, name: 'uq_marcas_planta_id_id' },
      { entity: Modelo, name: 'uq_modelos_planta_id_id' },
    ] as const;
    for (const required of requiredUniqueIndexes) {
      expect(AppDataSource.getMetadata(required.entity).indices.map((index) => index.name)).toContain(
        required.name,
      );
    }

    const cenarioA = await seedCenarioTransferencia('H22_A');
    const cenarioB = await seedCenarioTransferencia('H22_B');
    const estacaoRepo = AppDataSource.getRepository(EstacaoTrabalho);
    const modeloRepo = AppDataSource.getRepository(Modelo);
    const pecaRepo = AppDataSource.getRepository(Peca);
    const rotaRepo = AppDataSource.getRepository(RotaModelo);
    const ordemRepo = AppDataSource.getRepository(OrdemTeste);

    const estacao = await estacaoRepo.save(
      estacaoRepo.create({
        plantaId: cenarioA.planta.id,
        setorId: cenarioA.setor1.id,
        setor: cenarioA.setor1,
        codigo: 'H22-ESTACAO',
        ativo: true,
      }),
    );
    const peca = await pecaRepo.save(
      pecaRepo.create({
        plantaId: cenarioA.planta.id,
        modeloId: cenarioA.modelo.id,
        modelo: cenarioA.modelo,
        nome: 'Peça de integração H2.2',
        catalogoPecaId: null,
        setorCorteOpcaoId: null,
      }),
    );
    const rota = await rotaRepo.save(
      rotaRepo.create({
        plantaId: cenarioA.planta.id,
        modeloId: cenarioA.modelo.id,
        modelo: cenarioA.modelo,
        setorId: cenarioA.setor1.id,
        setor: cenarioA.setor1,
        ordem: 1,
        slaAlvoMin: 1440,
      }),
    );

    const estacaoCarregada = await estacaoRepo.findOne({
      where: { id: estacao.id },
      relations: { setor: true },
    });
    const modeloCarregado = await modeloRepo.findOne({
      where: { id: cenarioA.modelo.id },
      relations: { marca: true },
    });
    const pecaCarregada = await pecaRepo.findOne({
      where: { id: peca.id },
      relations: { modelo: true },
    });
    const rotaCarregada = await rotaRepo.findOne({
      where: { id: rota.id },
      relations: { modelo: true, setor: true },
    });
    const ordemCarregada = await ordemRepo.findOne({
      where: { id: cenarioA.ordem.id },
      relations: { modelo: true },
    });
    expect(estacaoCarregada?.setor.id).toBe(cenarioA.setor1.id);
    expect(modeloCarregado?.marca.id).toBe(cenarioA.marca.id);
    expect(pecaCarregada?.modelo.id).toBe(cenarioA.modelo.id);
    expect(rotaCarregada?.modelo.id).toBe(cenarioA.modelo.id);
    expect(rotaCarregada?.setor.id).toBe(cenarioA.setor1.id);
    expect(ordemCarregada?.modelo.id).toBe(cenarioA.modelo.id);

    const expectCompositeFkRejection = async (save: () => Promise<unknown>, constraint: string) => {
      await expect(save()).rejects.toMatchObject({
        driverError: expect.objectContaining({ constraint }),
      });
    };
    const expectReferenceUnchanged = async (
      table: 'estacoes_trabalho' | 'modelos' | 'pecas' | 'rota_modelo' | 'ordens_teste',
      column: 'setor_id' | 'marca_id' | 'modelo_id',
      id: string,
      expectedReferenceId: string,
    ) => {
      const [row] = (await AppDataSource.query(
        `SELECT planta_id::text AS planta_id, "${column}"::text AS reference_id
         FROM "${SCHEMA}"."${table}" WHERE id = $1`,
        [id],
      )) as Array<{ planta_id: string; reference_id: string }>;
      expect(row).toEqual({ planta_id: cenarioA.planta.id, reference_id: expectedReferenceId });
    };

    const estacaoComSetorCruzado = await estacaoRepo.findOneByOrFail({ id: estacao.id });
    estacaoComSetorCruzado.setorId = cenarioB.setor1.id;
    estacaoComSetorCruzado.setor = cenarioB.setor1;
    await expectCompositeFkRejection(
      () => estacaoRepo.save(estacaoComSetorCruzado),
      'fk_estacoes_trabalho_planta_setor',
    );
    await expectReferenceUnchanged('estacoes_trabalho', 'setor_id', estacao.id, cenarioA.setor1.id);

    const modeloComMarcaCruzada = await modeloRepo.findOneByOrFail({ id: cenarioA.modelo.id });
    modeloComMarcaCruzada.marcaId = cenarioB.marca.id;
    modeloComMarcaCruzada.marca = cenarioB.marca;
    await expectCompositeFkRejection(
      () => modeloRepo.save(modeloComMarcaCruzada),
      'fk_modelos_planta_marca',
    );
    await expectReferenceUnchanged('modelos', 'marca_id', cenarioA.modelo.id, cenarioA.marca.id);

    const pecaComModeloCruzado = await pecaRepo.findOneByOrFail({ id: peca.id });
    pecaComModeloCruzado.modeloId = cenarioB.modelo.id;
    pecaComModeloCruzado.modelo = cenarioB.modelo;
    await expectCompositeFkRejection(
      () => pecaRepo.save(pecaComModeloCruzado),
      'fk_pecas_planta_modelo',
    );
    await expectReferenceUnchanged('pecas', 'modelo_id', peca.id, cenarioA.modelo.id);

    const rotaComModeloCruzado = await rotaRepo.findOneByOrFail({ id: rota.id });
    rotaComModeloCruzado.modeloId = cenarioB.modelo.id;
    rotaComModeloCruzado.modelo = cenarioB.modelo;
    await expectCompositeFkRejection(
      () => rotaRepo.save(rotaComModeloCruzado),
      'fk_rota_modelo_planta_modelo',
    );
    await expectReferenceUnchanged('rota_modelo', 'modelo_id', rota.id, cenarioA.modelo.id);

    const rotaComSetorCruzado = await rotaRepo.findOneByOrFail({ id: rota.id });
    rotaComSetorCruzado.setorId = cenarioB.setor1.id;
    rotaComSetorCruzado.setor = cenarioB.setor1;
    await expectCompositeFkRejection(
      () => rotaRepo.save(rotaComSetorCruzado),
      'fk_rota_modelo_planta_setor',
    );
    await expectReferenceUnchanged('rota_modelo', 'setor_id', rota.id, cenarioA.setor1.id);

    const modeloSemOrdem = await modeloRepo.save(
      modeloRepo.create({
        plantaId: cenarioB.planta.id,
        marcaId: cenarioB.marca.id,
        codigoProduto: `${cenarioB.modelo.codigoProduto}1`,
        nome: 'Modelo sem ordem H2.2',
        status: ModeloStatus.EM_TESTE,
        ativo: true,
      }),
    );
    const ordemComModeloCruzado = await ordemRepo.findOneByOrFail({ id: cenarioA.ordem.id });
    ordemComModeloCruzado.modeloId = modeloSemOrdem.id;
    ordemComModeloCruzado.modelo = modeloSemOrdem;
    await expectCompositeFkRejection(
      () => ordemRepo.save(ordemComModeloCruzado),
      'fk_ordens_teste_planta_modelo',
    );
    await expectReferenceUnchanged('ordens_teste', 'modelo_id', cenarioA.ordem.id, cenarioA.modelo.id);

    const constraintNames = [
      'fk_estacoes_trabalho_planta_setor',
      'fk_modelos_planta_marca',
      'fk_pecas_planta_modelo',
      'fk_rota_modelo_planta_modelo',
      'fk_rota_modelo_planta_setor',
      'fk_ordens_teste_planta_modelo',
    ];
    const constraints = (await AppDataSource.query(
      `SELECT c.conname, c.confdeltype::text AS delete_code, c.convalidated
       FROM pg_constraint c
       JOIN pg_class child_table ON child_table.oid = c.conrelid
       JOIN pg_namespace child_schema ON child_schema.oid = child_table.relnamespace
       WHERE c.contype = 'f' AND child_schema.nspname = $1 AND c.conname = ANY($2::text[])`,
      [SCHEMA, constraintNames],
    )) as Array<{ conname: string; delete_code: string; convalidated: boolean }>;
    expect(Object.fromEntries(constraints.map((item) => [item.conname, item.delete_code]))).toEqual({
      fk_estacoes_trabalho_planta_setor: 'r',
      fk_modelos_planta_marca: 'r',
      fk_pecas_planta_modelo: 'r',
      fk_rota_modelo_planta_modelo: 'c',
      fk_rota_modelo_planta_setor: 'r',
      fk_ordens_teste_planta_modelo: 'r',
    });
    expect(constraints.every((item) => item.convalidated)).toBe(true);

    const migration = new FksCompostasRelacionamentosOperacionaisPorPlanta1792607400000();
    const migrationH23 = new IntegridadeEventosPorPlanta1792607500000();
    const queryRunner = AppDataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.startTransaction();
      await migrationH23.down(queryRunner);
      await migration.down(queryRunner);
      await queryRunner.commitTransaction();

      const legacyConstraints = (await AppDataSource.query(
        `SELECT c.conname, c.confdeltype::text AS delete_code FROM pg_constraint c
         JOIN pg_class child_table ON child_table.oid = c.conrelid
         JOIN pg_namespace child_schema ON child_schema.oid = child_table.relnamespace
         WHERE c.contype = 'f' AND child_schema.nspname = $1 AND c.conname = ANY($2::text[])`,
        [SCHEMA, [
          'FK_ab66cf6956b1e15b6319be60102',
          'FK_c0e31b1cdff2abf1f9dc0a5937e',
          'FK_f1f0c9b53475914aa6d30963b5d',
          'FK_0bf04179ffb14b7f91a801b18a3',
          'FK_913e6348e9e301f48f96a5e5ce4',
          'FK_b9624e03200c27394e1efee3adb',
        ]],
      )) as Array<{ conname: string; delete_code: string }>;
      expect(Object.fromEntries(legacyConstraints.map((item) => [item.conname, item.delete_code]))).toEqual({
        FK_ab66cf6956b1e15b6319be60102: 'r',
        FK_c0e31b1cdff2abf1f9dc0a5937e: 'r',
        FK_f1f0c9b53475914aa6d30963b5d: 'r',
        FK_0bf04179ffb14b7f91a801b18a3: 'c',
        FK_913e6348e9e301f48f96a5e5ce4: 'r',
        FK_b9624e03200c27394e1efee3adb: 'r',
      });

      await expectReferenceUnchanged('estacoes_trabalho', 'setor_id', estacao.id, cenarioA.setor1.id);
      await expectReferenceUnchanged('modelos', 'marca_id', cenarioA.modelo.id, cenarioA.marca.id);
      await expectReferenceUnchanged('pecas', 'modelo_id', peca.id, cenarioA.modelo.id);
      await expectReferenceUnchanged('rota_modelo', 'modelo_id', rota.id, cenarioA.modelo.id);
      await expectReferenceUnchanged('rota_modelo', 'setor_id', rota.id, cenarioA.setor1.id);
      await expectReferenceUnchanged('ordens_teste', 'modelo_id', cenarioA.ordem.id, cenarioA.modelo.id);

      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."rota_modelo" SET setor_id = $1 WHERE id = $2`,
        [cenarioB.setor1.id, rota.id],
      );
      const [inconsistenciaPreservadaAntes] = (await AppDataSource.query(
        `SELECT planta_id::text AS planta_id, setor_id::text AS setor_id
         FROM "${SCHEMA}"."rota_modelo" WHERE id = $1`,
        [rota.id],
      )) as Array<{ planta_id: string; setor_id: string }>;

      await queryRunner.startTransaction();
      try {
        await expect(migration.up(queryRunner)).rejects.toThrow('não altera planta_id nem repara dados');
      } finally {
        if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      }

      const [inconsistenciaPreservadaDepois] = (await AppDataSource.query(
        `SELECT planta_id::text AS planta_id, setor_id::text AS setor_id
         FROM "${SCHEMA}"."rota_modelo" WHERE id = $1`,
        [rota.id],
      )) as Array<{ planta_id: string; setor_id: string }>;
      expect(inconsistenciaPreservadaDepois).toEqual(inconsistenciaPreservadaAntes);
      expect(inconsistenciaPreservadaDepois).toEqual({
        planta_id: cenarioA.planta.id,
        setor_id: cenarioB.setor1.id,
      });
      const [partialMigrationObjects] = (await AppDataSource.query(
        `SELECT count(*)::int AS count FROM pg_class index_table
         JOIN pg_namespace index_schema ON index_schema.oid = index_table.relnamespace
         WHERE index_schema.nspname = $1 AND index_table.relkind = 'i'
           AND index_table.relname = ANY($2::text[])`,
        [SCHEMA, [
          'uq_setores_planta_id_id',
          'uq_marcas_planta_id_id',
          'uq_modelos_planta_id_id',
          'idx_rota_modelo_planta_setor',
          'idx_ordens_teste_planta_modelo',
        ]],
      )) as Array<{ count: number }>;
      expect(partialMigrationObjects.count).toBe(0);
      const [partialMigrationConstraints] = (await AppDataSource.query(
        `SELECT count(*)::int AS count FROM pg_constraint c
         JOIN pg_class child_table ON child_table.oid = c.conrelid
         JOIN pg_namespace child_schema ON child_schema.oid = child_table.relnamespace
         WHERE child_schema.nspname = $1 AND c.conname = ANY($2::text[])`,
        [SCHEMA, constraintNames],
      )) as Array<{ count: number }>;
      expect(partialMigrationConstraints.count).toBe(0);

      await AppDataSource.query(
        `UPDATE "${SCHEMA}"."rota_modelo" SET setor_id = $1 WHERE id = $2`,
        [cenarioA.setor1.id, rota.id],
      );
      await queryRunner.startTransaction();
      await migration.up(queryRunner);
      await migrationH23.up(queryRunner);
      await queryRunner.commitTransaction();

      await expectReferenceUnchanged('estacoes_trabalho', 'setor_id', estacao.id, cenarioA.setor1.id);
      await expectReferenceUnchanged('modelos', 'marca_id', cenarioA.modelo.id, cenarioA.marca.id);
      await expectReferenceUnchanged('pecas', 'modelo_id', peca.id, cenarioA.modelo.id);
      await expectReferenceUnchanged('rota_modelo', 'modelo_id', rota.id, cenarioA.modelo.id);
      await expectReferenceUnchanged('rota_modelo', 'setor_id', rota.id, cenarioA.setor1.id);
      await expectReferenceUnchanged('ordens_teste', 'modelo_id', cenarioA.ordem.id, cenarioA.modelo.id);
    } catch (error) {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  });

  it('garante vínculos por planta em eventos e rastreamentos particionados', async () => {
    for (const [entity, relations] of [
      [Rastreamento, ['peca', 'setor', 'estacao']],
      [EventoTransferencia, ['ordemTeste', 'setorOrigem', 'setorDestino']],
    ] as const) {
      const metadata = AppDataSource.getMetadata(entity);
      expect(metadata.columns.filter((column) => column.databaseName === 'planta_id')).toHaveLength(1);
      for (const property of relations) {
        const relation = metadata.relations.find((item) => item.propertyName === property);
        expect(relation?.persistenceEnabled).toBe(false);
        expect(relation?.joinColumns.map((column) => [column.databaseName, column.referencedColumn?.databaseName]))
          .toEqual(expect.arrayContaining([['planta_id', 'planta_id']]));
        expect(relation?.joinColumns).toHaveLength(2);
      }
    }
    const a = await seedCenarioTransferencia('H23_A');
    const b = await seedCenarioTransferencia('H23_B');
    const rastRepo = AppDataSource.getRepository(Rastreamento);
    const eventoRepo = AppDataSource.getRepository(EventoTransferencia);
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const pecaRepo = AppDataSource.getRepository(Peca);
    const estacaoRepo = AppDataSource.getRepository(EstacaoTrabalho);

    const peca = await pecaRepo.save(pecaRepo.create({ plantaId: a.planta.id, modeloId: a.modelo.id, nome: 'Peça H23', catalogoPecaId: null, setorCorteOpcaoId: null }));
    const estacao = await estacaoRepo.save(estacaoRepo.create({ plantaId: a.planta.id, setorId: a.setor1.id, codigo: 'H23-ESTACAO', ativo: true }));
    const rast = await rastRepo.save(rastRepo.create({
      plantaId: a.planta.id, ordemTesteId: a.ordem.id, setorId: a.setor1.id,
      pecaId: peca.id, estacaoId: estacao.id, operadorEntradaId: b.usuario.id,
      tipoLote: TipoLote.LOTE_PRINCIPAL, status: RastreamentoStatus.EM_PROCESSO, createdAt: new Date(),
    }));
    const evento = await eventoRepo.save(eventoRepo.create({
      plantaId: a.planta.id, ordemTesteId: a.ordem.id, setorOrigemId: a.setor1.id,
      setorDestinoId: a.setor2.id, operadorId: b.usuario.id,
      chaveIdempotencia: `h23-${uuidv7()}`, tipoLote: TipoLote.LOTE_PRINCIPAL,
      declaracao: DeclaracaoTransferencia.PARCIAL,
    }));
    const auditoria = await auditRepo.save(auditRepo.create({
      plantaId: a.planta.id, usuarioId: b.usuario.id, acao: 'H23', entidadeTipo: 'teste', entidadeId: a.ordem.id,
    }));
    await auditRepo.save(auditRepo.create({ plantaId: null, usuarioId: null, acao: 'H23_GLOBAL', entidadeTipo: 'teste', entidadeId: a.ordem.id }));
    expect((await rastRepo.findOneOrFail({ where: { id: rast.id, createdAt: rast.createdAt }, relations: { setor: true, peca: true, estacao: true } })).setor.id).toBe(a.setor1.id);
    expect((await eventoRepo.findOneOrFail({ where: { id: evento.id }, relations: { ordemTeste: true, setorOrigem: true, setorDestino: true } })).ordemTeste.id).toBe(a.ordem.id);
    expect(auditoria.plantaId).toBe(a.planta.id);

    const invalidos = [
      ['rastreamentos', 'setor_id', rast.id, b.setor1.id, 'fk_rastreamentos_planta_setor'],
      ['rastreamentos', 'peca_id', rast.id, (await pecaRepo.save(pecaRepo.create({ plantaId: b.planta.id, modeloId: b.modelo.id, nome: 'Peça H23 B', catalogoPecaId: null, setorCorteOpcaoId: null }))).id, 'fk_rastreamentos_planta_peca'],
      ['rastreamentos', 'estacao_id', rast.id, (await estacaoRepo.save(estacaoRepo.create({ plantaId: b.planta.id, setorId: b.setor1.id, codigo: 'H23-ESTACAO-B', ativo: true }))).id, 'fk_rastreamentos_planta_estacao'],
      ['eventos_transferencia', 'ordem_teste_id', evento.id, b.ordem.id, 'fk_eventos_planta_ordem'],
      ['eventos_transferencia', 'setor_origem_id', evento.id, b.setor1.id, 'fk_eventos_planta_origem'],
      ['eventos_transferencia', 'setor_destino_id', evento.id, b.setor1.id, 'fk_eventos_planta_destino'],
    ] as const;
    for (const [tabela, coluna, id, referencia, constraint] of invalidos) {
      await expect(AppDataSource.query(`UPDATE "${SCHEMA}"."${tabela}" SET "${coluna}" = $1 WHERE id = $2`, [referencia, id]))
        .rejects.toMatchObject({ driverError: expect.objectContaining({ constraint }) });
    }
    const rastCruzado = await rastRepo.findOneByOrFail({ id: rast.id, createdAt: rast.createdAt });
    rastCruzado.setorId = b.setor1.id;
    rastCruzado.setor = b.setor1;
    await expect(rastRepo.save(rastCruzado)).rejects.toMatchObject({ driverError: expect.objectContaining({ constraint: 'fk_rastreamentos_planta_setor' }) });
    expect((await rastRepo.findOneByOrFail({ id: rast.id, createdAt: rast.createdAt })).plantaId).toBe(a.planta.id);
    const eventoCruzado = await eventoRepo.findOneByOrFail({ id: evento.id });
    eventoCruzado.setorOrigemId = b.setor1.id;
    eventoCruzado.setorOrigem = b.setor1;
    await expect(eventoRepo.save(eventoCruzado)).rejects.toMatchObject({ driverError: expect.objectContaining({ constraint: 'fk_eventos_planta_origem' }) });
    expect((await eventoRepo.findOneByOrFail({ id: evento.id })).plantaId).toBe(a.planta.id);


    await AppDataSource.query(`SELECT "${SCHEMA}".garantir_particao_audit_log(2040)`);
    const [auditFutura] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}".audit_log (planta_id, usuario_id, acao, entidade_tipo, entidade_id, created_at)
       VALUES ($1, $2, 'H23_FUTURO', 'teste', $3, TIMESTAMP '2040-09-10 12:00:00.123456')
       RETURNING id::text AS id, tableoid::regclass::text AS particao, to_char(created_at, 'US') AS microssegundos`,
      [a.planta.id, b.usuario.id, a.ordem.id],
    )) as Array<{ id: string; particao: string; microssegundos: string }>;
    expect(auditFutura.id).toMatch(UUIDV7_REGEX);
    expect(auditFutura.particao).toContain('audit_log_y2040');
    expect(auditFutura.microssegundos).toBe('123456');

    await AppDataSource.query(`SELECT "${SCHEMA}".garantir_particao_rastreamentos_mes(DATE '2040-09-01')`);
    const [futuro] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}".rastreamentos (planta_id, ordem_teste_id, setor_id, created_at)
       VALUES ($1, $2, $3, TIMESTAMP '2040-09-10 12:00:00.123456') RETURNING tableoid::regclass::text AS particao`,
      [a.planta.id, a.ordem.id, a.setor1.id],
    )) as Array<{ particao: string }>;
    expect(futuro.particao).toContain('rastreamentos_y2040m09');
    await expect(AppDataSource.query(
      `INSERT INTO "${SCHEMA}".rastreamentos (planta_id, ordem_teste_id, setor_id, created_at)
       VALUES ($1, $2, $3, TIMESTAMP '2040-09-11')`, [a.planta.id, a.ordem.id, b.setor1.id],
    )).rejects.toMatchObject({ driverError: expect.objectContaining({ constraint: 'fk_rastreamentos_planta_setor' }) });

    await pecaRepo.delete(peca.id);
    await estacaoRepo.delete(estacao.id);
    const preservado = await rastRepo.findOneByOrFail({ id: rast.id, createdAt: rast.createdAt });
    expect(preservado.plantaId).toBe(a.planta.id);
    expect(preservado.pecaId).toBeNull();
    expect(preservado.estacaoId).toBeNull();

    const migration = new IntegridadeEventosPorPlanta1792607500000();
    const runner = AppDataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await migration.down(runner);
      await runner.query(`UPDATE "${SCHEMA}".eventos_transferencia SET setor_origem_id = $1 WHERE id = $2`, [b.setor1.id, evento.id]);
      await expect(migration.up(runner)).rejects.toThrow('[H2.3] Vínculos entre plantas');
      await runner.rollbackTransaction();
      expect((await eventoRepo.findOneByOrFail({ id: evento.id })).setorOrigemId).toBe(a.setor1.id);
      const [fk] = (await AppDataSource.query(`SELECT count(*)::int AS total FROM pg_constraint WHERE conrelid = '${SCHEMA}.eventos_transferencia'::regclass AND conname = 'fk_eventos_planta_origem'`)) as Array<{ total: number }>;
      expect(fk.total).toBe(1);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });


  it('valida planta opcional da auditoria, partição futura e rollback sem reparação', async () => {
    const plantaRepo = AppDataSource.getRepository(Planta);
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const planta = await plantaRepo.save(plantaRepo.create({
      codigo: `T${uuidv7().replace(/-/g, '').slice(0, 19)}`,
      nome: 'Planta exclusiva auditoria H23',
      ativo: true,
    }));
    const auditoria = await auditRepo.save(auditRepo.create({
      plantaId: planta.id, usuarioId: null, acao: 'H23_PLANTA', entidadeTipo: 'teste', entidadeId: uuidv7(), createdAt: new Date(),
    }));
    const global = await auditRepo.save(auditRepo.create({
      plantaId: null, usuarioId: null, acao: 'H23_SEM_PLANTA', entidadeTipo: 'teste', entidadeId: uuidv7(),
    }));
    const carregada = await auditRepo.findOneOrFail({
      where: { id: auditoria.id, createdAt: auditoria.createdAt }, relations: { planta: true },
    });
    expect(carregada.planta?.id).toBe(planta.id);
    expect(global.plantaId).toBeNull();
    const metadata = AppDataSource.getMetadata(AuditLog);
    expect(metadata.columns.filter((coluna) => coluna.databaseName === 'planta_id')).toHaveLength(1);
    expect(metadata.relations.find((relacao) => relacao.propertyName === 'planta')?.joinColumns.map(
      (coluna) => [coluna.databaseName, coluna.referencedColumn?.databaseName],
    )).toEqual([['planta_id', 'id']]);

    const plantaInexistente = uuidv7();
    await expect(auditRepo.save(auditRepo.create({
      plantaId: plantaInexistente, usuarioId: null, acao: 'H23_INVALIDO', entidadeTipo: 'teste', entidadeId: uuidv7(),
    }))).rejects.toMatchObject({ driverError: expect.objectContaining({ code: '23503' }) });
    await expect(plantaRepo.delete(planta.id)).rejects.toMatchObject({
      driverError: expect.objectContaining({ code: '23503' }),
    });

    await AppDataSource.query(`SELECT "${SCHEMA}".garantir_particao_audit_log(2041)`);
    const [futura] = (await AppDataSource.query(
      `INSERT INTO "${SCHEMA}".audit_log (planta_id, acao, entidade_tipo, entidade_id, created_at)
       VALUES ($1, 'H23_AUDIT_FUTURA', 'teste', $2, TIMESTAMP '2041-03-01 12:00:00.123456')
       RETURNING tableoid::regclass::text AS particao`, [planta.id, uuidv7()],
    )) as Array<{ particao: string }>;
    expect(futura.particao).toContain('audit_log_y2041');
    await expect(AppDataSource.query(
      `INSERT INTO "${SCHEMA}".audit_log (planta_id, acao, entidade_tipo, entidade_id, created_at)
       VALUES ($1, 'H23_AUDIT_INVALIDA', 'teste', $2, TIMESTAMP '2041-03-02')`,
      [plantaInexistente, uuidv7()],
    )).rejects.toMatchObject({ driverError: expect.objectContaining({ code: '23503' }) });

    const runner = AppDataSource.createQueryRunner();
    const migration = new IntegridadeEventosPorPlanta1792607500000();
    await runner.connect();
    try {
      await runner.startTransaction();
      await migration.down(runner);
      const idOrfao = uuidv7();
      await runner.query(
        `INSERT INTO "${SCHEMA}".audit_log (id, planta_id, acao, entidade_tipo, entidade_id)
         VALUES ($1, $2, 'H23_ORFAO', 'teste', $3)`, [idOrfao, plantaInexistente, uuidv7()],
      );
      await expect(migration.up(runner)).rejects.toThrow('AuditLog possui referências a plantas inexistentes');
      const [orfao] = (await runner.query(
        `SELECT planta_id::text AS planta_id FROM "${SCHEMA}".audit_log WHERE id = $1`, [idOrfao],
      )) as Array<{ planta_id: string }>;
      expect(orfao.planta_id).toBe(plantaInexistente);
      await runner.rollbackTransaction();
      const [constraint] = (await AppDataSource.query(
        `SELECT c.confdeltype::text AS exclusao, c.confupdtype::text AS atualizacao, c.convalidated
         FROM pg_constraint c WHERE c.conrelid = '${SCHEMA}.audit_log'::regclass AND c.conname = 'fk_audit_log_planta'`,
      )) as Array<{ exclusao: string; atualizacao: string; convalidated: boolean }>;
      expect(constraint).toEqual({ exclusao: 'r', atualizacao: 'a', convalidated: true });
      const [orfaoDepois] = (await AppDataSource.query(
        `SELECT count(*)::int AS total FROM "${SCHEMA}".audit_log WHERE id = $1`, [idOrfao],
      )) as Array<{ total: number }>;
      expect(orfaoDepois.total).toBe(0);
      expect((await auditRepo.findOneByOrFail({ id: auditoria.id, createdAt: auditoria.createdAt })).plantaId).toBe(planta.id);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });

});

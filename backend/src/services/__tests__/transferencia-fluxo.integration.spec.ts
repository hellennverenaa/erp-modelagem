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
import type { TransferenciaFluxoService } from '../transferencia-fluxo.service';

const SCHEMA = 'erp_modelagem';
const UUIDV7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function collectPlanNodeTypes(node: any, out: Array<{ nodeType: string; indexName?: string }> = []) {
  if (!node || typeof node !== 'object') return out;
  if (typeof node['Node Type'] === 'string') {
    out.push({
      nodeType: node['Node Type'],
      indexName: typeof node['Index Name'] === 'string' ? node['Index Name'] : undefined,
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
          nome: `Marca ${suffix}`,
          ativo: true,
        }),
      );

      const modelo = await manager.getRepository(Modelo).save(
        manager.getRepository(Modelo).create({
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

      return { ordem, setor1, setor2, usuario, ticketDestino };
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
});

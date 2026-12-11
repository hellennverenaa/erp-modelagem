import { DataSource, EntityManager } from 'typeorm';
import { uuidv7 } from 'uuidv7';
import { AppDataSource } from '../config/database';
import { logger } from '../config/logger';
import { Planta } from '../entities/Planta';
import { ConfigCategoria } from '../entities/ConfigCategoria';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import {
  RBAC_GLOBAL_ACTIONS,
  RBAC_SCREENS,
  RBAC_SECTOR_ACTIONS,
} from '../config/rbac.catalog';
import {
  DEFAULT_SLA_PADRAO_MIN,
  SETORES_OPERACIONAIS_PADRAO,
  garantirSetoresOperacionaisPlantas,
} from '../services/setor.service';
import { syncCatalogoPecas } from './seeds/seedCatalogoPecas';

export interface UnidadeOficialConfig {
  codigo: string;
  nome: string;
  cidade: string;
  estado: string;
  ativo: boolean;
}

export const UNIDADES_OFICIAIS: readonly UnidadeOficialConfig[] = [
  { codigo: 'SEST', nome: 'Santo Estêvão', cidade: 'Santo Estêvão', estado: 'BA', ativo: true },
  { codigo: 'ITB', nome: 'Itaberaba', cidade: 'Itaberaba', estado: 'BA', ativo: false },
  { codigo: 'SAJ', nome: 'Santo Antônio de Jesus', cidade: 'Santo Antônio de Jesus', estado: 'BA', ativo: false },
  { codigo: 'ITP', nome: 'Itapipoca', cidade: 'Itapipoca', estado: 'CE', ativo: false },
  { codigo: 'VDC', nome: 'Vitória da Conquista', cidade: 'Vitória da Conquista', estado: 'BA', ativo: false },
  { codigo: 'IVT', nome: 'Ivoti', cidade: 'Ivoti', estado: 'RS', ativo: false },
] as const;

export const DEFAULT_SYSTEM_CONFIGS = [
  {
    chave: 'SLA_PADRAO_SETOR_MINUTOS',
    categoria: 'sla',
    tipo: 'number',
    valor: DEFAULT_SLA_PADRAO_MIN,
    descricao: 'Tempo padrão de SLA por etapa fabril em minutos',
  },
  {
    chave: 'SLA_TOLERANCIA_ATRASO_MINUTOS',
    categoria: 'sla',
    tipo: 'number',
    valor: 30,
    descricao: 'Tolerância adicional de SLA antes de considerar lote crítico',
  },
  {
    chave: 'OCORRENCIA_GRAVE_PAUSA_SLA',
    categoria: 'sla',
    tipo: 'boolean',
    valor: true,
    descricao: 'Define se abertura de ocorrência com severidade alta pausa contagem do SLA',
  },
  {
    chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE',
    categoria: 'qualidade',
    tipo: 'boolean',
    valor: true,
    descricao: 'Impede o avanço para o próximo setor caso o checklist de qualidade esteja reprovado',
  },
  {
    chave: 'ETIQUETAS_COPIAS_PADRAO',
    categoria: 'etiquetas',
    tipo: 'number',
    valor: 1,
    descricao: 'Quantidade padrão de etiquetas emitidas por lote ou par piloto',
  },
  {
    chave: 'EXPEDICAO_HABILITADA',
    categoria: 'producao',
    tipo: 'boolean',
    valor: false,
    descricao: 'Habilita etapa de expedição manual de amostras na esteira de modelagem',
  },
] as const;

const SUBSETORES_CORTE_PADRAO = ['Lectra', 'Atom', 'Ponte', 'CN', 'Couro', 'Laser', 'Balancim'] as const;

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function getSchemaName(manager: EntityManager): string {
  return String((manager.connection.options as { schema?: string }).schema || 'erp_modelagem').replace(
    /"/g,
    '""',
  );
}

async function ensureConfigCategoriasEOpcoes(manager: EntityManager): Promise<void> {
  const catRepo = manager.getRepository(ConfigCategoria);
  const opcaoRepo = manager.getRepository(ConfigOpcao);

  let catSetorTipo = await catRepo.findOne({ where: { slug: 'setor_tipo' } });
  if (!catSetorTipo) {
    catSetorTipo = await catRepo.save(
      catRepo.create({
        slug: 'setor_tipo',
        nomeExibicao: 'Tipo de Setor',
        descricao: 'Categorização principal dos setores na fábrica',
        ativo: true,
      }),
    );
  }

  let catSubsetorCorte = await catRepo.findOne({ where: { slug: 'subsetor_corte' } });
  if (!catSubsetorCorte) {
    catSubsetorCorte = await catRepo.save(
      catRepo.create({
        slug: 'subsetor_corte',
        nomeExibicao: 'Subtipo de Corte',
        descricao: 'Máquinas e tipos específicos de corte',
        ativo: true,
      }),
    );
  }

  const plantas = await manager.getRepository(Planta).find();
  for (const planta of plantas) {
    const opcoesSetorExistentes = await opcaoRepo.find({ where: { plantaId: planta.id, categoriaId: catSetorTipo.id } });
    const setorOpcaoPorValor = new Map(
      opcoesSetorExistentes.map((op) => [op.valor.trim().toUpperCase(), op]),
    );

    const novasOpcoesSetor: ConfigOpcao[] = [];
    for (const cfg of SETORES_OPERACIONAIS_PADRAO) {
      const key = cfg.tipo.toUpperCase();
      if (!setorOpcaoPorValor.has(key)) {
        novasOpcoesSetor.push(
          opcaoRepo.create({
            plantaId: planta.id,
            categoriaId: catSetorTipo.id,
            valor: cfg.tipo,
            label: cfg.nome,
            ordem: cfg.ordem,
            ativo: true,
          }),
        );
      }
    }
    if (novasOpcoesSetor.length > 0) {
      await opcaoRepo.save(novasOpcoesSetor);
    }

    const opcoesCorteExistentes = await opcaoRepo.find({
      where: { plantaId: planta.id, categoriaId: catSubsetorCorte.id },
    });
    const corteOpcaoPorValor = new Map(
      opcoesCorteExistentes.map((op) => [op.valor.trim().toLowerCase(), op]),
    );

    const novasOpcoesCorte: ConfigOpcao[] = [];
    for (let i = 0; i < SUBSETORES_CORTE_PADRAO.length; i++) {
      const valor = SUBSETORES_CORTE_PADRAO[i];
      if (!corteOpcaoPorValor.has(valor.toLowerCase())) {
        novasOpcoesCorte.push(
          opcaoRepo.create({
            plantaId: planta.id,
            categoriaId: catSubsetorCorte.id,
            valor,
            label: valor,
            ordem: i + 1,
            ativo: true,
          }),
        );
      }
    }
    if (novasOpcoesCorte.length > 0) {
      await opcaoRepo.save(novasOpcoesCorte);
    }
  }
}

async function upsertUnidadesOficiais(manager: EntityManager): Promise<{
  total: number;
  criadas: number;
  atualizadas: number;
}> {
  const plantaRepo = manager.getRepository(Planta);
  const existentes = await plantaRepo.find({ order: { createdAt: 'ASC' } });

  const porCodigo = new Map<string, Planta>();
  for (const p of existentes) {
    if (p.codigo) {
      porCodigo.set(p.codigo.trim().toUpperCase(), p);
    }
  }

  const toSave: Planta[] = [];
  let criadas = 0;
  let atualizadas = 0;

  for (const unit of UNIDADES_OFICIAIS) {
    let target = porCodigo.get(unit.codigo);

    // Migração segura de planta legada sem código sem quebrar FKs existentes
    if (!target) {
      if (unit.codigo === 'SEST') {
        target = existentes.find(
          (p) =>
            !p.codigo &&
            ['planta padrao', 'santo estevao'].includes(normalizeText(p.nome)),
        );
      } else {
        const expectedName = normalizeText(unit.nome);
        target = existentes.find((p) => !p.codigo && normalizeText(p.nome) === expectedName);
      }
    }

    if (!target) {
      toSave.push(
        plantaRepo.create({
          codigo: unit.codigo,
          nome: unit.nome,
          cidade: unit.cidade,
          estado: unit.estado,
          ativo: unit.ativo,
        }),
      );
      criadas++;
      continue;
    }

    const isLegacyMigration = !target.codigo;
    const changed =
      target.codigo !== unit.codigo ||
      target.nome !== unit.nome ||
      target.cidade !== unit.cidade ||
      target.estado !== unit.estado ||
      (isLegacyMigration && unit.codigo === 'SEST' && !target.ativo);

    if (changed) {
      target.codigo = unit.codigo;
      target.nome = unit.nome;
      target.cidade = unit.cidade;
      target.estado = unit.estado;
      if (isLegacyMigration && unit.codigo === 'SEST') {
        target.ativo = true;
      }
      toSave.push(target);
      atualizadas++;
    }
  }

  if (toSave.length > 0) {
    await plantaRepo.save(toSave);
  }

  return { total: UNIDADES_OFICIAIS.length, criadas, atualizadas };
}

async function syncRbacCatalogo(manager: EntityManager): Promise<number> {
  const schema = getSchemaName(manager);
  const items: Array<{
    chave: string;
    tipo: 'tela' | 'acao_global' | 'acao_setor';
    definicao: Record<string, string>;
    ordem: number;
  }> = [
    ...RBAC_SCREENS.map((screen, index) => ({
      chave: screen.viewPermission,
      tipo: 'tela' as const,
      definicao: screen as unknown as Record<string, string>,
      ordem: index + 1,
    })),
    ...RBAC_GLOBAL_ACTIONS.map((action, index) => ({
      chave: action.acao,
      tipo: 'acao_global' as const,
      definicao: action as unknown as Record<string, string>,
      ordem: index + 1,
    })),
    ...RBAC_SECTOR_ACTIONS.map((action, index) => ({
      chave: action.acao,
      tipo: 'acao_setor' as const,
      definicao: action as unknown as Record<string, string>,
      ordem: index + 1,
    })),
  ];

  for (const item of items) {
    await manager.query(
      `INSERT INTO "${schema}"."rbac_catalogo" ("chave", "tipo", "definicao", "ordem", "ativo")
       VALUES ($1, $2, $3::jsonb, $4, TRUE)
       ON CONFLICT ("chave") DO UPDATE
       SET "tipo" = EXCLUDED."tipo",
           "definicao" = EXCLUDED."definicao",
           "ordem" = EXCLUDED."ordem",
           "ativo" = TRUE`,
      [item.chave, item.tipo, JSON.stringify(item.definicao), item.ordem],
    );
  }

  return items.length;
}

async function syncRbacCompatPermissoes(manager: EntityManager): Promise<void> {
  const schema = getSchemaName(manager);

  await manager.query(
    `INSERT INTO "${schema}"."perfil_permissoes" ("perfil_id", "setor_id", "acao", "permitido")
     SELECT DISTINCT p."id", NULL::uuid, 'TELA_CONFIGURACOES', TRUE
     FROM "${schema}"."perfis" p
     LEFT JOIN "${schema}"."perfil_permissoes" pp
       ON pp."perfil_id" = p."id"
      AND pp."setor_id" IS NULL
      AND pp."acao" = 'ADMINISTRAR_CONFIGURACOES'
      AND pp."permitido" = TRUE
     WHERE p."ativo" = TRUE
       AND (p."nome" IN ('ADMIN', 'ADMIN_AUTOMACAO', 'ADMIN_GLOBAL') OR pp."id" IS NOT NULL)
     ON CONFLICT ("perfil_id", "acao") WHERE "setor_id" IS NULL DO NOTHING`,
  );

  await manager.query(
    `INSERT INTO "${schema}"."perfil_permissoes" ("perfil_id", "setor_id", "acao", "permitido")
     SELECT DISTINCT p."id", NULL::uuid, 'ADMINISTRAR_RBAC', TRUE
     FROM "${schema}"."perfis" p
     LEFT JOIN "${schema}"."perfil_permissoes" pp
       ON pp."perfil_id" = p."id"
      AND pp."setor_id" IS NULL
      AND pp."acao" = 'TELA_GESTAO_RBAC'
      AND pp."permitido" = TRUE
     WHERE p."ativo" = TRUE
       AND (p."nome" IN ('ADMIN', 'ADMIN_AUTOMACAO', 'ADMIN_GLOBAL') OR pp."id" IS NOT NULL)
     ON CONFLICT ("perfil_id", "acao") WHERE "setor_id" IS NULL DO NOTHING`,
  );

  await manager.query(
    `INSERT INTO "${schema}"."perfil_permissoes" ("perfil_id", "setor_id", "acao", "permitido")
     SELECT p."id", NULL::uuid, 'REGISTRAR_VEREDICTO_FINAL', TRUE
     FROM "${schema}"."perfis" p
     WHERE p."ativo" = TRUE
       AND p."nome" IN ('ADMIN', 'ADMIN_AUTOMACAO', 'ADMIN_GLOBAL')
     ON CONFLICT ("perfil_id", "acao") WHERE "setor_id" IS NULL DO NOTHING`,
  );

  await manager.query(
    `INSERT INTO "${schema}"."perfil_permissoes" ("perfil_id", "setor_id", "acao", "permitido")
     SELECT p."id", NULL::uuid, 'ACESSAR_TODAS_PLANTAS', TRUE
     FROM "${schema}"."perfis" p
     WHERE p."ativo" = TRUE
       AND p."nome" IN ('ADMIN_AUTOMACAO', 'ADMIN_GLOBAL')
     ON CONFLICT ("perfil_id", "acao") WHERE "setor_id" IS NULL DO NOTHING`,
  );
}

export async function syncDefaultConfigs(manager: EntityManager): Promise<number> {
  const schema = getSchemaName(manager);
  const plantas = await manager.getRepository(Planta).find({ select: { id: true } });

  let totalProcessado = 0;
  for (const planta of plantas) {
    for (const cfg of DEFAULT_SYSTEM_CONFIGS) {
      await manager.query(
        `INSERT INTO "${schema}"."configuracoes_sistema"
           ("id", "planta_id", "chave", "categoria", "tipo", "valor_json", "escopo", "descricao", "valor_padrao", "editavel", "ativo", "versao")
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'global', $7, $6::jsonb, true, true, 1)
         ON CONFLICT ("planta_id", "chave") DO NOTHING`,
        [uuidv7(), planta.id, cfg.chave, cfg.categoria, cfg.tipo, JSON.stringify(cfg.valor), cfg.descricao],
      );
      totalProcessado++;
    }
  }
  return totalProcessado;
}

async function ensureConditionalSectors(manager: EntityManager): Promise<void> {
  const schema = getSchemaName(manager);
  await manager.query(
    `UPDATE "${schema}"."setores" s
     SET "is_condicional" = TRUE,
         "updated_at" = NOW()
     FROM "${schema}"."config_opcoes" co
     INNER JOIN "${schema}"."config_categorias" cc ON cc."id" = co."categoria_id"
     WHERE s."tipo_opcao_id" = co."id"
       AND cc."slug" = 'setor_tipo'
       AND UPPER(TRIM(co."valor")) IN ('CORTE_DUBLAGEM', 'APOIO')
       AND s."is_condicional" = FALSE`,
  );
}

/**
 * Executa o provisionamento idempotente e seguro para produção:
 * 1) Upsert das 6 unidades oficiais, categorias globais e opções por planta
 * 2) Setores operacionais com SLA padrão de 24h (1440 min)
 * 3) Carga/sincronização das 969 peças do catálogo técnico
 * 4) Sincronização do catálogo RBAC e configurações padrão do sistema
 */
export async function runBootstrap(dataSource: DataSource = AppDataSource): Promise<void> {
  logger.info('[Bootstrap] Iniciando provisionamento idempotente de produção...');

  const summary = await dataSource.transaction(async (manager) => {
    const unidades = await upsertUnidadesOficiais(manager);
    await ensureConfigCategoriasEOpcoes(manager);
    for (const nome of ['ADMIN', 'GESTOR', 'MODELAGEM', 'QUALIDADE', 'OPERADOR']) {
      await manager.query(
        `INSERT INTO "${getSchemaName(manager)}"."perfis" ("nome", "ativo")
         VALUES ($1, TRUE) ON CONFLICT ("nome") DO NOTHING`,
        [nome],
      );
    }
    await garantirSetoresOperacionaisPlantas(manager, undefined, { incluirInativas: true });
    await ensureConditionalSectors(manager);
    const pecas = await syncCatalogoPecas(manager);
    const rbacItens = await syncRbacCatalogo(manager);
    await syncRbacCompatPermissoes(manager);
    const configsSistema = await syncDefaultConfigs(manager);

    return { unidades, pecas, rbacItens, configsSistema };
  });

  logger.info({ summary }, '[Bootstrap] Provisionamento concluído com sucesso.');
}

async function main() {
  await AppDataSource.initialize();
  try {
    await runBootstrap(AppDataSource);
  } finally {
    await AppDataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((err) => {
    logger.error({ err }, '[Bootstrap] Falha ao executar db:bootstrap');
    process.exit(1);
  });
}

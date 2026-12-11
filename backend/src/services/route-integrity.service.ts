import { EntityManager, In } from 'typeorm';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { RotaModelo, TipoExecucao } from '../entities/RotaModelo';
import { Setor } from '../entities/Setor';
import { Planta } from '../entities/Planta';
import { getTipoSetorIdsCorteDaOrdem } from './ordem-pecas.service';
import { resolveSectorSla } from './setor.service';

export interface RotaEtapaInput {
  setorId: string;
  ordem: number;
}

export interface PecaCorteInput {
  setorCorteOpcaoId: string | null;
}

export interface EffectiveRouteEtapa {
  setorId: string;
  nome?: string;
  ordem: number;
  obrigatorio: boolean;
  tipoExecucao: string;
  bipagemApenasSaida: boolean;
}

export interface EffectiveOrderRoute {
  versao: number;
  etapas: EffectiveRouteEtapa[];
  fromSnapshot: boolean;
}

export interface PredecessorBloqueador {
  setorBloqueadorId: string;
  setorBloqueadorNome: string;
}

export const REQUIRED_TYPES = [
  'ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'COSTURA', 'MONTAGEM', 'LABORATORIO',
];
export const CUT_TYPES = new Set([
  'CORTE_PONTE', 'CORTE_LECTRA', 'CORTE_ATOM',
  'CORTE_CN', 'CORTE_COURO', 'CORTE_LASER', 'CORTE_BALANCIM',
]);
const CORTE_AUTOMATICO_SLA_KEY = 'CORTE_AUTOMATICO';
const PREPARATION_TYPES = new Set(['ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'TELAS']);

export function normalizeCutTypeCode(valor: string): string {
  const norm = valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
  return `CORTE_${norm.replace(/^CORTE_/, '')}`;
}
const POST_CUT_TYPES = new Set([
  'SERIGRAFIA',
  'APOIO',
  'BORDADO',
  'COSTURA_PROGRAMADA',
  'COSTURA',
  'PRE_FABRICADO',
  'MONTAGEM',
  'LABORATORIO',
]);

export class RouteIntegrityError extends Error {
  constructor(message: string, public readonly code = 'ROUTE_INCOMPLETE') {
    super(message);
    this.name = 'RouteIntegrityError';
  }
}

export interface RouteIntegrityOptions {
  /** Permite a composição histórica da rota quando a ordem está presa a uma versão anterior. */
  allowLegacyConditionalSectors?: boolean;
}

/** Serializa gravações de peças/rota e a finalização da configuração do modelo. */
export async function lockModelConfiguration(manager: EntityManager, modeloId: string): Promise<void> {
  await manager.query(
    'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
    ['erp-modelagem:model-configuration', modeloId],
  );
}

export interface NormalizedRouteStage {
  setorId: string;
  setor: Setor;
  ordem: number;
  slaAlvoMin: number;
  obrigatorio: boolean;
  tipoExecucao: TipoExecucao;
  bipagemApenasSaida: boolean;
}

export interface NormalizeRouteStagesInput {
  rota: Array<{
    setorId: string;
    ordem: number;
    slaAlvoMin?: number;
    obrigatorio?: boolean;
    tipoExecucao?: TipoExecucao;
    bipagemApenasSaida?: boolean;
  }>;
  pecas: Peca[];
  plantaId: string;
  slasPorSetor?: Record<string, number> | null;
  slaCorteAutomaticoMin?: number | null;
  modeloSlaCorteAutomaticoMin?: number | null;
}

export async function normalizeRouteStagesForModel(
  manager: EntityManager,
  params: NormalizeRouteStagesInput,
): Promise<{
  etapas: NormalizedRouteStage[];
  slaCorteAutomaticoMin: number | null;
  cutSetorIds: Set<string>;
  setoresPlanta: Setor[];
}> {
  const { rota, pecas, plantaId, slasPorSetor } = params;

  const setoresPlanta = await manager.getRepository(Setor).find({
    where: { plantaId, ativo: true },
    order: { ordemFluxo: 'ASC' },
  });

  const tipoOpcaoIds = [...new Set(setoresPlanta.map((s) => s.tipoOpcaoId).filter(Boolean))];
  const pecaOpcaoIds = [...new Set(pecas.map((p) => p.setorCorteOpcaoId).filter((id): id is string => Boolean(id)))];

  const [tiposSetor, opcoesCorte] = await Promise.all([
    tipoOpcaoIds.length > 0
      ? manager.getRepository(ConfigOpcao).find({ where: { id: In(tipoOpcaoIds), plantaId } })
      : Promise.resolve([]),
    pecaOpcaoIds.length > 0
      ? manager.getRepository(ConfigOpcao).find({
          where: { id: In(pecaOpcaoIds), plantaId, ativo: true },
          relations: { categoria: true },
        })
      : Promise.resolve([]),
  ]);

  const tipoValorPorId = new Map(tiposSetor.map((t) => [t.id, t.valor]));
  const setorPorId = new Map(setoresPlanta.map((s) => [s.id, s]));
  const setorPorTipoValor = new Map<string, Setor>();
  for (const setor of setoresPlanta) {
    const tipoValor = tipoValorPorId.get(setor.tipoOpcaoId);
    if (tipoValor) {
      setorPorTipoValor.set(tipoValor, setor);
    }
  }

  const opcaoCortePorId = new Map(opcoesCorte.map((o) => [o.id, o]));
  const targetCutTypes = new Set<string>();
  for (const peca of pecas) {
    if (!peca.setorCorteOpcaoId) continue;
    const opcao = opcaoCortePorId.get(peca.setorCorteOpcaoId);
    if (opcao && opcao.categoria?.slug === 'subsetor_corte' && opcao.categoria?.ativo) {
      targetCutTypes.add(normalizeCutTypeCode(opcao.valor));
    }
  }

  const targetCutSectors: Setor[] = [];
  for (const cutType of targetCutTypes) {
    const setor = setorPorTipoValor.get(cutType);
    if (setor) {
      targetCutSectors.push(setor);
    }
  }

  const inputSorted = [...rota].sort((a, b) => a.ordem - b.ordem);
  const inputBySetorId = new Map(inputSorted.map((item) => [item.setorId, item]));
  const hasSerigrafia = inputSorted.some((item) => {
    const setor = setorPorId.get(item.setorId);
    return setor ? tipoValorPorId.get(setor.tipoOpcaoId) === 'SERIGRAFIA' : false;
  });

  const preparationStages: NormalizedRouteStage[] = [];
  const dublagemStages: NormalizedRouteStage[] = [];
  const postCutInput: Array<{ item: (typeof inputSorted)[number]; setor: Setor; tipo: string }> = [];

  const resolveNonCutSla = (setor: Setor, explicitSla?: number) => {
    if (typeof explicitSla === 'number' && Number.isFinite(explicitSla) && explicitSla > 0) {
      return explicitSla;
    }
    const fromMap = slasPorSetor?.[setor.id];
    if (typeof fromMap === 'number' && Number.isFinite(fromMap) && fromMap > 0) {
      return fromMap;
    }
    return resolveSectorSla(setor.slaPadraoMin);
  };

  const invalidInputSetores = rota.filter((item) => !setorPorId.has(item.setorId));
  if (invalidInputSetores.length > 0) {
    throw new RouteIntegrityError(
      'Todos os setores da rota devem existir, estar ativos e pertencer à planta da ordem.',
      'ROUTE_PLANT_MISMATCH',
    );
  }

  for (const item of inputSorted) {
    const setor = setorPorId.get(item.setorId);
    if (!setor) continue;
    const tipo = tipoValorPorId.get(setor.tipoOpcaoId) ?? '';

    if (PREPARATION_TYPES.has(tipo)) {
      if (tipo === 'TELAS' && !hasSerigrafia) {
        continue;
      }
      preparationStages.push({
        setorId: setor.id,
        setor,
        ordem: 1,
        slaAlvoMin: resolveNonCutSla(setor, item.slaAlvoMin),
        obrigatorio: true,
        tipoExecucao: TipoExecucao.PARALELO,
        bipagemApenasSaida: Boolean(item.bipagemApenasSaida),
      });
    } else if (tipo === 'CORTE_DUBLAGEM') {
      dublagemStages.push({
        setorId: setor.id,
        setor,
        ordem: 2,
        slaAlvoMin: resolveNonCutSla(setor, item.slaAlvoMin),
        obrigatorio: item.obrigatorio ?? true,
        tipoExecucao: TipoExecucao.SEQUENCIAL,
        bipagemApenasSaida: Boolean(item.bipagemApenasSaida),
      });
    } else if (!CUT_TYPES.has(tipo)) {
      postCutInput.push({ item, setor, tipo });
    }
  }

  if (hasSerigrafia && !preparationStages.some((s) => tipoValorPorId.get(s.setor.tipoOpcaoId) === 'TELAS')) {
    const setorTelas = setorPorTipoValor.get('TELAS');
    if (setorTelas) {
      const telasInput = inputBySetorId.get(setorTelas.id);
      preparationStages.push({
        setorId: setorTelas.id,
        setor: setorTelas,
        ordem: 1,
        slaAlvoMin: resolveNonCutSla(setorTelas, telasInput?.slaAlvoMin),
        obrigatorio: true,
        tipoExecucao: TipoExecucao.PARALELO,
        bipagemApenasSaida: Boolean(telasInput?.bipagemApenasSaida),
      });
    }
  }

  let currentOrdem = preparationStages.length > 0 ? 1 : 0;
  for (const stage of dublagemStages) {
    stage.ordem = ++currentOrdem;
  }

  const cutOrdem = ++currentOrdem;
  const cutSetorIds = new Set(targetCutSectors.map((s) => s.id));
  const candidateCutSla = [
    params.slaCorteAutomaticoMin,
    slasPorSetor?.[CORTE_AUTOMATICO_SLA_KEY],
    ...targetCutSectors.map((s) => inputBySetorId.get(s.id)?.slaAlvoMin),
    ...targetCutSectors.map((s) => slasPorSetor?.[s.id]),
    params.modeloSlaCorteAutomaticoMin,
  ].find((val): val is number => typeof val === 'number' && Number.isFinite(val) && val > 0) ?? null;

  const cutStages: NormalizedRouteStage[] = targetCutSectors.map((setor) => ({
    setorId: setor.id,
    setor,
    ordem: cutOrdem,
    slaAlvoMin: candidateCutSla ?? resolveSectorSla(setor.slaPadraoMin),
    obrigatorio: true,
    tipoExecucao: TipoExecucao.PARALELO,
    bipagemApenasSaida: false,
  }));

  const postCutStages: NormalizedRouteStage[] = [];
  let prevOriginalOrdem: number | null = null;
  let prevWasParallel = false;

  for (const { item, setor, tipo } of postCutInput) {
    const isParallel = item.tipoExecucao === TipoExecucao.PARALELO;
    const canShareOrder =
      prevOriginalOrdem !== null &&
      item.ordem === prevOriginalOrdem &&
      (isParallel || prevWasParallel);
    if (!canShareOrder) {
      currentOrdem += 1;
    }
    prevOriginalOrdem = item.ordem;
    prevWasParallel = isParallel;

    postCutStages.push({
      setorId: setor.id,
      setor,
      ordem: currentOrdem,
      slaAlvoMin: resolveNonCutSla(setor, item.slaAlvoMin),
      obrigatorio: REQUIRED_TYPES.includes(tipo) || tipo === 'LABORATORIO' ? true : (item.obrigatorio ?? true),
      tipoExecucao: isParallel ? TipoExecucao.PARALELO : TipoExecucao.SEQUENCIAL,
      bipagemApenasSaida: Boolean(item.bipagemApenasSaida),
    });
  }

  const etapas = [
    ...preparationStages,
    ...dublagemStages,
    ...cutStages,
    ...postCutStages,
  ];

  await validateRouteIntegrity(manager, etapas, pecas, plantaId);

  return {
    etapas,
    slaCorteAutomaticoMin: candidateCutSla ?? (cutStages[0]?.slaAlvoMin ?? null),
    cutSetorIds,
    setoresPlanta,
  };
}

/** Valida o mesmo contrato para Construtor, wizard e criação individual da ordem. */
export async function validateRouteIntegrity(
  manager: EntityManager,
  rota: RotaEtapaInput[],
  pecas: PecaCorteInput[],
  plantaId?: string,
  options: RouteIntegrityOptions = {},
): Promise<void> {
  if (rota.length === 0 || pecas.length === 0) {
    throw new RouteIntegrityError('Cadastre peças e construa a rota antes de criar a ordem.');
  }

  if (pecas.some((peca) => !peca.setorCorteOpcaoId)) {
    throw new RouteIntegrityError('Todas as peças precisam de um sub-setor de corte.');
  }
  const opcaoIds = [...new Set(pecas.map((peca) => peca.setorCorteOpcaoId).filter((id): id is string => Boolean(id)))];
  const opcoes = await manager.getRepository(ConfigOpcao).find({
    where: plantaId ? { id: In(opcaoIds), plantaId, ativo: true } : { id: In(opcaoIds), ativo: true },
    relations: { categoria: true },
  });
  if (opcoes.length !== opcaoIds.length || opcoes.some((opcao) => opcao.categoria.slug !== 'subsetor_corte' || !opcao.categoria.ativo)) {
    throw new RouteIntegrityError('Uma ou mais peças usam um sub-setor de corte inválido.');
  }
  if (plantaId) {
    const planta = await manager.getRepository(Planta).findOne({ where: { id: plantaId, ativo: true }, select: { id: true } });
    if (!planta) throw new RouteIntegrityError('A planta da rota não existe ou está inativa.', 'ROUTE_PLANT_MISMATCH');
  }
  const tipoPorOpcao = new Map(opcoes.map((opcao) => [opcao.id, normalizeCutTypeCode(opcao.valor)]));
  const tiposDasPecas = new Set(pecas.map((peca) => tipoPorOpcao.get(peca.setorCorteOpcaoId!)!));
  if ([...tiposDasPecas].some((tipo) => !CUT_TYPES.has(tipo))) {
    throw new RouteIntegrityError('Há peças vinculadas a um sub-setor de corte não suportado.');
  }

  const setorIds = [...new Set(rota.map((etapa) => etapa.setorId))];
  const setores = await manager.getRepository(Setor).find({ where: { id: In(setorIds), ativo: true } });
  if (setores.length !== setorIds.length) {
    throw new RouteIntegrityError('A rota contém setores inexistentes ou inativos.');
  }
  const plantas = new Set(setores.map((setor) => setor.plantaId));
  if (plantas.size !== 1 || (plantaId && !plantas.has(plantaId))) {
    throw new RouteIntegrityError('Todos os setores da rota devem pertencer à planta da ordem.', 'ROUTE_PLANT_MISMATCH');
  }
  const tipoIds = [...new Set(setores.map((setor) => setor.tipoOpcaoId))];
  const tipos = await manager.getRepository(ConfigOpcao).find({
    where: plantaId ? { id: In(tipoIds), plantaId } : { id: In(tipoIds) },
  });
  const tipoPorId = new Map(tipos.map((tipo) => [tipo.id, tipo.valor]));
  const tiposDaRota = new Set(setores.map((setor) => tipoPorId.get(setor.tipoOpcaoId)));
  const faltantes = REQUIRED_TYPES.filter((tipo) => !tiposDaRota.has(tipo));
  if (faltantes.length > 0) {
    throw new RouteIntegrityError(`A rota está incompleta. Setores ausentes: ${faltantes.join(', ')}.`);
  }
  if (!options.allowLegacyConditionalSectors && tiposDaRota.has('TELAS') !== tiposDaRota.has('SERIGRAFIA')) {
    throw new RouteIntegrityError('O setor Telas deve estar presente somente quando Serigrafia estiver ativa.');
  }
  for (const tipo of CUT_TYPES) {
    if (tiposDaRota.has(tipo) !== tiposDasPecas.has(tipo)) {
      throw new RouteIntegrityError(`O sub-setor ${tipo} deve constar na rota somente quando tiver peças vinculadas.`);
    }
  }

  const tipoPorSetorId = new Map(setores.map((setor) => [setor.id, tipoPorId.get(setor.tipoOpcaoId)]));
  const almoxOrdens: number[] = [];
  const navalhaOrdens: number[] = [];
  const cutOrdens: number[] = [];
  const dublagemOrdens: number[] = [];
  const postCutOrdens: number[] = [];
  const nonCutOrdens: number[] = [];
  const apoioOrdens: number[] = [];
  const costuraOrdens: number[] = [];

  for (const etapa of rota) {
    const tipo = tipoPorSetorId.get(etapa.setorId);
    if (!tipo) continue;
    if (CUT_TYPES.has(tipo)) {
      cutOrdens.push(etapa.ordem);
    } else {
      nonCutOrdens.push(etapa.ordem);
    }
    if (tipo === 'ALMOXARIFADO_MODELAGEM') almoxOrdens.push(etapa.ordem);
    else if (tipo === 'NAVALHA') navalhaOrdens.push(etapa.ordem);
    else if (tipo === 'CORTE_DUBLAGEM') dublagemOrdens.push(etapa.ordem);
    else if (POST_CUT_TYPES.has(tipo)) postCutOrdens.push(etapa.ordem);
    if (tipo === 'APOIO') apoioOrdens.push(etapa.ordem);
    else if (tipo === 'COSTURA') costuraOrdens.push(etapa.ordem);
  }

  const maxConfOrdem = Math.max(...almoxOrdens, ...navalhaOrdens);
  if (cutOrdens.some((ordem) => ordem <= maxConfOrdem)) {
    throw new RouteIntegrityError(
      'Os sub-setores de corte devem ser posicionados após a Conferência Inicial.',
    );
  }

  if (dublagemOrdens.length > 0) {
    const minCutOrdem = Math.min(...cutOrdens);
    if (dublagemOrdens.some((ordem) => ordem <= maxConfOrdem || ordem >= minCutOrdem)) {
      throw new RouteIntegrityError(
        'O setor Corte Dublagem deve ser posicionado após a Conferência Inicial e antes dos sub-setores de corte.',
      );
    }
  }

  const cutOrdensSet = new Set(cutOrdens);
  if (nonCutOrdens.some((ordem) => cutOrdensSet.has(ordem))) {
    throw new RouteIntegrityError(
      'Os sub-setores de corte só podem executar em paralelo entre si e não podem compartilhar ordem com outros setores.',
    );
  }

  if (postCutOrdens.length > 0 && Math.max(...cutOrdens) >= Math.min(...postCutOrdens)) {
    throw new RouteIntegrityError(
      'Os sub-setores de corte devem ser posicionados após a Conferência Inicial (e Dublagem) e antes das etapas posteriores da rota.',
    );
  }

  if (apoioOrdens.length > 0) {
    const maxCutOrdem = Math.max(...cutOrdens);
    const minCosturaOrdem = Math.min(...costuraOrdens);
    if (apoioOrdens.some((ordem) => ordem <= maxCutOrdem || ordem >= minCosturaOrdem)) {
      throw new RouteIntegrityError(
        'O setor Apoio deve ser posicionado após os sub-setores de corte e antes da Costura.',
      );
    }
  }
}

export async function validatePersistedModelRoute(
  manager: EntityManager,
  modeloId: string,
  plantaId?: string,
  versao?: number | null,
): Promise<void> {
  const { etapas: rota } = await getPersistedModelRoute(manager, modeloId, plantaId, versao);
  const pecas = await manager.getRepository(Peca).find({
    where: plantaId ? { modeloId, plantaId } : { modeloId },
  });
  await validateRouteIntegrity(manager, rota, pecas, plantaId, {
    allowLegacyConditionalSectors: versao !== undefined && versao !== null,
  });
}

export async function getPersistedModelRoute(
  manager: EntityManager,
  modeloId: string,
  plantaId?: string,
  versao?: number | null,
): Promise<{ versao: number; etapas: RotaModelo[] }> {
  const rotaRepo = manager.getRepository(RotaModelo);
  let versaoEfetiva = versao ?? 0;

  if (versao === undefined || versao === null) {
    const ultima = await rotaRepo.findOne({
      where: plantaId ? { modeloId, plantaId } : { modeloId },
      select: { versao: true },
      order: { versao: 'DESC' },
    });
    versaoEfetiva = ultima?.versao ?? 0;
  }

  if (versaoEfetiva <= 0) {
    return { versao: 0, etapas: [] };
  }

  const etapas = await rotaRepo.find({
    where: plantaId
      ? { modeloId, plantaId, versao: versaoEfetiva }
      : { modeloId, versao: versaoEfetiva },
    relations: { setor: true },
    order: { ordem: 'ASC' },
  });

  return {
    versao: versaoEfetiva,
    etapas: etapas.filter((etapa) => Boolean(etapa.setor?.ativo)),
  };
}

/**
 * Resolve a rota efetiva da ordem priorizando o snapshot congelado na criação/configuração.
 * Evita leituras duplicadas e protege ordens em andamento contra edições posteriores no modelo.
 */
export async function resolveEffectiveOrderRoute(
  manager: EntityManager,
  ordem: Pick<OrdemTeste, 'modeloId' | 'plantaId' | 'rotaVersao' | 'rotaSnapshot'>,
): Promise<EffectiveOrderRoute> {
  if (ordem.rotaSnapshot?.etapas && ordem.rotaSnapshot.etapas.length > 0) {
    return {
      versao: ordem.rotaSnapshot.versao,
      etapas: [...ordem.rotaSnapshot.etapas]
        .map((etapa) => ({
          setorId: etapa.setorId,
          nome: etapa.nome,
          ordem: etapa.ordem,
          obrigatorio: etapa.obrigatorio ?? true,
          tipoExecucao: etapa.tipoExecucao,
          bipagemApenasSaida: etapa.bipagemApenasSaida,
        }))
        .sort((a, b) => a.ordem - b.ordem),
      fromSnapshot: true,
    };
  }

  const { versao, etapas } = await getPersistedModelRoute(
    manager,
    ordem.modeloId,
    ordem.plantaId,
    ordem.rotaVersao,
  );
  const pecas = await manager.getRepository(Peca).find({
    where: { modeloId: ordem.modeloId, plantaId: ordem.plantaId },
  });

  await validateRouteIntegrity(manager, etapas, pecas, ordem.plantaId, {
    allowLegacyConditionalSectors: ordem.rotaVersao !== undefined && ordem.rotaVersao !== null,
  });

  return {
    versao,
    etapas: [...etapas]
      .map((etapa) => ({
        setorId: etapa.setorId,
        nome: etapa.setor?.nome,
        ordem: etapa.ordem,
        obrigatorio: etapa.obrigatorio ?? true,
        tipoExecucao: etapa.tipoExecucao,
        bipagemApenasSaida: etapa.bipagemApenasSaida,
      }))
      .sort((a, b) => a.ordem - b.ordem),
    fromSnapshot: false,
  };
}

/**
 * Verifica a cadeia de predecessores obrigatórios antes do encerramento de um setor.
 */
export async function findBlockingPredecessor(
  manager: EntityManager,
  ordemTesteId: string,
  tipoLote: TipoLote,
  ordemAlvo: number,
  etapas: EffectiveRouteEtapa[],
): Promise<PredecessorBloqueador | null> {
  const predecessores = etapas.filter((e) => e.ordem < ordemAlvo && e.obrigatorio !== false);
  if (predecessores.length === 0) {
    return null;
  }

  const rastreamentos = await manager.getRepository(Rastreamento).find({
    where: { ordemTesteId, tipoLote },
    select: { id: true, setorId: true, status: true, dataSaida: true },
  });

  const concluidosSet = new Set(
    rastreamentos
      .filter((item) => item.status === RastreamentoStatus.CONCLUIDO && Boolean(item.dataSaida))
      .map((item) => item.setorId),
  );

  const bloqueador = predecessores.find((pred) => !concluidosSet.has(pred.setorId));
  if (!bloqueador) {
    return null;
  }

  let setorNome = bloqueador.nome;
  if (!setorNome) {
    const setores = await manager.getRepository(Setor).find({
      where: { id: In([bloqueador.setorId]) },
      select: { id: true, nome: true },
    });
    setorNome = setores[0]?.nome;
  }

  return {
    setorBloqueadorId: bloqueador.setorId,
    setorBloqueadorNome: setorNome || bloqueador.setorId,
  };
}

/**
 * Verifica se o setor pertence à rota efetiva da ordem ou é um subsetor de corte das suas peças.
 */
export async function setorPertenceARotaOuCorte(
  manager: EntityManager,
  ordem: Pick<OrdemTeste, 'modeloId' | 'plantaId' | 'pecasRemanejadas'>,
  setorId: string,
  etapas: EffectiveRouteEtapa[],
  pecasCarregadas?: Peca[],
  setorCarregado?: Pick<Setor, 'id' | 'plantaId' | 'tipoOpcaoId'> | null,
  tiposSetorCorteCarregados?: string[],
): Promise<boolean> {
  if (etapas.some((etapa) => etapa.setorId === setorId)) {
    return true;
  }

  const setor = setorCarregado !== undefined
    ? setorCarregado
    : await manager.getRepository(Setor).findOne({
        where: { id: setorId },
        select: { id: true, plantaId: true, tipoOpcaoId: true },
      });
  if (!setor || setor.plantaId !== ordem.plantaId) {
    return false;
  }

  const pecas = pecasCarregadas ?? await manager.getRepository(Peca).find({
    where: { modeloId: ordem.modeloId, plantaId: ordem.plantaId },
  });
  if (pecas.length === 0) {
    return false;
  }

  const tiposSetorCorteIds = tiposSetorCorteCarregados ?? await getTipoSetorIdsCorteDaOrdem(manager, ordem, pecas);
  return tiposSetorCorteIds.includes(setor.tipoOpcaoId);
}

import type { EntityManager } from 'typeorm';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import type { Setor } from '../entities/Setor';
import { Usuario } from '../entities/Usuario';
import { PlantaScopeError } from '../middlewares/planta-scope';
import {
  getSetorCorteOpcaoIdsDaOrdem,
  mapearSubsetoresParaTiposDeSetorEmLote,
} from './ordem-pecas.service';
import {
  RouteIntegrityError,
  resolveEffectiveOrderRoute,
  setorPertenceARotaOuCorte,
  type EffectiveRouteEtapa,
} from './route-integrity.service';
import { TrackingDomainError } from './tracking-state-machine.service';

interface IdentificacaoInspetor {
  reqUserId: string;
  codigoCrachao?: string | null;
  inspetorId?: string | null;
}

export async function carregarOrdemParaInspecao(manager: EntityManager, ordemId: string): Promise<OrdemTeste> {
  const ordem = await manager.getRepository(OrdemTeste).findOne({
    where: { id: ordemId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!ordem) {
    throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
  }
  return ordem;
}

async function resolverInspetorEfetivo(
  manager: EntityManager,
  ordemPlantaId: string,
  params: IdentificacaoInspetor,
): Promise<string> {
  const { reqUserId, codigoCrachao, inspetorId } = params;

  if (codigoCrachao && codigoCrachao.trim().length > 0) {
    const usuarioRepo = manager.getRepository(Usuario);
    const crachaoNormalizado = Usuario.normalizarCodigoCrachao(codigoCrachao);
    const operador = await usuarioRepo.findOne({
      where: [
        { codigoCracha: crachaoNormalizado, ativo: true },
        { rfid: crachaoNormalizado, ativo: true },
        { codigoCrachao: crachaoNormalizado, ativo: true },
        { codigoBarrasCracha: crachaoNormalizado, ativo: true },
      ],
      select: { id: true, plantaId: true, ativo: true },
    });

    if (!operador || operador.ativo === false) {
      throw new TrackingDomainError(
        'Crachá não cadastrado ou inspetor inativo no sistema.',
        'CRACHA_NAO_ENCONTRADO',
        404,
      );
    }
    if (operador.plantaId && operador.plantaId !== ordemPlantaId) {
      throw new PlantaScopeError('O crachá informado pertence a um operador de outra unidade.');
    }
    return operador.id;
  }

  if (inspetorId && inspetorId !== reqUserId) {
    const usuarioRepo = manager.getRepository(Usuario);
    const operador = await usuarioRepo.findOne({
      where: { id: inspetorId, ativo: true },
      select: { id: true, plantaId: true, ativo: true },
    });

    if (!operador || operador.ativo === false) {
      throw new TrackingDomainError(
        'Inspetor informado não encontrado ou inativo.',
        'INSPETOR_NOT_FOUND',
        404,
      );
    }
    if (operador.plantaId && operador.plantaId !== ordemPlantaId) {
      throw new PlantaScopeError('O inspetor informado pertence a outra unidade.');
    }
    return operador.id;
  }

  return reqUserId;
}

export async function prepararInspecao(
  manager: EntityManager,
  ordem: OrdemTeste,
  identificacao: IdentificacaoInspetor,
): Promise<{ inspetorIdEfetivo: string; etapasRota: EffectiveRouteEtapa[] }> {
  const inspetorIdEfetivo = await resolverInspetorEfetivo(manager, ordem.plantaId, identificacao);
  if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
    throw new TrackingDomainError(
      'A ordem aguarda a configuração da Modelagem e não está liberada para inspeção.',
      'MODELAGEM_REQUIRED',
      409,
    );
  }

  try {
    const { etapas } = await resolveEffectiveOrderRoute(manager, ordem);
    return { inspetorIdEfetivo, etapasRota: etapas };
  } catch (error) {
    if (error instanceof RouteIntegrityError) {
      throw new TrackingDomainError(`A ordem não está liberada para inspeção: ${error.message}`, 'ROTA_INVALIDA', 409);
    }
    throw error;
  }
}

export async function validarRotaDaInspecaoIndividual(
  manager: EntityManager,
  ordem: OrdemTeste,
  etapasRota: EffectiveRouteEtapa[],
  setorId: string,
  setorDestinoId?: string | null,
): Promise<void> {
  if (!await setorPertenceARotaOuCorte(manager, ordem, setorId, etapasRota)) {
    throw new TrackingDomainError(
      'O setor inspecionado não pertence à rota efetiva desta ordem.',
      'ROTA_INVALIDA',
      403,
    );
  }

  if (
    setorDestinoId &&
    !await setorPertenceARotaOuCorte(manager, ordem, setorDestinoId, etapasRota)
  ) {
    throw new TrackingDomainError(
      'O setor de destino do retrabalho não pertence à rota efetiva desta ordem.',
      'ROTA_INVALIDA',
      403,
    );
  }
}

export async function validarRotaDasInspecoesEmLote(
  manager: EntityManager,
  ordem: OrdemTeste,
  etapasRota: EffectiveRouteEtapa[],
  setorIdsUnicos: string[],
  setorPorId: ReadonlyMap<string, Pick<Setor, 'id' | 'nome' | 'plantaId' | 'tipoOpcaoId'>>,
): Promise<void> {
  const etapasRotaIds = new Set(etapasRota.map((etapa) => etapa.setorId));
  const exigeValidacaoDeCorte = setorIdsUnicos.some((setorId) => !etapasRotaIds.has(setorId));
  let pecasDaOrdem: Peca[] = [];
  let tiposSetorCorteIds: string[] = [];

  if (exigeValidacaoDeCorte) {
    pecasDaOrdem = await manager.getRepository(Peca).find({
      where: { modeloId: ordem.modeloId, plantaId: ordem.plantaId },
      select: { id: true, setorCorteOpcaoId: true },
    });

    const subsetorOpcaoIds = getSetorCorteOpcaoIdsDaOrdem(ordem, pecasDaOrdem);
    if (subsetorOpcaoIds.length > 0) {
      const tipoSetorPorSubsetor = await mapearSubsetoresParaTiposDeSetorEmLote(
        manager,
        subsetorOpcaoIds,
      );
      tiposSetorCorteIds = [...new Set(tipoSetorPorSubsetor.values())];
    }
  }

  for (const sId of setorIdsUnicos) {
    if (!await setorPertenceARotaOuCorte(
      manager,
      ordem,
      sId,
      etapasRota,
      pecasDaOrdem,
      setorPorId.get(sId) ?? null,
      tiposSetorCorteIds,
    )) {
      throw new TrackingDomainError(
        `O setor ${setorPorId.get(sId)?.nome || sId} não pertence à rota efetiva desta ordem.`,
        'ROTA_INVALIDA',
        403,
      );
    }
  }
}

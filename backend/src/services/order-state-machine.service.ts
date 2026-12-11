import { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Modelo, ModeloStatus } from '../entities/Modelo';
import { TransicaoFluxo } from '../entities/TransicaoFluxo';
import { Checklist, ChecklistStatus } from '../entities/Checklist';
import { Divergencia } from '../entities/Divergencia';
import { perfilPossuiPermissao } from './rbac.service';
import { webSocketService } from './websocket.service';

export interface ContextoTransicao {
  usuarioId: string;
  usuarioNome?: string;
  perfilId?: string;
  isAutomacao?: boolean;
  justificativa?: string;
}

export class TransicaoInvalidaError extends Error {
  constructor(statusOrigem: string, statusDestino: string, acao?: string) {
    super(
      `Transição inválida: Não é permitido transicionar a ordem de '${statusOrigem}' para '${statusDestino}'${
        acao ? ` via ação '${acao}'` : ''
      }.`
    );
    this.name = 'TransicaoInvalidaError';
  }
}

export class PreCondicaoChecklistError extends Error {
  constructor(ordemId: string, detalhe?: string) {
    super(
      `Bloqueio de transição na ordem ${ordemId}: Exige checklist de qualidade concluído e preenchido.${
        detalhe ? ` Detalhe: ${detalhe}` : ''
      }`
    );
    this.name = 'PreCondicaoChecklistError';
  }
}

export class PreCondicaoDivergenciaError extends Error {
  constructor(ordemId: string, totalDivergenciasAbertas: number) {
    super(
      `Bloqueio de transição na ordem ${ordemId}: Existem ${totalDivergenciasAbertas} divergência(s) de qualidade pendentes de resolução.`
    );
    this.name = 'PreCondicaoDivergenciaError';
  }
}

export class PermissaoInsuficienteTransicaoError extends Error {
  constructor(permissaoNecessaria: string) {
    super(`Permissão insuficiente para esta ação. Requer '${permissaoNecessaria}'.`);
    this.name = 'PermissaoInsuficienteTransicaoError';
  }
}

export class OrderStateMachine {
  private get defaultManager(): EntityManager {
    return AppDataSource.manager;
  }

  /**
   * Consulta transições ativas a partir de um status de origem.
   */
  public async listarProximasTransicoes(
    statusAtual: string,
    manager: EntityManager = this.defaultManager,
    plantaId?: string,
  ): Promise<TransicaoFluxo[]> {
    const repo = manager.getRepository(TransicaoFluxo);
    return repo.find({
      where: plantaId
        ? { statusOrigem: statusAtual, ativo: true, plantaId }
        : { statusOrigem: statusAtual, ativo: true },
      order: { ordem: 'ASC' },
    });
  }

  /**
   * Busca e valida a transição cadastrada entre status de origem e destino para determinada ação.
   */
  public async obterTransicao(
    statusOrigem: string,
    statusDestino: string,
    acao?: string,
    manager: EntityManager = this.defaultManager,
    plantaId?: string,
  ): Promise<TransicaoFluxo | null> {
    const repo = manager.getRepository(TransicaoFluxo);
    const qb = repo.createQueryBuilder('t')
      .where('t.statusOrigem = :statusOrigem', { statusOrigem })
      .andWhere('t.statusDestino = :statusDestino', { statusDestino })
      .andWhere('t.ativo = true');

    if (plantaId) {
      qb.andWhere('t.plantaId = :plantaId', { plantaId });
    }

    if (acao) {
      qb.andWhere('t.acaoNecessaria = :acao', { acao });
    }

    return qb.getOne();
  }

  /**
   * Valida todas as regras de negócio e pré-condições da transição de ciclo de vida.
   */
  public async validarTransicao(
    ordem: OrdemTeste,
    statusDestino: string,
    acao: string,
    contexto: ContextoTransicao,
    manager: EntityManager = this.defaultManager
  ): Promise<TransicaoFluxo> {
    const transicao = await this.obterTransicao(
      ordem.status,
      statusDestino,
      acao,
      manager,
      ordem.plantaId || undefined,
    );

    if (!transicao) {
      throw new TransicaoInvalidaError(ordem.status, statusDestino, acao);
    }

    // 1. Validação de RBAC (se houver permissão exigida na regra)
    if (transicao.permissaoNecessaria && !contexto.isAutomacao) {
      if (!contexto.perfilId) {
        throw new PermissaoInsuficienteTransicaoError(transicao.permissaoNecessaria);
      }
      const possuiPermissao = await perfilPossuiPermissao(contexto.perfilId, transicao.permissaoNecessaria);
      if (!possuiPermissao) {
        throw new PermissaoInsuficienteTransicaoError(transicao.permissaoNecessaria);
      }
    }

    // 2. Pré-condição: Exige Checklist concluído
    if (transicao.exigeChecklist) {
      const checklistRepo = manager.getRepository(Checklist);
      const checklistPreenchido = await checklistRepo.findOne({
        where: {
          ordemTesteId: ordem.id,
          status: ChecklistStatus.PREENCHIDO,
        },
      });

      if (!checklistPreenchido) {
        throw new PreCondicaoChecklistError(ordem.id, 'Nenhum checklist preenchido e aprovado foi encontrado.');
      }
    }

    // 3. Pré-condição: Bloqueia se houver Divergências Abertas
    if (transicao.bloqueiaSeDivergencia) {
      const divergenciaRepo = manager.getRepository(Divergencia);
      const divergenciasAbertas = await divergenciaRepo.count({
        where: {
          ordemTesteId: ordem.id,
          resolvido: false,
        },
      });

      if (divergenciasAbertas > 0) {
        throw new PreCondicaoDivergenciaError(ordem.id, divergenciasAbertas);
      }
    }

    return transicao;
  }

  /**
   * Executa a transição atômica de status da ordem de teste.
   */
  public async executarTransicao(
    ordemId: string,
    statusDestino: string,
    acao: string,
    contexto: ContextoTransicao,
    txManager?: EntityManager
  ): Promise<OrdemTeste> {
    const runInManager = async (manager: EntityManager): Promise<OrdemTeste> => {
      const ordemRepo = manager.getRepository(OrdemTeste);
      const ordem = await ordemRepo.findOne({ where: { id: ordemId } });

      if (!ordem) {
        throw new Error(`Ordem de teste com ID '${ordemId}' não encontrada.`);
      }

      await this.validarTransicao(ordem, statusDestino, acao, contexto, manager);

      const statusAnterior = ordem.status;
      ordem.status = statusDestino as OrdemTesteStatus;
      ordem.updatedAt = new Date();

      if (statusDestino === OrdemTesteStatus.LIBERADO_PRODUCAO) {
        ordem.liberadoProducao = true;
        ordem.dataFimReal = new Date();
      } else if (statusDestino === OrdemTesteStatus.REPROVADO) {
        ordem.dataFimReal = new Date();
      }

      const ordemSalva = await ordemRepo.save(ordem);

      let novoModeloStatus: ModeloStatus | null = null;
      if (
        statusDestino === OrdemTesteStatus.LIBERADO_PRODUCAO ||
        statusDestino === OrdemTesteStatus.APROVADO ||
        statusDestino === OrdemTesteStatus.APROVACAO_CONCESSAO
      ) {
        novoModeloStatus = ModeloStatus.LIBERADO;
      } else if (statusDestino === OrdemTesteStatus.REPROVADO) {
        novoModeloStatus = ModeloStatus.NAO_LIBERADO;
      }
      if (novoModeloStatus) {
        await manager.getRepository(Modelo).update(
          { id: ordem.modeloId, plantaId: ordem.plantaId },
          { status: novoModeloStatus },
        );
      }

      webSocketService.emit('ordem:status', {
        ordemId: ordem.id,
        statusAnterior,
        statusNovo: ordem.status,
        acao,
        usuarioId: contexto.usuarioId,
        timestamp: new Date().toISOString(),
      }, ordem.plantaId);
      webSocketService.emit('dashboard:update', {
        ordemId: ordem.id,
        statusAnterior,
        statusNovo: ordem.status,
        acao,
      }, ordem.plantaId);

      return ordemSalva;
    };

    if (txManager) {
      return runInManager(txManager);
    }

    return AppDataSource.transaction(runInManager);
  }
}

export const orderStateMachine = new OrderStateMachine();

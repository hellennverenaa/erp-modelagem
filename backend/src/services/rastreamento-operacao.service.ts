import { EntityManager, In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Usuario } from '../entities/Usuario';
import { TicketSetor } from '../entities/TicketSetor';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { EstacaoTrabalho } from '../entities/EstacaoTrabalho';
import { Retrabalho } from '../entities/Retrabalho';
import { Divergencia } from '../entities/Divergencia';
import { DeclaracaoTransferencia } from '../entities/EventoTransferencia';
import { webSocketService } from './websocket.service';
import {
  trackingStateMachine,
  TrackingDomainError,
  HandoffResult,
} from './tracking-state-machine.service';
import { transferenciaFluxoService } from './transferencia-fluxo.service';
import { runWithPostCommit } from '../utils/post-commit';
import { assertPlantaAccess, PlantaScopeError, PlantaScopeUser } from '../middlewares/planta-scope';
import { registrarAuditoria } from './auditoria.service';
import { sanitizeRastreamentoUsuarios } from '../utils/usuario-dto';

const isUuidString = (val: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

export class RastreamentoOperacaoService {
  private async buscarRastreamentoPopuladoSeguro(
    manager: EntityManager,
    rastreamentoId: string,
  ): Promise<Rastreamento | null> {
    const rast = await manager
      .getRepository(Rastreamento)
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.setor', 'setor')
      .leftJoinAndSelect('r.estacao', 'estacao')
      .leftJoin('r.operadorEntrada', 'operadorEntrada')
      .leftJoin('r.operadorSaida', 'operadorSaida')
      .addSelect([
        'operadorEntrada.id',
        'operadorEntrada.nomeCompleto',
        'operadorEntrada.usuario',
        'operadorSaida.id',
        'operadorSaida.nomeCompleto',
        'operadorSaida.usuario',
      ])
      .where('r.id = :id', { id: rastreamentoId })
      .getOne();

    return rast ? sanitizeRastreamentoUsuarios(rast) : null;
  }

  public async resolveLocalOperadorId(userObj: any): Promise<string | null> {
    if (!userObj) return null;
    const usuarioRepo = AppDataSource.getRepository(Usuario);
    const candidate = userObj.userId || userObj.id || userObj.usuario || userObj.username;
    if (!candidate || typeof candidate !== 'string') return null;

    if (isUuidString(candidate)) {
      const found = await usuarioRepo.findOne({ where: { id: candidate } });
      if (found) return found.id;
    }

    const foundByUsuario = await usuarioRepo.findOne({ where: { usuario: candidate } });
    if (foundByUsuario) return foundByUsuario.id;

    if (userObj.email && typeof userObj.email === 'string') {
      const foundByEmail = await usuarioRepo.findOne({ where: { email: userObj.email } });
      if (foundByEmail) return foundByEmail.id;
    }

    return null;
  }

  public async resolverOperadorPorCracha(
    codigoCrachao: string,
    obrigatorio = false,
    plantaIdEsperada?: string,
  ): Promise<string> {
    const crachaoNormalizado = Usuario.normalizarCodigoCrachao(codigoCrachao);
    if (!crachaoNormalizado) {
      if (obrigatorio) {
        throw new TrackingDomainError('O código do crachá é obrigatório.', 'CRACHA_OBRIGATORIO', 400);
      }
      throw new TrackingDomainError('Crachá não cadastrado no sistema.', 'CRACHA_NAO_ENCONTRADO', 404);
    }

    const usuarioRepo = AppDataSource.getRepository(Usuario);
    const operadorReal = await usuarioRepo.findOne({
      where: [
        { codigoCracha: crachaoNormalizado, ativo: true },
        { rfid: crachaoNormalizado, ativo: true },
        { codigoCrachao: crachaoNormalizado, ativo: true },
        { codigoBarrasCracha: crachaoNormalizado, ativo: true },
      ],
      select: { id: true, plantaId: true, ativo: true },
    });

    if (!operadorReal || operadorReal.ativo === false) {
      throw new TrackingDomainError('Crachá não cadastrado ou operador inativo no sistema.', 'CRACHA_NAO_ENCONTRADO', 404);
    }

    if (plantaIdEsperada && operadorReal.plantaId && operadorReal.plantaId !== plantaIdEsperada) {
      throw new PlantaScopeError('O crachá informado pertence a um operador de outra unidade.');
    }

    return operadorReal.id;
  }

  public async executarBipagemEntrada(input: {
    ordemTesteId: string;
    setorId: string;
    tipoLote: TipoLote;
    pecaId?: string | null;
    estacaoId?: string | null;
    codigoTicket?: string;
    codigoCrachao?: string | null;
    operadorId: string;
    user?: PlantaScopeUser;
  }) {
    return runWithPostCommit(async (manager, onCommit) => {
      const ordemRepo = manager.getRepository(OrdemTeste);
      const ordem = await ordemRepo.findOne({
        where: { id: input.ordemTesteId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!ordem) {
        throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
      }

      if (input.user) {
        assertPlantaAccess(input.user, ordem.plantaId);
      }

      let operadorIdEfetivo = input.operadorId;
      if (input.codigoCrachao) {
        operadorIdEfetivo = await this.resolverOperadorPorCracha(input.codigoCrachao, false, ordem.plantaId);
      }

      if (input.estacaoId) {
        const estacao = await manager.getRepository(EstacaoTrabalho).findOne({
          where: { id: input.estacaoId },
          relations: { setor: true },
        });
        if (estacao?.setor && estacao.setor.plantaId !== ordem.plantaId) {
          throw new PlantaScopeError('A estação de trabalho informada pertence a outra unidade.');
        }
      }

      if (input.codigoTicket) {
        await manager.getRepository(TicketSetor).findOne({
          where: { codigoBarras: input.codigoTicket.trim().toUpperCase() },
          lock: { mode: 'pessimistic_write' },
        });
      }

      const validacao = await trackingStateMachine.validarEntrada(
        {
          ordemTesteId: input.ordemTesteId,
          setorId: input.setorId,
          tipoLote: input.tipoLote,
          pecaId: input.pecaId,
          codigoTicket: input.codigoTicket,
        },
        manager,
      );

      const rastreamentoRepo = manager.getRepository(Rastreamento);
      let salvoPopulado: Rastreamento;
      let statusHttp: number;

      if (validacao.registroPendente) {
        const registroExistente = validacao.registroPendente;
        const ehRetrabalho = registroExistente.status === RastreamentoStatus.EM_RETRABALHO;
        registroExistente.dataEntrada = new Date();
        registroExistente.operadorEntradaId = operadorIdEfetivo;
        if (input.estacaoId) registroExistente.estacaoId = input.estacaoId;
        registroExistente.status = ehRetrabalho
          ? RastreamentoStatus.EM_RETRABALHO
          : RastreamentoStatus.EM_PROCESSO;

        const salvo = await rastreamentoRepo.save(registroExistente);

        if (ehRetrabalho) {
          const retrabalhoRepo = manager.getRepository(Retrabalho);
          const retrabalhoPendente = await retrabalhoRepo.findOne({
            where: {
              ordemTesteId: input.ordemTesteId,
              setorDestinoId: input.setorId,
              status: 'PENDENTE',
            },
            order: { createdAt: 'DESC' },
          });
          if (retrabalhoPendente) {
            retrabalhoPendente.status = 'EM_ANDAMENTO';
            retrabalhoPendente.dataInicio = registroExistente.dataEntrada;
            await retrabalhoRepo.save(retrabalhoPendente);
          }
        }

        salvoPopulado =
          (await this.buscarRastreamentoPopuladoSeguro(manager, salvo.id)) ||
          sanitizeRastreamentoUsuarios(salvo);
        statusHttp = 200;
      } else {
        const novoRastreamento = rastreamentoRepo.create({
          ordemTesteId: input.ordemTesteId,
          plantaId: ordem.plantaId,
          setorId: input.setorId,
          tipoLote: input.tipoLote,
          pecaId: input.pecaId ?? null,
          estacaoId: input.estacaoId ?? null,
          operadorEntradaId: operadorIdEfetivo,
          dataEntrada: new Date(),
          status: RastreamentoStatus.EM_PROCESSO,
        });

        const salvo = await rastreamentoRepo.save(novoRastreamento);
        salvoPopulado =
          (await this.buscarRastreamentoPopuladoSeguro(manager, salvo.id)) ||
          sanitizeRastreamentoUsuarios(salvo);
        statusHttp = 201;
      }

      await registrarAuditoria(manager, {
        usuarioId: operadorIdEfetivo,
        plantaId: ordem.plantaId,
        acao: 'BIPAGEM_ENTRADA_REGISTRADA',
        entidadeTipo: 'rastreamentos',
        entidadeId: salvoPopulado.id,
        dadosAnteriores: null,
        dadosNovos: {
          ordemTesteId: input.ordemTesteId,
          setorId: input.setorId,
          setorNome: salvoPopulado.setor?.nome ?? null,
          tipoLote: input.tipoLote,
          pecaId: input.pecaId ?? null,
          descricao: `Entrada registrada no setor ${salvoPopulado.setor?.nome ?? input.setorId}.`,
        },
      });

      onCommit(() => {
        webSocketService.emit('peca:avanco', { action: 'entrada', data: salvoPopulado }, ordem.plantaId);
        webSocketService.emit('rastreamento:atualizado', { action: 'entrada', data: salvoPopulado }, ordem.plantaId);
      });

      return { salvoPopulado, statusHttp };
    });
  }

  public async executarBipagemSaida(input: {
    ordemTesteId: string;
    setorId: string;
    tipoLote: TipoLote;
    pecaId?: string | null;
    codigoTicket?: string;
    codigoCrachao?: string | null;
    operadorId: string;
    user?: PlantaScopeUser;
  }) {
    return runWithPostCommit(async (manager, onCommit) => {
      const ordemRepo = manager.getRepository(OrdemTeste);
      const ordem = await ordemRepo.findOne({
        where: { id: input.ordemTesteId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!ordem) {
        throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
      }

      if (input.user) {
        assertPlantaAccess(input.user, ordem.plantaId);
      }

      let operadorIdEfetivo = input.operadorId;
      if (input.codigoCrachao) {
        operadorIdEfetivo = await this.resolverOperadorPorCracha(input.codigoCrachao, false, ordem.plantaId);
      }

      if (input.codigoTicket) {
        await manager.getRepository(TicketSetor).findOne({
          where: { codigoBarras: input.codigoTicket.trim().toUpperCase() },
          lock: { mode: 'pessimistic_write' },
        });
      }

      const validacao = await trackingStateMachine.validarSaida(
        {
          ordemTesteId: input.ordemTesteId,
          setorId: input.setorId,
          tipoLote: input.tipoLote,
          pecaId: input.pecaId,
          codigoTicket: input.codigoTicket,
        },
        manager,
      );

      const rastreamento = validacao.rastreamento;
      const agora = new Date();

      const ocorrenciaRepo = manager.getRepository(OcorrenciaProducao);
      const ocorrencias = await ocorrenciaRepo
        .createQueryBuilder('oc')
        .where('(oc.rastreamentoId = :rastreamentoId OR (oc.ordemTesteId = :ordemTesteId AND oc.setorId = :setorId))', {
          rastreamentoId: rastreamento.id,
          ordemTesteId: rastreamento.ordemTesteId,
          setorId: rastreamento.setorId,
        })
        .andWhere('oc.interrompeSla = true')
        .getMany();

      const sla = trackingStateMachine.calcularSla(rastreamento.dataEntrada!, agora, ocorrencias);

      const rastreamentoRepo = manager.getRepository(Rastreamento);
      const eraRetrabalho = rastreamento.status === RastreamentoStatus.EM_RETRABALHO;
      rastreamento.dataSaida = agora;
      rastreamento.operadorSaidaId = operadorIdEfetivo;
      rastreamento.inspecaoSaidaId = validacao.inspecaoSaidaId;
      rastreamento.tempoPermanenciaMin = sla.tempoPermanenciaMin;
      rastreamento.tempoPausadoMin = sla.tempoPausadoMin;
      rastreamento.status = RastreamentoStatus.CONCLUIDO;

      const atualizado = await rastreamentoRepo.save(rastreamento);

      if (eraRetrabalho) {
        const retrabalhoRepo = manager.getRepository(Retrabalho);
        const retrabalhosAbertos = await retrabalhoRepo.find({
          where: {
            ordemTesteId: input.ordemTesteId,
            setorDestinoId: input.setorId,
            status: In(['PENDENTE', 'EM_ANDAMENTO']),
          },
        });
        if (retrabalhosAbertos.length > 0) {
          const divergenciaIds: string[] = [];
          for (const ret of retrabalhosAbertos) {
            ret.status = 'CONCLUIDO';
            ret.dataFim = agora;
            if (!ret.dataInicio) ret.dataInicio = rastreamento.dataEntrada ?? agora;
            if (ret.divergenciaId) divergenciaIds.push(ret.divergenciaId);
          }
          await retrabalhoRepo.save(retrabalhosAbertos);

          if (divergenciaIds.length > 0) {
            await manager.getRepository(Divergencia).update(
              { id: In(divergenciaIds), resolvido: false },
              {
                resolvido: true,
                dataResolucao: agora,
                resolvidoPorId: operadorIdEfetivo,
              },
            );
          }
        }
      }
      const atualizadoPopulado =
        (await this.buscarRastreamentoPopuladoSeguro(manager, atualizado.id)) ||
        sanitizeRastreamentoUsuarios(atualizado);

      let handoffResult: HandoffResult | null = null;
      if (validacao.isSetorHandoffAutomatico) {
        handoffResult = await trackingStateMachine.processarHandoffAutomatico(
          input.ordemTesteId,
          input.setorId,
          input.tipoLote,
          input.pecaId,
          operadorIdEfetivo,
          validacao.etapasRotaAtiva,
          manager,
          ordem.plantaId,
        );
      }

      const transicaoFinal = await trackingStateMachine.avaliarTransicaoAguardandoResultadoFinal({
        ordem,
        setorId: input.setorId,
        tipoLote: input.tipoLote,
        aguardandoQualidade: validacao.aguardandoQualidade,
        operadorId: operadorIdEfetivo,
        etapasRotaAtiva: validacao.etapasRotaAtiva,
        manager,
      });

      await registrarAuditoria(manager, {
        usuarioId: operadorIdEfetivo,
        plantaId: ordem.plantaId,
        acao: 'BIPAGEM_SAIDA_REGISTRADA',
        entidadeTipo: 'rastreamentos',
        entidadeId: atualizadoPopulado.id,
        dadosAnteriores: { status: RastreamentoStatus.EM_PROCESSO },
        dadosNovos: {
          ordemTesteId: input.ordemTesteId,
          setorId: input.setorId,
          setorNome: atualizadoPopulado.setor?.nome ?? null,
          tipoLote: input.tipoLote,
          pecaId: input.pecaId ?? null,
          status: atualizadoPopulado.status,
          aguardandoQualidade: validacao.aguardandoQualidade,
          descricao: validacao.aguardandoQualidade
            ? `Saída registrada do setor ${atualizadoPopulado.setor?.nome ?? input.setorId}. Aguardando aprovação da Inspeção de Qualidade.`
            : `Saída registrada do setor ${atualizadoPopulado.setor?.nome ?? input.setorId}.`,
        },
      });

      onCommit(() => {
        webSocketService.emit('peca:avanco', { action: 'saida', data: atualizadoPopulado }, ordem.plantaId);
        webSocketService.emit('rastreamento:atualizado', { action: 'saida', data: atualizadoPopulado }, ordem.plantaId);

        if (validacao.isSetorHandoffAutomatico && handoffResult && !handoffResult.aguardandoParalelos) {
          for (const prox of handoffResult.proximosRastreamentos) {
            webSocketService.emit('peca:avanco', { action: 'handoff', data: prox }, ordem.plantaId);
            webSocketService.emit('rastreamento:atualizado', { action: 'handoff', data: prox }, ordem.plantaId);
          }
        }

        if (transicaoFinal.transicionou) {
          webSocketService.emit('ordem:status', {
            ordemId: ordem.id,
            codigoBarras: ordem.codigoBarras,
            statusAnterior: transicaoFinal.statusAnterior,
            statusNovo: OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
            acao: 'CONCLUSAO_ULTIMA_ETAPA',
            usuarioId: operadorIdEfetivo,
            timestamp: new Date().toISOString(),
          }, ordem.plantaId);
          webSocketService.emit('ordem:atualizada', {
            ordemId: ordem.id,
            codigoBarras: ordem.codigoBarras,
            status: OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
          }, ordem.plantaId);
          webSocketService.emit('dashboard:update', {}, ordem.plantaId);
        }
      });

      return {
        atualizadoPopulado,
        sla,
        isSetorHandoffAutomatico: validacao.isSetorHandoffAutomatico,
        aguardandoQualidade: validacao.aguardandoQualidade,
        handoffResult,
        transicaoFinal,
      };
    });
  }

  public async executarTransferencia(input: {
    codigoTicket: string;
    setorDestinoId?: string;
    setorOrigemId?: string;
    tipoLote: TipoLote;
    declaracao: DeclaracaoTransferencia;
    chaveIdempotencia?: string;
    codigoCrachao: string;
    observacao?: string;
    user?: PlantaScopeUser;
  }) {
    return runWithPostCommit(async (manager, onCommit) => {
      const ticket = await manager.getRepository(TicketSetor).findOne({
        where: { codigoBarras: input.codigoTicket.trim().toUpperCase() },
        relations: { ordemTeste: true },
      });
      if (input.user && ticket?.ordemTeste) {
        assertPlantaAccess(input.user, ticket.ordemTeste.plantaId);
      }

      const idOperadorTransferencia = await this.resolverOperadorPorCracha(
        input.codigoCrachao,
        true,
        ticket?.ordemTeste?.plantaId,
      );

      const resultado = await transferenciaFluxoService.processarTransferencia(
        {
          codigoTicket: input.codigoTicket,
          setorDestinoId: input.setorDestinoId,
          setorOrigemId: input.setorOrigemId,
          tipoLote: input.tipoLote,
          declaracao: input.declaracao,
          chaveIdempotencia: input.chaveIdempotencia,
          operadorId: idOperadorTransferencia,
          observacao: input.observacao,
        },
        manager,
      );

      onCommit(() => {
        transferenciaFluxoService.emitirEventosPosCommit(resultado);
      });

      return resultado;
    });
  }

  public async executarConclusaoUltimoSetor(input: {
    codigoTicket: string;
    tipoLote?: TipoLote;
    chaveIdempotencia?: string;
    codigoCrachao: string;
    observacao?: string;
    user?: PlantaScopeUser;
  }) {
    return runWithPostCommit(async (manager, onCommit) => {
      const ticket = await manager.getRepository(TicketSetor).findOne({
        where: { codigoBarras: input.codigoTicket.trim().toUpperCase() },
        relations: { ordemTeste: true },
      });
      if (input.user && ticket?.ordemTeste) {
        assertPlantaAccess(input.user, ticket.ordemTeste.plantaId);
      }

      const operadorId = await this.resolverOperadorPorCracha(
        input.codigoCrachao,
        true,
        ticket?.ordemTeste?.plantaId,
      );

      const resultado = await transferenciaFluxoService.concluirUltimoSetor(
        {
          codigoTicket: input.codigoTicket,
          tipoLote: input.tipoLote,
          chaveIdempotencia: input.chaveIdempotencia,
          operadorId,
          observacao: input.observacao,
        },
        manager,
      );

      onCommit(() => {
        transferenciaFluxoService.emitirEventosPosCommit(resultado);
      });

      return resultado;
    });
  }

  public async executarReaberturaSetor(input: {
    ordemTesteId: string;
    setorId: string;
    tipoLote: TipoLote;
    codigoCrachao: string;
    justificativa: string;
    ipAddress?: string | null;
    user?: PlantaScopeUser;
  }) {
    return runWithPostCommit(async (manager, onCommit) => {
      const ordem = await manager.getRepository(OrdemTeste).findOne({
        where: { id: input.ordemTesteId },
        select: { id: true, plantaId: true },
      });
      if (input.user && ordem) {
        assertPlantaAccess(input.user, ordem.plantaId);
      }

      const operadorId = await this.resolverOperadorPorCracha(
        input.codigoCrachao,
        true,
        ordem?.plantaId,
      );

      const resultado = await transferenciaFluxoService.reabrirSetorEncerrado(
        {
          ordemTesteId: input.ordemTesteId,
          setorId: input.setorId,
          tipoLote: input.tipoLote,
          operadorId,
          justificativa: input.justificativa,
          ipAddress: input.ipAddress ?? null,
        },
        manager,
      );

      onCommit(() => {
        const plantaIdReabertura = resultado.rastreamento?.plantaId ?? undefined;
        webSocketService.emit('transferencia:reaberta', {
          ordemTesteId: resultado.ordemTesteId,
          setorId: resultado.setorId,
          tipoLote: resultado.tipoLote,
          setoresAbertos: resultado.setoresAbertos,
          setoresConcluidos: resultado.setoresConcluidos,
        }, plantaIdReabertura);
        webSocketService.emit('rastreamento:atualizado', { action: 'reabertura', data: resultado.rastreamento }, plantaIdReabertura);
      });

      return resultado;
    });
  }

  public async buscarHistoricoOrdem(ordemTesteId: string, user?: PlantaScopeUser) {
    const ordem = await AppDataSource.getRepository(OrdemTeste).findOne({
      where: { id: ordemTesteId },
      select: { id: true, plantaId: true },
    });
    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }
    if (user) {
      assertPlantaAccess(user, ordem.plantaId);
    }

    const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);
    const historico = await rastreamentoRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.setor', 'setor')
      .leftJoin('r.operadorEntrada', 'operadorEntrada')
      .leftJoin('r.operadorSaida', 'operadorSaida')
      .addSelect([
        'operadorEntrada.id',
        'operadorEntrada.nomeCompleto',
        'operadorEntrada.usuario',
        'operadorSaida.id',
        'operadorSaida.nomeCompleto',
        'operadorSaida.usuario',
      ])
      .leftJoinAndSelect('r.estacao', 'estacao')
      .leftJoinAndSelect('r.peca', 'peca')
      .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
      .andWhere('r.plantaId = :plantaId', { plantaId: ordem.plantaId })
      .orderBy('r.dataEntrada', 'ASC')
      .getMany();

    const tipoOpcaoIds = [...new Set(historico.map((r) => r.setor?.tipoOpcaoId).filter(Boolean) as string[])];
    const opcoes = tipoOpcaoIds.length > 0
      ? await AppDataSource.getRepository(ConfigOpcao).find({ where: { id: In(tipoOpcaoIds) } })
      : [];
    const valorPorOpcao = new Map(opcoes.map((op) => [op.id, op.valor]));

    const historicoComTipoSetor = historico.map((r) =>
      sanitizeRastreamentoUsuarios({
        ...r,
        operadorEntradaNome: r.operadorEntrada?.nomeCompleto || null,
        operadorSaidaNome: r.operadorSaida?.nomeCompleto || null,
        setor: {
          ...r.setor,
          tipoSetor: r.setor?.tipoOpcaoId ? (valorPorOpcao.get(r.setor.tipoOpcaoId) ?? null) : null,
        },
      }),
    );

    return {
      ordemTesteId,
      total: historico.length,
      historico: historicoComTipoSetor,
    };
  }

  public async buscarEstadoFluxoOrdem(ordemTesteId: string, user?: PlantaScopeUser) {
    const ordem = await AppDataSource.getRepository(OrdemTeste).findOne({
      where: { id: ordemTesteId },
      select: {
        id: true,
        plantaId: true,
        status: true,
        codigoBarras: true,
        permitirAvancoParcial: true,
        possuiCaixaTeste: true,
        rotaVersao: true,
        rotaSnapshot: true,
      },
    });

    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }

    if (user) {
      assertPlantaAccess(user, ordem.plantaId);
    }

    const rastreamentos = await AppDataSource.getRepository(Rastreamento)
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.setor', 'setor')
      .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId: ordem.id })
      .andWhere('r.plantaId = :plantaId', { plantaId: ordem.plantaId })
      .orderBy('r.id', 'ASC')
      .getMany();

    const ultimoPorSetorLote = new Map<string, Rastreamento>();
    for (const r of rastreamentos) {
      ultimoPorSetorLote.set(`${r.setorId}_${r.tipoLote}`, r);
    }

    const ultimosRastreamentos = Array.from(ultimoPorSetorLote.values());

    const setoresAbertos = ultimosRastreamentos
      .filter(
        (r) =>
          (r.status === RastreamentoStatus.EM_PROCESSO && r.dataEntrada !== null) ||
          r.status === RastreamentoStatus.EM_RETRABALHO,
      )
      .map((r) => ({
        setorId: r.setorId,
        setorNome: r.setor?.nome,
        tipoLote: r.tipoLote,
        dataEntrada: r.dataEntrada,
        emRetrabalho: r.status === RastreamentoStatus.EM_RETRABALHO,
      }));

    const setoresConcluidos = ultimosRastreamentos
      .filter((r) => r.status === RastreamentoStatus.CONCLUIDO)
      .map((r) => ({
        setorId: r.setorId,
        setorNome: r.setor?.nome,
        tipoLote: r.tipoLote,
        dataEntrada: r.dataEntrada,
        dataSaida: r.dataSaida,
      }));

    return {
      ordemId: ordem.id,
      codigoBarras: ordem.codigoBarras,
      statusGeral: ordem.status,
      permitirAvancoParcial: ordem.permitirAvancoParcial,
      possuiCaixaTeste: ordem.possuiCaixaTeste,
      setoresAbertos,
      setoresConcluidos,
    };
  }
}

export const rastreamentoOperacaoService = new RastreamentoOperacaoService();

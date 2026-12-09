import { AppDataSource } from '../config/database';
import { AprovacaoFinal, ResultadoAprovacao, TipoAprovacao } from '../entities/AprovacaoFinal';
import { Divergencia } from '../entities/Divergencia';
import { DossieModelo, DossieStatus } from '../entities/DossieModelo';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Modelo, ModeloStatus } from '../entities/Modelo';
import { Peca } from '../entities/Peca';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Retrabalho } from '../entities/Retrabalho';
import { Setor } from '../entities/Setor';
import { assertPlantaAccess, PlantaScopeUser } from '../middlewares/planta-scope';
import { registrarAuditoria } from './auditoria.service';
import { triggerGeracaoDossie } from './dossie.service';
import {
  RouteIntegrityError,
  resolveEffectiveOrderRoute,
  setorPertenceARotaOuCorte,
} from './route-integrity.service';
import { TrackingDomainError } from './tracking-state-machine.service';
import { cacheService } from './cache.service';
import { webSocketService } from './websocket.service';
import { runWithPostCommit } from '../utils/post-commit';
import { logger } from '../config/logger';
import { toUsuarioResumoDTO } from '../utils/usuario-dto';

export interface RegistrarVereditoFinalInput {
  ordemTesteId: string;
  resultado: ResultadoAprovacao;
  justificativa?: string | null;
  setorDestinoId?: string | null;
  pecaId?: string | null;
  usuarioId: string;
  ipAddress?: string | null;
  requestId?: string;
  user?: PlantaScopeUser;
}

export class AprovacaoFinalService {
  public async registrarVereditoFinal(input: RegistrarVereditoFinalInput) {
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

      if (ordem.status !== OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL) {
        throw new TrackingDomainError(
          `A ordem ${ordem.codigoBarras} não está aguardando resultado final (status atual: ${ordem.status}).`,
          'STATUS_INVALIDO_VEREDITO',
          409,
        );
      }

      const agora = new Date();
      const statusAnterior = ordem.status;
      const justificativaLimpa = input.justificativa?.trim() || '';

      if (input.resultado === ResultadoAprovacao.REPROVADO && justificativaLimpa.length < 5) {
        throw new TrackingDomainError(
          'A justificativa com pelo menos 5 caracteres é obrigatória para reprovação.',
          'JUSTIFICATIVA_OBRIGATORIA',
          400,
        );
      }

      const justificativaFinal =
        justificativaLimpa ||
        (input.resultado === ResultadoAprovacao.APROVADO_CONCESSAO
          ? 'Modelo aprovado com concessão pelo Gerente de Modelagem.'
          : 'Modelo aprovado para produção pelo Gerente de Modelagem.');

      const aprovacaoRepo = manager.getRepository(AprovacaoFinal);
      const aprovacaoSalva = await aprovacaoRepo.save(
        aprovacaoRepo.create({
          ordemTesteId: ordem.id,
          aprovadorId: input.usuarioId,
          tipo: TipoAprovacao.REUNIAO_CONSENSO,
          resultado: input.resultado,
          justificativa: justificativaFinal,
          dataAprovacao: agora,
        }),
      );

      if (
        input.resultado === ResultadoAprovacao.APROVADO ||
        input.resultado === ResultadoAprovacao.APROVADO_CONCESSAO
      ) {
        const novoStatus =
          input.resultado === ResultadoAprovacao.APROVADO_CONCESSAO
            ? OrdemTesteStatus.APROVACAO_CONCESSAO
            : OrdemTesteStatus.LIBERADO_PRODUCAO;

        ordem.liberadoProducao = true;
        ordem.dataFimReal = agora;
        ordem.status = novoStatus;
        const ordemSalva = await ordemRepo.save(ordem);
        await manager.getRepository(Modelo).update(
          { id: ordem.modeloId, plantaId: ordem.plantaId },
          { status: ModeloStatus.LIBERADO },
        );

        const dossieRepo = manager.getRepository(DossieModelo);
        let dossie = await dossieRepo.findOne({ where: { ordemTesteId: ordem.id } });
        if (dossie) {
          dossie.status = DossieStatus.GERANDO;
          dossie.geradoPorId = input.usuarioId;
          dossie.metadadosCompilacao = null;
          dossie.geradoEm = null;
          dossie = await dossieRepo.save(dossie);
        } else {
          dossie = await dossieRepo.save(
            dossieRepo.create({
              ordemTesteId: ordem.id,
              modeloId: ordem.modeloId,
              geradoPorId: input.usuarioId,
              status: DossieStatus.GERANDO,
            }),
          );
        }

        await registrarAuditoria(manager, {
          usuarioId: input.usuarioId,
          plantaId: ordem.plantaId,
          ipAddress: input.ipAddress ?? null,
          acao: 'VEREDITO_FINAL_REGISTRADO',
          entidadeTipo: 'ordens_teste',
          entidadeId: ordem.id,
          dadosAnteriores: {
            status: statusAnterior,
            liberadoProducao: false,
          },
          dadosNovos: {
            status: novoStatus,
            resultado: input.resultado,
            liberadoProducao: true,
            justificativa: justificativaFinal,
            dossieId: dossie.id,
            descricao: `Veredito final (${input.resultado}) registrado na ordem ${ordem.codigoBarras}.`,
          },
        });

        onCommit(() => {
          void cacheService.del(`modelos:ativos:${ordem.plantaId}`);
          void triggerGeracaoDossie(dossie.id, {
            ordemTesteId: ordem.id,
            plantaId: ordem.plantaId,
            userId: input.usuarioId,
            requestId: input.requestId,
          }).catch((err) => {
            logger.error(
              { err, ordemTesteId: ordem.id, dossieId: dossie.id },
              '[AprovacaoFinalService] Falha ao disparar geração do dossiê PDF:',
            );
          });

          webSocketService.emit('ordem:status', {
            ordemId: ordem.id,
            codigoBarras: ordem.codigoBarras,
            statusAnterior,
            statusNovo: novoStatus,
            acao: 'VEREDITO_FINAL',
            usuarioId: input.usuarioId,
            timestamp: agora.toISOString(),
          }, ordem.plantaId);
          webSocketService.emit('ordem:atualizada', {
            ordemId: ordem.id,
            codigoBarras: ordem.codigoBarras,
            status: novoStatus,
            liberadoProducao: true,
          }, ordem.plantaId);
          webSocketService.emit('dashboard:update', {}, ordem.plantaId);
        });

        return {
          ordem: ordemSalva,
          aprovacao: aprovacaoSalva,
          dossie,
          retrabalho: null,
        };
      }

      // Fluxo REPROVADO -> Retrabalho Cirúrgico
      if (!input.setorDestinoId) {
        throw new TrackingDomainError(
          'Selecione o setor de origem da falha para o retrabalho cirúrgico.',
          'SETOR_DESTINO_OBRIGATORIO',
          400,
        );
      }

      const setorDestino = await manager.getRepository(Setor).findOne({
        where: { id: input.setorDestinoId, ativo: true },
        select: { id: true, nome: true, plantaId: true },
      });

      if (!setorDestino) {
        throw new TrackingDomainError(
          'O setor de destino selecionado não foi encontrado ou está inativo.',
          'SETOR_INATIVO',
          409,
        );
      }

      let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
      try {
        const rotaEfetiva = await resolveEffectiveOrderRoute(manager, ordem);
        etapasRota = rotaEfetiva.etapas;
      } catch (error) {
        if (error instanceof RouteIntegrityError) {
          throw new TrackingDomainError(
            `Não foi possível validar a rota da ordem: ${error.message}`,
            'ROTA_INVALIDA',
            409,
          );
        }
        throw error;
      }

      if (!await setorPertenceARotaOuCorte(manager, ordem, setorDestino.id, etapasRota)) {
        throw new TrackingDomainError(
          'O setor de destino do retrabalho não pertence à rota efetiva desta ordem.',
          'ROTA_INVALIDA',
          403,
        );
      }

      const rastreamentoRepo = manager.getRepository(Rastreamento);
      const ultimoConcluido = await rastreamentoRepo.findOne({
        where: {
          ordemTesteId: ordem.id,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          status: RastreamentoStatus.CONCLUIDO,
        },
        order: { dataSaida: 'DESC', id: 'DESC' },
      });

      const ultimaEtapaRota = [...etapasRota].sort((a, b) => b.ordem - a.ordem)[0];
      const setorOrigemId = ultimoConcluido?.setorId || ultimaEtapaRota?.setorId || setorDestino.id;

      let pecaId = input.pecaId || null;
      if (!pecaId) {
        const primeiraPeca = await manager.getRepository(Peca).findOne({
          where: { modeloId: ordem.modeloId },
          select: { id: true },
        });
        pecaId = primeiraPeca?.id || null;
      }

      if (!pecaId) {
        throw new TrackingDomainError(
          'Não foi possível identificar uma peça do modelo para registrar o retrabalho cirúrgico.',
          'PECA_OBRIGATORIA_RETRABALHO',
          409,
        );
      }

      const divergenciaRepo = manager.getRepository(Divergencia);
      const divergenciaSalva = await divergenciaRepo.save(
        divergenciaRepo.create({
          ordemTesteId: ordem.id,
          inspecaoId: null,
          pecaId,
          setorId: setorOrigemId,
          reportadoPorId: input.usuarioId,
          descricao: justificativaFinal,
          tipoDivergencia: 'VEREDITO_FINAL',
          gravidade: 'CRITICA',
          resolvido: false,
        }),
      );

      const retrabalhoRepo = manager.getRepository(Retrabalho);
      const retrabalhoSalvo = await retrabalhoRepo.save(
        retrabalhoRepo.create({
          divergenciaId: divergenciaSalva.id,
          ordemTesteId: ordem.id,
          pecaId,
          setorOrigemId,
          setorDestinoId: setorDestino.id,
          responsavelId: input.usuarioId,
          descricao: justificativaFinal,
          status: 'PENDENTE',
        }),
      );

      const etapasRotaOrdenadas = [...etapasRota].sort((a, b) => a.ordem - b.ordem);
      const etapaDestino = etapasRotaOrdenadas.find((e) => e.setorId === setorDestino.id);
      const setoresParaReabrir = [
        ...new Set([
          setorDestino.id,
          ...(etapaDestino
            ? etapasRotaOrdenadas
                .filter((e) => e.ordem > etapaDestino.ordem)
                .map((e) => e.setorId)
            : etapasRotaOrdenadas.map((e) => e.setorId)),
        ]),
      ];

      const pecaIdRastreamento =
        input.pecaId && ultimoConcluido?.pecaId ? input.pecaId : null;

      await rastreamentoRepo.save(
        setoresParaReabrir.map((setorIdEtapa) =>
          rastreamentoRepo.create({
            ordemTesteId: ordem.id,
            plantaId: ordem.plantaId,
            setorId: setorIdEtapa,
            pecaId: pecaIdRastreamento,
            status: RastreamentoStatus.EM_RETRABALHO,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            dataEntrada: null,
            operadorEntradaId: null,
          }),
        ),
      );

      ordem.status = OrdemTesteStatus.EM_RETRABALHO;
      ordem.liberadoProducao = false;
      ordem.dataFimReal = null;
      const ordemSalva = await ordemRepo.save(ordem);
      await manager.getRepository(Modelo).update(
        { id: ordem.modeloId, plantaId: ordem.plantaId },
        { status: ModeloStatus.NAO_LIBERADO },
      );

      await registrarAuditoria(manager, {
        usuarioId: input.usuarioId,
        plantaId: ordem.plantaId,
        ipAddress: input.ipAddress ?? null,
        acao: 'VEREDITO_FINAL_REGISTRADO',
        entidadeTipo: 'ordens_teste',
        entidadeId: ordem.id,
        dadosAnteriores: {
          status: statusAnterior,
          liberadoProducao: false,
        },
        dadosNovos: {
          status: OrdemTesteStatus.EM_RETRABALHO,
          resultado: ResultadoAprovacao.REPROVADO,
          setorDestinoId: setorDestino.id,
          setorDestinoNome: setorDestino.nome,
          justificativa: justificativaFinal,
          retrabalhoId: retrabalhoSalvo.id,
          descricao: `Ordem ${ordem.codigoBarras} reprovada no veredito final e retornada para retrabalho em ${setorDestino.nome}.`,
        },
      });

      await registrarAuditoria(manager, {
        usuarioId: input.usuarioId,
        plantaId: ordem.plantaId,
        ipAddress: input.ipAddress ?? null,
        acao: 'RETRABALHO_REGISTRADO',
        entidadeTipo: 'retrabalhos',
        entidadeId: retrabalhoSalvo.id,
        dadosAnteriores: null,
        dadosNovos: {
          ordemTesteId: ordem.id,
          setorOrigemId,
          setorDestinoId: setorDestino.id,
          setorDestinoNome: setorDestino.nome,
          pecaId,
          origem: 'VEREDITO_FINAL',
          descricao: `Retrabalho cirúrgico aberto pelo Gerente de Modelagem na ordem ${ordem.codigoBarras} para o setor ${setorDestino.nome}.`,
        },
      });

      onCommit(() => {
        void cacheService.del(`modelos:ativos:${ordem.plantaId}`);
        webSocketService.emit('ordem:status', {
          ordemId: ordem.id,
          codigoBarras: ordem.codigoBarras,
          statusAnterior,
          statusNovo: OrdemTesteStatus.EM_RETRABALHO,
          acao: 'VEREDITO_FINAL_REPROVADO',
          usuarioId: input.usuarioId,
          timestamp: agora.toISOString(),
        }, ordem.plantaId);
        webSocketService.emit('ordem:atualizada', {
          ordemId: ordem.id,
          codigoBarras: ordem.codigoBarras,
          status: OrdemTesteStatus.EM_RETRABALHO,
          liberadoProducao: false,
        }, ordem.plantaId);
        webSocketService.emit('rastreamento:atualizado', {
          action: 'retrabalho',
          data: {
            ordemTesteId: ordem.id,
            plantaId: ordem.plantaId,
            setorId: setorDestino.id,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            retrabalhoId: retrabalhoSalvo.id,
          },
        }, ordem.plantaId);
        webSocketService.emit('dashboard:update', {}, ordem.plantaId);
      });

      return {
        ordem: ordemSalva,
        aprovacao: aprovacaoSalva,
        dossie: null,
        retrabalho: retrabalhoSalvo,
      };
    });
  }

  public async listarAprovacoesFinais(ordemTesteId: string, user?: PlantaScopeUser) {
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

    const aprovacoes = await AppDataSource.getRepository(AprovacaoFinal).find({
      where: { ordemTesteId },
      relations: { aprovador: true },
      order: { dataAprovacao: 'DESC', createdAt: 'DESC' },
    });

    return aprovacoes.map((ap) => ({
      ...ap,
      aprovador: toUsuarioResumoDTO(ap.aprovador),
    }));
  }
}

export const aprovacaoFinalService = new AprovacaoFinalService();

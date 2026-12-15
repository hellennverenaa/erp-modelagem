import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Divergencia } from '../entities/Divergencia';
import { EstacaoTrabalho } from '../entities/EstacaoTrabalho';
import { EtapaCorte, EtapaCorteTipo, ResultadoConformidade } from '../entities/EtapaCorte';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { RouteIntegrityError, resolveEffectiveOrderRoute } from '../services/route-integrity.service';
import { TrackingDomainError } from '../services/tracking-state-machine.service';
import { getSetorCorteOpcaoIdsDaOrdem, mapearSubsetoresParaTiposDeSetor } from '../services/ordem-pecas.service';
import { assertPlantaAccess, PlantaScopeError, resolvePlantaScope } from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import {
  BiparCorteBody,
  biparCorteBodySchema,
  DistribuirCorteBody,
  distribuirCorteBodySchema,
} from '../schemas/corte.schema';

export class CorteController {
  /**
   * POST /api/corte/distribuir
   * Distribui a Ordem de Teste para o Corte Automático.
   * Cria rastreamentos EXCLUSIVAMENTE para os setores de corte exigidos pelas peças do modelo.
   * Garanta que nasçam com dataEntrada = null e dataSaida = null.
   */
  public async distribuirCorte(req: Request, res: Response): Promise<Response> {
    try {
      const validatedBody = res.locals?.validated?.body as DistribuirCorteBody | undefined;
      if (!validatedBody && !req.body?.ordemTesteId) {
        return res.status(400).json({ error: 'ordemTesteId é obrigatório.', code: 'VALIDATION_ERROR' });
      }
      const { ordemTesteId } = validatedBody ?? distribuirCorteBodySchema.parse(req.body ?? {});

      const resultado = await AppDataSource.transaction(async (manager) => {
        const ordemRepo = manager.getRepository(OrdemTeste);
        const pecaRepo = manager.getRepository(Peca);
        const setorRepo = manager.getRepository(Setor);
        const rastreamentoRepo = manager.getRepository(Rastreamento);

        const ordem = await ordemRepo.findOne({
          where: { id: ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!ordem) {
          throw new TrackingDomainError('Ordem de Teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }

        assertPlantaAccess(req, ordem.plantaId);

        if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
          throw new TrackingDomainError(
            'A ordem está aguardando a Modelagem configurar peças, Caixa Teste e rota.',
            'MODELAGEM_REQUIRED',
            409,
          );
        }

        try {
          await resolveEffectiveOrderRoute(manager, ordem);
        } catch (error) {
          if (error instanceof RouteIntegrityError) {
            throw new TrackingDomainError(
              `A ordem ainda não pode ser distribuída ao corte: ${error.message}`,
              'ROTA_INVALIDA',
              409,
            );
          }
          throw error;
        }

        const pecas = await pecaRepo.find({ where: { modeloId: ordem.modeloId, plantaId: ordem.plantaId } });
        if (pecas.length === 0) {
          throw new TrackingDomainError('O modelo desta Ordem de Teste não possui peças configuradas.', 'PECAS_REQUIRED', 400);
        }

        // Usa as opções efetivas da ordem; um remanejamento não altera o modelo.
        const setorCorteOpcaoIds = getSetorCorteOpcaoIdsDaOrdem(ordem, pecas);

        if (setorCorteOpcaoIds.length === 0) {
          throw new TrackingDomainError('Nenhuma peça possui subsetor de corte configurado para esta ordem.', 'SUBSETOR_CORTE_REQUIRED', 400);
        }

        const tiposSetorPorOpcao = await mapearSubsetoresParaTiposDeSetor(manager, setorCorteOpcaoIds);
        if (tiposSetorPorOpcao.size !== setorCorteOpcaoIds.length) {
          throw new TrackingDomainError(
            'Uma das opções de corte da ordem não possui setor correspondente configurado.',
            'SETOR_CORTE_NAO_CONFIGURADO',
            409,
          );
        }

        const tiposSetorIds = [...new Set(tiposSetorPorOpcao.values())];
        const setoresDestino: Setor[] = await setorRepo.find({
          where: { plantaId: ordem.plantaId, tipoOpcaoId: In(tiposSetorIds), ativo: true },
        });

        if (setoresDestino.length === 0) {
          throw new TrackingDomainError(
            'A planta desta ordem não possui setores ativos para as máquinas selecionadas.',
            'SETOR_CORTE_NAO_DISPONIVEL',
            409,
          );
        }

        const setorIds = setoresDestino.map(({ id }) => id);
        const rastExistentes = await rastreamentoRepo.find({
          where: {
            ordemTesteId: ordem.id,
            setorId: In(setorIds),
            tipoLote: TipoLote.LOTE_PRINCIPAL,
          },
        });
        const setoresRastreados = new Set(rastExistentes.map(({ setorId }) => setorId));
        const novosRastreamentos = setoresDestino
          .filter(({ id }) => !setoresRastreados.has(id))
          .map((setor) => rastreamentoRepo.create({
            ordemTesteId: ordem.id,
            plantaId: ordem.plantaId,
            setorId: setor.id,
            tipoLote: TipoLote.LOTE_PRINCIPAL,
            status: RastreamentoStatus.EM_PROCESSO,
            dataEntrada: null,
            dataSaida: null,
          }));
        const rastreamentosCriados = novosRastreamentos.length
          ? await rastreamentoRepo.save(novosRastreamentos)
          : [];

        return {
          distribuidos: rastreamentosCriados.length,
          setores: setoresDestino.map((s) => s.nome),
          rastreamentos: rastreamentosCriados,
        };
      });

      return res.status(201).json({
        message: 'Distribuição de corte efetuada com sucesso.',
        ...resultado,
      });
    } catch (error: any) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }
      if (error instanceof TrackingDomainError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[CorteController.distribuirCorte] Erro:');
      return res.status(500).json({ error: error.message || 'Erro ao distribuir corte' });
    }
  }

  public biparCorte = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user?.userId) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const body =
        (res.locals?.validated?.body as BiparCorteBody | undefined) ??
        biparCorteBodySchema.parse(req.body ?? {});

      const plantaId = resolvePlantaScope(req);
      const estacao = await AppDataSource.getRepository(EstacaoTrabalho).findOne({
        where: { codigo: body.codigoMaquina, plantaId, ativo: true },
        relations: { setor: true },
      });
      if (!estacao || !estacao.setor) {
        return res.status(404).json({ error: 'Máquina/estação de corte não encontrada ou inativa.', code: 'ESTACAO_NOT_FOUND' });
      }
      assertPlantaAccess(req, estacao.setor.plantaId, 'A máquina informada pertence a outra unidade.');

      const peca = await AppDataSource.getRepository(Peca).findOne({
        where: { codigoBarras: body.codigoPeca, plantaId },
        select: { id: true, modeloId: true },
      });
      if (!peca) {
        return res.status(404).json({ error: 'Peça não encontrada para o código informado.', code: 'PECA_NOT_FOUND' });
      }

      const rastreamento = await AppDataSource.getRepository(Rastreamento)
        .createQueryBuilder('r')
        .innerJoin('r.ordemTeste', 'o')
        .where('r.setorId = :setorId', { setorId: estacao.setorId })
        .andWhere('r.plantaId = :plantaId', { plantaId: estacao.setor.plantaId })
        .andWhere('o.modeloId = :modeloId', { modeloId: peca.modeloId })
        .andWhere('r.status = :status', { status: RastreamentoStatus.EM_PROCESSO })
        .orderBy('r.createdAt', 'DESC')
        .getOne();

      if (!rastreamento) {
        return res.status(409).json({
          error: 'Nenhum rastreamento ativo no corte para esta peça nesta unidade.',
          code: 'RASTREAMENTO_NAO_ENCONTRADO',
        });
      }

      const agora = new Date();
      const etapaRepo = AppDataSource.getRepository(EtapaCorte);
      const etapa = etapaRepo.create({
        rastreamentoId: rastreamento.id,
        estacaoId: estacao.id,
        etapa: EtapaCorteTipo.REVISAO_MAQUINA,
        operadorId: req.user.userId,
        dataBip: agora,
        resultadoConformidade: ResultadoConformidade.OK,
      });
      const salva = await etapaRepo.save(etapa);

      return res.status(201).json({
        id: salva.id,
        ordemTesteId: rastreamento.ordemTesteId,
        pecaId: peca.id,
        operadorId: salva.operadorId,
        codigoPeca: body.codigoPeca,
        codigoMaquina: body.codigoMaquina,
        bipagemDuplaOk: true,
        dataBipagem: salva.dataBip.toISOString(),
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[CorteController.biparCorte] Erro:');
      return res.status(500).json({ error: 'Erro na bipagem dupla de corte' });
    }
  };

  public getEficiencia = async (req: Request, res: Response): Promise<Response> => {
    try {
      const scopedPlantaId = resolvePlantaScope(
        req,
        typeof req.query?.plantaId === 'string' ? req.query.plantaId : undefined,
      );

      const qbCortes = AppDataSource.getRepository(EtapaCorte)
        .createQueryBuilder('ec')
        .innerJoin('ec.rastreamento', 'r');
      if (scopedPlantaId) {
        qbCortes.where('r.plantaId = :plantaId', { plantaId: scopedPlantaId });
      }

      const qbDiv = AppDataSource.getRepository(Divergencia)
        .createQueryBuilder('d')
        .innerJoin('d.ordemTeste', 'o');
      if (scopedPlantaId) {
        qbDiv.where('o.plantaId = :plantaId', { plantaId: scopedPlantaId });
      }

      const [pecasCortadas, divergenciasDetectadas] = await Promise.all([
        qbCortes.getCount(),
        qbDiv.getCount(),
      ]);

      const totalAvaliado = pecasCortadas + divergenciasDetectadas;
      const eficienciaPercentual = totalAvaliado > 0
        ? Number(((pecasCortadas / totalAvaliado) * 100).toFixed(2))
        : 100;

      return res.json({
        eficienciaPercentual,
        pecasCortadas,
        divergenciasDetectadas,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[CorteController.getEficiencia] Erro:');
      return res.status(500).json({ error: 'Erro ao carregar eficiência do corte' });
    }
  };
}

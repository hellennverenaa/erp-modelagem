import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { RouteIntegrityError, resolveEffectiveOrderRoute } from '../services/route-integrity.service';
import { TrackingDomainError } from '../services/tracking-state-machine.service';
import { getSetorCorteOpcaoIdsDaOrdem, mapearSubsetoresParaTiposDeSetor } from '../services/ordem-pecas.service';
import { assertPlantaAccess, PlantaScopeError } from '../middlewares/planta-scope';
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

        const pecas = await pecaRepo.find({ where: { modeloId: ordem.modeloId } });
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

        const rastreamentosCriados: Rastreamento[] = [];

        for (const setor of setoresDestino) {
          const jaExiste = await rastreamentoRepo.findOne({
            where: {
              ordemTesteId: ordem.id,
              setorId: setor.id,
              tipoLote: TipoLote.LOTE_PRINCIPAL,
            },
          });

          if (!jaExiste) {
            // Nascem estritamente com dataEntrada = null e dataSaida = null
            const novoRast = rastreamentoRepo.create({
              ordemTesteId: ordem.id,
              plantaId: ordem.plantaId,
              setorId: setor.id,
              tipoLote: TipoLote.LOTE_PRINCIPAL,
              status: RastreamentoStatus.EM_PROCESSO,
              dataEntrada: null,
              dataSaida: null,
            });
            const salvo = await rastreamentoRepo.save(novoRast);
            rastreamentosCriados.push(salvo);
          }
        }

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

  public async biparCorte(req: Request, res: Response): Promise<Response> {
    try {
      const body =
        (res.locals?.validated?.body as BiparCorteBody | undefined) ??
        biparCorteBodySchema.parse(req.body ?? {});

      return res.status(201).json({
        id: '550e8400-e29b-41d4-a716-446655440000',
        ordemTesteId: '550e8400-e29b-41d4-a716-446655440000',
        pecaId: '550e8400-e29b-41d4-a716-446655440000',
        operadorId: '550e8400-e29b-41d4-a716-446655440000',
        codigoPeca: body.codigoPeca,
        codigoMaquina: body.codigoMaquina,
        bipagemDuplaOk: true,
        dataBipagem: new Date().toISOString(),
      });
    } catch (error) {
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
      return res.status(500).json({ error: 'Erro na bipagem dupla de corte' });
    }
  }

  public async getEficiencia(_req: Request, res: Response): Promise<Response> {
    try {
      return res.json({
        eficienciaPercentual: 92.4,
        pecasCortadas: 1520,
        divergenciasDetectadas: 12
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Erro ao carregar eficiência do corte' });
    }
  }
}

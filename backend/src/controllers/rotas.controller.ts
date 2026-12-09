import { Request, Response } from 'express';
import { AppDataSource } from '../config/database';
import { RotaModelo } from '../entities/RotaModelo';
import { Modelo } from '../entities/Modelo';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Setor } from '../entities/Setor';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { In, Not } from 'typeorm';
import { Peca } from '../entities/Peca';
import {
  lockModelConfiguration,
  normalizeRouteStagesForModel,
  RouteIntegrityError,
} from '../services/route-integrity.service';
import { assertPlantaAccess, PlantaScopeError, resolvePlantaScope } from '../middlewares/planta-scope';
import { registrarAuditoria } from '../services/auditoria.service';
import { logger } from '../config/logger';
import { cacheService } from '../services/cache.service';
import {
  CORTE_AUTOMATICO_PENDENTE_KEY,
  CORTE_AUTOMATICO_SLA_KEY,
} from '../services/ficha-tecnica-import.service';
import { STATUS_FINAIS_ORDEM } from '../services/lote-query.service';
import {
  GetRotaQuery,
  getRotaQuerySchema,
  RotaModeloIdParam,
  rotaModeloIdParamSchema,
  SalvarRotaBody,
  salvarRotaBodySchema,
} from '../schemas/rotas.schema';

export class RotasController {
  /** Lista modelos ativos da unidade para configuração de rotas, mesmo que já tenham ordem. */
  public listarModelos = async (req: Request, res: Response): Promise<Response> => {
    try {
      const plantaId = resolvePlantaScope(req);
      const modelos = await cacheService.remember(`modelos:ativos:${plantaId}`, 900, async () => {
        return await AppDataSource.getRepository(Modelo).find({
          select: { id: true, nome: true, codigoProduto: true },
          where: { ativo: true, plantaId },
          order: { nome: 'ASC' },
        });
      });
      return res.json(modelos);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[RotasController.listarModelos] Erro ao listar modelos:');
      return res.status(500).json({
        error: 'Erro ao listar modelos para construção de rotas.',
        code: 'MODEL_ROUTE_LIST_FAILED',
      });
    }
  };

  /**
   * PUT /api/rotas/:modeloId
   * Salva (sobrescreve) a rota de produção de um modelo.
   */
  public salvarRota = async (req: Request, res: Response): Promise<Response> => {
    const validatedParams = res.locals?.validated?.params as RotaModeloIdParam | undefined;
    const paramsParsed = validatedParams
      ? { success: true as const, data: validatedParams }
      : rotaModeloIdParamSchema.safeParse(req.params ?? {});

    if (!paramsParsed.success) {
      return res.status(400).json({ error: 'modeloId inválido.', code: 'VALIDATION_ERROR' });
    }
    const { modeloId } = paramsParsed.data;

    const validatedBody = res.locals?.validated?.body as SalvarRotaBody | undefined;
    const parseResult = validatedBody
      ? { success: true as const, data: validatedBody }
      : salvarRotaBodySchema.safeParse(req.body ?? {});
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Estrutura da rota inválida.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
        detalhes: parseResult.error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'body',
          mensagem: issue.message,
        })),
      });
    }

    const { rota, plantaId, slasPorSetor, slaCorteAutomaticoMin } = parseResult.data;

    try {
      if (!req.user) return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      assertPlantaAccess(req, plantaId, 'Não é permitido editar a rota de outra planta.');
      resolvePlantaScope(req, plantaId);
      const modeloRepo = AppDataSource.getRepository(Modelo);
      const modelo = await modeloRepo.findOne({ where: { id: modeloId, plantaId } });
      if (!modelo) {
        return res.status(404).json({ error: 'Modelo não encontrado.', code: 'MODELO_NOT_FOUND' });
      }
      if (!modelo.ativo) {
        return res.status(409).json({ error: 'Não é permitido alterar a rota de um modelo inativo.', code: 'MODELO_INATIVO' });
      }

      // Validação de existência dos setores (Prevenção de FK Constraint Error)
      const setorIdsPayload = Array.from(new Set(rota.map(r => r.setorId)));
      const setorRepo = AppDataSource.getRepository(Setor);
      const setoresExistentes = await setorRepo.find({
        where: { id: In(setorIdsPayload) }
      });
      const idsExistentes = setoresExistentes.map(s => s.id);
      
      const setoresFaltantes = setorIdsPayload.filter(id => !idsExistentes.includes(id));
      if (setoresFaltantes.length > 0) {
        return res.status(400).json({
          error: 'Um ou mais Setores fornecidos não existem no banco de dados. Foreign Key constraint validation failed.',
          code: 'SETORES_NOT_FOUND',
          invalidIds: setoresFaltantes
        });
      }

      if (setoresExistentes.some((setor) => setor.plantaId !== plantaId)) {
        throw new PlantaScopeError('Um ou mais setores informados pertencem a outra unidade.');
      }

      // Executa tudo dentro de uma transação
      const resultado = await AppDataSource.transaction(async (transactionalEntityManager) => {
        await lockModelConfiguration(transactionalEntityManager, modeloId);
        const rotaRepo = transactionalEntityManager.getRepository(RotaModelo);
        const pecas = await transactionalEntityManager.getRepository(Peca).find({ where: { modeloId, plantaId } });
        const normalized = await normalizeRouteStagesForModel(transactionalEntityManager, {
          rota,
          pecas,
          plantaId,
          slasPorSetor,
          slaCorteAutomaticoMin,
          modeloSlaCorteAutomaticoMin: modelo.slaCorteAutomaticoMin,
        });

        const versaoAnterior = await rotaRepo.createQueryBuilder('rota')
          .select('COALESCE(MAX(rota.versao), 0)', 'versao')
          .where('rota.modeloId = :modeloId AND rota.plantaId = :plantaId', { modeloId, plantaId })
          .getRawOne();
        const versaoExistente = Number(versaoAnterior?.versao || 0);
        const rotaAnterior = versaoExistente > 0
          ? await rotaRepo.find({
              where: { modeloId, plantaId, versao: versaoExistente },
              relations: { setor: true },
              order: { ordem: 'ASC' },
            })
          : [];
        const versao = versaoExistente + 1;
        const novosItens = normalized.etapas.map((item) => {
          return rotaRepo.create({
            modeloId,
            plantaId,
            setorId: item.setorId,
            ordem: item.ordem,
            slaAlvoMin: item.slaAlvoMin,
            obrigatorio: item.obrigatorio,
            tipoExecucao: item.tipoExecucao,
            bipagemApenasSaida: item.bipagemApenasSaida,
            versao,
          });
        });
        const itensSalvos = await rotaRepo.save(novosItens);

        const slaModeloAnterior = modelo.slaCorteAutomaticoMin ?? null;
        if (
          normalized.slaCorteAutomaticoMin !== null &&
          modelo.slaCorteAutomaticoMin !== normalized.slaCorteAutomaticoMin
        ) {
          modelo.slaCorteAutomaticoMin = normalized.slaCorteAutomaticoMin;
          await transactionalEntityManager.getRepository(Modelo).save(modelo);
        }

        const slasSincronizados: Record<string, number> = {};
        if (slasPorSetor && typeof slasPorSetor === 'object') {
          for (const [key, val] of Object.entries(slasPorSetor)) {
            if (key === CORTE_AUTOMATICO_PENDENTE_KEY) continue;
            const num = Number(val);
            if (Number.isFinite(num) && num > 0) {
              slasSincronizados[key] = Math.round(num);
            }
          }
        }
        for (const item of itensSalvos) {
          slasSincronizados[item.setorId] = item.slaAlvoMin;
        }
        if (normalized.slaCorteAutomaticoMin !== null) {
          slasSincronizados[CORTE_AUTOMATICO_SLA_KEY] = normalized.slaCorteAutomaticoMin;
        }

        const ordemRepo = transactionalEntityManager.getRepository(OrdemTeste);
        const ordensAtivas = await ordemRepo.find({
          where: {
            modeloId,
            plantaId,
            status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
          },
          order: { createdAt: 'DESC' },
        });
        let ordemSincronizadaId: string | null = null;
        if (ordensAtivas.length > 0) {
          for (const ordemAtiva of ordensAtivas) {
            const mergedSlas: Record<string, number> = {
              ...(ordemAtiva.slasPorSetor ?? {}),
              ...slasSincronizados,
            };
            if (normalized.slaCorteAutomaticoMin !== null) {
              delete mergedSlas[CORTE_AUTOMATICO_PENDENTE_KEY];
            }
            ordemAtiva.slasPorSetor = mergedSlas;
          }
          await ordemRepo.save(ordensAtivas);
          ordemSincronizadaId = ordensAtivas[0].id;
        }

        const nomeSetorPorId = new Map(normalized.setoresPlanta.map((setor) => [setor.id, setor.nome]));
        const snapshotRota = (itens: RotaModelo[]) => itens.map((item) => ({
          setorId: item.setorId,
          setorNome: item.setor?.nome || nomeSetorPorId.get(item.setorId) || null,
          ordem: item.ordem,
          slaAlvoMin: item.slaAlvoMin,
          obrigatorio: item.obrigatorio,
          tipoExecucao: item.tipoExecucao,
          bipagemApenasSaida: item.bipagemApenasSaida,
        }));
        const resumoEtapas = itensSalvos.map((item) => ({
          ordem: item.ordem,
          setorNome: nomeSetorPorId.get(item.setorId) || item.setorId,
          slaAlvoMin: item.slaAlvoMin,
          tipoExecucao: item.tipoExecucao,
        }));

        await registrarAuditoria(transactionalEntityManager, {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'ROTA_MODELO_ATUALIZADA',
          entidadeTipo: 'modelos',
          entidadeId: modeloId,
          dadosAnteriores: versaoExistente > 0
            ? {
                versao: versaoExistente,
                slaCorteAutomaticoMin: slaModeloAnterior,
                etapas: snapshotRota(rotaAnterior),
              }
            : null,
          dadosNovos: {
            descricao: `Rota do modelo ${modelo.codigoProduto} (${modelo.nome}) atualizada (v${versao}) com ${itensSalvos.length} etapas.`,
            modeloCodigo: modelo.codigoProduto,
            modeloNome: modelo.nome,
            versao,
            slaCorteAutomaticoMin: normalized.slaCorteAutomaticoMin,
            ordemSincronizadaId,
            resumoEtapas,
            etapas: snapshotRota(itensSalvos),
          },
        });
        return {
          itensSalvos,
          versao,
          slaCorteAutomaticoMin: normalized.slaCorteAutomaticoMin,
          slasPorSetor: slasSincronizados,
          ordemSincronizadaId,
        };
      });

      await cacheService.del(`rota:${modeloId}:${plantaId}`);
      await cacheService.delByPattern(`rota:${modeloId}:${plantaId}*`);
      await cacheService.del(`modelos:ativos:${plantaId}`);

      return res.status(200).json({
        message: 'Rota de produção salva com sucesso.',
        totalSetores: resultado.itensSalvos.length,
        versao: resultado.versao,
        modeloId,
        plantaId,
        slaCorteAutomaticoMin: resultado.slaCorteAutomaticoMin,
        slasPorSetor: resultado.slasPorSetor,
        ordemSincronizadaId: resultado.ordemSincronizadaId,
        rota: resultado.itensSalvos,
      });

    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof RouteIntegrityError) {
        return res.status(400).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[RotasController.salvarRota] Erro interno:');
      return res.status(500).json({
        error: 'Erro interno ao salvar a rota de produção. ' + (error.message || ''),
        code: 'INTERNAL_ERROR'
      });
    }
  };

  /**
   * GET /api/rotas/:modeloId
   * Obtém a rota de produção de um modelo.
   */
  public getRota = async (req: Request, res: Response): Promise<Response> => {
    const validatedParams = res.locals?.validated?.params as RotaModeloIdParam | undefined;
    const paramsParsed = validatedParams
      ? { success: true as const, data: validatedParams }
      : rotaModeloIdParamSchema.safeParse(req.params ?? {});
    if (!paramsParsed.success) {
      return res.status(400).json({ error: 'modeloId inválido.', code: 'VALIDATION_ERROR' });
    }

    const validatedQuery = res.locals?.validated?.query as GetRotaQuery | undefined;
    const queryParsed = validatedQuery
      ? { success: true as const, data: validatedQuery }
      : getRotaQuerySchema.safeParse(req.query ?? {});
    if (!queryParsed.success) {
      return res.status(400).json({ error: 'plantaId é obrigatório.', code: 'VALIDATION_ERROR' });
    }

    const { modeloId } = paramsParsed.data;
    const { plantaId: requestedPlantaId } = queryParsed.data;

    try {
      if (!req.user) return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      if (requestedPlantaId) {
        assertPlantaAccess(req, requestedPlantaId, 'Não é permitido consultar a rota de outra planta.');
      }
      const effectivePlantaId = resolvePlantaScope(req, requestedPlantaId);
      if (!effectivePlantaId) {
        return res.status(400).json({ error: 'plantaId é obrigatório.', code: 'VALIDATION_ERROR' });
      }

      const rotaCacheKey = `rota:${modeloId}:${effectivePlantaId}`;
      const resultadoRota = await cacheService.remember(rotaCacheKey, 1800, async () => {
        const rotaRepo = AppDataSource.getRepository(RotaModelo);
        const [rotaUltimaVersao, modelo, ordem, pecas, setoresPlanta] = await Promise.all([
          (async () => {
            const ultima = await rotaRepo.findOne({
              where: { modeloId, plantaId: effectivePlantaId },
              select: { versao: true },
              order: { versao: 'DESC' },
            });
            const versao = ultima?.versao ?? 0;
            if (versao <= 0) {
              return { versao: 0, rota: [] as RotaModelo[] };
            }
            const etapas = await rotaRepo.find({
              where: { modeloId, plantaId: effectivePlantaId, versao },
              relations: { setor: true },
              order: { ordem: 'ASC' },
            });
            return {
              versao,
              rota: etapas.filter((etapa) => Boolean(etapa.setor?.ativo)),
            };
          })(),
          AppDataSource.getRepository(Modelo).findOne({
            where: { id: modeloId, plantaId: effectivePlantaId },
            select: { id: true, nome: true, codigoProduto: true, slaCorteAutomaticoMin: true },
          }),
          AppDataSource.getRepository(OrdemTeste).findOne({
            where: {
              modeloId,
              plantaId: effectivePlantaId,
              status: Not(In(STATUS_FINAIS_ORDEM)),
            },
            select: { id: true, slasPorSetor: true, status: true },
            order: { createdAt: 'DESC' },
          }),
          AppDataSource.getRepository(Peca).find({
            where: { modeloId, plantaId: effectivePlantaId },
            relations: { setorCorteOpcao: true },
            order: { nome: 'ASC' },
          }),
          AppDataSource.getRepository(Setor).find({
            where: { plantaId: effectivePlantaId, ativo: true },
            order: { ordemFluxo: 'ASC' },
          }),
        ]);

        const tipoOpcaoIds = [...new Set(setoresPlanta.map((s) => s.tipoOpcaoId).filter(Boolean))];
        const opcoesTipo = tipoOpcaoIds.length > 0
          ? await AppDataSource.getRepository(ConfigOpcao).find({ where: { id: In(tipoOpcaoIds), plantaId: effectivePlantaId } })
          : [];
        const opcaoPorId = new Map(opcoesTipo.map((o) => [o.id, o]));

        const { versao, rota } = rotaUltimaVersao;
        const slaCorteAutomaticoMin =
          ordem?.slasPorSetor?.[CORTE_AUTOMATICO_SLA_KEY] ??
          ordem?.slasPorSetor?.[CORTE_AUTOMATICO_PENDENTE_KEY] ??
          modelo?.slaCorteAutomaticoMin ??
          null;
        return {
          versao,
          rota,
          slaCorteAutomaticoMin,
          ordemSlasPorSetor: ordem?.slasPorSetor ?? null,
          pecas: pecas.map((peca) => ({
            id: peca.id,
            nome: peca.nome,
            codigoBarras: peca.codigoBarras,
            descricao: peca.descricao,
            catalogoPecaId: peca.catalogoPecaId,
            setorCorteOpcaoId: peca.setorCorteOpcaoId,
            setorCorteOpcao: peca.setorCorteOpcao
              ? {
                  id: peca.setorCorteOpcao.id,
                  valor: peca.setorCorteOpcao.valor,
                  label: peca.setorCorteOpcao.label,
                }
              : null,
          })),
          setores: setoresPlanta.map((setor) => {
            const opcao = opcaoPorId.get(setor.tipoOpcaoId);
            return {
              id: setor.id,
              nome: setor.nome,
              plantaId: setor.plantaId,
              tipoOpcaoId: setor.tipoOpcaoId,
              tipoOpcaoValor: opcao?.valor ?? null,
              tipoOpcaoLabel: opcao?.label ?? null,
              ordemFluxo: setor.ordemFluxo,
              isCondicional: setor.isCondicional,
              slaPadraoMin: setor.slaPadraoMin,
              ativo: setor.ativo,
            };
          }),
        };
      });

      const slasPorSetor: Record<string, number> = {};
      if (resultadoRota.ordemSlasPorSetor && typeof resultadoRota.ordemSlasPorSetor === 'object') {
        for (const [key, val] of Object.entries(resultadoRota.ordemSlasPorSetor)) {
          if (key === CORTE_AUTOMATICO_PENDENTE_KEY) continue;
          const num = Number(val);
          if (Number.isFinite(num) && num > 0) {
            slasPorSetor[key] = Math.round(num);
          }
        }
      }
      for (const etapa of resultadoRota.rota) {
        const num = Number(etapa.slaAlvoMin);
        if (Number.isFinite(num) && num > 0) {
          slasPorSetor[etapa.setorId] = Math.round(num);
        }
      }
      if (
        typeof resultadoRota.slaCorteAutomaticoMin === 'number' &&
        Number.isFinite(resultadoRota.slaCorteAutomaticoMin) &&
        resultadoRota.slaCorteAutomaticoMin > 0
      ) {
        slasPorSetor[CORTE_AUTOMATICO_SLA_KEY] = resultadoRota.slaCorteAutomaticoMin;
      }
      const slasConfiguradosNaImportacao =
        resultadoRota.rota.length > 0 &&
        resultadoRota.rota.every((etapa) => Number(etapa.slaAlvoMin) > 0);

      return res.status(200).json({
        modeloId,
        plantaId: effectivePlantaId,
        versao: resultadoRota.versao,
        rota: resultadoRota.rota,
        slasPorSetor,
        slaCorteAutomaticoMin: resultadoRota.slaCorteAutomaticoMin,
        slasConfiguradosNaImportacao,
        pecas: resultadoRota.pecas,
        setores: resultadoRota.setores,
      });

    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, query: req.query }, '[RotasController.getRota] Erro interno:');
      return res.status(500).json({
        error: 'Erro interno ao buscar rota de produção.',
        code: 'INTERNAL_ERROR'
      });
    }
  };
}

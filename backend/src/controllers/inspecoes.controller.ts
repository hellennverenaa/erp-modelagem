import { Request, Response, NextFunction } from 'express';
import { unlink } from 'node:fs/promises';
import { Anexo } from '../entities/Anexo';
import {
  assertPlantaAccess,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';
import { AppDataSource } from '../config/database';
import { Inspecao, ResultadoInspecao } from '../entities/Inspecao';
import { Divergencia } from '../entities/Divergencia';
import { Retrabalho } from '../entities/Retrabalho';
import { Rastreamento, RastreamentoStatus } from '../entities/Rastreamento';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { In, IsNull } from 'typeorm';
import {
  RouteIntegrityError,
  resolveEffectiveOrderRoute,
  setorPertenceARotaOuCorte,
} from '../services/route-integrity.service';
import { TrackingDomainError } from '../services/tracking-state-machine.service';
import { Setor } from '../entities/Setor';
import { webSocketService } from '../services/websocket.service';
import { logger } from '../config/logger';
import { registrarAuditoria } from '../services/auditoria.service';
import {
  CreateInspecaoBody,
  createInspecaoBodySchema,
  CreateRetrabalhoBody,
  createRetrabalhoBodySchema,
  InspecaoIdParam,
  inspecaoIdParamSchema,
} from '../schemas/inspecoes.schema';

export class InspecoesController {
  /** Autoriza o vínculo antes de receber/gravar o multipart. */
  public validarAcessoAnexos = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      return;
    }
    const validatedParams = res.locals?.validated?.params as InspecaoIdParam | undefined;
    const idParsed = validatedParams ? { success: true as const, data: validatedParams } : inspecaoIdParamSchema.safeParse(req.params ?? {});
    if (!idParsed.success) {
      res.status(400).json({ error: 'Identificador de inspeção inválido.', code: 'INSPECAO_ID_INVALID' });
      return;
    }
    try {
      resolvePlantaScope(req);
      const inspecao = await AppDataSource.getRepository(Inspecao).findOne({
        where: { id: idParsed.data.id },
        relations: { ordemTeste: true, setor: true },
        select: {
          id: true,
          ordemTeste: { id: true, plantaId: true },
          setor: { id: true, plantaId: true },
        },
      });
      if (!inspecao) {
        res.status(404).json({ error: 'Inspeção não encontrada neste escopo.', code: 'INSPECAO_NOT_FOUND' });
        return;
      }
      assertPlantaAccess(req, inspecao.ordemTeste?.plantaId ?? inspecao.setor?.plantaId);
      next();
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      next(error);
    }
  };

  public getAnexos = async (req: Request, res: Response): Promise<Response> => {
    const { id } =
      (res.locals?.validated?.params as InspecaoIdParam | undefined) ??
      inspecaoIdParamSchema.parse(req.params ?? {});
    const anexos = await AppDataSource.getRepository(Anexo).find({
      where: { entidadeTipo: 'inspecoes', entidadeId: id },
      order: { createdAt: 'ASC' },
    });
    return res.json(anexos);
  };

  public uploadAnexo = async (req: Request, res: Response): Promise<Response> => {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo enviado.', code: 'FILE_MISSING' });
    }
    const { id } =
      (res.locals?.validated?.params as InspecaoIdParam | undefined) ??
      inspecaoIdParamSchema.parse(req.params ?? {});
    try {
      const repo = AppDataSource.getRepository(Anexo);
      const anexo = repo.create({
        entidadeTipo: 'inspecoes',
        entidadeId: id,
        nomeArquivo: req.file.originalname,
        caminhoArquivo: `uploads/${req.file.filename}`,
        tipoMime: req.file.mimetype,
        tamanhoBytes: req.file.size,
        uploadedPorId: req.user!.userId,
      });
      return res.status(201).json(await repo.save(anexo));
    } catch (error) {
      // O arquivo desta requisição não deve ficar órfão se a gravação falhar.
      await unlink(req.file.path).catch((cleanupErr) => logger.error({ err: cleanupErr, requestId: req.requestId }, '[InspecoesController] Falha ao limpar arquivo de anexo.'));
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[InspecoesController] Falha ao persistir anexo.');
      return res.status(500).json({ error: 'Não foi possível salvar a foto.', code: 'INSPECAO_ATTACHMENT_FAILED' });
    }
  };

  /**
   * GET /api/inspecoes/pendentes
   * Lista os rastreamentos ativos (status EM_PROCESSO) de setores pertencentes à Categoria B (Gate Obrigatório)
   */
  public getPendentes = async (req: Request, res: Response): Promise<Response> => {
    try {
      const scopedPlantaId = resolvePlantaScope(
        req,
        typeof req.query?.plantaId === 'string' ? req.query.plantaId : undefined,
      );

      const SETORES_EXCLUIDOS = [
        'ALMOXARIFADO_MODELAGEM',
        'NAVALHA',
        'TELAS',
        'CORTE DUBLAGEM',
        'CORTE_DUBLAGEM',
      ];

      const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);
      const inspecaoRepo = AppDataSource.getRepository(Inspecao);

      // Busca os rastreamentos concluídos ou abertos em ordens de fluxo parcial
      const qb = rastreamentoRepo.createQueryBuilder('r')
        .leftJoinAndSelect('r.ordemTeste', 'ordemTeste')
        .leftJoinAndSelect('ordemTeste.modelo', 'modelo')
        .leftJoinAndSelect('r.setor', 'setor')
        .leftJoinAndSelect('r.peca', 'peca')
        .where(
          '(r.dataSaida IS NOT NULL OR (ordemTeste.permitirAvancoParcial = TRUE AND r.dataEntrada IS NOT NULL AND r.status = :statusEmProcesso))',
          { statusEmProcesso: RastreamentoStatus.EM_PROCESSO },
        );

      if (scopedPlantaId) {
        qb.andWhere('ordemTeste.plantaId = :plantaId', { plantaId: scopedPlantaId });
      }

      qb.orderBy('r.dataSaida', 'DESC')
        .addOrderBy('r.dataEntrada', 'DESC');

      const rastreamentos = await qb.getMany();

      // Busca inspeções efetuadas para excluir rastreamentos já inspecionados
      const inspecoes = await inspecaoRepo.find({
        where: scopedPlantaId ? { ordemTeste: { plantaId: scopedPlantaId } } : undefined,
        select: { ordemTesteId: true, setorId: true, tipoLote: true }
      });

      const inspecoesSet = new Set(
        inspecoes.map(i => `${i.ordemTesteId}_${i.setorId}_${i.tipoLote}`)
      );

      // Filtro estrito:
      // 1. Exclui setores de Handoff Automático
      // 2. Exclui rastreamentos que já possuem inspeção cadastrada
      const pendentes = rastreamentos.filter((r) => {
        if (!r.setor?.ativo) return false;
        const setorNome = (r.setor?.nome || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const isExcluido = SETORES_EXCLUIDOS.some((se) => {
          const seNorm = se.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          return setorNome.includes(seNorm);
        });
        if (isExcluido) return false;

        const chave = `${r.ordemTesteId}_${r.setorId}_${r.tipoLote}`;
        return !inspecoesSet.has(chave);
      });

      return res.json(pendentes);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[InspecoesController] Erro ao buscar inspeções pendentes:');
      return res.status(500).json({ error: 'Erro ao buscar inspeções pendentes.' });
    }
  };

  /**
   * POST /api/inspecoes
   * Cria uma inspeção e, em caso de reprovação, abre a divergência/retrabalho sob transação ACID.
   */
  public createInspecao = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({
          error: 'Usuário não autenticado.',
          code: 'AUTH_UNAUTHENTICATED'
        });
      }

      const validatedBody = res.locals?.validated?.body as CreateInspecaoBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : createInspecaoBodySchema.safeParse(req.body ?? {});
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Dados de preenchimento inválidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const {
        ordemTesteId,
        setorId,
        tipoInspecao,
        tipoLote,
        resultado,
        observacoes,
        setorDestinoId,
        pecaId: bodyPecaId,
        tipoDivergencia,
        gravidade,
        descricaoDefeito
      } = parseResult.data;

      const setorIds = [setorId, ...(setorDestinoId ? [setorDestinoId] : [])];
      const setoresAtivos = await AppDataSource.getRepository(Setor).find({
        where: { id: In(setorIds), ativo: true },
        select: { id: true },
      });
      if (setoresAtivos.length !== new Set(setorIds).size) {
        return res.status(409).json({ error: 'O setor não está ativo para inspeção ou retrabalho.', code: 'SETOR_INATIVO' });
      }

      // Executa lógica transacional com lock pessimista na OrdemTeste
      const inspecaoSalva = await AppDataSource.transaction(async (transactionalEntityManager) => {
        const ordem = await transactionalEntityManager.getRepository(OrdemTeste).findOne({
          where: { id: ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!ordem) {
          throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }
        assertPlantaAccess(req, ordem.plantaId);
        if (ordem.status === 'AGUARDANDO_MODELAGEM') {
          throw new TrackingDomainError(
            'A ordem aguarda a configuração da Modelagem e não está liberada para inspeção.',
            'MODELAGEM_REQUIRED',
            409,
          );
        }

        let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
        try {
          const rotaEfetiva = await resolveEffectiveOrderRoute(transactionalEntityManager, ordem);
          etapasRota = rotaEfetiva.etapas;
        } catch (error) {
          if (error instanceof RouteIntegrityError) {
            throw new TrackingDomainError(`A ordem não está liberada para inspeção: ${error.message}`, 'ROTA_INVALIDA', 409);
          }
          throw error;
        }

        if (!await setorPertenceARotaOuCorte(transactionalEntityManager, ordem, setorId, etapasRota)) {
          throw new TrackingDomainError(
            'O setor inspecionado não pertence à rota efetiva desta ordem.',
            'ROTA_INVALIDA',
            403,
          );
        }

        if (
          resultado === ResultadoInspecao.REPROVADO &&
          setorDestinoId &&
          !await setorPertenceARotaOuCorte(transactionalEntityManager, ordem, setorDestinoId, etapasRota)
        ) {
          throw new TrackingDomainError(
            'O setor de destino do retrabalho não pertence à rota efetiva desta ordem.',
            'ROTA_INVALIDA',
            403,
          );
        }

        if (ordem.permitirAvancoParcial) {
          const rastreamentoSetor = await transactionalEntityManager.getRepository(Rastreamento)
            .createQueryBuilder('r')
            .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
            .andWhere('r.setorId = :setorId', { setorId })
            .andWhere('r.tipoLote = :tipoLote', { tipoLote })
            .andWhere('r.dataEntrada IS NOT NULL')
            .getOne();

          if (!rastreamentoSetor) {
            throw new TrackingDomainError(
              'Em ordens de fluxo parcial, o setor precisa ter entrada registrada antes da inspeção.',
              'SETOR_NAO_INICIADO',
              409,
            );
          }
        }

        // 1. Cria e salva a Inspeção
        const inspecao = new Inspecao();
        inspecao.ordemTesteId = ordemTesteId;
        inspecao.setorId = setorId;
        inspecao.tipoInspecao = tipoInspecao;
        inspecao.tipoLote = tipoLote;
        inspecao.resultado = resultado;
        inspecao.observacoes = observacoes || null;
        inspecao.inspetorId = req.user!.userId;
        inspecao.dataInspecao = new Date();

        const savedInspecao = await transactionalEntityManager.save(Inspecao, inspecao);

        await registrarAuditoria(transactionalEntityManager, {
          usuarioId: req.user!.userId,
          plantaId: ordem.plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'INSPECAO_REGISTRADA',
          entidadeTipo: 'inspecoes',
          entidadeId: savedInspecao.id,
          dadosAnteriores: null,
          dadosNovos: {
            ordemTesteId,
            setorId,
            tipoInspecao,
            tipoLote,
            resultado,
            observacoes: observacoes || null,
            descricao: `Inspeção de qualidade (${resultado}) registrada na ordem ${ordem.codigoBarras}.`,
          },
        });

        // Se for REPROVADO, executa o fluxo do Retrabalho Cirúrgico
        if (resultado === ResultadoInspecao.REPROVADO) {
          if (!setorDestinoId) {
            throw new Error('Setor de destino é obrigatório para retrabalho cirúrgico.');
          }

          // Busca a peça (pecaId) com fallback inteligente
          let pecaId = bodyPecaId || null;

          if (!pecaId) {
            // Fallback 1: Buscar do Rastreamento ativo no setor
            const activeRast = await transactionalEntityManager.findOne(Rastreamento, {
              where: {
                ordemTesteId,
                setorId,
                status: RastreamentoStatus.EM_PROCESSO,
                dataSaida: IsNull()
              }
            });
            pecaId = activeRast?.pecaId || null;
          }

          if (!pecaId) {
            // Fallback 2: Buscar a primeira peça associada ao modelo da ordem de teste
            const ot = await transactionalEntityManager.findOne(OrdemTeste, {
              where: { id: ordemTesteId }
            });
            if (ot) {
              const firstPeca = await transactionalEntityManager.findOne(Peca, {
                where: { modeloId: ot.modeloId }
              });
              pecaId = firstPeca?.id || null;
            }
          }

          if (!pecaId) {
            throw new Error('Não foi possível identificar uma peça correspondente para associar ao retrabalho.');
          }

          // 2. Cria e salva a Divergência
          const divergencia = new Divergencia();
          divergencia.ordemTesteId = ordemTesteId;
          divergencia.inspecaoId = savedInspecao.id;
          divergencia.pecaId = pecaId;
          divergencia.setorId = setorId;
          divergencia.reportadoPorId = req.user!.userId;
          divergencia.descricao = descricaoDefeito || observacoes || 'Defeito de qualidade apontado em inspeção.';
          divergencia.tipoDivergencia = tipoDivergencia || 'QUALIDADE';
          divergencia.gravidade = gravidade || 'ALTA';
          divergencia.resolvido = false;

          const savedDivergencia = await transactionalEntityManager.save(Divergencia, divergencia);

          // 3. Cria e salva o Retrabalho
          const retrabalho = new Retrabalho();
          retrabalho.divergenciaId = savedDivergencia.id;
          retrabalho.ordemTesteId = ordemTesteId;
          retrabalho.pecaId = pecaId;
          retrabalho.setorOrigemId = setorId;
          retrabalho.setorDestinoId = setorDestinoId;
          retrabalho.responsavelId = req.user!.userId;
          retrabalho.descricao = descricaoDefeito || observacoes || 'Retrabalho iniciado por rejeição em inspeção.';
          retrabalho.status = 'PENDENTE';

          const savedRetrabalho = await transactionalEntityManager.save(Retrabalho, retrabalho);

          await registrarAuditoria(transactionalEntityManager, {
            usuarioId: req.user!.userId,
            plantaId: ordem.plantaId,
            ipAddress: req.ip || req.socket.remoteAddress || null,
            acao: 'RETRABALHO_REGISTRADO',
            entidadeTipo: 'retrabalhos',
            entidadeId: savedRetrabalho.id,
            dadosAnteriores: null,
            dadosNovos: {
              ordemTesteId,
              setorOrigemId: setorId,
              setorDestinoId,
              pecaId,
              descricao: `Retrabalho registrado por reprovação em inspeção na ordem ${ordem.codigoBarras}.`,
            },
          });

          // 4. Busca o Rastreamento ativo no setor atual e altera seu status para EM_RETRABALHO
          const activeRast = await transactionalEntityManager.findOne(Rastreamento, {
            where: {
              ordemTesteId,
              setorId,
              status: RastreamentoStatus.EM_PROCESSO,
              dataSaida: IsNull()
            }
          });

          if (activeRast) {
            activeRast.status = RastreamentoStatus.EM_RETRABALHO;
            await transactionalEntityManager.save(Rastreamento, activeRast);
          }

          // 5. Cria o novo Rastreamento no setorDestino com status = EM_RETRABALHO
          const newRast = new Rastreamento();
          newRast.ordemTesteId = ordemTesteId;
          newRast.plantaId = ordem.plantaId;
          newRast.setorId = setorDestinoId;
          newRast.pecaId = pecaId;
          newRast.status = RastreamentoStatus.EM_RETRABALHO;
          newRast.tipoLote = tipoLote;
          newRast.dataEntrada = new Date();
          newRast.operadorEntradaId = req.user!.userId;

          await transactionalEntityManager.save(Rastreamento, newRast);
        }

        return savedInspecao;
      });

      webSocketService.emit('dashboard:update', {});
      return res.status(201).json({
        message: 'Inspeção de qualidade registrada com sucesso.',
        inspecao: inspecaoSalva
      });

    } catch (error: any) {
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[InspecoesController] Erro ao registrar inspeção:');
      return res.status(400).json({
        error: error.message || 'Erro ao registrar inspeção.',
        code: 'INSPECAO_SAVE_FAILED'
      });
    }
  };

  /**
   * GET /api/inspecoes/divergencias
   * Lista todas as divergências ativas
   */
  public getDivergencias = async (req: Request, res: Response): Promise<Response> => {
    try {
      const scopedPlantaId = resolvePlantaScope(
        req,
        typeof req.query?.plantaId === 'string' ? req.query.plantaId : undefined,
      );
      const divergenciaRepo = AppDataSource.getRepository(Divergencia);
      const divergencias = await divergenciaRepo.find({
        where: scopedPlantaId ? { ordemTeste: { plantaId: scopedPlantaId } } : undefined,
        relations: { inspecao: true, peca: true, setor: true, reportadoPor: true },
        order: { createdAt: 'DESC' }
      });
      return res.json(divergencias);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[InspecoesController] Erro ao buscar divergências:');
      return res.status(500).json({ error: 'Erro ao buscar divergências' });
    }
  };

  /**
   * POST /api/inspecoes/retrabalho
   * Permite registrar manualmente ordens de retrabalho
   */
  public createRetrabalho = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({
          error: 'Usuário não autenticado.',
          code: 'AUTH_UNAUTHENTICATED'
        });
      }

      const validatedBody = res.locals?.validated?.body as CreateRetrabalhoBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : createRetrabalhoBodySchema.safeParse(req.body ?? {});
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Dados inválidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const { inspecaoId, setorDestinoId, descricaoDefeito, responsavelRetrabalhoId } = parseResult.data;

      const inspecaoRepo = AppDataSource.getRepository(Inspecao);
      const inspecao = await inspecaoRepo.findOne({
        where: { id: inspecaoId },
        relations: { ordemTeste: true, setor: true },
      });
      if (!inspecao) {
        return res.status(404).json({ error: 'Inspeção não encontrada.', code: 'INSPECAO_NOT_FOUND' });
      }
      const ordemPlantaId = inspecao.ordemTeste?.plantaId ?? inspecao.setor?.plantaId;
      assertPlantaAccess(req, ordemPlantaId);

      const setorDestino = await AppDataSource.getRepository(Setor).findOne({
        where: { id: setorDestinoId, ativo: true },
        select: { id: true, plantaId: true },
      });
      if (!setorDestino) {
        return res.status(404).json({ error: 'Setor de destino não encontrado ou inativo.', code: 'SETOR_NOT_FOUND' });
      }
      if (ordemPlantaId && setorDestino.plantaId !== ordemPlantaId) {
        throw new PlantaScopeError('O setor de destino pertence a outra unidade.');
      }

      // Executa lógica transacional
      const retrabalhoSalvo = await AppDataSource.transaction(async (transactionalEntityManager) => {
        // Busca a divergência existente ou cria
        const divergenciaRepo = transactionalEntityManager.getRepository(Divergencia);
        let divergencia = await divergenciaRepo.findOne({ where: { inspecaoId } });

        if (!divergencia) {
          const activeRast = await transactionalEntityManager.findOne(Rastreamento, {
            where: { ordemTesteId: inspecao.ordemTesteId, setorId: inspecao.setorId }
          });
          let pecaId = activeRast?.pecaId || null;

            const ot = await transactionalEntityManager.findOne(OrdemTeste, {
              where: { id: inspecao.ordemTesteId }
            });
            if (ot) {
              const firstPeca = await transactionalEntityManager.findOne(Peca, {
                where: { modeloId: ot.modeloId }
              });
              pecaId = firstPeca?.id || null;
            }

          if (!pecaId) {
            throw new Error('Não foi possível identificar uma peça correspondente para associar à divergência.');
          }

          divergencia = divergenciaRepo.create({
            ordemTesteId: inspecao.ordemTesteId,
            inspecaoId,
            pecaId,
            setorId: inspecao.setorId,
            reportadoPorId: req.user!.userId,
            descricao: descricaoDefeito,
            tipoDivergencia: 'QUALIDADE',
            gravidade: 'ALTA',
            resolvido: false,
          });
          divergencia = await transactionalEntityManager.save(Divergencia, divergencia);
        }

        const retrabalho = new Retrabalho();
        retrabalho.divergenciaId = divergencia.id;
        retrabalho.ordemTesteId = inspecao.ordemTesteId;
        retrabalho.pecaId = divergencia.pecaId!;
        retrabalho.setorOrigemId = inspecao.setorId;
        retrabalho.setorDestinoId = setorDestinoId;
        retrabalho.responsavelId = responsavelRetrabalhoId || req.user!.userId;
        retrabalho.descricao = descricaoDefeito;
        retrabalho.status = 'PENDENTE';

        const savedRetrabalho = await transactionalEntityManager.save(Retrabalho, retrabalho);
        await registrarAuditoria(transactionalEntityManager, {
          usuarioId: req.user!.userId,
          plantaId: ordemPlantaId ?? null,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'RETRABALHO_REGISTRADO',
          entidadeTipo: 'retrabalhos',
          entidadeId: savedRetrabalho.id,
          dadosAnteriores: null,
          dadosNovos: {
            ordemTesteId: inspecao.ordemTesteId,
            setorOrigemId: inspecao.setorId,
            setorDestinoId,
            pecaId: divergencia.pecaId,
            descricao: `Retrabalho cirúrgico aberto: ${descricaoDefeito}`,
          },
        });
        return savedRetrabalho;
      });

      webSocketService.emit('dashboard:update', {});
      return res.status(201).json({
        message: 'Retrabalho cirúrgico aberto com sucesso.',
        retrabalho: retrabalhoSalvo
      });

    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[InspecoesController] Erro ao criar retrabalho:');
      return res.status(500).json({ error: error.message || 'Erro ao criar retrabalho' });
    }
  };
}

import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { In } from 'typeorm';
import path from 'path';
import fs from 'fs';
import { AppDataSource } from '../config/database';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Setor } from '../entities/Setor';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { TipoLote } from '../entities/Rastreamento';
import { TicketSetor } from '../entities/TicketSetor';
import { EtiquetaService, EtiquetaDTO } from '../services/etiqueta.service';
import { assertPlantaAccess, PlantaScopeError, resolvePlantaScope } from '../middlewares/planta-scope';
import { garantirTicketsSetorDaOrdem } from '../services/ticket-setor.service';
import { TicketServiceError, validarPlantaDosTickets } from '../services/ticket.service';
import { mapearSubsetoresParaTiposDeSetor } from '../services/ordem-pecas.service';
import { logger } from '../config/logger';
import { uploadDir } from '../config/uploads';
import { documentosQueueService } from '../queues/documentos.queue';
import {
  EtiquetaAsyncQuery,
  etiquetaAsyncQuerySchema,
  EtiquetaJobIdParam,
  etiquetaJobIdParamSchema,
  GerarEtiquetasBody,
  gerarEtiquetasBodySchema,
  GerarTicketsCorteBody,
  gerarTicketsCorteBodySchema,
  GerarTicketsOrdemBody,
  gerarTicketsOrdemBodySchema,
  GerarTicketsSetorBody,
  gerarTicketsSetorBodySchema,
  ImprimirEtiquetasBody,
  imprimirEtiquetasBodySchema,
} from '../schemas/etiquetas.schema';

async function buscarOrdemAutorizada(req: Request, ordemTesteId: string, incluirPecas = false): Promise<OrdemTeste | null> {
  if (!req.user) return null;

  const ordem = await AppDataSource.getRepository(OrdemTeste).findOne({
    where: { id: ordemTesteId },
    relations: {
      modelo: incluirPecas ? { pecas: true } : true,
      planta: true,
    },
  });
  if (!ordem) return null;

  assertPlantaAccess(req, ordem.plantaId);
  return ordem;
}

async function obterTicketsAtivosDaOrdem(ordem: OrdemTeste): Promise<TicketSetor[]> {
  const ticketRepo = AppDataSource.getRepository(TicketSetor);
  let ticketsEncontrados = await ticketRepo.find({
    where: { ordemTesteId: ordem.id },
    relations: { setor: true },
    order: { ordemEtapa: 'ASC', createdAt: 'ASC' },
  });
  validarPlantaDosTickets(ticketsEncontrados, ordem.plantaId);

  const etapas = ordem.rotaSnapshot?.etapas ?? [];
  if (etapas.length > 0) {
    const chavesExistentes = new Set(
      ticketsEncontrados.map((ticket) => `${ticket.setorId}:${ticket.tipoLote}`),
    );
    const tiposLote: TipoLote[] = [TipoLote.LOTE_PRINCIPAL];
    if (ordem.possuiCaixaTeste) tiposLote.push(TipoLote.CAIXA_TESTE);

    const faltandoTicket = etapas.some((etapa) =>
      tiposLote.some((tipoLote) => !chavesExistentes.has(`${etapa.setorId}:${tipoLote}`)),
    );
    const possuiTicketLegado = ticketsEncontrados.some((ticket) =>
      TicketSetor.isCodigoLegadoOuLongo(ticket.codigoBarras),
    );

    if (faltandoTicket || possuiTicketLegado) {
      await AppDataSource.transaction((manager) => garantirTicketsSetorDaOrdem(manager, ordem));
      ticketsEncontrados = await ticketRepo.find({
        where: { ordemTesteId: ordem.id },
        relations: { setor: true },
        order: { ordemEtapa: 'ASC', createdAt: 'ASC' },
      });
      validarPlantaDosTickets(ticketsEncontrados, ordem.plantaId);
    }
  }

  return ticketsEncontrados.filter((ticket) => ticket.setor?.ativo);
}

function mapearTicketSetorParaEtiqueta(ticket: TicketSetor, ordem: OrdemTeste): EtiquetaDTO {
  return {
    codigoPeca: 'TICKET DE SETOR',
    tamanho: 'U',
    quantidade: 1,
    modelo: ordem.modelo?.nome || 'MODELO DASS',
    versao: `ROTA ${ticket.rotaVersao}`,
    produtoDescricao: `${ordem.modelo?.codigoProduto || ''} ${ordem.modelo?.nome || ''}`.trim(),
    ordemTeste: ordem.codigoBarras,
    pacote: '1',
    documento: 'PCP-DASS',
    semana: '00',
    material: 'N/D',
    itens: 'N/A',
    talao: '1x1',
    codigoBarras: ticket.codigoBarras,
    plantaNome: ordem.planta?.nome || 'PLANTA DASS',
    tipoLote: ticket.tipoLote,
    tipoEtiqueta: 'SETOR',
    setorNome: ticket.setorNomeSnapshot,
    ordemEtapa: ticket.ordemEtapa,
    rotaVersao: ticket.rotaVersao,
    copias: 1,
  };
}

export async function montarEtiquetasCorte(
  ordem: OrdemTeste,
  ticketsOrdem?: TicketSetor[],
): Promise<EtiquetaDTO[]> {
  const pecas = ordem.modelo?.pecas || [];
  if (pecas.length === 0) return [];

  const pecasPorSubsetor = new Map<string, typeof pecas>();
  for (const peca of pecas) {
    const subsetorId = ordem.pecasRemanejadas?.[peca.id] || peca.setorCorteOpcaoId || 'OUTROS';
    const grupo = pecasPorSubsetor.get(subsetorId) || [];
    grupo.push(peca);
    pecasPorSubsetor.set(subsetorId, grupo);
  }

  const subsetorIds = [...pecasPorSubsetor.keys()].filter((id) => id !== 'OUTROS');
  const [opcoes, tiposSetorPorSubsetor, ticketsAtivos] = await Promise.all([
    subsetorIds.length
      ? AppDataSource.getRepository(ConfigOpcao).find({ where: { id: In(subsetorIds) } })
      : Promise.resolve([]),
    subsetorIds.length
      ? mapearSubsetoresParaTiposDeSetor(AppDataSource.manager, subsetorIds)
      : Promise.resolve(new Map<string, string>()),
    ticketsOrdem
      ? Promise.resolve(ticketsOrdem)
      : AppDataSource.getRepository(TicketSetor)
          .find({
            where: { ordemTesteId: ordem.id },
            relations: { setor: true },
            order: { ordemEtapa: 'ASC', createdAt: 'ASC' },
          })
          .then((registros) => registros.filter((ticket) => ticket.setor?.ativo)),
  ]);
  validarPlantaDosTickets(ticketsAtivos, ordem.plantaId);

  const ticketCortePorTipoOpcao = new Map<string, TicketSetor>();
  for (const ticket of ticketsAtivos) {
    if (ticket.tipoLote === TipoLote.LOTE_PRINCIPAL && ticket.setor?.tipoOpcaoId) {
      if (!ticketCortePorTipoOpcao.has(ticket.setor.tipoOpcaoId)) {
        ticketCortePorTipoOpcao.set(ticket.setor.tipoOpcaoId, ticket);
      }
    }
  }

  const nomePorId = new Map(opcoes.map((opcao) => [opcao.id, opcao.label || opcao.valor]));
  const etiquetas: EtiquetaDTO[] = [];
  const pecasPorTicket = 6;

  for (const [subsetorId, pecasDoGrupo] of pecasPorSubsetor) {
    const nomeOpcao = nomePorId.get(subsetorId) || 'Geral';
    const nomeCorte = nomeOpcao.toLowerCase().startsWith('corte ')
      ? nomeOpcao.replace(/^corte\s+/i, 'Corte — ')
      : `Corte — ${nomeOpcao}`;
    const tipoOpcaoId = tiposSetorPorSubsetor.get(subsetorId);
    const ticketCorte = tipoOpcaoId ? ticketCortePorTipoOpcao.get(tipoOpcaoId) : undefined;
    const totalPaginas = Math.ceil(pecasDoGrupo.length / pecasPorTicket);

    for (let pagina = 0; pagina < totalPaginas; pagina++) {
      const pecasChunk = pecasDoGrupo.slice(pagina * pecasPorTicket, (pagina + 1) * pecasPorTicket);
      const nomeGrupo = totalPaginas > 1 ? `${nomeCorte} (${pagina + 1}/${totalPaginas})` : nomeCorte;
      etiquetas.push({
        codigoPeca: 'TICKET DE CORTE',
        tamanho: 'U',
        quantidade: 1,
        modelo: ordem.modelo?.nome || 'MODELO DASS',
        versao: ticketCorte ? `ROTA ${ticketCorte.rotaVersao}` : 'CORTE',
        produtoDescricao: `${ordem.modelo?.codigoProduto || ''} ${ordem.modelo?.nome || ''}`.trim(),
        ordemTeste: ordem.codigoBarras,
        pacote: '1',
        documento: 'PCP-DASS',
        semana: '00',
        material: 'N/D',
        itens: pecasChunk.map((peca) => peca.nome).join(' • '),
        talao: '1x1',
        codigoBarras: ticketCorte?.codigoBarras || ordem.codigoBarras,
        plantaNome: ordem.planta?.nome || 'PLANTA DASS',
        tipoLote: ticketCorte?.tipoLote ?? TipoLote.LOTE_PRINCIPAL,
        tipoEtiqueta: 'CORTE',
        setorNome: nomeGrupo,
        ordemEtapa: ticketCorte?.ordemEtapa,
        rotaVersao: ticketCorte?.rotaVersao,
        detalhe: `Peças (${pecasChunk.length}): ${pecasChunk.map((peca) => peca.nome).join(' • ')}`,
        copias: 1,
      });
    }
  }

  return etiquetas;
}

/**
 * Endpoint para impressão direta do PDF de etiquetas formatado a partir dos dados do DTO fornecidos pelo frontend.
 */
export const imprimirEtiquetas = async (req: Request, res: Response): Promise<Response | void> => {
  try {
    const validatedBody = res.locals?.validated?.body as ImprimirEtiquetasBody | undefined;
    const parsedBody = validatedBody
      ? { success: true as const, data: validatedBody }
      : imprimirEtiquetasBodySchema.safeParse(req.body ?? {});

    if (!parsedBody.success) {
      return res.status(400).json({
        error: 'Dados invalidos para impressao de etiquetas.',
        code: 'ETIQUETA_VALIDATION_ERROR',
        detalhes: parsedBody.error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'body',
          mensagem: issue.message,
        })),
      });
    }

    resolvePlantaScope(req);

    let setorPlantaId: string | null = null;
    if (parsedBody.data.setorId) {
      const setor = await AppDataSource.getRepository(Setor).findOne({
        where: { id: parsedBody.data.setorId },
        select: { id: true, plantaId: true },
      });
      if (!setor) {
        return res.status(404).json({ error: 'Setor não encontrado.', code: 'SETOR_NOT_FOUND' });
      }
      assertPlantaAccess(req, setor.plantaId, 'O setor informado pertence a outra unidade.');
      setorPlantaId = setor.plantaId;
    }

    const codigosOrdens = [
      ...new Set(
        parsedBody.data.etiquetas
          .map((e) => e.ordemTeste.trim())
          .filter(Boolean),
      ),
    ];
    const codigosBarras = [
      ...new Set(
        parsedBody.data.etiquetas
          .map((e) => e.codigoBarras.trim())
          .filter(Boolean),
      ),
    ];

    const ordensEncontradas = codigosOrdens.length > 0
      ? await AppDataSource.getRepository(OrdemTeste).find({
          where: { codigoBarras: In(codigosOrdens) },
          select: { id: true, codigoBarras: true, plantaId: true },
        })
      : [];
    const ordensPorCodigo = new Map(
      ordensEncontradas.map((o) => [o.codigoBarras.trim().toUpperCase(), o]),
    );

    for (const codigoOrdem of codigosOrdens) {
      const ordem = ordensPorCodigo.get(codigoOrdem.toUpperCase());
      if (!ordem) {
        return res.status(404).json({
          error: `Ordem de teste '${codigoOrdem}' não encontrada.`,
          code: 'ORDEM_NOT_FOUND',
        });
      }
      assertPlantaAccess(req, ordem.plantaId, 'Uma ou mais etiquetas pertencem a ordens de outra unidade.');
      if (setorPlantaId && ordem.plantaId !== setorPlantaId) {
        throw new PlantaScopeError('Uma ou mais etiquetas pertencem a ordens de outra unidade.');
      }
    }

    if (codigosBarras.length > 0) {
      const tickets = await AppDataSource.getRepository(TicketSetor).find({
        where: { codigoBarras: In(codigosBarras.map((c) => c.toUpperCase())) },
        relations: { ordemTeste: true, setor: true },
      });
      for (const ticket of tickets) {
        if (ticket.ordemTeste) {
          assertPlantaAccess(
            req,
            ticket.ordemTeste.plantaId,
            'Um ou mais tickets de etiqueta pertencem a outra unidade.',
          );
          validarPlantaDosTickets([ticket], ticket.ordemTeste.plantaId);
          if (setorPlantaId && ticket.ordemTeste.plantaId !== setorPlantaId) {
            throw new PlantaScopeError('Um ou mais tickets de etiqueta pertencem a outra unidade.');
          }
        }
      }
    }

    const pdfBuffer = await EtiquetaService.gerarPdfEtiquetas(parsedBody.data.etiquetas);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="etiquetas.pdf"');
    res.setHeader('Content-Length', pdfBuffer.length);

    return res.status(200).send(pdfBuffer);
  } catch (error: any) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    logger.error({ err: error, requestId: req.requestId, body: req.body }, '[EtiquetaController] Falha ao processar impressao de etiquetas:');
    return res.status(500).json({
      error: 'Erro interno ao gerar etiquetas em PDF.',
      code: 'ETIQUETA_INTERNAL_ERROR',
      message: error.message
    });
  }
};

/**
 * Endpoint para geracao do PDF de etiquetas de rastreamento (Code 128) formatado em folha A4.
 */
async function processarGeracaoEtiquetas(req: Request, res: Response, forceAsync = false): Promise<Response | void> {
  try {
    const validatedBody = res.locals?.validated?.body as GerarEtiquetasBody | undefined;
    const parsedBody = validatedBody
      ? { success: true as const, data: validatedBody }
      : gerarEtiquetasBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      return res.status(400).json({
        error: 'Dados invalidos para geracao de etiquetas.',
        details: parsedBody.error.flatten(),
        detalhes: parsedBody.error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'body',
          mensagem: issue.message,
        })),
        code: 'ETIQUETA_VALIDATION_ERROR'
      });
    }

    const validatedQuery =
      (res.locals?.validated?.query as EtiquetaAsyncQuery | undefined) ??
      etiquetaAsyncQuerySchema.parse(req.query ?? {});

    const { ordemTesteIds, tipoLote } = parsedBody.data;

    // 2. Buscar as ordens de teste correspondentes com relacionamentos completos
    const ordemTesteRepo = AppDataSource.getRepository(OrdemTeste);
    const ordens = await ordemTesteRepo.find({
      where: { id: In(ordemTesteIds) },
      relations: {
        modelo: { marca: true },
        planta: true
      }
    });

    if (!ordens || ordens.length === 0) {
      return res.status(404).json({
        error: 'Nenhuma das ordens de teste informadas foi encontrada no banco de dados.',
        code: 'ETIQUETA_NOT_FOUND'
      });
    }

    for (const ordem of ordens) {
      assertPlantaAccess(req, ordem.plantaId);
    }

    const sufixo = tipoLote === 'CAIXA_TESTE' ? '-CX' : '-LP';

    // 3. Mapear ordens para EtiquetaDTO[] para compatibilidade com o serviço
    const etiquetasDTO: EtiquetaDTO[] = ordens.map((ordem) => ({
      codigoPeca: 'PEÇA DE TESTE',
      tamanho: 'U',
      quantidade: 1,
      modelo: ordem.modelo?.nome || 'MODELO DASS',
      versao: 'VAP',
      produtoDescricao: `${ordem.modelo?.codigoProduto || ''} ${ordem.modelo?.nome || ''}`,
      ordemTeste: ordem.codigoBarras || '00000000',
      pacote: '1',
      documento: 'PCP-DASS',
      semana: '00',
      material: 'N/D',
      itens: 'N/A',
      talao: '1x1',
      codigoBarras: `${ordem.codigoBarras}${sufixo}`,
      possuiCaixaTeste: Boolean(ordem.possuiCaixaTeste),
      plantaNome: ordem.planta?.nome || 'PLANTA DASS',
      tipoLote,
    }));

    // Se solicitado processamento assíncrono (ou em lote via fila)
    if (forceAsync || validatedQuery.async === 'true') {
      const plantaIdsOrdens = [...new Set(ordens.map((o) => o.plantaId).filter(Boolean))];
      const jobId = await documentosQueueService.adicionarJobEtiquetas(etiquetasDTO, {
        plantaId: plantaIdsOrdens.length === 1 ? plantaIdsOrdens[0] : req.user?.plantaId,
        userId: req.user?.userId,
        requestId: req.requestId,
        nomeArquivo: 'etiquetas-rastreamento.pdf',
      });

      return res.status(202).json({
        jobId,
        status: 'PROCESSANDO',
        totalEtiquetas: etiquetasDTO.length,
        message: 'Geração de etiquetas adicionada à fila assíncrona com sucesso.',
        statusUrl: `/api/etiquetas/jobs/${jobId}`,
      });
    }

    // 4. Chamar o servico de etiquetas com Puppeteer
    const pdfBuffer = await EtiquetaService.gerarPdfEtiquetas(etiquetasDTO);

    // 5. Configurar headers e retornar o PDF como stream de bytes/buffer
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="etiquetas-rastreamento.pdf"');
    res.setHeader('Content-Length', pdfBuffer.length);
    
    return res.status(200).send(pdfBuffer);

  } catch (error: any) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        detalhes: error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'query',
          mensagem: issue.message,
        })),
      });
    }
    logger.error({ err: error, requestId: req.requestId, body: req.body }, '[EtiquetaController] Falha ao processar geracao de etiquetas:');
    return res.status(500).json({
      error: 'Erro interno ao gerar etiquetas de rastreamento em PDF.',
      code: 'ETIQUETA_INTERNAL_ERROR',
      message: error.message
    });
  }
}

export const gerarEtiquetas = async (req: Request, res: Response): Promise<Response | void> => {
  return processarGeracaoEtiquetas(req, res, false);
};

/** Gera uma etiqueta por ticket de setor no gabarito físico A4 de 2×5 etiquetas. */
export const gerarTicketsSetor = async (req: Request, res: Response): Promise<Response | void> => {
  const validatedBody = res.locals?.validated?.body as GerarTicketsSetorBody | undefined;
  const parsedBody = validatedBody
    ? { success: true as const, data: validatedBody }
    : gerarTicketsSetorBodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    return res.status(400).json({
      error: 'Informe uma ordem e tickets de setor válidos.',
      code: 'ETIQUETA_VALIDATION_ERROR',
      details: parsedBody.error.flatten(),
      detalhes: parsedBody.error.issues.map((issue) => ({
        campo: issue.path.join('.') || 'body',
        mensagem: issue.message,
      })),
    });
  }

  if (!req.user) {
    return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
  }

  try {
    const ordem = await buscarOrdemAutorizada(req, parsedBody.data.ordemTesteId);

    if (!ordem) {
      return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'LOTE_NOT_FOUND' });
    }

    if (!ordem.rotaSnapshot?.etapas?.length) {
      return res.status(409).json({ error: 'A rota da ordem ainda não foi congelada.', code: 'ROTA_NAO_CONGELADA' });
    }

    const ticketsAtivos = await obterTicketsAtivosDaOrdem(ordem);
    const ticketIdsFiltro = parsedBody.data.ticketIds ? new Set(parsedBody.data.ticketIds) : null;
    const tickets = ticketsAtivos.filter((ticket) => {
      if (ticketIdsFiltro && !ticketIdsFiltro.has(ticket.id)) return false;
      if (parsedBody.data.tipoLote && ticket.tipoLote !== parsedBody.data.tipoLote) return false;
      return true;
    });

    if (ticketIdsFiltro && tickets.length !== ticketIdsFiltro.size) {
      return res.status(404).json({ error: 'Um ou mais tickets não pertencem a esta ordem.', code: 'TICKET_SETOR_NOT_FOUND' });
    }
    if (tickets.length === 0) {
      return res.status(404).json({ error: 'Esta ordem ainda não possui tickets de setor.', code: 'TICKETS_SETOR_NOT_FOUND' });
    }

    const etiquetas = tickets.map((ticket) => mapearTicketSetorParaEtiqueta(ticket, ordem));

    const pdfBuffer = await EtiquetaService.gerarPdfEtiquetas(etiquetas);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="tickets-setor.pdf"');
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (error: any) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    logger.error({ err: error, requestId: req.requestId, body: req.body }, '[EtiquetaController] Falha ao gerar tickets por setor:');
    return res.status(500).json({
      error: 'Erro interno ao gerar tickets de setor em PDF.',
      code: 'ETIQUETA_TICKETS_SETOR_ERROR',
    });
  }
};

/** Gera somente os tickets agrupados dos subsetores de Corte da ordem. */
export const gerarTicketsCorte = async (req: Request, res: Response): Promise<Response | void> => {
  const validatedBody = res.locals?.validated?.body as GerarTicketsCorteBody | undefined;
  const parsedBody = validatedBody
    ? { success: true as const, data: validatedBody }
    : gerarTicketsCorteBodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    return res.status(400).json({
      error: 'Informe uma ordem válida.',
      code: 'ETIQUETA_VALIDATION_ERROR',
      detalhes: parsedBody.error.issues.map((issue) => ({
        campo: issue.path.join('.') || 'body',
        mensagem: issue.message,
      })),
    });
  }
  if (!req.user) return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });

  try {
    const ordem = await buscarOrdemAutorizada(req, parsedBody.data.ordemTesteId, true);
    if (!ordem) return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'LOTE_NOT_FOUND' });

    let ticketsOrdem: TicketSetor[] | undefined;
    if (ordem.rotaSnapshot?.etapas?.length) {
      ticketsOrdem = await obterTicketsAtivosDaOrdem(ordem);
    }

    const etiquetas = await montarEtiquetasCorte(ordem, ticketsOrdem);
    if (etiquetas.length === 0) {
      return res.status(404).json({ error: 'A ordem não possui peças configuradas para o Corte.', code: 'TICKETS_CORTE_NOT_FOUND' });
    }

    const pdfBuffer = await EtiquetaService.gerarPdfEtiquetas(etiquetas);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="tickets-corte.pdf"');
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    logger.error({ err: error, requestId: req.requestId, body: req.body }, '[EtiquetaController] Falha ao gerar tickets de Corte:');
    return res.status(500).json({ error: 'Erro interno ao gerar tickets de Corte.', code: 'ETIQUETA_TICKETS_CORTE_ERROR' });
  }
};

/** Gera em um único PDF Lote Principal, Caixa Teste quando ativa e tickets de Corte. */
async function processarTicketsCompletosDaOrdem(req: Request, res: Response, forceAsync = false): Promise<Response | void> {
  const validatedBody = res.locals?.validated?.body as GerarTicketsOrdemBody | undefined;
  const parsedBody = validatedBody
    ? { success: true as const, data: validatedBody }
    : gerarTicketsOrdemBodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    return res.status(400).json({
      error: 'Informe uma ordem válida.',
      code: 'ETIQUETA_VALIDATION_ERROR',
      detalhes: parsedBody.error.issues.map((issue) => ({
        campo: issue.path.join('.') || 'body',
        mensagem: issue.message,
      })),
    });
  }
  if (!req.user) return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });

  try {
    const validatedQuery =
      (res.locals?.validated?.query as EtiquetaAsyncQuery | undefined) ??
      etiquetaAsyncQuerySchema.parse(req.query ?? {});

    const ordem = await buscarOrdemAutorizada(req, parsedBody.data.ordemTesteId, true);
    if (!ordem) return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'LOTE_NOT_FOUND' });
    if (!ordem.rotaSnapshot?.etapas?.length) {
      return res.status(409).json({ error: 'A rota da ordem ainda não foi congelada.', code: 'ROTA_NAO_CONGELADA' });
    }

    const tickets = await obterTicketsAtivosDaOrdem(ordem);
    const ticketsOrdenados = tickets.sort((a, b) => {
      const ordemFluxo = (a.tipoLote === TipoLote.LOTE_PRINCIPAL ? 0 : 1) - (b.tipoLote === TipoLote.LOTE_PRINCIPAL ? 0 : 1);
      return ordemFluxo || a.ordemEtapa - b.ordemEtapa;
    });
    const etiquetas = [
      ...ticketsOrdenados.map((ticket) => mapearTicketSetorParaEtiqueta(ticket, ordem)),
      ...await montarEtiquetasCorte(ordem, ticketsOrdenados),
    ];

    if (etiquetas.length === 0) {
      return res.status(404).json({ error: 'A ordem não possui tickets para impressão.', code: 'TICKETS_ORDEM_NOT_FOUND' });
    }

    if (forceAsync || validatedQuery.async === 'true') {
      const jobId = await documentosQueueService.adicionarJobEtiquetas(etiquetas, {
        plantaId: ordem.plantaId,
        userId: req.user.userId,
        requestId: req.requestId,
        nomeArquivo: `tickets-ordem-${ordem.codigoBarras}.pdf`,
      });

      return res.status(202).json({
        jobId,
        status: 'PROCESSANDO',
        totalEtiquetas: etiquetas.length,
        message: 'Geração de tickets da ordem adicionada à fila assíncrona com sucesso.',
        statusUrl: `/api/etiquetas/jobs/${jobId}`,
      });
    }

    const pdfBuffer = await EtiquetaService.gerarPdfEtiquetas(etiquetas);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="tickets-completos-da-ordem.pdf"');
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        detalhes: error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'query',
          mensagem: issue.message,
        })),
      });
    }
    logger.error({ err: error, requestId: req.requestId, body: req.body }, '[EtiquetaController] Falha ao gerar tickets completos da ordem:');
    return res.status(500).json({ error: 'Erro interno ao gerar tickets da ordem.', code: 'ETIQUETA_TICKETS_ORDEM_ERROR' });
  }
}

export const gerarTicketsCompletosDaOrdem = async (req: Request, res: Response): Promise<Response | void> => {
  return processarTicketsCompletosDaOrdem(req, res, false);
};

/**
 * Endpoint assíncrono dedicado para geração em lote de etiquetas.
 */
export const gerarEtiquetasAsync = async (req: Request, res: Response): Promise<Response | void> => {
  return processarGeracaoEtiquetas(req, res, true);
};

/**
 * Endpoint assíncrono dedicado para geração de tickets completos da ordem.
 */
export const gerarTicketsOrdemAsync = async (req: Request, res: Response): Promise<Response | void> => {
  return processarTicketsCompletosDaOrdem(req, res, true);
};

/**
 * Consulta status de renderização de um job assíncrono de etiquetas.
 */
export const obterStatusJobEtiqueta = async (req: Request, res: Response): Promise<Response> => {
  try {
    const { jobId } =
      (res.locals?.validated?.params as EtiquetaJobIdParam | undefined) ??
      etiquetaJobIdParamSchema.parse(req.params ?? {});
    const status = await documentosQueueService.obterStatusJob(jobId);
    if (!status) {
      return res.status(404).json({ error: 'Job de renderização não encontrado.', code: 'JOB_NOT_FOUND' });
    }
    if (status.plantaId) {
      assertPlantaAccess(req, status.plantaId);
    }
    return res.status(200).json(status);
  } catch (error) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        detalhes: error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'params',
          mensagem: issue.message,
        })),
      });
    }
    logger.error({ err: error, requestId: req.requestId, params: req.params }, '[EtiquetaController] Erro ao consultar status do job:');
    return res.status(500).json({ error: 'Erro ao consultar status do job.', code: 'JOB_STATUS_ERROR' });
  }
};

/**
 * Download do arquivo PDF gerado pelo worker após a conclusão do job.
 */
export const downloadJobEtiqueta = async (req: Request, res: Response): Promise<Response | void> => {
  try {
    const { jobId } =
      (res.locals?.validated?.params as EtiquetaJobIdParam | undefined) ??
      etiquetaJobIdParamSchema.parse(req.params ?? {});
    const status = await documentosQueueService.obterStatusJob(jobId);
    if (!status?.plantaId) {
      return res.status(404).json({
        error: 'Job de renderização não encontrado.',
        code: 'JOB_NOT_FOUND',
      });
    }
    assertPlantaAccess(req, status.plantaId);
    const filePath = path.join(uploadDir, `etiquetas_${jobId}.pdf`);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: 'Arquivo de etiquetas não encontrado ou ainda em processamento.',
        code: 'ETIQUETA_FILE_NOT_FOUND',
      });
    }

    const stat = fs.statSync(filePath);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="etiquetas-${jobId}.pdf"`);
    res.setHeader('Content-Length', stat.size);

    const stream = fs.createReadStream(filePath);
    return stream.pipe(res);
  } catch (error) {
    if (error instanceof PlantaScopeError || error instanceof TicketServiceError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        detalhes: error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'params',
          mensagem: issue.message,
        })),
      });
    }
    logger.error({ err: error, requestId: req.requestId, params: req.params }, '[EtiquetaController] Erro ao baixar etiquetas do job:');
    return res.status(500).json({ error: 'Erro ao baixar arquivo de etiquetas.', code: 'ETIQUETA_DOWNLOAD_ERROR' });
  }
};

import { In } from 'typeorm';
import { CatalogoPeca } from '../entities/CatalogoPeca';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Marca } from '../entities/Marca';
import { Modelo, ModeloStatus } from '../entities/Modelo';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { Planta } from '../entities/Planta';
import { RotaModelo } from '../entities/RotaModelo';
import { Setor } from '../entities/Setor';
import { garantirTicketsSetorDaOrdem } from './ticket-setor.service';
import { FinalizarNovoTesteInput } from '../schemas/novo-teste.schema';
import { validateRouteIntegrity } from './route-integrity.service';
import { registrarAuditoria } from './auditoria.service';
import { resolveSectorSla } from './setor.service';
import { cacheService } from './cache.service';
import { runWithPostCommit } from '../utils/post-commit';

export class NovoTesteServiceError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'NovoTesteServiceError';
  }
}

export async function finalizarNovoTeste(input: FinalizarNovoTesteInput, usuarioId: string, ipAddress?: string | null) {
  return runWithPostCommit(async (manager, onCommit) => {
    const marca = await manager.getRepository(Marca).findOne({
      where: { id: input.modelo.marcaId, plantaId: input.ordem.plantaId, ativo: true },
    });
    if (!marca) {
      throw new NovoTesteServiceError('Marca não encontrada ou inativa.', 404, 'MARCA_NOT_FOUND');
    }

    const modeloExistente = await manager.getRepository(Modelo).findOne({
      where: { codigoProduto: input.modelo.codigoProduto, plantaId: input.ordem.plantaId },
      select: { id: true },
    });
    if (modeloExistente) {
      throw new NovoTesteServiceError(
        'Já existe um modelo com este código de produto.',
        409,
        'MODELO_DUPLICATE_CODE',
      );
    }

    const planta = await manager.getRepository(Planta).findOne({
      where: { id: input.ordem.plantaId, ativo: true },
      select: { id: true },
    });
    if (!planta) {
      throw new NovoTesteServiceError('Planta não encontrada ou inativa.', 404, 'PLANTA_NOT_FOUND');
    }

    const catalogoIds = input.pecas.map((peca) => peca.catalogoPecaId);
    const catalogoPecas = await manager.getRepository(CatalogoPeca).find({
      where: { id: In(catalogoIds), plantaId: input.ordem.plantaId, ativo: true },
    });
    if (catalogoPecas.length !== catalogoIds.length) {
      throw new NovoTesteServiceError(
        'Uma ou mais peças do catálogo não existem ou estão inativas.',
        400,
        'CATALOG_PIECES_INVALID',
      );
    }

    const opcaoIds = [...new Set(input.pecas.map((peca) => peca.setorCorteOpcaoId))];
    const opcoesCorte = await manager.getRepository(ConfigOpcao)
      .createQueryBuilder('opcao')
      .innerJoin('opcao.categoria', 'categoria')
      .where('opcao.id IN (:...opcaoIds)', { opcaoIds })
      .andWhere('opcao.plantaId = :plantaId', { plantaId: input.ordem.plantaId })
      .andWhere('opcao.ativo = TRUE')
      .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
      .andWhere('categoria.ativo = TRUE')
      .getMany();
    if (opcoesCorte.length !== opcaoIds.length) {
      throw new NovoTesteServiceError(
        'Selecione opções de corte ativas e pertencentes ao catálogo de subsetores de corte.',
        400,
        'CUT_OPTIONS_INVALID',
      );
    }

    const setorIds = [...new Set(input.rota.map((etapa) => etapa.setorId))];
    const setores = await manager.getRepository(Setor).find({
      where: { id: In(setorIds), plantaId: input.ordem.plantaId, ativo: true },
      select: { id: true, nome: true, slaPadraoMin: true },
    });
    if (setores.length !== setorIds.length) {
      throw new NovoTesteServiceError(
        'Um ou mais setores da rota não existem ou estão inativos.',
        400,
        'ROUTE_SECTORS_INVALID',
      );
    }
    const slaPadraoPorSetorId = new Map(setores.map((s) => [s.id, resolveSectorSla(s.slaPadraoMin)]));
    await validateRouteIntegrity(manager, input.rota, input.pecas, input.ordem.plantaId);

    const modeloRepo = manager.getRepository(Modelo);
    const modelo = await modeloRepo.save(modeloRepo.create({
      plantaId: input.ordem.plantaId,
      marcaId: input.modelo.marcaId,
      codigoProduto: input.modelo.codigoProduto,
      nome: input.modelo.nome,
      temporada: null,
      dataCorte: null,
      mfmReferenciaUrl: null,
      fichaTecnicaUrl: null,
      status: ModeloStatus.EM_TESTE,
      ativo: true,
    }));

    const catalogoPorId = new Map(catalogoPecas.map((peca) => [peca.id, peca]));
    const pecasRepo = manager.getRepository(Peca);
    const pecas = input.pecas.map((item) => {
      const itemCatalogo = catalogoPorId.get(item.catalogoPecaId)!;
      if (itemCatalogo.nome.length > 150) {
        throw new NovoTesteServiceError(
          `O nome da peça ${itemCatalogo.numero} excede o limite de 150 caracteres.`,
          400,
          'CATALOG_PIECE_NAME_TOO_LONG',
        );
      }
      return pecasRepo.create({
        plantaId: input.ordem.plantaId,
        modeloId: modelo.id,
        catalogoPecaId: item.catalogoPecaId,
        nome: itemCatalogo.nome,
        setorCorteOpcaoId: item.setorCorteOpcaoId,
        descricao: itemCatalogo.descricao,
      });
    });
    const pecasSalvas = await pecasRepo.save(pecas);
    await registrarAuditoria(manager, {
      usuarioId,
      plantaId: input.ordem.plantaId,
      ipAddress: ipAddress ?? null,
      acao: 'MODELO_CRIADO',
      entidadeTipo: 'modelos',
      entidadeId: modelo.id,
      dadosAnteriores: null,
      dadosNovos: {
        marcaId: modelo.marcaId,
        codigoProduto: modelo.codigoProduto,
        nome: modelo.nome,
        dataCorte: modelo.dataCorte,
        ativo: modelo.ativo,
        pecas: pecasSalvas.map((peca) => ({
          id: peca.id,
          catalogoPecaId: peca.catalogoPecaId,
          nome: peca.nome,
          setorCorteOpcaoId: peca.setorCorteOpcaoId,
        })),
      },
    });

    const rotaRepo = manager.getRepository(RotaModelo);
    const rota = input.rota.map((etapa) => rotaRepo.create({
      modeloId: modelo.id,
      plantaId: input.ordem.plantaId,
      setorId: etapa.setorId,
      ordem: etapa.ordem,
      slaAlvoMin: input.ordem.slasPorSetor?.[etapa.setorId] ?? slaPadraoPorSetorId.get(etapa.setorId) ?? resolveSectorSla(null),
      obrigatorio: etapa.obrigatorio,
      tipoExecucao: etapa.tipoExecucao,
      bipagemApenasSaida: etapa.bipagemApenasSaida,
    }));
    const rotasSalvas = await rotaRepo.save(rota);

    const slasPorSetor = { ...(input.ordem.slasPorSetor || {}) };
    for (const etapa of rotasSalvas) {
      slasPorSetor[etapa.setorId] = etapa.slaAlvoMin;
    }

    const rotaVersao = rotasSalvas.reduce((maior, etapa) => Math.max(maior, etapa.versao || 1), 0);
    const nomeSetorPorId = new Map(setores.map((setor) => [setor.id, setor.nome]));
    const rotaSnapshot = {
      versao: rotaVersao,
      plantaId: input.ordem.plantaId,
      etapas: rotasSalvas.map((etapa) => ({
        setorId: etapa.setorId,
        nome: nomeSetorPorId.get(etapa.setorId) || 'Setor',
        ordem: etapa.ordem,
        obrigatorio: etapa.obrigatorio,
        tipoExecucao: etapa.tipoExecucao,
        bipagemApenasSaida: etapa.bipagemApenasSaida,
      })),
      slasPorSetor,
    };

    await registrarAuditoria(manager, {
      usuarioId,
      plantaId: input.ordem.plantaId,
      ipAddress: ipAddress ?? null,
      acao: 'ROTA_CRIADA',
      entidadeTipo: 'modelos',
      entidadeId: modelo.id,
      dadosAnteriores: null,
      dadosNovos: {
        versao: rotaVersao,
        etapas: rotaSnapshot.etapas,
        slasPorSetor,
      },
    });

    const ordemRepo = manager.getRepository(OrdemTeste);
    const ordem = await ordemRepo.save(ordemRepo.create({
      modeloId: modelo.id,
      plantaId: input.ordem.plantaId,
      criadoPorId: usuarioId,
      codigoBarras: `OT-${Date.now()}`,
      dataInicio: new Date(),
      prioridadePcp: input.ordem.prioridadePcp || 'NORMAL',
      status: OrdemTesteStatus.AGUARDANDO_MATERIAL,
      liberadoProducao: false,
      possuiCaixaTeste: input.ordem.possuiCaixaTeste,
      permitirAvancoParcial: input.ordem.permitirAvancoParcial ?? false,
      observacoes: input.ordem.observacoes || null,
      slasPorSetor,
      rotaVersao,
      rotaSnapshot,
    }));

    await garantirTicketsSetorDaOrdem(manager, ordem);

    onCommit(async () => {
      await cacheService.del(`modelos:ativos:${input.ordem.plantaId}`);
      await cacheService.del(`pecas:modelo:${input.ordem.plantaId}:${modelo.id}`);
      await cacheService.del(`rota:${modelo.id}:${input.ordem.plantaId}`);
    });

    return { modelo, ordem, totalPecas: pecas.length, totalEtapasRota: rota.length };
  });
}

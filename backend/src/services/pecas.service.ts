import { AppDataSource } from '../config/database';
import { Peca } from '../entities/Peca';
import { Modelo } from '../entities/Modelo';
import { OrdemTeste } from '../entities/OrdemTeste';
import { CatalogoPeca } from '../entities/CatalogoPeca';
import { saveModelPieces } from './model-pieces.service';
import { lockModelConfiguration } from './route-integrity.service';
import { STATUS_FINAIS_ORDEM } from './lote-query.service';
import { registrarAuditoria, ContextoAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';
import { runWithPostCommit } from '../utils/post-commit';

/** Prefixo de cache do catálogo global (sem planta). */
export const CATALOGO_CACHE_PREFIX = 'catalogo_pecas:lista:global:';

export class PecasServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PecasServiceError';
  }
}

export interface PecaModeloInput {
  id?: string;
  catalogoPecaId: string;
  setorCorteOpcaoId: string;
}

export interface CriarCatalogoPecaInput {
  numero: string;
  nome: string;
  codigoOriginal?: string | null;
  descricao?: string | null;
}

export interface AtualizarCatalogoPecaInput {
  numero?: string;
  nome?: string;
  codigoOriginal?: string | null;
  descricao?: string | null;
}

export class PecasService {
  public async listarPecasDoModelo(modeloId: string, plantaId: string): Promise<Peca[]> {
    return cacheService.remember(`pecas:modelo:${plantaId}:${modeloId}`, 1800, async () => {
      return AppDataSource.getRepository(Peca).find({
        where: { modeloId, plantaId },
        relations: { catalogoPeca: true, setorCorteOpcao: true },
        order: { nome: 'ASC' },
      });
    });
  }

  public async salvarPecasDoModelo(
    modeloId: string,
    pecas: PecaModeloInput[],
    plantaId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Peca[]> {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);

      const modelo = await manager.getRepository(Modelo).findOne({
        where: { id: modeloId, plantaId },
        select: { id: true, plantaId: true, ativo: true },
      });
      if (!modelo) {
        throw new PecasServiceError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
      }
      if (!modelo.ativo) {
        throw new PecasServiceError(409, 'MODELO_INATIVO', 'Não é permitido alterar peças de um modelo inativo.');
      }

      const ordem = await manager.getRepository(OrdemTeste).findOne({
        where: { modeloId: modelo.id, plantaId },
        select: { id: true },
      });
      if (ordem) {
        throw new PecasServiceError(
          409,
          'MODEL_PIECES_MANAGED_BY_ORDER',
          'As peças deste modelo devem ser alteradas pela configuração da ordem na fila da Modelagem.',
        );
      }

      const result = await saveModelPieces(
        manager,
        modelo.id,
        pecas,
        { ...auditoria, plantaId },
        plantaId,
      );

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${plantaId}:${modelo.id}`);
        await cacheService.delByPattern(`rota:${modelo.id}:${plantaId}*`);
      });

      return result;
    });
  }

  /** Catálogo de peças é GLOBAL (sem planta_id): leitura compartilhada entre todas as unidades. */
  public async listarCatalogoPecas(filtros: {
    q?: string;
    page?: number;
    limit?: number;
  }): Promise<{ pecas: CatalogoPeca[]; total: number }> {
    const q = filtros.q?.trim();
    const page = filtros.page;
    const limit = filtros.limit;
    const cacheKey = `${CATALOGO_CACHE_PREFIX}${q ? encodeURIComponent(q.toLowerCase()) : 'all'}:${page || 1}:${limit || 50}`;

    return cacheService.remember(cacheKey, 3600, async () => {
      const repo = AppDataSource.getRepository(CatalogoPeca);
      let query = repo
        .createQueryBuilder('p')
        .where('p.ativo = true');

      if (q) {
        query = query.andWhere(
          "(COALESCE(p.nome, '') || ' ' || COALESCE(p.numero, '') || ' ' || COALESCE(p.codigo_original, '')) ILIKE :q",
          { q: `%${q}%` },
        );
      }

      query = query.orderBy('p.numero', 'ASC').addOrderBy('p.nome', 'ASC');

      if (page !== undefined || limit !== undefined) {
        const take = limit || 50;
        const skip = ((page || 1) - 1) * take;
        const [items, count] = await query.skip(skip).take(take).getManyAndCount();
        return { pecas: items, total: count };
      }

      const items = await query.getMany();
      return { pecas: items, total: items.length };
    });
  }

  /**
   * Cria peça no catálogo global. A autorização de escrita é feita por RBAC na rota;
   * `auditoria.plantaId` registra apenas a unidade do ator no audit_log.
   */
  public async criarPecaCatalogo(
    input: CriarCatalogoPecaInput,
    auditoria: ContextoAuditoria,
  ): Promise<CatalogoPeca> {
    return runWithPostCommit(async (manager, onCommit) => {
      const repo = manager.getRepository(CatalogoPeca);
      const numero = input.numero.trim();
      const duplicado = await repo.findOne({ where: { numero }, select: { id: true } });
      if (duplicado) {
        throw new PecasServiceError(
          409,
          'PECA_CATALOGO_DUPLICATE_NUMERO',
          'Já existe uma peça cadastrada com este número.',
        );
      }
      const novaPeca = repo.create({
        numero,
        nome: input.nome.trim().toUpperCase(),
        codigoOriginal: input.codigoOriginal ? input.codigoOriginal.trim() : null,
        descricao: input.descricao ? input.descricao.trim() : null,
        ativo: true,
      });

      const pecaSalva = await repo.save(novaPeca);
      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId: auditoria.plantaId ?? null,
        ipAddress: auditoria.ipAddress ?? null,
        acao: 'PECA_CATALOGO_CRIADA',
        entidadeTipo: 'catalogo_pecas',
        entidadeId: pecaSalva.id,
        dadosAnteriores: null,
        dadosNovos: {
          numero: pecaSalva.numero,
          nome: pecaSalva.nome,
          codigoOriginal: pecaSalva.codigoOriginal,
          descricao: pecaSalva.descricao,
          ativo: pecaSalva.ativo,
        },
      });

      onCommit(async () => {
        await cacheService.delByPattern(`${CATALOGO_CACHE_PREFIX}*`);
      });

      return pecaSalva;
    });
  }

  public async atualizarPecaCatalogo(
    id: string,
    input: AtualizarCatalogoPecaInput,
    auditoria: ContextoAuditoria,
  ): Promise<CatalogoPeca> {
    return runWithPostCommit(async (manager, onCommit) => {
      const repo = manager.getRepository(CatalogoPeca);
      const atual = await repo.findOne({ where: { id, ativo: true } });
      if (!atual) {
        throw new PecasServiceError(404, 'PECA_CATALOGO_NOT_FOUND', 'Peça não encontrada no catálogo.');
      }

      const numeroNovo = input.numero !== undefined ? input.numero.trim() : atual.numero;
      if (numeroNovo !== atual.numero) {
        const duplicado = await repo.findOne({
          where: { numero: numeroNovo },
          select: { id: true },
        });
        if (duplicado && duplicado.id !== id) {
          throw new PecasServiceError(
            409,
            'PECA_CATALOGO_DUPLICATE_NUMERO',
            'Já existe uma peça cadastrada com este número.',
          );
        }
      }

      const dadosAnteriores = {
        numero: atual.numero,
        nome: atual.nome,
        codigoOriginal: atual.codigoOriginal,
        descricao: atual.descricao,
      };

      atual.numero = numeroNovo;
      if (input.nome !== undefined) {
        atual.nome = input.nome.trim().toUpperCase();
      }
      if (input.codigoOriginal !== undefined) {
        atual.codigoOriginal = input.codigoOriginal ? input.codigoOriginal.trim() : null;
      }
      if (input.descricao !== undefined) {
        atual.descricao = input.descricao ? input.descricao.trim() : null;
      }

      const pecaAtualizada = await repo.save(atual);

      if (pecaAtualizada.nome !== dadosAnteriores.nome || pecaAtualizada.descricao !== dadosAnteriores.descricao) {
        // Catálogo global: propaga o snapshot para as peças de todas as plantas,
        // preservando modelos com ordem em andamento na própria planta da peça.
        await manager
          .getRepository(Peca)
          .createQueryBuilder()
          .update(Peca)
          .set({
            nome: pecaAtualizada.nome.slice(0, 150),
            descricao: pecaAtualizada.descricao ?? null,
          })
          .where('catalogo_peca_id = :catalogoPecaId', { catalogoPecaId: pecaAtualizada.id })
          .andWhere(
            `NOT EXISTS (
              SELECT 1 FROM erp_modelagem.ordens_teste ot
              WHERE ot.modelo_id = pecas.modelo_id
                AND ot.planta_id = pecas.planta_id
                AND ot.status NOT IN (:...statusFinais)
            )`,
            { statusFinais: STATUS_FINAIS_ORDEM },
          )
          .execute();
      }

      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId: auditoria.plantaId ?? null,
        ipAddress: auditoria.ipAddress ?? null,
        acao: 'PECA_CATALOGO_ATUALIZADA',
        entidadeTipo: 'catalogo_pecas',
        entidadeId: pecaAtualizada.id,
        dadosAnteriores,
        dadosNovos: {
          numero: pecaAtualizada.numero,
          nome: pecaAtualizada.nome,
          codigoOriginal: pecaAtualizada.codigoOriginal,
          descricao: pecaAtualizada.descricao,
        },
      });

      onCommit(async () => {
        await cacheService.delByPattern(`${CATALOGO_CACHE_PREFIX}*`);
        await cacheService.delByPattern('pecas:modelo:*');
        await cacheService.delByPattern('rota:*');
      });

      return pecaAtualizada;
    });
  }

  public async inativarPecaCatalogo(
    id: string,
    auditoria: ContextoAuditoria,
  ): Promise<CatalogoPeca> {
    return runWithPostCommit(async (manager, onCommit) => {
      const repo = manager.getRepository(CatalogoPeca);
      const atual = await repo.findOne({ where: { id } });
      if (!atual) {
        throw new PecasServiceError(404, 'PECA_CATALOGO_NOT_FOUND', 'Peça não encontrada no catálogo.');
      }

      if (!atual.ativo) {
        return atual;
      }

      const modelosAtivosVinculados = await manager
        .getRepository(Peca)
        .createQueryBuilder('peca')
        .innerJoin('peca.modelo', 'modelo')
        // Catálogo global: bloqueia se qualquer planta possuir modelo ativo vinculado.
        .where('peca.catalogoPecaId = :catalogoPecaId', { catalogoPecaId: atual.id })
        .andWhere('modelo.ativo = true')
        .getCount();

      if (modelosAtivosVinculados > 0) {
        throw new PecasServiceError(
          409,
          'PECA_CATALOGO_IN_USE',
          'Não é possível inativar esta peça pois existem modelos ativos vinculados a ela.',
        );
      }

      const dadosAnteriores = {
        numero: atual.numero,
        nome: atual.nome,
        ativo: atual.ativo,
      };

      atual.ativo = false;
      const inativada = await repo.save(atual);

      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId: auditoria.plantaId ?? null,
        ipAddress: auditoria.ipAddress ?? null,
        acao: 'PECA_CATALOGO_INATIVADA',
        entidadeTipo: 'catalogo_pecas',
        entidadeId: inativada.id,
        dadosAnteriores,
        dadosNovos: {
          ativo: inativada.ativo,
        },
      });

      onCommit(async () => {
        await cacheService.delByPattern(`${CATALOGO_CACHE_PREFIX}*`);
      });

      return inativada;
    });
  }
}

export const pecasService = new PecasService();

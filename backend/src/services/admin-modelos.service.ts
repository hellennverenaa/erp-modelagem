import { AppDataSource } from '../config/database';
import { Marca } from '../entities/Marca';
import { Modelo } from '../entities/Modelo';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { ModelPieceInput, saveModelPieces } from './model-pieces.service';
import { lockModelConfiguration } from './route-integrity.service';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';
import { parseDateOnly } from '../utils/date.utils';
import { runWithPostCommit } from '../utils/post-commit';

export interface ListarTodosModelosOptions {
  page?: number;
  limit?: number;
  search?: string;
}

export type ModeloCatalogoItem = Modelo & { pecasCount: number };

export interface ListarTodosModelosPaginado {
  data: ModeloCatalogoItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
export class AdminModeloError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AdminModeloError';
  }
}

export class AdminModelosService {
  public async criarModeloRascunho(
    input: { marcaId: string; codigoProduto: string; nome: string; dataCorte?: string | null },
    plantaId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      const marca = await manager.getRepository(Marca).findOne({ where: { id: input.marcaId, plantaId, ativo: true } });
      if (!marca) {
        throw new AdminModeloError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
      }
      const existe = await manager.getRepository(Modelo).findOne({
        where: { codigoProduto: input.codigoProduto, plantaId },
        select: { id: true },
      });
      if (existe) {
        throw new AdminModeloError(409, 'MODELO_DUPLICATE_CODE', 'Já existe um modelo com este código de produto.');
      }

      const modeloRepo = manager.getRepository(Modelo);
      const modelo = await modeloRepo.save(modeloRepo.create({
        plantaId,
        marcaId: input.marcaId,
        codigoProduto: input.codigoProduto,
        nome: input.nome,
        dataCorte: parseDateOnly(input.dataCorte),
        temporada: null,
        mfmReferenciaUrl: null,
        fichaTecnicaUrl: null,
        ativo: true,
      }));

      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId,
        ipAddress: auditoria.ipAddress ?? null,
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
        },
      });

      onCommit(async () => {
        await cacheService.del(`modelos:ativos:${plantaId}`);
      });

      return modelo;
    });
  }

  public async atualizarPrevisaoCorteModelo(
    modeloId: string,
    dataCorteInput: string,
    plantaId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager) => {
      await lockModelConfiguration(manager, modeloId);
      const repo = manager.getRepository(Modelo);
      const atual = await repo.findOne({ where: { id: modeloId, plantaId, ativo: true } });
      if (!atual) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado ou inativo.');
      }
      const ordem = await manager.getRepository(OrdemTeste).findOne({
        where: { modeloId: atual.id, plantaId },
        select: { id: true },
      });
      if (ordem) {
        throw new AdminModeloError(
          409,
          'MODEL_ALREADY_ORDERED',
          'A previsão de corte não pode ser alterada depois da criação da ordem.',
        );
      }

      const dataCorteAnterior = atual.dataCorte;
      const novaDataCorte = parseDateOnly(dataCorteInput);
      atual.dataCorte = novaDataCorte;
      const atualizado = await repo.save(atual);

      if (dataCorteAnterior?.getTime() !== novaDataCorte?.getTime()) {
        await registrarAuditoria(manager, {
          usuarioId: auditoria.usuarioId ?? null,
          plantaId,
          ipAddress: auditoria.ipAddress ?? null,
          acao: 'MODELO_PREVISAO_CORTE_ALTERADA',
          entidadeTipo: 'modelos',
          entidadeId: atualizado.id,
          dadosAnteriores: { dataCorte: dataCorteAnterior },
          dadosNovos: { dataCorte: novaDataCorte },
        });
      }

      return atualizado;
    });
  }

  public async listarModelosDisponiveis(plantaId: string): Promise<Modelo[]> {
    return AppDataSource.getRepository(Modelo)
      .createQueryBuilder('m')
      .where('m.ativo = :ativo', { ativo: true })
      .andWhere('m.plantaId = :plantaId', { plantaId })
      .andWhere('NOT EXISTS (SELECT 1 FROM erp_modelagem.ordens_teste ot WHERE ot.modelo_id = m.id AND ot.planta_id = :plantaId)', { plantaId })
      .leftJoinAndSelect('m.marca', 'marca')
      .orderBy('m.nome', 'ASC')
      .getMany();
  }

  public async listarTodosModelos(plantaId: string): Promise<ModeloCatalogoItem[]>;
  public async listarTodosModelos(
    plantaId: string,
    options: ListarTodosModelosOptions & { page: number } | ListarTodosModelosOptions & { limit: number },
  ): Promise<ListarTodosModelosPaginado>;
  public async listarTodosModelos(
    plantaId: string,
    options?: ListarTodosModelosOptions,
  ): Promise<ModeloCatalogoItem[] | ListarTodosModelosPaginado>;
  public async listarTodosModelos(
    plantaId: string,
    options?: ListarTodosModelosOptions,
  ): Promise<ModeloCatalogoItem[] | ListarTodosModelosPaginado> {
    const search = options?.search?.trim();
    const isPaginated = options?.page !== undefined || options?.limit !== undefined;
    const page = Math.max(1, Math.floor(options?.page ?? 1));
    const limit = Math.max(1, Math.min(200, Math.floor(options?.limit ?? 50)));

    const qb = AppDataSource.getRepository(Modelo)
      .createQueryBuilder('m')
      .where('m.plantaId = :plantaId', { plantaId })
      .leftJoinAndSelect('m.marca', 'marca')
      .orderBy('m.nome', 'ASC');

    if (search) {
      qb.andWhere(
        '(m.nome ILIKE :search OR m.codigoProduto ILIKE :search OR marca.nome ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    let items: Modelo[];
    let total: number;

    if (isPaginated) {
      [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    } else {
      items = await qb.getMany();
      total = items.length;
    }

    const countByModeloId = new Map<string, number>();
    if (items.length > 0) {
      const modeloIds = items.map((item) => item.id);
      const contagens = await AppDataSource.getRepository(Peca)
        .createQueryBuilder('p')
        .select('p.modelo_id', 'modeloId')
        .addSelect('COUNT(p.id)::int', 'total')
        .where('p.planta_id = :plantaId', { plantaId })
        .andWhere('p.modelo_id IN (:...modeloIds)', { modeloIds })
        .groupBy('p.modelo_id')
        .getRawMany<{ modeloId: string; total: number }>();

      for (const row of contagens) {
        countByModeloId.set(row.modeloId, Number(row.total) || 0);
      }
    }

    const data: ModeloCatalogoItem[] = items.map((modelo) =>
      Object.assign(modelo, { pecasCount: countByModeloId.get(modelo.id) ?? 0 }),
    );

    if (isPaginated) {
      return {
        data,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    }

    return data;
  }

  public async buscarModeloPorId(id: string, plantaId: string): Promise<Modelo> {
    const modelo = await AppDataSource.getRepository(Modelo).findOne({
      where: { id, plantaId },
      relations: { marca: true, pecas: { setorCorteOpcao: true, catalogoPeca: true }, rotas: { setor: true, planta: true } },
    });
    if (!modelo) {
      throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
    }
    return modelo;
  }

  public async criarModelo(
    input: {
      marcaId: string;
      codigoProduto: string;
      nome: string;
      dataCorte?: string | null;
      mfmReferenciaUrl?: string | null;
      fichaTecnicaUrl?: string | null;
      pecas: ModelPieceInput[];
    },
    plantaId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      const marca = await manager.getRepository(Marca).findOne({ where: { id: input.marcaId, plantaId, ativo: true } });
      if (!marca) {
        throw new AdminModeloError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
      }

      const existe = await manager.getRepository(Modelo).findOne({ where: { codigoProduto: input.codigoProduto, plantaId } });
      if (existe) {
        throw new AdminModeloError(409, 'MODELO_DUPLICATE_CODE', 'Já existe um modelo com este código de produto.');
      }

      const modeloRepo = manager.getRepository(Modelo);
      const modelo = await modeloRepo.save(modeloRepo.create({
        plantaId,
        marcaId: input.marcaId,
        codigoProduto: input.codigoProduto,
        nome: input.nome,
        temporada: null,
        dataCorte: parseDateOnly(input.dataCorte),
        mfmReferenciaUrl: input.mfmReferenciaUrl || null,
        fichaTecnicaUrl: input.fichaTecnicaUrl || null,
        ativo: true,
      }));

      const pecasSalvas = await saveModelPieces(manager, modelo.id, input.pecas, undefined, plantaId);
      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId,
        ipAddress: auditoria.ipAddress ?? null,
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

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${plantaId}:${modelo.id}`);
        await cacheService.del(`modelos:ativos:${plantaId}`);
      });

      return modelo;
    });
  }

  public async atualizarPecasModelo(
    modeloId: string,
    pecas: ModelPieceInput[],
    plantaId: string,
    auditoria: ContextoAuditoria,
  ) {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);
      const modelo = await manager.getRepository(Modelo).findOne({
        where: { id: modeloId, plantaId },
        select: { id: true, plantaId: true, ativo: true },
      });
      if (!modelo) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
      }
      if (!modelo.ativo) {
        throw new AdminModeloError(409, 'MODELO_INATIVO', 'Não é permitido alterar peças de um modelo inativo.');
      }
      const ordem = await manager.getRepository(OrdemTeste).findOne({
        where: { modeloId: modelo.id, plantaId },
        select: { id: true },
      });
      if (ordem) {
        throw new AdminModeloError(
          409,
          'MODEL_PIECES_MANAGED_BY_ORDER',
          'As peças deste modelo devem ser alteradas pela configuração da ordem na fila da Modelagem.',
        );
      }

      const result = await saveModelPieces(manager, modelo.id, pecas, { ...auditoria, plantaId }, plantaId);

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${plantaId}:${modelo.id}`);
        await cacheService.delByPattern(`rota:${modelo.id}:${plantaId}*`);
      });

      return result;
    });
  }

  public async atualizarModelo(
    modeloId: string,
    input: {
      marcaId?: string;
      codigoProduto?: string;
      nome?: string;
      dataCorte?: string | null;
      ativo?: boolean;
    },
    plantaId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);
      const repo = manager.getRepository(Modelo);
      const atual = await repo.findOne({ where: { id: modeloId, plantaId } });
      if (!atual) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
      }

      if (input.marcaId && input.marcaId !== atual.marcaId) {
        const marca = await manager.getRepository(Marca).findOne({
          where: { id: input.marcaId, plantaId, ativo: true },
        });
        if (!marca) {
          throw new AdminModeloError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
        }
      }

      if (input.codigoProduto && input.codigoProduto !== atual.codigoProduto) {
        const duplicado = await repo.findOne({
          where: { codigoProduto: input.codigoProduto, plantaId },
          select: { id: true },
        });
        if (duplicado && duplicado.id !== modeloId) {
          throw new AdminModeloError(
            409,
            'MODELO_DUPLICATE_CODE',
            'Já existe um modelo com este código de produto.',
          );
        }
      }

      const dadosAnteriores = {
        marcaId: atual.marcaId,
        codigoProduto: atual.codigoProduto,
        nome: atual.nome,
        dataCorte: atual.dataCorte,
        ativo: atual.ativo,
      };

      if (input.marcaId !== undefined) atual.marcaId = input.marcaId;
      if (input.codigoProduto !== undefined) atual.codigoProduto = input.codigoProduto;
      if (input.nome !== undefined) atual.nome = input.nome;
      if (input.dataCorte !== undefined) atual.dataCorte = parseDateOnly(input.dataCorte);
      if (input.ativo !== undefined) atual.ativo = input.ativo;

      const atualizado = await repo.save(atual);

      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId,
        ipAddress: auditoria.ipAddress ?? null,
        acao: 'MODELO_ATUALIZADO',
        entidadeTipo: 'modelos',
        entidadeId: atualizado.id,
        dadosAnteriores,
        dadosNovos: {
          marcaId: atualizado.marcaId,
          codigoProduto: atualizado.codigoProduto,
          nome: atualizado.nome,
          dataCorte: atualizado.dataCorte,
          ativo: atualizado.ativo,
        },
      });

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${plantaId}:${atualizado.id}`);
        await cacheService.del(`modelos:ativos:${plantaId}`);
        await cacheService.delByPattern(`rota:${atualizado.id}:${plantaId}*`);
      });

      return atualizado;
    });
  }

  public async inativarModelo(
    modeloId: string,
    plantaId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);
      const repo = manager.getRepository(Modelo);
      const atual = await repo.findOne({ where: { id: modeloId, plantaId } });
      if (!atual) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
      }

      if (!atual.ativo) {
        return atual;
      }

      const dadosAnteriores = {
        marcaId: atual.marcaId,
        codigoProduto: atual.codigoProduto,
        nome: atual.nome,
        ativo: atual.ativo,
      };

      atual.ativo = false;
      const inativado = await repo.save(atual);

      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId,
        ipAddress: auditoria.ipAddress ?? null,
        acao: 'MODELO_INATIVADO',
        entidadeTipo: 'modelos',
        entidadeId: inativado.id,
        dadosAnteriores,
        dadosNovos: {
          ativo: inativado.ativo,
        },
      });

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${plantaId}:${inativado.id}`);
        await cacheService.del(`modelos:ativos:${plantaId}`);
        await cacheService.delByPattern(`rota:${inativado.id}:${plantaId}*`);
      });

      return inativado;
    });
  }
}

export const adminModelosService = new AdminModelosService();

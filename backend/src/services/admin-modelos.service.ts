import { AppDataSource } from '../config/database';
import { Marca } from '../entities/Marca';
import { Modelo } from '../entities/Modelo';
import { OrdemTeste } from '../entities/OrdemTeste';
import { ModelPieceInput, saveModelPieces } from './model-pieces.service';
import { lockModelConfiguration } from './route-integrity.service';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';
import { parseDateOnly } from '../utils/date.utils';
import { runWithPostCommit } from '../utils/post-commit';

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
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager) => {
      const marca = await manager.getRepository(Marca).findOne({ where: { id: input.marcaId, ativo: true } });
      if (!marca) {
        throw new AdminModeloError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
      }
      const existe = await manager.getRepository(Modelo).findOne({
        where: { codigoProduto: input.codigoProduto },
        select: { id: true },
      });
      if (existe) {
        throw new AdminModeloError(409, 'MODELO_DUPLICATE_CODE', 'Já existe um modelo com este código de produto.');
      }

      const modeloRepo = manager.getRepository(Modelo);
      const modelo = await modeloRepo.save(modeloRepo.create({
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
        plantaId: null,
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

      return modelo;
    });
  }

  public async atualizarPrevisaoCorteModelo(
    modeloId: string,
    dataCorteInput: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager) => {
      await lockModelConfiguration(manager, modeloId);
      const repo = manager.getRepository(Modelo);
      const atual = await repo.findOne({ where: { id: modeloId, ativo: true } });
      if (!atual) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado ou inativo.');
      }
      const ordem = await manager.getRepository(OrdemTeste).findOne({
        where: { modeloId: atual.id },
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
          plantaId: null,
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

  public async listarModelosDisponiveis(): Promise<Modelo[]> {
    return AppDataSource.getRepository(Modelo)
      .createQueryBuilder('m')
      .where('m.ativo = :ativo', { ativo: true })
      .andWhere('NOT EXISTS (SELECT 1 FROM erp_modelagem.ordens_teste ot WHERE ot.modelo_id = m.id)')
      .leftJoinAndSelect('m.marca', 'marca')
      .orderBy('m.nome', 'ASC')
      .getMany();
  }

  public async listarTodosModelos(): Promise<Modelo[]> {
    return AppDataSource.getRepository(Modelo)
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.marca', 'marca')
      .leftJoinAndSelect('m.pecas', 'pecas')
      .orderBy('m.nome', 'ASC')
      .getMany();
  }

  public async buscarModeloPorId(id: string): Promise<Modelo> {
    const modelo = await AppDataSource.getRepository(Modelo).findOne({
      where: { id },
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
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      const marca = await manager.getRepository(Marca).findOne({ where: { id: input.marcaId, ativo: true } });
      if (!marca) {
        throw new AdminModeloError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
      }

      const existe = await manager.getRepository(Modelo).findOne({ where: { codigoProduto: input.codigoProduto } });
      if (existe) {
        throw new AdminModeloError(409, 'MODELO_DUPLICATE_CODE', 'Já existe um modelo com este código de produto.');
      }

      const modeloRepo = manager.getRepository(Modelo);
      const modelo = await modeloRepo.save(modeloRepo.create({
        marcaId: input.marcaId,
        codigoProduto: input.codigoProduto,
        nome: input.nome,
        temporada: null,
        dataCorte: parseDateOnly(input.dataCorte),
        mfmReferenciaUrl: input.mfmReferenciaUrl || null,
        fichaTecnicaUrl: input.fichaTecnicaUrl || null,
        ativo: true,
      }));

      const pecasSalvas = await saveModelPieces(manager, modelo.id, input.pecas);
      await registrarAuditoria(manager, {
        usuarioId: auditoria.usuarioId ?? null,
        plantaId: null,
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
        await cacheService.del(`pecas:modelo:${modelo.id}`);
      });

      return modelo;
    });
  }

  public async atualizarPecasModelo(
    modeloId: string,
    pecas: ModelPieceInput[],
    auditoria: ContextoAuditoria,
  ) {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);
      const modelo = await manager.getRepository(Modelo).findOne({
        where: { id: modeloId },
        select: { id: true },
      });
      if (!modelo) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
      }
      const ordem = await manager.getRepository(OrdemTeste).findOne({
        where: { modeloId: modelo.id },
        select: { id: true },
      });
      if (ordem) {
        throw new AdminModeloError(
          409,
          'MODEL_PIECES_MANAGED_BY_ORDER',
          'As peças deste modelo devem ser alteradas pela configuração da ordem na fila da Modelagem.',
        );
      }

      const result = await saveModelPieces(manager, modelo.id, pecas, auditoria);

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${modelo.id}`);
        await cacheService.delByPattern(`rota:${modelo.id}:*`);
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
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);
      const repo = manager.getRepository(Modelo);
      const atual = await repo.findOne({ where: { id: modeloId } });
      if (!atual) {
        throw new AdminModeloError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado.');
      }

      if (input.marcaId && input.marcaId !== atual.marcaId) {
        const marca = await manager.getRepository(Marca).findOne({
          where: { id: input.marcaId, ativo: true },
        });
        if (!marca) {
          throw new AdminModeloError(404, 'MARCA_NOT_FOUND', 'Marca não encontrada ou inativa.');
        }
      }

      if (input.codigoProduto && input.codigoProduto !== atual.codigoProduto) {
        const duplicado = await repo.findOne({
          where: { codigoProduto: input.codigoProduto },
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
        plantaId: null,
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
        await cacheService.del(`pecas:modelo:${atualizado.id}`);
        await cacheService.delByPattern(`rota:${atualizado.id}:*`);
      });

      return atualizado;
    });
  }

  public async inativarModelo(
    modeloId: string,
    auditoria: ContextoAuditoria,
  ): Promise<Modelo> {
    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, modeloId);
      const repo = manager.getRepository(Modelo);
      const atual = await repo.findOne({ where: { id: modeloId } });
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
        plantaId: null,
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
        await cacheService.del(`pecas:modelo:${inativado.id}`);
        await cacheService.delByPattern(`rota:${inativado.id}:*`);
      });

      return inativado;
    });
  }
}

export const adminModelosService = new AdminModelosService();

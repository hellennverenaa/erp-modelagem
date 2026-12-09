import { In, Not } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Marca } from '../entities/Marca';
import { Modelo } from '../entities/Modelo';
import { ChecklistTemplate } from '../entities/ChecklistTemplate';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { DossieModelo } from '../entities/DossieModelo';
import { Rastreamento } from '../entities/Rastreamento';
import { Checklist } from '../entities/Checklist';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';

const STATUS_ORDEM_ENCERRADA = [
  OrdemTesteStatus.APROVADO,
  OrdemTesteStatus.REPROVADO,
  OrdemTesteStatus.LIBERADO_PRODUCAO,
];

export class MarcaServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code: string = 'MARCA_ERROR'
  ) {
    super(message);
    this.name = 'MarcaServiceError';
  }
}

export class MarcaService {
  private static readonly HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

  public static normalizarNome(nome: string): string {
    return nome.trim().replace(/\s+/g, ' ');
  }

  public static nomesIguais(a: string, b: string): boolean {
    return this.normalizarNome(a).toLocaleLowerCase('pt-BR') === this.normalizarNome(b).toLocaleLowerCase('pt-BR');
  }

  public static normalizarCorHex(corHex?: string | null): string | null {
    if (corHex === undefined || corHex === null) return null;
    const trimmed = corHex.trim();
    if (trimmed === '') return null;
    if (!this.HEX_COLOR_REGEX.test(trimmed)) {
      throw new MarcaServiceError(
        'Informe uma cor hexadecimal válida no formato #RRGGBB.',
        400,
        'MARCA_INVALID_COLOR',
      );
    }
    return trimmed.toLowerCase();
  }

  /**
   * Lista marcas cadastradas na unidade informada.
   */
  public static async listarMarcas(plantaId: string, apenasAtivas = false): Promise<Marca[]> {
    const marcaRepo = AppDataSource.getRepository(Marca);
    return await marcaRepo.find({
      where: apenasAtivas ? { plantaId, ativo: true } : { plantaId },
      order: { nome: 'ASC' },
    });
  }

  /**
   * Cria uma nova marca com verificação case-insensitive de duplicidade na unidade dentro da transação.
   */
  public static async criarMarca(
    nomeRaw: string,
    plantaId: string,
    auditoria?: ContextoAuditoria,
    corHexRaw?: string | null,
  ): Promise<Marca> {
    const nome = this.normalizarNome(nomeRaw);
    const corHex = this.normalizarCorHex(corHexRaw);
    return await AppDataSource.transaction(async (manager) => {
      const marcaRepo = manager.getRepository(Marca);
      const existentes = await marcaRepo.find({
        where: { plantaId },
        select: { id: true, nome: true },
      });

      if (existentes.some((m) => this.nomesIguais(m.nome, nome))) {
        throw new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME');
      }

      const marca = marcaRepo.create({ nome, plantaId, corHex, ativo: true });
      let salva: Marca;
      try {
        salva = await marcaRepo.save(marca);
      } catch (err: any) {
        const pgCode = err?.code ?? err?.driverError?.code;
        if (pgCode === '23505') {
          throw new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME');
        }
        throw err;
      }

      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? null,
        plantaId: auditoria?.plantaId ?? plantaId,
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'MARCA_CRIADA',
        entidadeTipo: 'marcas',
        entidadeId: salva.id,
        dadosAnteriores: null,
        dadosNovos: {
          nome: salva.nome,
          corHex: salva.corHex ?? null,
          ativo: salva.ativo,
          descricao: `Marca "${salva.nome}" cadastrada.`,
        },
      });
      return salva;
    });
  }

  /**
   * Atualiza dados de uma marca existente (nome, cor ou ativação) dentro da unidade.
   */
  public static async atualizarMarca(
    id: string,
    dados: { nome?: string; ativo?: boolean; corHex?: string | null },
    plantaId: string,
    auditoria?: ContextoAuditoria,
  ): Promise<Marca> {
    const salva = await AppDataSource.transaction(async (manager) => {
      const marcaRepo = manager.getRepository(Marca);
      const marca = await marcaRepo.findOne({ where: { id, plantaId } });
      if (!marca) {
        throw new MarcaServiceError('Marca não encontrada.', 404, 'MARCA_NOT_FOUND');
      }

      const dadosAnteriores = {
        nome: marca.nome,
        corHex: marca.corHex ?? null,
        ativo: marca.ativo,
      };

      if (dados.nome !== undefined) {
        const nome = this.normalizarNome(dados.nome);
        const existentes = await marcaRepo.find({
          where: { plantaId },
          select: { id: true, nome: true },
        });
        if (existentes.some((outra) => outra.id !== marca.id && this.nomesIguais(outra.nome, nome))) {
          throw new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME');
        }
        marca.nome = nome;
      }

      if (dados.corHex !== undefined) {
        marca.corHex = this.normalizarCorHex(dados.corHex);
      }

      if (dados.ativo !== undefined) {
        marca.ativo = dados.ativo;
      }

      const dadosNovos = {
        nome: marca.nome,
        corHex: marca.corHex ?? null,
        ativo: marca.ativo,
      };

      let salva: Marca;
      try {
        salva = await marcaRepo.save(marca);
      } catch (err: any) {
        const pgCode = err?.code ?? err?.driverError?.code;
        if (pgCode === '23505') {
          throw new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME');
        }
        throw err;
      }

      if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosNovos)) {
        const inativada = dados.ativo === false && dadosAnteriores.ativo;
        await registrarAuditoria(manager, {
          usuarioId: auditoria?.usuarioId ?? null,
          plantaId: auditoria?.plantaId ?? plantaId,
          ipAddress: auditoria?.ipAddress ?? null,
          acao: inativada ? 'MARCA_INATIVADA' : 'MARCA_ATUALIZADA',
          entidadeTipo: 'marcas',
          entidadeId: salva.id,
          dadosAnteriores,
          dadosNovos: {
            ...dadosNovos,
            descricao: inativada
              ? `Marca "${salva.nome}" inativada.`
              : `Marca "${salva.nome}" atualizada.`,
          },
        });
      }
      return salva;
    });

    await cacheService.del(`modelos:ativos:${plantaId}`);
    return salva;
  }

  /**
   * Exclui uma marca da unidade caso não possua modelos ou templates ativos vinculados.
   * Modelos/templates inativos sem ordens de teste ou histórico são limpos em transação antes da exclusão.
   */
  public static async excluirMarca(
    id: string,
    plantaId: string,
    auditoria?: ContextoAuditoria,
  ): Promise<{ id: string; nome: string }> {
    return await AppDataSource.transaction(async (manager) => {
      const marcaRepo = manager.getRepository(Marca);
      const marca = await marcaRepo.findOne({ where: { id, plantaId } });
      if (!marca) {
        throw new MarcaServiceError('Marca não encontrada.', 404, 'MARCA_NOT_FOUND');
      }

      const modeloRepo = manager.getRepository(Modelo);
      const templateRepo = manager.getRepository(ChecklistTemplate);

      const [modelosAtivos, templatesAtivos] = await Promise.all([
        modeloRepo.count({ where: { marcaId: id, plantaId, ativo: true } }),
        templateRepo.count({ where: { marcaId: id, plantaId, ativo: true } }),
      ]);

      if (modelosAtivos > 0) {
        throw new MarcaServiceError(
          modelosAtivos === 1
            ? 'Existe 1 modelo ativo usando esta marca. Inative-a ou altere o modelo antes de excluir.'
            : `Existem ${modelosAtivos} modelos ativos usando esta marca. Inative-a ou altere os modelos antes de excluir.`,
          409,
          'MARCA_IN_USE',
        );
      }

      if (templatesAtivos > 0) {
        throw new MarcaServiceError(
          templatesAtivos === 1
            ? 'Existe 1 template de checklist ativo usando esta marca. Inative-a ou altere o template antes de excluir.'
            : `Existem ${templatesAtivos} templates de checklist ativos usando esta marca. Inative-a ou altere os templates antes de excluir.`,
          409,
          'MARCA_IN_USE',
        );
      }

      const modelosInativos = await modeloRepo.find({
        where: { marcaId: id, ativo: false },
        select: { id: true },
      });
      const modeloIdsInativos = modelosInativos.map((m) => m.id);

      let modelosInativosRemovidos = 0;
      if (modeloIdsInativos.length > 0) {
        const ordemRepo = manager.getRepository(OrdemTeste);
        const [ordensAtivasCount, ordensHistoricasCount, dossiesCount] = await Promise.all([
          ordemRepo.count({
            where: {
              modeloId: In(modeloIdsInativos),
              status: Not(In(STATUS_ORDEM_ENCERRADA)),
            },
          }),
          ordemRepo.count({ where: { modeloId: In(modeloIdsInativos) } }),
          manager.getRepository(DossieModelo).count({ where: { modeloId: In(modeloIdsInativos) } }),
        ]);

        if (ordensAtivasCount > 0) {
          throw new MarcaServiceError(
            ordensAtivasCount === 1
              ? 'Existe 1 ordem de teste ativa vinculada a modelos desta marca. Conclua a ordem ou inative a marca.'
              : `Existem ${ordensAtivasCount} ordens de teste ativas vinculadas a modelos desta marca. Conclua as ordens ou inative a marca.`,
            409,
            'MARCA_IN_USE',
          );
        }

        if (ordensHistoricasCount > 0 || dossiesCount > 0) {
          throw new MarcaServiceError(
            'Existem modelos com histórico de ordens ou dossiês vinculados a esta marca. Inative-a em vez de excluir.',
            409,
            'MARCA_IN_USE',
          );
        }

        const pecaRepo = manager.getRepository(Peca);
        const pecasInativas = await pecaRepo.find({
          where: { modeloId: In(modeloIdsInativos) },
          select: { id: true },
        });
        const pecaIds = pecasInativas.map((p) => p.id);

        if (pecaIds.length > 0) {
          const rastreamentosCount = await manager
            .getRepository(Rastreamento)
            .count({ where: { pecaId: In(pecaIds) } });
          if (rastreamentosCount > 0) {
            throw new MarcaServiceError(
              'Existem peças com rastreamentos registrados vinculadas a modelos desta marca. Inative-a em vez de excluir.',
              409,
              'MARCA_IN_USE',
            );
          }
          await pecaRepo.delete({ id: In(pecaIds) });
        }

        await modeloRepo.delete({ id: In(modeloIdsInativos) });
        modelosInativosRemovidos = modeloIdsInativos.length;
      }

      const templatesInativos = await templateRepo.find({
        where: { marcaId: id, ativo: false },
        select: { id: true },
      });
      const templateIdsInativos = templatesInativos.map((t) => t.id);

      let templatesInativosRemovidos = 0;
      if (templateIdsInativos.length > 0) {
        const checklistsCount = await manager
          .getRepository(Checklist)
          .count({ where: { templateId: In(templateIdsInativos) } });
        if (checklistsCount > 0) {
          throw new MarcaServiceError(
            'Existem checklists registrados vinculados a templates desta marca. Inative-a em vez de excluir.',
            409,
            'MARCA_IN_USE',
          );
        }
        await templateRepo.delete({ id: In(templateIdsInativos) });
        templatesInativosRemovidos = templateIdsInativos.length;
      }

      try {
        await marcaRepo.delete({ id: marca.id });
      } catch (err: any) {
        if (err?.code === '23503') {
          throw new MarcaServiceError(
            `A marca "${marca.nome}" ainda possui registros vinculados no banco. Inative-a em vez de excluir.`,
            409,
            'MARCA_IN_USE',
          );
        }
        throw err;
      }

      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? null,
        plantaId: auditoria?.plantaId ?? plantaId,
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'MARCA_EXCLUIDA',
        entidadeTipo: 'marcas',
        entidadeId: marca.id,
        dadosAnteriores: { nome: marca.nome, ativo: marca.ativo },
        dadosNovos: {
          excluida: true,
          modelosInativosRemovidos,
          templatesInativosRemovidos,
          descricao: `Marca "${marca.nome}" excluída.`,
        },
      });

      return { id: marca.id, nome: marca.nome };
    });
  }
}

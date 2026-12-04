import { AppDataSource } from '../config/database';
import { Marca } from '../entities/Marca';
import { Modelo } from '../entities/Modelo';
import { ChecklistTemplate } from '../entities/ChecklistTemplate';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';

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
  public static normalizarNome(nome: string): string {
    return nome.trim().replace(/\s+/g, ' ');
  }

  public static nomesIguais(a: string, b: string): boolean {
    return this.normalizarNome(a).toLocaleLowerCase('pt-BR') === this.normalizarNome(b).toLocaleLowerCase('pt-BR');
  }

  /**
   * Lista marcas cadastradas.
   */
  public static async listarMarcas(apenasAtivas = false): Promise<Marca[]> {
    const marcaRepo = AppDataSource.getRepository(Marca);
    return await marcaRepo.find({
      where: apenasAtivas ? { ativo: true } : {},
      order: { nome: 'ASC' },
    });
  }

  /**
   * Cria uma nova marca com verificação case-insensitive de duplicidade.
   */
  public static async criarMarca(nomeRaw: string, auditoria?: ContextoAuditoria): Promise<Marca> {
    const nome = this.normalizarNome(nomeRaw);
    const marcaRepo = AppDataSource.getRepository(Marca);
    const existentes = await marcaRepo.find({ select: { id: true, nome: true } });

    if (existentes.some((m) => this.nomesIguais(m.nome, nome))) {
      throw new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME');
    }

    const marca = marcaRepo.create({ nome, ativo: true });
    return await AppDataSource.transaction(async (manager) => {
      const salva = await manager.getRepository(Marca).save(marca);
      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? null,
        plantaId: auditoria?.plantaId ?? null,
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'MARCA_CRIADA',
        entidadeTipo: 'marcas',
        entidadeId: salva.id,
        dadosAnteriores: null,
        dadosNovos: {
          nome: salva.nome,
          ativo: salva.ativo,
          descricao: `Marca "${salva.nome}" cadastrada.`,
        },
      });
      return salva;
    });
  }

  /**
   * Atualiza dados de uma marca existente (nome ou ativação).
   */
  public static async atualizarMarca(
    id: string,
    dados: { nome?: string; ativo?: boolean },
    auditoria?: ContextoAuditoria,
  ): Promise<Marca> {
    const marcaRepo = AppDataSource.getRepository(Marca);
    const marca = await marcaRepo.findOne({ where: { id } });
    if (!marca) {
      throw new MarcaServiceError('Marca não encontrada.', 404, 'MARCA_NOT_FOUND');
    }

    const dadosAnteriores = { nome: marca.nome, ativo: marca.ativo };

    if (dados.nome !== undefined) {
      const nome = this.normalizarNome(dados.nome);
      const existentes = await marcaRepo.find({ select: { id: true, nome: true } });
      if (existentes.some((outra) => outra.id !== marca.id && this.nomesIguais(outra.nome, nome))) {
        throw new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME');
      }
      marca.nome = nome;
    }

    if (dados.ativo !== undefined) {
      marca.ativo = dados.ativo;
    }

    const dadosNovos = { nome: marca.nome, ativo: marca.ativo };

    return await AppDataSource.transaction(async (manager) => {
      const salva = await manager.getRepository(Marca).save(marca);
      if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosNovos)) {
        const inativada = dados.ativo === false && dadosAnteriores.ativo;
        await registrarAuditoria(manager, {
          usuarioId: auditoria?.usuarioId ?? null,
          plantaId: auditoria?.plantaId ?? null,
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
  }

  /**
   * Exclui uma marca caso não possua modelos ou templates vinculados, gravando auditoria.
   */
  public static async excluirMarca(
    id: string,
    auditoria?: ContextoAuditoria,
  ): Promise<{ id: string; nome: string }> {
    return await AppDataSource.transaction(async (manager) => {
      const marcaRepo = manager.getRepository(Marca);
      const marca = await marcaRepo.findOne({ where: { id } });
      if (!marca) {
        throw new MarcaServiceError('Marca não encontrada.', 404, 'MARCA_NOT_FOUND');
      }

      const [modelosCount, templatesCount] = await Promise.all([
        manager.getRepository(Modelo).count({ where: { marcaId: id } }),
        manager.getRepository(ChecklistTemplate).count({ where: { marcaId: id } }),
      ]);

      const vinculos: string[] = [];
      if (modelosCount > 0) vinculos.push(`${modelosCount} modelo(s)`);
      if (templatesCount > 0) vinculos.push(`${templatesCount} template(s) de checklist`);

      if (vinculos.length > 0) {
        throw new MarcaServiceError(
          `Não é possível excluir a marca "${marca.nome}" porque ela está vinculada a ${vinculos.join(', ')}. Inative a marca em vez de excluir.`,
          409,
          'MARCA_IN_USE',
        );
      }

      try {
        await marcaRepo.delete({ id: marca.id });
      } catch (err: any) {
        if (err?.code === '23503') {
          throw new MarcaServiceError(
            `Não é possível excluir a marca "${marca.nome}" porque ela está vinculada a registros existentes. Inative a marca em vez de excluir.`,
            409,
            'MARCA_IN_USE',
          );
        }
        throw err;
      }

      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? null,
        plantaId: auditoria?.plantaId ?? null,
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'MARCA_EXCLUIDA',
        entidadeTipo: 'marcas',
        entidadeId: marca.id,
        dadosAnteriores: { nome: marca.nome, ativo: marca.ativo },
        dadosNovos: {
          excluida: true,
          descricao: `Marca "${marca.nome}" excluída.`,
        },
      });

      return { id: marca.id, nome: marca.nome };
    });
  }
}

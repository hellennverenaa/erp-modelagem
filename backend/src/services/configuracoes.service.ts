import { AppDataSource } from '../config/database';
import { ConfiguracaoSistema, TipoConfiguracao, EscopoConfiguracao } from '../entities/ConfiguracaoSistema';
import { ConfiguracaoHistorico } from '../entities/ConfiguracaoHistorico';
import { ConfigCategoria } from '../entities/ConfigCategoria';
import { ConfigOpcao } from '../entities/ConfigOpcao';

export interface AtualizarConfiguracaoDTO {
  valor: any;
  justificativa?: string;
}

export interface ContextoUsuarioOperador {
  id: string;
  nome: string;
  usuario?: string;
}

export interface FiltrosConfiguracao {
  categoria?: string;
  escopo?: EscopoConfiguracao;
  escopoId?: string;
  apenasAtivos?: boolean;
}

export class ConfiguracaoNaoEncontradaError extends Error {
  constructor(chave: string) {
    super(`Configuração com a chave '${chave}' não encontrada.`);
    this.name = 'ConfiguracaoNaoEncontradaError';
  }
}

export class ConfiguracaoNaoEditavelError extends Error {
  constructor(chave: string) {
    super(`A configuração '${chave}' é protegida pelo sistema e não pode ser alterada via interface administrativa.`);
    this.name = 'ConfiguracaoNaoEditavelError';
  }
}

export class ValorConfiguracaoInvalidoError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ValorConfiguracaoInvalidoError';
  }
}

export class ConfiguracoesService {
  private get configRepo() {
    return AppDataSource.getRepository(ConfiguracaoSistema);
  }

  private get historicoRepo() {
    return AppDataSource.getRepository(ConfiguracaoHistorico);
  }

  /**
   * Lista todas as configurações cadastradas com filtros opcionais.
   */
  public async listar(filtros: FiltrosConfiguracao = {}): Promise<ConfiguracaoSistema[]> {
    const qb = this.configRepo.createQueryBuilder('c');

    if (filtros.apenasAtivos !== false) {
      qb.andWhere('c.ativo = true');
    }

    if (filtros.categoria) {
      qb.andWhere('c.categoria = :categoria', { categoria: filtros.categoria });
    }

    if (filtros.escopo) {
      qb.andWhere('c.escopo = :escopo', { escopo: filtros.escopo });
    }

    if (filtros.escopoId) {
      qb.andWhere('c.escopoId = :escopoId', { escopoId: filtros.escopoId });
    }

    qb.orderBy('c.categoria', 'ASC').addOrderBy('c.chave', 'ASC');

    return qb.getMany();
  }

  /**
   * Obtém uma configuração aplicando resolução hierárquica de escopo:
   * Setor -> Planta -> Global.
   */
  public async obterPorChave(
    chave: string,
    escopo?: { plantaId?: string; setorId?: string }
  ): Promise<ConfiguracaoSistema> {
    const chaveNormalizada = chave.trim().toUpperCase();

    // 1. Tenta escopo de Setor específico se informado
    if (escopo?.setorId) {
      const configSetor = await this.configRepo.findOne({
        where: { chave: chaveNormalizada, escopo: 'setor', escopoId: escopo.setorId, ativo: true },
      });
      if (configSetor) return configSetor;
    }

    // 2. Tenta escopo de Planta específica se informado
    if (escopo?.plantaId) {
      const configPlanta = await this.configRepo.findOne({
        where: { chave: chaveNormalizada, escopo: 'planta', escopoId: escopo.plantaId, ativo: true },
      });
      if (configPlanta) return configPlanta;
    }

    // 3. Fallback para escopo Global
    const configGlobal = await this.configRepo.findOne({
      where: { chave: chaveNormalizada, escopo: 'global', ativo: true },
    });

    if (!configGlobal) {
      throw new ConfiguracaoNaoEncontradaError(chaveNormalizada);
    }

    return configGlobal;
  }

  /**
   * Valida e converte o valor submetido conforme o tipo da configuração.
   */
  public validarEConverterValor(tipo: TipoConfiguracao, valorBruto: any): any {
    if (valorBruto === undefined || valorBruto === null) {
      throw new ValorConfiguracaoInvalidoError('O valor da configuração não pode ser nulo ou indefinido.');
    }

    switch (tipo) {
      case 'number': {
        const num = Number(valorBruto);
        if (isNaN(num)) {
          throw new ValorConfiguracaoInvalidoError(`Valor '${valorBruto}' é inválido para o tipo numérico.`);
        }
        return num;
      }

      case 'boolean': {
        if (typeof valorBruto === 'boolean') return valorBruto;
        if (String(valorBruto).toLowerCase() === 'true') return true;
        if (String(valorBruto).toLowerCase() === 'false') return false;
        throw new ValorConfiguracaoInvalidoError(`Valor '${valorBruto}' é inválido para o tipo booleano.`);
      }

      case 'string':
        return String(valorBruto);

      case 'json': {
        if (typeof valorBruto === 'object') return valorBruto;
        try {
          return JSON.parse(String(valorBruto));
        } catch {
          throw new ValorConfiguracaoInvalidoError('O valor fornecido não é um JSON válido.');
        }
      }

      default:
        return valorBruto;
    }
  }

  /**
   * Atualiza o valor de uma configuração em transação, registrando histórico e versão.
   */
  public async atualizar(
    chave: string,
    dto: AtualizarConfiguracaoDTO,
    usuario: ContextoUsuarioOperador
  ): Promise<ConfiguracaoSistema> {
    const chaveNormalizada = chave.trim().toUpperCase();

    const config = await this.configRepo.findOne({ where: { chave: chaveNormalizada } });
    if (!config) {
      throw new ConfiguracaoNaoEncontradaError(chaveNormalizada);
    }

    if (!config.editavel) {
      throw new ConfiguracaoNaoEditavelError(chaveNormalizada);
    }

    const valorConvertido = this.validarEConverterValor(config.tipo, dto.valor);
    const valorAnterior = config.valorJson;

    // Se o valor for idêntico, retorna sem disparar histórico redundante
    if (JSON.stringify(valorAnterior) === JSON.stringify(valorConvertido)) {
      return config;
    }

    return AppDataSource.transaction(async (manager) => {
      const configTxRepo = manager.getRepository(ConfiguracaoSistema);
      const historicoTxRepo = manager.getRepository(ConfiguracaoHistorico);

      // 1. Grava o histórico da alteração
      const historico = historicoTxRepo.create({
        configuracaoId: config.id,
        valorAnterior,
        valorNovo: valorConvertido,
        usuarioId: usuario.id,
        usuarioNome: usuario.nome || usuario.usuario || 'Usuário do Sistema',
        justificativa: dto.justificativa?.trim() || null,
      });
      await historicoTxRepo.save(historico);

      // 2. Atualiza a configuração e incrementa a versão
      config.valorJson = valorConvertido;
      config.versao += 1;
      config.atualizadoPorId = usuario.id;
      config.updatedAt = new Date();

      return configTxRepo.save(config);
    });
  }

  /**
   * Consulta o histórico de alterações de uma configuração.
   */
  public async obterHistorico(configuracaoIdOuChave: string): Promise<ConfiguracaoHistorico[]> {
    let configuracaoId = configuracaoIdOuChave;

    // Se não for UUID, busca o ID a partir da chave
    if (!/^[0-9a-f-]{36}$/i.test(configuracaoIdOuChave)) {
      const config = await this.configRepo.findOne({
        where: { chave: configuracaoIdOuChave.trim().toUpperCase() },
        select: { id: true },
      });
      if (!config) throw new ConfiguracaoNaoEncontradaError(configuracaoIdOuChave);
      configuracaoId = config.id;
    }

    return this.historicoRepo.find({
      where: { configuracaoId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Lista o histórico recente global de alterações de configurações.
   */
  public async listarHistoricoRecente(limite = 50): Promise<ConfiguracaoHistorico[]> {
    return this.historicoRepo.find({
      relations: { configuracao: true },
      order: { createdAt: 'DESC' },
      take: Math.min(limite, 100),
    });
  }

  /**
   * Lista todas as categorias e suas respectivas opções ativas/inativas.
   */
  public async listarCategoriasComOpcoes(): Promise<ConfigCategoria[]> {
    const catRepo = AppDataSource.getRepository(ConfigCategoria);
    return catRepo.find({
      relations: { opcoes: true },
      order: {
        nomeExibicao: 'ASC',
      },
    });
  }

  /**
   * Cria uma nova opção de configuração vinculada a uma categoria.
   */
  public async criarOpcao(
    categoriaIdOuSlug: string,
    dados: { valor: string; label: string; ordem?: number }
  ): Promise<ConfigOpcao> {
    const catRepo = AppDataSource.getRepository(ConfigCategoria);
    const opcaoRepo = AppDataSource.getRepository(ConfigOpcao);

    let categoria = await catRepo.findOne({ where: { slug: categoriaIdOuSlug } });
    if (!categoria && /^[0-9a-f-]{36}$/i.test(categoriaIdOuSlug)) {
      categoria = await catRepo.findOne({ where: { id: categoriaIdOuSlug } });
    }

    if (!categoria) {
      throw new Error(`Categoria '${categoriaIdOuSlug}' não encontrada.`);
    }

    const ordem = dados.ordem ?? ((await opcaoRepo.count({ where: { categoriaId: categoria.id } })) + 1);

    const novaOpcao = opcaoRepo.create({
      categoriaId: categoria.id,
      valor: dados.valor.trim(),
      label: dados.label.trim(),
      ordem,
      ativo: true,
    });

    return opcaoRepo.save(novaOpcao);
  }

  /**
   * Atualiza ou alterna status de uma opção de catálogo.
   */
  public async atualizarOpcao(
    id: string,
    dados: { label?: string; ativo?: boolean; ordem?: number }
  ): Promise<ConfigOpcao> {
    const opcaoRepo = AppDataSource.getRepository(ConfigOpcao);
    const opcao = await opcaoRepo.findOne({ where: { id } });
    if (!opcao) {
      throw new Error(`Opção com ID '${id}' não encontrada.`);
    }

    if (dados.label !== undefined) opcao.label = dados.label.trim();
    if (dados.ativo !== undefined) opcao.ativo = dados.ativo;
    if (dados.ordem !== undefined) opcao.ordem = dados.ordem;

    return opcaoRepo.save(opcao);
  }
}

export const configuracoesService = new ConfiguracoesService();

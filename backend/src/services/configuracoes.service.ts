import { In, Not } from 'typeorm';
import { AppDataSource } from '../config/database';
import { ConfiguracaoSistema, TipoConfiguracao, EscopoConfiguracao } from '../entities/ConfiguracaoSistema';
import { ConfiguracaoHistorico } from '../entities/ConfiguracaoHistorico';
import { ConfigCategoria } from '../entities/ConfigCategoria';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Setor } from '../entities/Setor';
import { Peca } from '../entities/Peca';
import { ChecklistTemplate } from '../entities/ChecklistTemplate';
import { CatalogoItemChecklist } from '../entities/CatalogoItemChecklist';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Checklist } from '../entities/Checklist';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { assertPlantaScopeMatch, PlantaScopeError } from '../middlewares/planta-scope';

const STATUS_ORDEM_ENCERRADA = [
  OrdemTesteStatus.APROVADO,
  OrdemTesteStatus.REPROVADO,
  OrdemTesteStatus.LIBERADO_PRODUCAO,
];

export class ConfigOpcaoError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code: string = 'CONFIG_OPCAO_ERROR',
  ) {
    super(message);
    this.name = 'ConfigOpcaoError';
  }
}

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

export interface EscopoConfiguracoesContexto {
  plantaId?: string | null;
  acessoTodasPlantas?: boolean;
}

export class ConfiguracoesService {
  private get configRepo() {
    return AppDataSource.getRepository(ConfiguracaoSistema);
  }

  private get historicoRepo() {
    return AppDataSource.getRepository(ConfiguracaoHistorico);
  }

  /**
   * Lista todas as configurações cadastradas com filtros opcionais e isolamento por planta.
   */
  public async listar(
    filtros: FiltrosConfiguracao = {},
    scope?: EscopoConfiguracoesContexto,
  ): Promise<ConfiguracaoSistema[]> {
    const qb = this.configRepo.createQueryBuilder('c');

    if (scope && !scope.acessoTodasPlantas) {
      if (!scope.plantaId) {
        throw new PlantaScopeError('Usuário sem planta associada.');
      }
      if (filtros.escopo === 'planta' && filtros.escopoId && filtros.escopoId !== scope.plantaId) {
        throw new PlantaScopeError('Acesso negado: configurações pertencem a outra unidade.');
      }
      if (filtros.escopo === 'setor' && filtros.escopoId) {
        const setorFiltro = await AppDataSource.getRepository(Setor).findOne({
          where: { id: filtros.escopoId },
          select: { id: true, plantaId: true },
        });
        if (!setorFiltro || setorFiltro.plantaId !== scope.plantaId) {
          throw new PlantaScopeError('Acesso negado: setor pertence a outra unidade.');
        }
      }
      qb.andWhere('c.plantaId = :plantaId', { plantaId: scope.plantaId });
    }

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
        where: {
          chave: chaveNormalizada,
          escopo: 'setor',
          escopoId: escopo.setorId,
          ...(escopo.plantaId ? { plantaId: escopo.plantaId } : {}),
          ativo: true,
        },
      });
      if (configSetor) return configSetor;
    }

    // 2. Tenta escopo de Planta específica se informado
    if (escopo?.plantaId) {
      const configPlanta = await this.configRepo.findOne({
        where: { chave: chaveNormalizada, escopo: 'planta', escopoId: escopo.plantaId, plantaId: escopo.plantaId, ativo: true },
      });
      if (configPlanta) return configPlanta;
    }

    // 3. Fallback para escopo Global dentro da mesma planta
    const configGlobal = await this.configRepo.findOne({
      where: {
        chave: chaveNormalizada,
        escopo: 'global',
        ...(escopo?.plantaId ? { plantaId: escopo.plantaId } : {}),
        ativo: true,
      },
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
    usuario: ContextoUsuarioOperador,
    auditoria?: ContextoAuditoria,
    scope?: EscopoConfiguracoesContexto,
  ): Promise<ConfiguracaoSistema> {
    const chaveNormalizada = chave.trim().toUpperCase();

    const config = await this.configRepo.findOne({
      where: scope?.plantaId ? { chave: chaveNormalizada, plantaId: scope.plantaId } : { chave: chaveNormalizada },
    });
    if (!config) {
      throw new ConfiguracaoNaoEncontradaError(chaveNormalizada);
    }

    if (scope && !scope.acessoTodasPlantas) {
      if (config.escopo === 'planta' && config.escopoId) {
        assertPlantaScopeMatch(scope.plantaId, config.escopoId, false, 'Acesso negado: configuração pertence a outra unidade.');
      } else if (config.escopo === 'setor' && config.escopoId) {
        const setorConfig = await AppDataSource.getRepository(Setor).findOne({
          where: { id: config.escopoId },
          select: { id: true, plantaId: true },
        });
        assertPlantaScopeMatch(scope.plantaId, setorConfig?.plantaId, false, 'Acesso negado: configuração de setor pertence a outra unidade.');
      }
    }

    if (!config.editavel) {
      throw new ConfiguracaoNaoEditavelError(chaveNormalizada);
    }

    const valorConvertido = this.validarEConverterValor(config.tipo, dto.valor);
    const valorAnterior = config.valorJson;
    const versaoAnterior = config.versao;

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

      const salva = await configTxRepo.save(config);

      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? usuario.id,
        plantaId: config.escopo === 'planta' ? (config.escopoId ?? null) : (auditoria?.plantaId ?? null),
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'CONFIGURACAO_SISTEMA_ATUALIZADA',
        entidadeTipo: 'configuracoes_sistema',
        entidadeId: salva.id,
        dadosAnteriores: {
          chave: salva.chave,
          valor: valorAnterior,
          versao: versaoAnterior,
        },
        dadosNovos: {
          chave: salva.chave,
          valor: valorConvertido,
          versao: salva.versao,
          justificativa: dto.justificativa?.trim() || null,
          descricao: `Configuração "${salva.chave}" atualizada para v${salva.versao}.`,
        },
      });

      return salva;
    });
  }

  /**
   * Consulta o histórico de alterações de uma configuração.
   */
  public async obterHistorico(
    configuracaoIdOuChave: string,
    scope?: EscopoConfiguracoesContexto,
  ): Promise<ConfiguracaoHistorico[]> {
    let configuracaoId = configuracaoIdOuChave;

    const isUuid = /^[0-9a-f-]{36}$/i.test(configuracaoIdOuChave);
    const config = await this.configRepo.findOne({
      where: isUuid
        ? { id: configuracaoIdOuChave, ...(scope?.plantaId ? { plantaId: scope.plantaId } : {}) }
        : { chave: configuracaoIdOuChave.trim().toUpperCase(), ...(scope?.plantaId ? { plantaId: scope.plantaId } : {}) },
      select: { id: true, escopo: true, escopoId: true },
    });
    if (!config) throw new ConfiguracaoNaoEncontradaError(configuracaoIdOuChave);

    if (scope && !scope.acessoTodasPlantas) {
      if (config.escopo === 'planta' && config.escopoId) {
        assertPlantaScopeMatch(scope.plantaId, config.escopoId, false, 'Acesso negado: histórico pertence a outra unidade.');
      } else if (config.escopo === 'setor' && config.escopoId) {
        const setorConfig = await AppDataSource.getRepository(Setor).findOne({
          where: { id: config.escopoId },
          select: { id: true, plantaId: true },
        });
        assertPlantaScopeMatch(scope.plantaId, setorConfig?.plantaId, false, 'Acesso negado: histórico de setor pertence a outra unidade.');
      }
    }

    configuracaoId = config.id;

    return this.historicoRepo.find({
      where: { configuracaoId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Lista o histórico recente global de alterações de configurações (filtrado por planta quando aplicável).
   */
  public async listarHistoricoRecente(
    limite = 50,
    scope?: EscopoConfiguracoesContexto,
  ): Promise<ConfiguracaoHistorico[]> {
    const qb = this.historicoRepo
      .createQueryBuilder('h')
      .leftJoinAndSelect('h.configuracao', 'c')
      .orderBy('h.createdAt', 'DESC')
      .take(Math.min(limite, 100));

    if (scope && !scope.acessoTodasPlantas) {
      if (!scope.plantaId) {
        throw new PlantaScopeError('Usuário sem planta associada.');
      }
      qb.andWhere('c.plantaId = :plantaId', { plantaId: scope.plantaId });
    }

    return qb.getMany();
  }

  /**
   * Lista todas as categorias e suas respectivas opções ativas/inativas da unidade.
   */
  public async listarCategoriasComOpcoes(plantaId?: string | null): Promise<ConfigCategoria[]> {
    const catRepo = AppDataSource.getRepository(ConfigCategoria);
    if (plantaId) {
      return catRepo
        .createQueryBuilder('cat')
        .leftJoinAndSelect('cat.opcoes', 'op', 'op.plantaId = :plantaId', { plantaId })
        .orderBy('cat.nomeExibicao', 'ASC')
        .addOrderBy('op.ordem', 'ASC')
        .getMany();
    }
    return catRepo.find({
      relations: { opcoes: true },
      order: {
        nomeExibicao: 'ASC',
      },
    });
  }

  /**
   * Cria uma nova opção de configuração vinculada a uma categoria na unidade.
   */
  public async criarOpcao(
    categoriaIdOuSlug: string,
    dados: { valor: string; label: string; ordem?: number },
    auditoria?: ContextoAuditoria,
  ): Promise<ConfigOpcao> {
    const catRepo = AppDataSource.getRepository(ConfigCategoria);
    const opcaoRepo = AppDataSource.getRepository(ConfigOpcao);

    let categoria = await catRepo.findOne({ where: { slug: categoriaIdOuSlug } });
    if (!categoria && /^[0-9a-f-]{36}$/i.test(categoriaIdOuSlug)) {
      categoria = await catRepo.findOne({ where: { id: categoriaIdOuSlug } });
    }

    if (!categoria) {
      throw new ConfigOpcaoError(
        `Categoria '${categoriaIdOuSlug}' não encontrada.`,
        404,
        'CONFIG_CATEGORIA_NOT_FOUND',
      );
    }

    const plantaId = auditoria?.plantaId ?? undefined;
    const ordem =
      dados.ordem ??
      ((await opcaoRepo.count({
        where: plantaId ? { categoriaId: categoria.id, plantaId } : { categoriaId: categoria.id },
      })) + 1);

    const novaOpcao = opcaoRepo.create({
      ...(plantaId ? { plantaId } : {}),
      categoriaId: categoria.id,
      valor: dados.valor.trim(),
      label: dados.label.trim(),
      ordem,
      ativo: true,
    });

    return AppDataSource.transaction(async (manager) => {
      const salva = await manager.getRepository(ConfigOpcao).save(novaOpcao);
      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? null,
        plantaId: auditoria?.plantaId ?? null,
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'CONFIG_OPCAO_CRIADA',
        entidadeTipo: 'config_opcoes',
        entidadeId: salva.id,
        dadosAnteriores: null,
        dadosNovos: {
          categoriaId: categoria!.id,
          categoriaSlug: categoria!.slug,
          valor: salva.valor,
          label: salva.label,
          ordem: salva.ordem,
          ativo: salva.ativo,
          descricao: `Opção "${salva.label}" (${salva.valor}) criada na categoria "${categoria!.slug}".`,
        },
      });
      return salva;
    });
  }

  /**
   * Atualiza ou alterna status de uma opção de catálogo.
   */
  public async atualizarOpcao(
    id: string,
    dados: { label?: string; ativo?: boolean; ordem?: number },
    auditoria?: ContextoAuditoria,
  ): Promise<ConfigOpcao> {
    const opcaoRepo = AppDataSource.getRepository(ConfigOpcao);
    const opcao = await opcaoRepo.findOne({
      where: auditoria?.plantaId ? { id, plantaId: auditoria.plantaId } : { id },
    });
    if (!opcao) {
      throw new ConfigOpcaoError(
        `Opção com ID '${id}' não encontrada.`,
        404,
        'CONFIG_OPCAO_NOT_FOUND',
      );
    }

    const dadosAnteriores = {
      label: opcao.label,
      ativo: opcao.ativo,
      ordem: opcao.ordem,
    };

    if (dados.label !== undefined) opcao.label = dados.label.trim();
    if (dados.ativo !== undefined) opcao.ativo = dados.ativo;
    if (dados.ordem !== undefined) opcao.ordem = dados.ordem;

    const dadosNovos = {
      label: opcao.label,
      ativo: opcao.ativo,
      ordem: opcao.ordem,
    };

    return AppDataSource.transaction(async (manager) => {
      const salva = await manager.getRepository(ConfigOpcao).save(opcao);
      if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosNovos)) {
        const inativada = dados.ativo === false && dadosAnteriores.ativo;
        await registrarAuditoria(manager, {
          usuarioId: auditoria?.usuarioId ?? null,
          plantaId: auditoria?.plantaId ?? null,
          ipAddress: auditoria?.ipAddress ?? null,
          acao: inativada ? 'CONFIG_OPCAO_INATIVADA' : 'CONFIG_OPCAO_ATUALIZADA',
          entidadeTipo: 'config_opcoes',
          entidadeId: salva.id,
          dadosAnteriores,
          dadosNovos: {
            ...dadosNovos,
            valor: salva.valor,
            descricao: inativada
              ? `Opção "${salva.label}" inativada.`
              : `Opção "${salva.label}" atualizada.`,
          },
        });
      }
      return salva;
    });
  }

  /**
   * Exclui uma opção de catálogo auxiliar caso não possua registros ativos vinculados.
   * Peças de modelos inativos (sem ordens de teste ativas) são desvinculadas e templates/itens inativos sem uso são removidos.
   */
  public async excluirOpcao(
    id: string,
    auditoria?: ContextoAuditoria,
  ): Promise<{ id: string; valor: string; label: string }> {
    return AppDataSource.transaction(async (manager) => {
      const opcaoRepo = manager.getRepository(ConfigOpcao);
      const opcao = await opcaoRepo.findOne({
        where: auditoria?.plantaId ? { id, plantaId: auditoria.plantaId } : { id },
        relations: { categoria: true },
      });

      if (!opcao) {
        throw new ConfigOpcaoError(`Opção com ID '${id}' não encontrada.`, 404, 'CONFIG_OPCAO_NOT_FOUND');
      }

      const setorRepo = manager.getRepository(Setor);
      const pecaRepo = manager.getRepository(Peca);
      const templateRepo = manager.getRepository(ChecklistTemplate);
      const catalogoRepo = manager.getRepository(CatalogoItemChecklist);

      const [setoresAtivos, setoresInativos, templatesAtivos, itensCatalogoAtivos, pecasVinculadas] =
        await Promise.all([
          setorRepo.count({ where: { tipoOpcaoId: id, ativo: true } }),
          setorRepo.count({ where: { tipoOpcaoId: id, ativo: false } }),
          templateRepo.count({ where: { setorTipoOpcaoId: id, ativo: true } }),
          catalogoRepo.count({ where: { setorTipoOpcaoId: id, ativo: true } }),
          pecaRepo.find({
            where: { setorCorteOpcaoId: id },
            relations: { modelo: true },
            select: {
              id: true,
              modeloId: true,
              modelo: { id: true, ativo: true },
            },
          }),
        ]);

      if (setoresAtivos > 0) {
        throw new ConfigOpcaoError(
          setoresAtivos === 1
            ? 'Existe 1 setor ativo usando esta opção. Inative-a ou altere o setor antes de excluir.'
            : `Existem ${setoresAtivos} setores ativos usando esta opção. Inative-a ou altere os setores antes de excluir.`,
          409,
          'CONFIG_OPCAO_IN_USE',
        );
      }

      if (templatesAtivos > 0) {
        throw new ConfigOpcaoError(
          templatesAtivos === 1
            ? 'Existe 1 template de checklist ativo usando esta opção. Inative-a ou altere o template antes de excluir.'
            : `Existem ${templatesAtivos} templates de checklist ativos usando esta opção. Inative-a ou altere os templates antes de excluir.`,
          409,
          'CONFIG_OPCAO_IN_USE',
        );
      }

      if (itensCatalogoAtivos > 0) {
        throw new ConfigOpcaoError(
          itensCatalogoAtivos === 1
            ? 'Existe 1 item de checklist ativo usando esta opção. Inative-a ou altere o item antes de excluir.'
            : `Existem ${itensCatalogoAtivos} itens de checklist ativos usando esta opção. Inative-a ou altere os itens antes de excluir.`,
          409,
          'CONFIG_OPCAO_IN_USE',
        );
      }

      const pecasAtivas: string[] = [];
      const pecasCandidatasInativas: Array<{ id: string; modeloId: string }> = [];

      for (const peca of pecasVinculadas) {
        if (peca.modelo?.ativo === false) {
          pecasCandidatasInativas.push({ id: peca.id, modeloId: peca.modeloId });
        } else {
          pecasAtivas.push(peca.id);
        }
      }

      let pecasBloqueadas = pecasAtivas.length;
      const pecasParaDesvincularIds: string[] = [];

      if (pecasCandidatasInativas.length > 0) {
        const modeloIdsInativos = Array.from(new Set(pecasCandidatasInativas.map((p) => p.modeloId)));
        const ordensAtivas = await manager.getRepository(OrdemTeste).find({
          where: {
            modeloId: In(modeloIdsInativos),
            status: Not(In(STATUS_ORDEM_ENCERRADA)),
          },
          select: { modeloId: true },
        });
        const modelosComOrdemAtiva = new Set(ordensAtivas.map((o) => o.modeloId));

        for (const peca of pecasCandidatasInativas) {
          if (modelosComOrdemAtiva.has(peca.modeloId)) {
            pecasBloqueadas += 1;
          } else {
            pecasParaDesvincularIds.push(peca.id);
          }
        }
      }

      if (pecasBloqueadas > 0) {
        throw new ConfigOpcaoError(
          pecasBloqueadas === 1
            ? 'Existe 1 peça de modelo ativo ou em teste usando esta opção. Inative-a ou altere a peça antes de excluir.'
            : `Existem ${pecasBloqueadas} peças de modelos ativos ou em teste usando esta opção. Inative-a ou altere as peças antes de excluir.`,
          409,
          'CONFIG_OPCAO_IN_USE',
        );
      }

      if (setoresInativos > 0) {
        throw new ConfigOpcaoError(
          setoresInativos === 1
            ? 'Existe 1 setor inativo referenciando esta opção no banco. Inative a opção em vez de excluir.'
            : `Existem ${setoresInativos} setores inativos referenciando esta opção no banco. Inative a opção em vez de excluir.`,
          409,
          'CONFIG_OPCAO_IN_USE',
        );
      }

      if (pecasParaDesvincularIds.length > 0) {
        await pecaRepo.update({ id: In(pecasParaDesvincularIds) }, { setorCorteOpcaoId: null });
      }

      const templatesInativos = await templateRepo.find({
        where: { setorTipoOpcaoId: id, ativo: false },
        select: { id: true },
      });
      const templateIdsInativos = templatesInativos.map((t) => t.id);

      let templatesInativosRemovidos = 0;
      if (templateIdsInativos.length > 0) {
        const checklistsCount = await manager
          .getRepository(Checklist)
          .count({ where: { templateId: In(templateIdsInativos) } });
        if (checklistsCount > 0) {
          throw new ConfigOpcaoError(
            'Existem checklists registrados vinculados a templates desta opção. Inative-a em vez de excluir.',
            409,
            'CONFIG_OPCAO_IN_USE',
          );
        }
        await templateRepo.delete({ id: In(templateIdsInativos) });
        templatesInativosRemovidos = templateIdsInativos.length;
      }

      const itensCatalogoInativos = await catalogoRepo.find({
        where: { setorTipoOpcaoId: id, ativo: false },
        select: { id: true },
      });
      const itemIdsInativos = itensCatalogoInativos.map((i) => i.id);

      let itensCatalogoInativosRemovidos = 0;
      if (itemIdsInativos.length > 0) {
        await catalogoRepo.delete({ id: In(itemIdsInativos) });
        itensCatalogoInativosRemovidos = itemIdsInativos.length;
      }

      try {
        await opcaoRepo.delete({ id: opcao.id });
      } catch (err: any) {
        if (err?.code === '23503') {
          throw new ConfigOpcaoError(
            `A opção "${opcao.label}" ainda possui registros vinculados no banco. Inative-a em vez de excluir.`,
            409,
            'CONFIG_OPCAO_IN_USE',
          );
        }
        throw err;
      }

      await registrarAuditoria(manager, {
        usuarioId: auditoria?.usuarioId ?? null,
        plantaId: auditoria?.plantaId ?? null,
        ipAddress: auditoria?.ipAddress ?? null,
        acao: 'CONFIG_OPCAO_EXCLUIDA',
        entidadeTipo: 'config_opcoes',
        entidadeId: opcao.id,
        dadosAnteriores: {
          categoriaId: opcao.categoriaId,
          categoriaSlug: opcao.categoria?.slug ?? null,
          valor: opcao.valor,
          label: opcao.label,
          ordem: opcao.ordem,
          ativo: opcao.ativo,
        },
        dadosNovos: {
          excluida: true,
          pecasDesvinculadas: pecasParaDesvincularIds.length,
          templatesInativosRemovidos,
          itensCatalogoInativosRemovidos,
          descricao: `Opção "${opcao.label}" (${opcao.valor}) excluída do catálogo auxiliar.`,
        },
      });

      return { id: opcao.id, valor: opcao.valor, label: opcao.label };
    });
  }
}

export const configuracoesService = new ConfiguracoesService();

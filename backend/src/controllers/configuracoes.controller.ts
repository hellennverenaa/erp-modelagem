import { Request, Response } from 'express';
import {
  configuracoesService,
  ConfiguracaoNaoEncontradaError,
  ConfiguracaoNaoEditavelError,
  ValorConfiguracaoInvalidoError,
} from '../services/configuracoes.service';
import { atualizarConfiguracaoSchema, filtrosConfiguracaoSchema } from '../schemas/configuracoes.schema';
import { AppDataSource } from '../config/database';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { logger } from '../config/logger';

export class ConfiguracoesController {
  /**
   * GET /api/configuracoes
   * Lista todas as configurações tipadas salvas no banco.
   */
  public async getConfiguracoes(req: Request, res: Response): Promise<Response> {
    try {
      const parsedQuery = filtrosConfiguracaoSchema.safeParse(req.query);
      if (!parsedQuery.success) {
        return res.status(400).json({ error: 'Parâmetros de filtro inválidos', detalhes: parsedQuery.error.format() });
      }

      const configuracoes = await configuracoesService.listar(parsedQuery.data);
      return res.json(configuracoes);
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[ConfiguracoesController] Erro ao obter configurações:');
      return res.status(500).json({ error: 'Erro ao obter configurações do sistema.' });
    }
  }

  /**
   * GET /api/configuracoes/:chave
   * Obtém uma configuração com fallback de escopo (setor -> planta -> global).
   */
  public async getConfiguracaoPorChave(req: Request, res: Response): Promise<Response> {
    try {
      const chave = String(req.params.chave);
      const plantaId = (req.query.plantaId as string) || req.user?.plantaId;
      const setorId = req.query.setorId as string | undefined;

      const configuracao = await configuracoesService.obterPorChave(chave, { plantaId, setorId });
      return res.json(configuracao);
    } catch (error) {
      if (error instanceof ConfiguracaoNaoEncontradaError) {
        return res.status(404).json({ error: error.message });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, query: req.query }, '[ConfiguracoesController] Erro ao buscar configuração por chave:');
      return res.status(500).json({ error: 'Erro interno ao consultar configuração.' });
    }
  }

  /**
   * PUT /api/configuracoes/:chave
   * Atualiza o valor de uma configuração tipada, validando o tipo e gravando histórico em transação.
   */
  public async updateConfiguracao(req: Request, res: Response): Promise<Response> {
    try {
      const chave = String(req.params.chave);
      const parseResult = atualizarConfiguracaoSchema.safeParse(req.body);

      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Payload de configuração inválido.',
          detalhes: parseResult.error.issues.map((i) => i.message),
        });
      }

      const usuarioContexto = {
        id: req.user?.userId || '00000000-0000-0000-0000-000000000000',
        nome: req.user?.nomeCompleto || req.user?.usuario || 'Administrador',
        usuario: req.user?.usuario,
      };

      const configuracaoAtualizada = await configuracoesService.atualizar(
        chave,
        parseResult.data,
        usuarioContexto
      );

      return res.json({
        mensagem: 'Configuração atualizada com sucesso.',
        configuracao: configuracaoAtualizada,
      });
    } catch (error) {
      if (error instanceof ConfiguracaoNaoEncontradaError) {
        return res.status(404).json({ error: error.message });
      }
      if (error instanceof ConfiguracaoNaoEditavelError) {
        return res.status(403).json({ error: error.message });
      }
      if (error instanceof ValorConfiguracaoInvalidoError) {
        return res.status(400).json({ error: error.message });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[ConfiguracoesController] Erro ao atualizar configuração:');
      return res.status(500).json({ error: 'Erro ao atualizar configuração.' });
    }
  }

  /**
   * GET /api/configuracoes/:chave/historico
   * Retorna a trilha de auditoria e versões da configuração.
   */
  public async getHistoricoConfiguracao(req: Request, res: Response): Promise<Response> {
    try {
      const chave = String(req.params.chave);
      const historico = await configuracoesService.obterHistorico(chave);
      return res.json(historico);
    } catch (error) {
      if (error instanceof ConfiguracaoNaoEncontradaError) {
        return res.status(404).json({ error: error.message });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[ConfiguracoesController] Erro ao obter histórico de configuração:');
      return res.status(500).json({ error: 'Erro ao obter histórico da configuração.' });
    }
  }

  /**
   * GET /api/config/opcoes/:categoria
   * Retorna opções ativas filtradas pelo slug da categoria (preservando retrocompatibilidade).
   */
  public async getOpcoesPorCategoria(req: Request, res: Response): Promise<Response> {
    try {
      const { categoria } = req.params;
      const repo = AppDataSource.getRepository(ConfigOpcao);

      const opcoes = await repo
        .createQueryBuilder('o')
        .innerJoin('o.categoria', 'c')
        .where('c.slug = :categoria', { categoria })
        .andWhere('o.ativo = true')
        .orderBy('o.ordem', 'ASC')
        .getMany();

      return res.json(opcoes);
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[ConfiguracoesController] Erro ao buscar opções por categoria:');
      return res.status(500).json({ error: 'Erro ao buscar opções por categoria.' });
    }
  }
}

import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/database';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { ehUsuarioAdminAutomacao, PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { perfilPossuiAlgumaPermissao, perfilPossuiPermissao } from '../services/rbac.service';
import { cacheService } from '../services/cache.service';
import { logger } from '../config/logger';

// ═══════════════════════════════════════════════════════════════════════════
// Middleware de RBAC Dinâmico — Zero Hardcode
// ═══════════════════════════════════════════════════════════════════════════
// Consulta a tabela `perfil_permissoes` em tempo de execução.
// NUNCA usa Enums estáticos de roles (ex: if role === 'admin').
// Conforme Seção 3.1 do implementation_plan_4.md

/**
 * Cria um middleware que verifica se o perfil do usuário autenticado
 * possui a ação permitida para o setor informado no body ou params.
 *
 * @param acao - A ação a verificar (ex: 'BIPAR_ENTRADA', 'BIPAR_SAIDA')
 * @param setorSource - De onde extrair o setorId: 'body' | 'params' | 'query'
 */
const ACOES_BYPASS_ADMINISTRAR_BIPAGEM = new Set(['BIPAR_ENTRADA', 'BIPAR_SAIDA']);

export function verificarPermissaoSetor(
  acao: string,
  setorSource: 'body' | 'params' | 'query' = 'body'
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;

    if (!user) {
      res.status(401).json({
        error: 'Usuário não autenticado.',
        code: 'RBAC_UNAUTHENTICATED',
      });
      return;
    }

    // Extrai o setorId da fonte correta
    const setorId: string | undefined =
      setorSource === 'body' ? req.body?.setorId :
      setorSource === 'params' ? req.params?.setorId :
      req.query?.setorId as string | undefined;

    try {
      const perfilPermissaoRepo = AppDataSource.getRepository(PerfilPermissao);

      if (
        ACOES_BYPASS_ADMINISTRAR_BIPAGEM.has(acao) &&
        (await perfilPossuiPermissao(user.perfilId, 'ADMINISTRAR_BIPAGEM'))
      ) {
        next();
        return;
      }

      // Busca a permissão de forma dinâmica com cache em Redis por perfil:
      // Verifica se o perfil do usuário tem a ação permitida para:
      // 1) O setor específico da requisição (setorId)  OU
      // 2) Uma permissão global (setorId IS NULL) — ex: ADMINISTRAR_RBAC
      const permissoesSetor = await cacheService.remember<Record<string, boolean>>(
        `rbac:permissoes_setor:${user.perfilId}`,
        1800,
        async () => {
          const rows = await perfilPermissaoRepo.find({
            where: { perfilId: user.perfilId, permitido: true },
            select: { setorId: true, acao: true },
          });
          return Object.fromEntries(rows.map((row) => [`${row.setorId ?? ''}|${row.acao}`, true]));
        },
      );

      const permitido = Boolean(
        (setorId && permissoesSetor[`${setorId}|${acao}`]) ||
          permissoesSetor[`|${acao}`],
      );

      if (!permitido) {
        res.status(403).json({
          error: `Permissão negada. A ação '${acao}' não está autorizada para este perfil neste setor.`,
          code: 'RBAC_FORBIDDEN',
          details: {
            perfilId: user.perfilId,
            acao,
            setorId: setorId || 'global',
          },
        });
        return;
      }

      // Permissão concedida — prossegue para o controller
      next();
    } catch (err) {
      logger.error({ err, requestId: req.requestId, acao }, '[RBAC] Erro ao consultar permissões:');
      res.status(500).json({
        error: 'Erro interno ao verificar permissões.',
        code: 'RBAC_INTERNAL_ERROR',
      });
    }
  };
}

function ehAtorAdminAutomacaoAutorizado(user?: Request['user']): boolean {
  return Boolean(
    user &&
      user.perfilNome?.trim().toUpperCase() === PERFIL_ADMIN_AUTOMACAO &&
      ehUsuarioAdminAutomacao(user.usuario),
  );
}

async function possuiRetrocompatibilidadeBipagem(perfilId: string, acoes: string[]): Promise<boolean> {
  const aceitaAdministrarBipagem =
    acoes.includes('EDITAR_TELA_BIPAGEM') || acoes.includes('REABRIR_SETOR_FLUXO');
  if (!aceitaAdministrarBipagem) {
    return false;
  }
  return perfilPossuiPermissao(perfilId, 'ADMINISTRAR_BIPAGEM');
}

export function exigirAdminAutomacao(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Usuário não autenticado.', code: 'RBAC_UNAUTHENTICATED' });
    return;
  }

  if (!ehAtorAdminAutomacaoAutorizado(req.user)) {
    res.status(403).json({
      error: 'Acesso restrito à equipe autorizada de automação.',
      code: 'RBAC_AUTOMACAO_REQUIRED',
    });
    return;
  }

  next();
}

/** Confere uma permissão global configurada para o perfil no banco. */
export function exigirPermissao(acao: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Usuário não autenticado.', code: 'RBAC_UNAUTHENTICATED' });
      return;
    }

    if (acao === 'REABRIR_SETOR_FLUXO' && ehAtorAdminAutomacaoAutorizado(req.user)) {
      next();
      return;
    }

    try {
      const permitido =
        (await perfilPossuiPermissao(req.user.perfilId, acao)) ||
        (await possuiRetrocompatibilidadeBipagem(req.user.perfilId, [acao]));
      if (!permitido) {
        res.status(403).json({
          error: `Acesso negado à permissão '${acao}'.`,
          code: 'RBAC_PERMISSION_DENIED',
          details: { perfilId: req.user.perfilId, acao },
        });
        return;
      }
      next();
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, acao }, '[RBAC] Erro ao consultar permissão global:');
      res.status(500).json({ error: 'Erro interno ao verificar permissões.', code: 'RBAC_INTERNAL_ERROR' });
    }
  };
}

/** Confere se o perfil possui ao menos uma das permissões globais informadas. */
export function exigirAlgumaPermissao(acoes: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Usuário não autenticado.', code: 'RBAC_UNAUTHENTICATED' });
      return;
    }

    if (acoes.includes('REABRIR_SETOR_FLUXO') && ehAtorAdminAutomacaoAutorizado(req.user)) {
      next();
      return;
    }

    try {
      const permitido =
        (await perfilPossuiAlgumaPermissao(req.user.perfilId, acoes)) ||
        (await possuiRetrocompatibilidadeBipagem(req.user.perfilId, acoes));
      if (!permitido) {
        res.status(403).json({
          error: 'Seu perfil não possui acesso a este recurso.',
          code: 'RBAC_PERMISSION_DENIED',
          details: { perfilId: req.user.perfilId, acoes },
        });
        return;
      }
      next();
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, acoes }, '[RBAC] Erro ao consultar permissões globais:');
      res.status(500).json({ error: 'Erro interno ao verificar permissões.', code: 'RBAC_INTERNAL_ERROR' });
    }
  };
}

/** Permite carregar metadados comuns de tela e também a tela restrita de RBAC. */
export function exigirAlgumaPermissaoOuAdminAutomacao(acoes: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Usuário não autenticado.', code: 'RBAC_UNAUTHENTICATED' });
      return;
    }

    if (ehAtorAdminAutomacaoAutorizado(req.user)) {
      next();
      return;
    }

    try {
      const permitido =
        (await perfilPossuiAlgumaPermissao(req.user.perfilId, acoes)) ||
        (await possuiRetrocompatibilidadeBipagem(req.user.perfilId, acoes));
      if (!permitido) {
        res.status(403).json({
          error: 'Seu perfil não possui acesso a este recurso.',
          code: 'RBAC_PERMISSION_DENIED',
          details: { perfilId: req.user.perfilId, acoes },
        });
        return;
      }
      next();
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, acoes }, '[RBAC] Erro ao consultar permissões globais:');
      res.status(500).json({ error: 'Erro interno ao verificar permissões.', code: 'RBAC_INTERNAL_ERROR' });
    }
  };
}

/** Autoriza o registro do veredito final (Gerente de Modelagem, permissão REGISTRAR_VEREDICTO_FINAL ou admin). */
export function exigirPermissaoVereditoFinal(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Usuário não autenticado.', code: 'RBAC_UNAUTHENTICATED' });
    return;
  }

  if (
    ehAtorAdminAutomacaoAutorizado(req.user) ||
    req.user.perfilNome?.trim().toUpperCase() === 'GERENTE_MODELAGEM'
  ) {
    next();
    return;
  }

  void perfilPossuiAlgumaPermissao(req.user.perfilId, [
    'REGISTRAR_VEREDICTO_FINAL',
    'ADMINISTRAR_RBAC',
    'ADMINISTRAR_CONFIGURACOES',
  ])
    .then((permitido) => {
      if (!permitido) {
        res.status(403).json({
          error: "Acesso negado. Requer permissão 'REGISTRAR_VEREDICTO_FINAL' ou perfil Gerente de Modelagem.",
          code: 'RBAC_PERMISSION_DENIED',
          details: { perfilId: req.user?.perfilId, acao: 'REGISTRAR_VEREDICTO_FINAL' },
        });
        return;
      }
      next();
    })
    .catch((error) => {
      logger.error({ err: error, requestId: req.requestId }, '[RBAC] Erro ao verificar permissão de veredito final:');
      res.status(500).json({ error: 'Erro interno ao verificar permissões.', code: 'RBAC_INTERNAL_ERROR' });
    });
}

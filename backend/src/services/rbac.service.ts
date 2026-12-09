import { IsNull } from 'typeorm';
import { AppDataSource } from '../config/database';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { Usuario } from '../entities/Usuario';
import { ehUsuarioAdminAutomacao, PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { cacheService } from './cache.service';

export async function obterPermissoesGlobais(perfilId: string): Promise<Record<string, boolean>> {
  return await cacheService.remember(`rbac:permissoes_globais:${perfilId}`, 1800, async () => {
    const rows = await AppDataSource.getRepository(PerfilPermissao).find({
      where: { perfilId, setorId: IsNull() },
      select: { acao: true, permitido: true },
    });

    return Object.fromEntries(rows.map(({ acao, permitido }) => [acao, permitido]));
  });
}

export async function perfilPossuiPermissao(perfilId: string, acao: string): Promise<boolean> {
  const permissoes = await obterPermissoesGlobais(perfilId);
  return permissoes?.[acao] === true;
}

export async function perfilPossuiAlgumaPermissao(perfilId: string, acoes: string[]): Promise<boolean> {
  if (acoes.length === 0) return false;
  const permissoes = await obterPermissoesGlobais(perfilId);
  return acoes.some((acao) => permissoes?.[acao] === true);
}

export async function usuarioPodeInterromperSla(
  userId: string,
  usuario: string,
  perfilNome?: string | null,
): Promise<boolean> {
  const perfilAdminAutomacao = perfilNome?.trim().toUpperCase() === PERFIL_ADMIN_AUTOMACAO;
  if (perfilAdminAutomacao && ehUsuarioAdminAutomacao(usuario)) return true;

  const user = await AppDataSource.getRepository(Usuario).findOne({
    where: { id: userId, ativo: true },
    select: { id: true, podeInterromperSla: true },
  });
  return user?.podeInterromperSla === true;
}

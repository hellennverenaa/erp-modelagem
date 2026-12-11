import { invalidarCacheUsuarioAutenticacao } from '../middlewares/auth.middleware';
import { EntityManager, In, Not } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Perfil } from '../entities/Perfil';
import { Usuario } from '../entities/Usuario';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { Setor } from '../entities/Setor';
import { Planta } from '../entities/Planta';
import { AuditLog } from '../entities/AuditLog';
import { PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL, ehPerfilAdminAutomacao } from '../config/rbac.constants';
import { perfilPossuiPermissao } from './rbac.service';
import { carregarCatalogoRbac } from './rbac-catalog.service';
import { cacheService } from './cache.service';
import { FORBIDDEN_PLANT_SCOPE_CODE, PlantaScopeError } from '../middlewares/planta-scope';

export class AdminRbacError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code: string = 'RBAC_ERROR'
  ) {
    super(message);
    this.name = 'AdminRbacError';
  }
}

export interface ContextoAuditoria {
  usuarioId?: string | null;
  perfilId?: string | null;
  plantaId?: string | null;
  ipAddress?: string | null;
  isAutomationActor: boolean;
  isMultiPlantaActor?: boolean;
}

const PERFIS_SISTEMA_RESERVADOS = ['ADMIN', PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL];
const PERFIS_SISTEMA_PROTEGIDOS = ['ADMIN', 'VISUALIZADOR', PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL];

export interface ItemPermissaoInput {
  perfilId: string;
  setorId: string | null;
  acao: string;
  permitido: boolean;
}

export interface ListarUsuariosOptions {
  q?: string;
  page?: number;
  limit?: number;
}

export interface CriarUsuarioInput {
  usuario: string;
  nomeCompleto: string;
  perfilId: string;
  plantaId?: string;
  setorId?: string | null;
}

export interface ListarUsuariosPaginado {
  items: ReturnType<typeof mapearUsuarioLista>[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function mapearUsuarioLista(user: Usuario) {
  return {
    id: user.id,
    nomeCompleto: user.nomeCompleto,
    usuario: user.usuario,
    cargo: user.cargo,
    email: user.email,
    ativo: user.ativo,
    ultimoAcesso: user.ultimoAcesso,
    perfilId: user.perfilId,
    perfil: user.perfil
      ? {
          id: user.perfil.id,
          nome: user.perfil.nome,
          descricao: user.perfil.descricao,
        }
      : null,
    setorId: user.setorId,
    setor: user.setor ? { id: user.setor.id, nome: user.setor.nome } : null,
    plantaId: user.plantaId,
    planta: user.planta ? { id: user.planta.id, nome: user.planta.nome } : null,
    podeInterromperSla:
      user.podeInterromperSla || ehPerfilAdminAutomacao(user.perfil?.nome),
  };
}

export class AdminRbacService {
  /**
   * Lista colaboradores filtrados pela unidade do solicitante (ou todas/filtrada para ADMIN_AUTOMACAO),
   * com suporte opcional a busca textual (q) e paginação (page/limit).
   */
  public static async listarUsuarios(
    isAutomationActor: boolean,
    plantaId?: string | null,
    options?: ListarUsuariosOptions,
  ): Promise<ReturnType<typeof mapearUsuarioLista>[] | ListarUsuariosPaginado> {
    if (!isAutomationActor && !plantaId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const qb = AppDataSource.getRepository(Usuario)
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.perfil', 'perfil')
      .leftJoinAndSelect('u.setor', 'setor')
      .leftJoinAndSelect('u.planta', 'planta');

    if (plantaId) {
      qb.andWhere('u.plantaId = :plantaId', { plantaId });
    }

    if (!isAutomationActor) {
      qb.andWhere('(perfil.nome IS NULL OR perfil.nome <> :perfilAutomacao)', {
        perfilAutomacao: PERFIL_ADMIN_AUTOMACAO,
      });
    }

    if (options?.q?.trim()) {
      const q = `%${options.q.trim()}%`;
      qb.andWhere(
        '(u.nomeCompleto ILIKE :q OR u.usuario ILIKE :q OR u.cargo ILIKE :q OR perfil.nome ILIKE :q OR setor.nome ILIKE :q OR planta.nome ILIKE :q)',
        { q },
      );
    }

    qb.orderBy('u.nomeCompleto', 'ASC').addOrderBy('u.id', 'ASC');

    if (options?.page === undefined && options?.limit === undefined) {
      const users = await qb.getMany();
      return users.map(mapearUsuarioLista);
    }

    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 50)));
    const [users, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items: users.map(mapearUsuarioLista),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /**
   * Lista todos os perfis cadastrados, ocultando ADMIN_AUTOMACAO para usuários não autorizados.
   */
  public static async listarPerfis(isAutomationActor: boolean): Promise<Perfil[]> {
    const perfilRepo = AppDataSource.getRepository(Perfil);
    const perfis = await perfilRepo.find({ order: { nome: 'ASC' } });
    return isAutomationActor
      ? perfis
      : perfis.filter((perfil) => perfil.nome !== PERFIL_ADMIN_AUTOMACAO);
  }

  /**
   * Cria um novo perfil de acesso e registra no log de auditoria.
   */
  public static async criarPerfil(
    dados: { nome: string; descricao?: string | null },
    contexto: ContextoAuditoria
  ): Promise<Perfil> {
    const perfilRepo = AppDataSource.getRepository(Perfil);
    const nome = dados.nome.replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');

    if (PERFIS_SISTEMA_RESERVADOS.includes(nome)) {
      throw new AdminRbacError('Esse nome é reservado a um perfil de sistema.', 409, 'PERFIL_SYSTEM_NAME_RESERVED');
    }

    const existente = await perfilRepo.findOne({ where: { nome } });
    if (existente) {
      throw new AdminRbacError('Já existe um perfil com esse nome.', 409, 'PERFIL_DUPLICATE_NAME');
    }

    const perfil = perfilRepo.create({
      nome,
      descricao: dados.descricao?.trim() || null,
      permissoes: {},
      ativo: true,
    });

    return await AppDataSource.transaction(async (manager) => {
      const criado = await manager.getRepository(Perfil).save(perfil);
      await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
        usuarioId: contexto.usuarioId || null,
        plantaId: contexto.plantaId ?? null,
        acao: 'RBAC_PERFIL_CRIADO',
        entidadeTipo: 'perfis',
        entidadeId: criado.id,
        dadosAnteriores: null,
        dadosNovos: {
          nome: criado.nome,
          descricaoPerfil: criado.descricao,
          ativo: criado.ativo,
          descricao: `Perfil RBAC "${criado.nome}" criado.`,
        },
        ipAddress: contexto.ipAddress || null,
      }));
      return criado;
    });
  }

  /**
   * Atualiza dados de um perfil de acesso ou o inativa com proteções de segurança.
   */
  public static async atualizarPerfil(
    id: string,
    dados: { nome?: string; descricao?: string | null; ativo?: boolean },
    contexto: ContextoAuditoria
  ): Promise<Perfil> {
    const perfilRepo = AppDataSource.getRepository(Perfil);
    const perfil = await perfilRepo.findOne({ where: { id } });
    if (!perfil) {
      throw new AdminRbacError('Perfil não encontrado.', 404, 'PERFIL_NOT_FOUND');
    }

    const isMultiPlanta = Boolean(contexto.isAutomationActor || contexto.isMultiPlantaActor);

    if (!contexto.isAutomationActor && perfil.nome === PERFIL_ADMIN_AUTOMACAO) {
      throw new AdminRbacError(
        'O perfil ADMIN_AUTOMACAO só pode ser administrado pela equipe de automação.',
        403,
        'RBAC_AUTOMACAO_PROFILE_PROTECTED'
      );
    }

    if (!isMultiPlanta && perfil.nome === PERFIL_ADMIN_GLOBAL) {
      throw new AdminRbacError(
        'O perfil ADMIN_GLOBAL só pode ser administrado por administradores multi-planta.',
        403,
        'RBAC_GLOBAL_PROFILE_PROTECTED'
      );
    }

    if (!contexto.isAutomationActor && dados.ativo === false && await perfilPossuiPermissao(perfil.id, 'TELA_GESTAO_RBAC')) {
      throw new AdminRbacError(
        'Somente a equipe de automação pode revogar acesso à Matriz de Acessos.',
        403,
        'RBAC_MATRIX_ACCESS_AUTOMATION_ONLY'
      );
    }

    if (PERFIS_SISTEMA_PROTEGIDOS.includes(perfil.nome) && (
      (dados.nome !== undefined && dados.nome.trim().toLocaleUpperCase('pt-BR') !== perfil.nome) ||
      dados.ativo === false
    )) {
      throw new AdminRbacError(
        `O perfil ${perfil.nome} é protegido e não pode ser renomeado ou desativado.`,
        409,
        'PERFIL_SYSTEM_PROTECTED'
      );
    }

    if (!isMultiPlanta && contexto.plantaId) {
      const usuariosOutraPlanta = await AppDataSource.getRepository(Usuario).count({
        where: { perfilId: perfil.id, plantaId: Not(contexto.plantaId) },
      });
      if (usuariosOutraPlanta > 0) {
        throw new PlantaScopeError(
          'Não é permitido alterar ou inativar um perfil utilizado por outra unidade.',
          403,
          FORBIDDEN_PLANT_SCOPE_CODE,
        );
      }
    }

    const anteriores = { nome: perfil.nome, descricao: perfil.descricao, ativo: perfil.ativo };

    if (dados.nome !== undefined) {
      const nome = dados.nome.replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
      if ([...PERFIS_SISTEMA_RESERVADOS, 'VISUALIZADOR'].includes(nome) && nome !== perfil.nome) {
        throw new AdminRbacError('Esse nome é reservado a um perfil de sistema.', 409, 'PERFIL_SYSTEM_NAME_RESERVED');
      }
      const duplicado = await perfilRepo.findOne({ where: { nome } });
      if (duplicado && duplicado.id !== perfil.id) {
        throw new AdminRbacError('Já existe um perfil com esse nome.', 409, 'PERFIL_DUPLICATE_NAME');
      }
      perfil.nome = nome;
    }

    if (dados.descricao !== undefined) {
      perfil.descricao = dados.descricao?.trim() || null;
    }

    if (dados.ativo === false) {
      const usuariosAssociados = await AppDataSource.getRepository(Usuario).count({ where: { perfilId: perfil.id } });
      if (usuariosAssociados > 0) {
        throw new AdminRbacError('Reatribua os usuários deste perfil antes de desativá-lo.', 409, 'PERFIL_HAS_USERS');
      }
    }

    if (dados.ativo !== undefined) {
      perfil.ativo = dados.ativo;
    }

    const resultado = await AppDataSource.transaction(async (manager) => {
      const atualizado = await manager.getRepository(Perfil).save(perfil);
      const novos = { nome: atualizado.nome, descricao: atualizado.descricao, ativo: atualizado.ativo };
      if (JSON.stringify(anteriores) !== JSON.stringify(novos)) {
        await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
          usuarioId: contexto.usuarioId || null,
          plantaId: contexto.plantaId ?? null,
          acao: 'RBAC_PERFIL_ATUALIZADO',
          entidadeTipo: 'perfis',
          entidadeId: atualizado.id,
          dadosAnteriores: anteriores,
          dadosNovos: {
            ...novos,
            descricaoPerfil: atualizado.descricao,
            descricao: `Perfil RBAC "${atualizado.nome}" atualizado.`,
          },
          ipAddress: contexto.ipAddress || null,
        }));
      }
      return atualizado;
    });

    await cacheService.delByPattern('rbac:*');
    await invalidarCacheUsuarioAutenticacao();
    return resultado;
  }

  /**
   * Exclui permanentemente um perfil customizado sem colaboradores vinculados e grava auditoria.
   */
  public static async excluirPerfil(
    id: string,
    contexto: ContextoAuditoria
  ): Promise<{ id: string; nome: string }> {
    const perfilRepo = AppDataSource.getRepository(Perfil);
    const perfil = await perfilRepo.findOne({ where: { id } });
    if (!perfil) {
      throw new AdminRbacError('Perfil não encontrado.', 404, 'PERFIL_NOT_FOUND');
    }

    const isMultiPlanta = Boolean(contexto.isAutomationActor || contexto.isMultiPlantaActor);

    if (!contexto.isAutomationActor && perfil.nome === PERFIL_ADMIN_AUTOMACAO) {
      throw new AdminRbacError(
        'O perfil ADMIN_AUTOMACAO só pode ser administrado pela equipe de automação.',
        403,
        'RBAC_AUTOMACAO_PROFILE_PROTECTED'
      );
    }

    if (!isMultiPlanta && perfil.nome === PERFIL_ADMIN_GLOBAL) {
      throw new AdminRbacError(
        'O perfil ADMIN_GLOBAL só pode ser administrado por administradores multi-planta.',
        403,
        'RBAC_GLOBAL_PROFILE_PROTECTED'
      );
    }

    if (PERFIS_SISTEMA_PROTEGIDOS.includes(perfil.nome)) {
      throw new AdminRbacError(
        `O perfil ${perfil.nome} é protegido e não pode ser excluído.`,
        409,
        'PERFIL_SYSTEM_PROTECTED'
      );
    }

    if (!isMultiPlanta && contexto.plantaId) {
      const usuariosOutraPlanta = await AppDataSource.getRepository(Usuario).count({
        where: { perfilId: perfil.id, plantaId: Not(contexto.plantaId) },
      });
      if (usuariosOutraPlanta > 0) {
        throw new PlantaScopeError(
          'Não é permitido excluir um perfil utilizado por outra unidade.',
          403,
          FORBIDDEN_PLANT_SCOPE_CODE,
        );
      }
    }

    if (!contexto.isAutomationActor && await perfilPossuiPermissao(perfil.id, 'TELA_GESTAO_RBAC')) {
      throw new AdminRbacError(
        'Somente a equipe de automação pode gerenciar perfis com acesso à Matriz de Acessos.',
        403,
        'RBAC_MATRIX_ACCESS_AUTOMATION_ONLY'
      );
    }

    const usuariosAssociados = await AppDataSource.getRepository(Usuario).count({ where: { perfilId: perfil.id } });
    if (usuariosAssociados > 0) {
      throw new AdminRbacError(
        'Reatribua os colaboradores vinculados antes de excluir este perfil.',
        409,
        'PERFIL_HAS_USERS'
      );
    }

    const dadosAnteriores = {
      nome: perfil.nome,
      descricao: perfil.descricao,
      ativo: perfil.ativo,
    };
    const nomePerfil = perfil.nome;

    await AppDataSource.transaction(async (manager) => {
      await manager.getRepository(PerfilPermissao).delete({ perfilId: perfil.id });
      await manager.getRepository(Perfil).remove(perfil);
      await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
        usuarioId: contexto.usuarioId || null,
        plantaId: contexto.plantaId ?? null,
        acao: 'RBAC_PERFIL_EXCLUIDO',
        entidadeTipo: 'perfis',
        entidadeId: id,
        dadosAnteriores,
        dadosNovos: {
          excluido: true,
          descricao: `Perfil RBAC "${nomePerfil}" excluído.`,
        },
        ipAddress: contexto.ipAddress || null,
      }));
    });

    await cacheService.delByPattern('rbac:*');
    return { id, nome: nomePerfil };
  }

  private static async garantirOutroAdminRbacAtivo(
    manager: EntityManager,
    options: { excludeUserId?: string; excludePerfilIds?: string[] }
  ): Promise<void> {
    const qb = manager
      .getRepository(Usuario)
      .createQueryBuilder('u')
      .innerJoin('u.perfil', 'p')
      .where('u.ativo = true')
      .andWhere('p.ativo = true')
      .andWhere((subQb) => {
        const subQuery = subQb
          .subQuery()
          .select('1')
          .from(PerfilPermissao, 'pp')
          .where('pp.perfilId = p.id')
          .andWhere('pp.setorId IS NULL')
          .andWhere('pp.acao = :acaoRbac')
          .andWhere('pp.permitido = true')
          .getQuery();
        return `(p.nome = :perfilAuto OR EXISTS ${subQuery})`;
      })
      .setParameters({
        acaoRbac: 'TELA_GESTAO_RBAC',
        perfilAuto: PERFIL_ADMIN_AUTOMACAO,
      })
      .setLock('pessimistic_write', undefined, ['u']);

    if (options.excludeUserId) {
      qb.andWhere('u.id <> :excludeUserId', { excludeUserId: options.excludeUserId });
    }
    if (options.excludePerfilIds && options.excludePerfilIds.length > 0) {
      qb.andWhere('u.perfilId NOT IN (:...excludePerfilIds)', {
        excludePerfilIds: options.excludePerfilIds,
      });
    }

    const adminsRestantes = await qb.select(['u.id']).getMany();
    if (adminsRestantes.length === 0) {
      throw new AdminRbacError(
        'Não é possível remover o último administrador ativo com acesso à gestão de RBAC.',
        409,
        'RBAC_LAST_ADMIN_PROTECTED'
      );
    }
  }

  private static async garantirOutroAdminAutomacaoAtivo(
    manager: EntityManager,
    options: { excludeUserId?: string }
  ): Promise<void> {
    const qb = manager
      .getRepository(Usuario)
      .createQueryBuilder('u')
      .innerJoin('u.perfil', 'p')
      .where('u.ativo = true')
      .andWhere('p.ativo = true')
      .andWhere('p.nome = :perfilAuto', { perfilAuto: PERFIL_ADMIN_AUTOMACAO })
      .setLock('pessimistic_write', undefined, ['u']);

    if (options.excludeUserId) {
      qb.andWhere('u.id <> :excludeUserId', { excludeUserId: options.excludeUserId });
    }

    const adminsRestantes = await qb.select(['u.id']).getMany();
    if (adminsRestantes.length === 0) {
      throw new AdminRbacError(
        'Não é possível rebaixar ou inativar o último usuário ativo com perfil ADMIN_AUTOMACAO.',
        409,
        'RBAC_LAST_ADMIN_PROTECTED'
      );
    }
  }

  /**
   * Atualiza permissões de forma atômica calculando dependências (edição requer visualização) e gravando auditoria.
   */
  public static async atualizarPermissoes(
    itens: ItemPermissaoInput[],
    contexto: ContextoAuditoria
  ): Promise<PerfilPermissao[]> {
    const isMultiPlanta = Boolean(contexto.isAutomationActor || contexto.isMultiPlantaActor);
    const catalogo = await carregarCatalogoRbac();
    const byPermissionKey = new Map(itens.map((item) => [
      `${item.perfilId}|${item.setorId || ''}|${item.acao}`,
      item,
    ]));

    for (const screen of catalogo.screens) {
      if (!screen.editPermission) continue;
      for (const item of itens) {
        if (item.setorId !== null) continue;
        if (item.acao === screen.editPermission && item.permitido) {
          const viewKey = `${item.perfilId}||${screen.viewPermission}`;
          const explicitView = byPermissionKey.get(viewKey);
          if (explicitView?.permitido === false) {
            throw new AdminRbacError('A permissão de edição exige acesso de visualização à mesma tela.', 400, 'RBAC_EDIT_REQUIRES_VIEW');
          }
          if (!explicitView) {
            byPermissionKey.set(viewKey, {
              perfilId: item.perfilId,
              setorId: null,
              acao: screen.viewPermission,
              permitido: true,
            });
          }
        }

        if (item.acao === screen.viewPermission && !item.permitido) {
          const editKey = `${item.perfilId}||${screen.editPermission}`;
          const explicitEdit = byPermissionKey.get(editKey);
          if (explicitEdit?.permitido === true) {
            throw new AdminRbacError('Não é possível remover a visualização enquanto a edição estiver habilitada.', 400, 'RBAC_VIEW_REQUIRED_FOR_EDIT');
          }
          byPermissionKey.set(editKey, {
            perfilId: item.perfilId,
            setorId: null,
            acao: screen.editPermission,
            permitido: false,
          });
        }
      }
    }

    const itemsToSave = [...byPermissionKey.values()];
    const profileIds = [...new Set(itemsToSave.map(({ perfilId }) => perfilId))];

    const resultado = await AppDataSource.transaction(async (manager) => {
      const profiles = await manager.getRepository(Perfil).findBy({ id: In(profileIds), ativo: true });
      if (profiles.length !== profileIds.length) {
        throw new AdminRbacError('Um ou mais perfis não existem ou estão inativos.', 404, 'PERFIL_NOT_FOUND');
      }

      if (!contexto.isAutomationActor && profiles.some((profile) => profile.nome === PERFIL_ADMIN_AUTOMACAO)) {
        throw new AdminRbacError(
          'O perfil ADMIN_AUTOMACAO só pode ser administrado pela equipe de automação.',
          403,
          'RBAC_AUTOMACAO_PROFILE_PROTECTED'
        );
      }

      if (!isMultiPlanta && profiles.some((profile) => profile.nome === PERFIL_ADMIN_GLOBAL)) {
        throw new AdminRbacError(
          'O perfil ADMIN_GLOBAL só pode ser administrado por administradores multi-planta.',
          403,
          'RBAC_GLOBAL_PROFILE_PROTECTED'
        );
      }

      let actorPerfilId = contexto.perfilId ?? null;
      if (!contexto.isAutomationActor && !actorPerfilId && contexto.usuarioId) {
        const ator = await manager.getRepository(Usuario).findOne({
          where: { id: contexto.usuarioId },
          select: { id: true, perfilId: true },
        });
        actorPerfilId = ator?.perfilId ?? null;
      }

      if (!contexto.isAutomationActor && actorPerfilId && profileIds.includes(actorPerfilId)) {
        throw new AdminRbacError(
          'Não é permitido alterar as permissões do próprio perfil.',
          403,
          'RBAC_SELF_PERMISSION_EDIT_FORBIDDEN'
        );
      }

      if (!isMultiPlanta && itemsToSave.some((item) => item.setorId === null)) {
        throw new PlantaScopeError(
          'Somente administradores multi-planta podem alterar permissões globais de perfis.',
          403,
          FORBIDDEN_PLANT_SCOPE_CODE,
        );
      }

      const perfilPorId = new Map(profiles.map((p) => [p.id, p]));
      const sectorIds = [...new Set(itemsToSave.map(({ setorId }) => setorId).filter((id): id is string => !!id))];
      const setorPlantaPorId = new Map<string, string>();
      const setorPorId = new Map<string, Setor>();
      if (sectorIds.length > 0) {
        const sectors = await manager.getRepository(Setor).findBy({ id: In(sectorIds), ativo: true });
        if (sectors.length !== sectorIds.length) {
          throw new AdminRbacError('Um ou mais setores não existem ou estão inativos.', 404, 'SETOR_NOT_FOUND');
        }
        for (const sector of sectors) {
          if (!isMultiPlanta && contexto.plantaId && sector.plantaId !== contexto.plantaId) {
            throw new PlantaScopeError(
              'Não é permitido alterar permissões de setores de outra unidade.',
              403,
              FORBIDDEN_PLANT_SCOPE_CODE,
            );
          }
          setorPlantaPorId.set(sector.id, sector.plantaId);
          setorPorId.set(sector.id, sector);
        }
      }

      const plantaIdsParaNome = [
        ...new Set(
          [...setorPlantaPorId.values(), contexto.plantaId].filter((id): id is string => Boolean(id)),
        ),
      ];
      const plantasCarregadas = plantaIdsParaNome.length > 0
        ? await manager.getRepository(Planta).findBy({ id: In(plantaIdsParaNome) })
        : [];
      const plantaNomePorId = new Map(plantasCarregadas.map((p) => [p.id, p.nome]));

      if (!contexto.isAutomationActor && actorPerfilId) {
        const itensConcedidos = itemsToSave.filter((item) => item.permitido);
        if (itensConcedidos.length > 0) {
          const permissoesAtor = await manager.getRepository(PerfilPermissao).find({
            where: { perfilId: actorPerfilId, permitido: true },
          });
          const chavesAtor = new Set(
            permissoesAtor.map((perm) => `${perm.setorId ?? ''}|${perm.acao}`),
          );
          for (const item of itensConcedidos) {
            const chave = `${item.setorId ?? ''}|${item.acao}`;
            if (!chavesAtor.has(chave)) {
              throw new AdminRbacError(
                `Não é permitido conceder a permissão "${item.acao}" pois seu perfil não a possui.`,
                403,
                'RBAC_PRIVILEGE_ESCALATION_FORBIDDEN'
              );
            }
          }
        }
      }

      const perfilIdsRevogandoRbac = [
        ...new Set(
          itemsToSave
            .filter(
              (item) =>
                item.acao === 'TELA_GESTAO_RBAC' &&
                item.setorId === null &&
                item.permitido === false,
            )
            .map((item) => item.perfilId),
        ),
      ];
      if (perfilIdsRevogandoRbac.length > 0) {
        await this.garantirOutroAdminRbacAtivo(manager, {
          excludePerfilIds: perfilIdsRevogandoRbac,
        });
      }

      const permissionRepo = manager.getRepository(PerfilPermissao);
      const auditRepo = manager.getRepository(AuditLog);

      const existingPermissions = await permissionRepo.find({
        where: { perfilId: In(profileIds) },
      });
      const existingByKey = new Map(
        existingPermissions.map((p) => [`${p.perfilId}|${p.setorId ?? ''}|${p.acao}`, p]),
      );

      const resultsByIndex: Array<PerfilPermissao | null> = new Array(itemsToSave.length).fill(null);
      const entitiesToSave: PerfilPermissao[] = [];
      const pendingSaveIndices: number[] = [];
      const pendingAuditMeta: Array<{
        antes: {
          permitido: boolean;
          perfilNome: string | null;
          setorNome: string | null;
          plantaNome: string | null;
        } | null;
        perfilNome: string | null;
        setorNome: string | null;
        plantaPermissao: string | null;
        plantaNome: string | null;
      }> = [];

      for (let i = 0; i < itemsToSave.length; i++) {
        const item = itemsToSave[i];
        const key = `${item.perfilId}|${item.setorId ?? ''}|${item.acao}`;
        const existing = existingByKey.get(key);

        if (existing && existing.permitido === item.permitido) {
          resultsByIndex[i] = existing;
          continue;
        }

        const perfilNome = perfilPorId.get(item.perfilId)?.nome ?? null;
        const setorNome = item.setorId ? (setorPorId.get(item.setorId)?.nome ?? null) : null;
        const plantaPermissao = item.setorId
          ? (setorPlantaPorId.get(item.setorId) ?? contexto.plantaId ?? null)
          : (contexto.plantaId ?? null);
        const plantaNome = plantaPermissao ? (plantaNomePorId.get(plantaPermissao) ?? null) : null;

        const antes = existing
          ? {
              permitido: existing.permitido,
              perfilNome,
              setorNome,
              plantaNome,
            }
          : null;

        const entity = existing
          ? Object.assign(existing, { permitido: item.permitido })
          : permissionRepo.create(item);

        entitiesToSave.push(entity);
        pendingSaveIndices.push(i);
        pendingAuditMeta.push({
          antes,
          perfilNome,
          setorNome,
          plantaPermissao,
          plantaNome,
        });
      }

      if (entitiesToSave.length > 0) {
        const persisted = await permissionRepo.save(entitiesToSave);
        const auditLogs = persisted.map((salvo, idx) => {
          resultsByIndex[pendingSaveIndices[idx]] = salvo;
          const meta = pendingAuditMeta[idx];
          return auditRepo.create({
            usuarioId: contexto.usuarioId || null,
            plantaId: meta.plantaPermissao,
            acao: 'RBAC_PERMISSAO_ALTERADA',
            entidadeTipo: 'perfil_permissoes',
            entidadeId: salvo.id,
            dadosAnteriores: meta.antes,
            dadosNovos: {
              perfilId: salvo.perfilId,
              perfilNome: meta.perfilNome,
              setorId: salvo.setorId,
              setorNome: meta.setorNome,
              plantaNome: meta.plantaNome,
              acao: salvo.acao,
              permitido: salvo.permitido,
              descricao: `Permissão "${salvo.acao}" ${salvo.permitido ? 'concedida' : 'revogada'}${meta.perfilNome ? ` para o perfil "${meta.perfilNome}"` : ''}${meta.setorNome ? ` no setor "${meta.setorNome}"` : ''}.`,
            },
            ipAddress: contexto.ipAddress || null,
          });
        });
        await auditRepo.save(auditLogs);
      }

      return resultsByIndex.filter((item): item is PerfilPermissao => item !== null);
    });

    await cacheService.delByPattern('rbac:*');
    await invalidarCacheUsuarioAutenticacao();
    return resultado;
  }

  /**
   * Pré-cadastra um colaborador antes do primeiro login via dass_auth_service / Portal Unix.
   */
  public static async criarUsuario(
    dados: CriarUsuarioInput,
    contexto: ContextoAuditoria,
  ) {
    const isMultiPlanta = Boolean(contexto.isAutomationActor || contexto.isMultiPlantaActor);
    const usuario = dados.usuario.trim().toLowerCase();
    const nomeCompleto = dados.nomeCompleto.trim();

    let targetPlantaId: string | null;
    if (dados.plantaId) {
      if (!contexto.isAutomationActor && contexto.plantaId && dados.plantaId !== contexto.plantaId) {
        throw new PlantaScopeError(
          'Não é permitido pré-cadastrar colaboradores em outra unidade.',
          403,
          FORBIDDEN_PLANT_SCOPE_CODE,
        );
      }
      targetPlantaId = dados.plantaId;
    } else {
      targetPlantaId = contexto.plantaId ?? null;
    }

    if (!targetPlantaId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const userRepo = AppDataSource.getRepository(Usuario);
    const perfilRepo = AppDataSource.getRepository(Perfil);
    const plantaRepo = AppDataSource.getRepository(Planta);
    const setorRepo = AppDataSource.getRepository(Setor);

    const perfil = await perfilRepo.findOne({ where: { id: dados.perfilId, ativo: true } });
    if (!perfil) {
      throw new AdminRbacError('Perfil não encontrado ou inativo.', 404, 'PERFIL_NOT_FOUND');
    }

    if (!contexto.isAutomationActor && ehPerfilAdminAutomacao(perfil.nome)) {
      throw new AdminRbacError(
        'Somente usuários com perfil ADMIN_AUTOMACAO podem atribuir o perfil ADMIN_AUTOMACAO.',
        403,
        'RBAC_AUTOMACAO_ASSIGNMENT_RESTRICTED',
      );
    }

    if (!isMultiPlanta && perfil.nome === PERFIL_ADMIN_GLOBAL) {
      throw new AdminRbacError(
        'O perfil ADMIN_GLOBAL só pode ser atribuído ou alterado por administradores multi-planta.',
        403,
        'RBAC_GLOBAL_PROFILE_RESTRICTED',
      );
    }

    if (!contexto.isAutomationActor) {
      if (await perfilPossuiPermissao(perfil.id, 'TELA_GESTAO_RBAC')) {
        throw new AdminRbacError(
          'Somente a equipe de automação pode conceder ou revogar acesso à Matriz de Acessos.',
          403,
          'RBAC_MATRIX_ACCESS_AUTOMATION_ONLY',
        );
      }

      let actorPerfilId = contexto.perfilId ?? null;
      if (!actorPerfilId && contexto.usuarioId) {
        const ator = await userRepo.findOne({
          where: { id: contexto.usuarioId },
          select: { id: true, perfilId: true },
        });
        actorPerfilId = ator?.perfilId ?? null;
      }

      if (actorPerfilId) {
        const permRepo = AppDataSource.getRepository(PerfilPermissao);
        const [permissoesAtor, permissoesDestino] = await Promise.all([
          permRepo.find({ where: { perfilId: actorPerfilId, permitido: true } }),
          permRepo.find({ where: { perfilId: perfil.id, permitido: true } }),
        ]);
        const chavesAtor = new Set(
          (permissoesAtor || []).map((perm) => `${perm.setorId ?? ''}|${perm.acao}`),
        );
        const possuiPermissaoSuperior = (permissoesDestino || []).some(
          (perm) => !chavesAtor.has(`${perm.setorId ?? ''}|${perm.acao}`),
        );
        if (possuiPermissaoSuperior) {
          throw new AdminRbacError(
            'Não é permitido atribuir um perfil com permissões superiores às do seu próprio perfil.',
            403,
            'RBAC_PRIVILEGE_ESCALATION_FORBIDDEN',
          );
        }
      }
    }

    const planta = await plantaRepo.findOne({ where: { id: targetPlantaId, ativo: true } });
    if (!planta) {
      throw new AdminRbacError('Planta não encontrada ou inativa.', 404, 'PLANTA_NOT_FOUND');
    }

    let setor: Setor | null = null;
    if (dados.setorId) {
      setor = await setorRepo.findOne({ where: { id: dados.setorId, ativo: true } });
      if (!setor) {
        throw new AdminRbacError('Setor não encontrado ou inativo.', 404, 'SETOR_NOT_FOUND');
      }
      if (setor.plantaId !== planta.id) {
        if (!contexto.isAutomationActor) {
          throw new PlantaScopeError(
            'O setor informado pertence a outra unidade.',
            403,
            FORBIDDEN_PLANT_SCOPE_CODE,
          );
        }
        throw new AdminRbacError(
          'O setor selecionado não pertence à planta do colaborador.',
          400,
          'SETOR_PLANTA_MISMATCH',
        );
      }
    }

    const existente = await userRepo
      .createQueryBuilder('u')
      .where('LOWER(u.usuario) = :usuario', { usuario })
      .getOne();

    if (existente) {
      throw new AdminRbacError(
        'Já existe um colaborador cadastrado com este login corporativo.',
        409,
        'USUARIO_JA_EXISTE',
      );
    }

    const criado = await AppDataSource.transaction(async (manager) => {
      const txUserRepo = manager.getRepository(Usuario);
      const novoUsuario = txUserRepo.create({
        usuario,
        nomeCompleto,
        cargo: 'Pré-cadastrado',
        senhaHash: 'EXTERNAL_AUTH_ONLY',
        perfil,
        perfilId: perfil.id,
        planta,
        plantaId: planta.id,
        setor: setor ?? null,
        setorId: setor ? setor.id : null,
        email: null,
        ativo: true,
        podeInterromperSla: false,
        ultimoAcesso: null,
      });

      let salvo: Usuario;
      try {
        salvo = await txUserRepo.save(novoUsuario);
      } catch (error: any) {
        if (error?.code === '23505') {
          throw new AdminRbacError(
            'Já existe um colaborador cadastrado com este login corporativo.',
            409,
            'USUARIO_JA_EXISTE',
          );
        }
        throw error;
      }

      await manager.getRepository(AuditLog).save(
        manager.getRepository(AuditLog).create({
          usuarioId: contexto.usuarioId || null,
          plantaId: salvo.plantaId ?? contexto.plantaId ?? null,
          acao: 'RBAC_USUARIO_CRIADO',
          entidadeTipo: 'usuarios',
          entidadeId: salvo.id,
          dadosAnteriores: null,
          dadosNovos: {
            usuario: salvo.usuario,
            nomeCompleto: salvo.nomeCompleto,
            perfilId: salvo.perfilId,
            perfilNome: perfil.nome,
            plantaId: salvo.plantaId,
            plantaNome: planta.nome,
            setorId: salvo.setorId,
            setorNome: setor?.nome ?? null,
            ativo: salvo.ativo,
            descricao: `Colaborador "${salvo.nomeCompleto}" (@${salvo.usuario}) pré-cadastrado com perfil "${perfil.nome}".`,
          },
          ipAddress: contexto.ipAddress || null,
        }),
      );

      return salvo;
    });

    await cacheService.delByPattern('rbac:*');
    return mapearUsuarioLista({
      ...criado,
      perfil,
      planta,
      setor,
    });
  }

  /**
   * Altera o perfil, setor, planta e status de um usuário com validação de privilégios.
   */
  public static async atualizarPerfilUsuario(
    usuarioId: string,
    novoPerfilId: string,
    setorId: string | null | undefined,
    contexto: ContextoAuditoria,
    opcoes?: { plantaId?: string; ativo?: boolean }
  ): Promise<Usuario> {
    const isMultiPlanta = Boolean(contexto.isAutomationActor || contexto.isMultiPlantaActor);
    const userRepo = AppDataSource.getRepository(Usuario);
    const perfilRepo = AppDataSource.getRepository(Perfil);

    const user = await userRepo.findOne({
      where: { id: usuarioId },
      relations: { perfil: true, setor: true, planta: true },
    });

    if (!user) {
      throw new AdminRbacError('Usuário não encontrado.', 404, 'USUARIO_NOT_FOUND');
    }

    if (contexto.usuarioId && usuarioId === contexto.usuarioId && novoPerfilId !== user.perfilId) {
      throw new AdminRbacError(
        'Não é permitido alterar o próprio perfil de acesso.',
        403,
        'RBAC_SELF_PROFILE_EDIT_FORBIDDEN'
      );
    }

    if (!contexto.isAutomationActor && contexto.plantaId && user.plantaId !== contexto.plantaId) {
      throw new PlantaScopeError(
        'Não é permitido alterar colaboradores de outra unidade.',
        403,
        FORBIDDEN_PLANT_SCOPE_CODE,
      );
    }

    if (!contexto.isAutomationActor && ehPerfilAdminAutomacao(user.perfil?.nome)) {
      throw new AdminRbacError(
        'Contas e perfil ADMIN_AUTOMACAO só podem ser alterados pela equipe de automação.',
        403,
        'RBAC_AUTOMACAO_PROFILE_PROTECTED'
      );
    }

    const novoPerfil = await perfilRepo.findOne({ where: { id: novoPerfilId, ativo: true } });
    if (!novoPerfil) {
      throw new AdminRbacError('Perfil não encontrado ou inativo.', 404, 'PERFIL_NOT_FOUND');
    }

    if (!contexto.isAutomationActor && ehPerfilAdminAutomacao(novoPerfil.nome)) {
      throw new AdminRbacError(
        'Somente usuários com perfil ADMIN_AUTOMACAO podem atribuir o perfil ADMIN_AUTOMACAO.',
        403,
        'RBAC_AUTOMACAO_ASSIGNMENT_RESTRICTED'
      );
    }

    if (!isMultiPlanta && (novoPerfil.nome === PERFIL_ADMIN_GLOBAL || user.perfil?.nome === PERFIL_ADMIN_GLOBAL)) {
      throw new AdminRbacError(
        'O perfil ADMIN_GLOBAL só pode ser atribuído ou alterado por administradores multi-planta.',
        403,
        'RBAC_GLOBAL_PROFILE_RESTRICTED'
      );
    }

    if (!contexto.isAutomationActor && novoPerfil.id !== user.perfilId) {
      const [origemTemAcessoRbac, destinoTemAcessoRbac] = await Promise.all([
        perfilPossuiPermissao(user.perfilId, 'TELA_GESTAO_RBAC'),
        perfilPossuiPermissao(novoPerfil.id, 'TELA_GESTAO_RBAC'),
      ]);
      if (origemTemAcessoRbac || destinoTemAcessoRbac) {
        throw new AdminRbacError(
          'Somente a equipe de automação pode conceder ou revogar acesso à Matriz de Acessos.',
          403,
          'RBAC_MATRIX_ACCESS_AUTOMATION_ONLY'
        );
      }

      let actorPerfilId = contexto.perfilId ?? null;
      if (!actorPerfilId && contexto.usuarioId) {
        const ator = await userRepo.findOne({
          where: { id: contexto.usuarioId },
          select: { id: true, perfilId: true },
        });
        actorPerfilId = ator?.perfilId ?? null;
      }

      if (actorPerfilId) {
        const permRepo = AppDataSource.getRepository(PerfilPermissao);
        const [permissoesAtor, permissoesDestino] = await Promise.all([
          permRepo.find({ where: { perfilId: actorPerfilId, permitido: true } }),
          permRepo.find({ where: { perfilId: novoPerfil.id, permitido: true } }),
        ]);
        const chavesAtor = new Set(
          (permissoesAtor || []).map((perm) => `${perm.setorId ?? ''}|${perm.acao}`),
        );
        const possuiPermissaoSuperior = (permissoesDestino || []).some(
          (perm) => !chavesAtor.has(`${perm.setorId ?? ''}|${perm.acao}`),
        );
        if (possuiPermissaoSuperior) {
          throw new AdminRbacError(
            'Não é permitido atribuir um perfil com permissões superiores às do seu próprio perfil.',
            403,
            'RBAC_PRIVILEGE_ESCALATION_FORBIDDEN'
          );
        }
      }
    }

    const perfilAnteriorNome = user.perfil?.nome;
    const anteriores = {
      perfilId: user.perfilId,
      perfilNome: user.perfil?.nome ?? null,
      setorId: user.setorId,
      setorNome: user.setor?.nome ?? null,
      plantaId: user.plantaId,
      plantaNome: user.planta?.nome ?? null,
      ativo: user.ativo,
    };
    user.perfil = novoPerfil;
    user.perfilId = novoPerfil.id;

    if (opcoes?.plantaId !== undefined && opcoes.plantaId !== user.plantaId) {
      if (!contexto.isAutomationActor) {
        throw new PlantaScopeError(
          'Somente a equipe de automação pode transferir colaboradores entre unidades.',
          403,
          FORBIDDEN_PLANT_SCOPE_CODE,
        );
      }
      const plantaRepo = AppDataSource.getRepository(Planta);
      const novaPlanta = await plantaRepo.findOne({ where: { id: opcoes.plantaId, ativo: true } });
      if (!novaPlanta) {
        throw new AdminRbacError('Planta não encontrada ou inativa.', 404, 'PLANTA_NOT_FOUND');
      }
      user.planta = novaPlanta;
      user.plantaId = novaPlanta.id;
      if (setorId === undefined && user.setor && user.setor.plantaId !== novaPlanta.id) {
        user.setor = null;
        user.setorId = null;
      }
    }

    if (setorId !== undefined) {
      if (setorId === null || setorId === '') {
        user.setor = null;
        user.setorId = null;
      } else {
        const setorRepo = AppDataSource.getRepository(Setor);
        const setor = await setorRepo.findOne({ where: { id: setorId, ativo: true } });
        if (!setor) {
          throw new AdminRbacError('Setor não encontrado ou inativo.', 404, 'SETOR_NOT_FOUND');
        }
        if (setor.plantaId !== user.plantaId) {
          if (!contexto.isAutomationActor) {
            throw new PlantaScopeError(
              'O setor informado pertence a outra unidade.',
              403,
              FORBIDDEN_PLANT_SCOPE_CODE,
            );
          }
          throw new AdminRbacError(
            'O setor selecionado não pertence à planta do colaborador.',
            400,
            'SETOR_PLANTA_MISMATCH'
          );
        }
        user.setor = setor;
        user.setorId = setor.id;
      }
    }

    if (opcoes?.ativo !== undefined && opcoes.ativo !== user.ativo) {
      if (opcoes.ativo === false && usuarioId === contexto.usuarioId) {
        throw new AdminRbacError(
          'Não é possível inativar o próprio usuário.',
          409,
          'RBAC_SELF_DEACTIVATE_FORBIDDEN'
        );
      }
      user.ativo = opcoes.ativo;
    }

    const eraAdminAutomacaoAtivo =
      anteriores.ativo === true && ehPerfilAdminAutomacao(perfilAnteriorNome);
    const continuaAdminAutomacaoAtivo =
      user.ativo === true && ehPerfilAdminAutomacao(novoPerfil.nome);

    const eraAdminRbac =
      anteriores.ativo === true &&
      (perfilAnteriorNome === PERFIL_ADMIN_AUTOMACAO ||
        (await perfilPossuiPermissao(anteriores.perfilId, 'TELA_GESTAO_RBAC')));
    const continuaAdminRbac =
      user.ativo === true &&
      (novoPerfil.nome === PERFIL_ADMIN_AUTOMACAO ||
        (user.perfilId === anteriores.perfilId
          ? eraAdminRbac
          : await perfilPossuiPermissao(novoPerfil.id, 'TELA_GESTAO_RBAC')));

    const resultado = await AppDataSource.transaction(async (manager) => {
      if (eraAdminAutomacaoAtivo && !continuaAdminAutomacaoAtivo) {
        await this.garantirOutroAdminAutomacaoAtivo(manager, { excludeUserId: user.id });
      }
      if (eraAdminRbac && !continuaAdminRbac) {
        await this.garantirOutroAdminRbacAtivo(manager, { excludeUserId: user.id });
      }
      const atualizado = await manager.getRepository(Usuario).save(user);
      const novos = {
        perfilId: atualizado.perfilId,
        perfilNome: user.perfil?.nome ?? novoPerfil.nome ?? null,
        setorId: atualizado.setorId,
        setorNome: user.setor?.nome ?? null,
        plantaId: atualizado.plantaId,
        plantaNome: user.planta?.nome ?? null,
        ativo: atualizado.ativo,
      };
      if (JSON.stringify(anteriores) !== JSON.stringify(novos)) {
        await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
          usuarioId: contexto.usuarioId || null,
          plantaId: atualizado.plantaId ?? contexto.plantaId ?? null,
          acao: 'RBAC_USUARIO_ATUALIZADO',
          entidadeTipo: 'usuarios',
          entidadeId: atualizado.id,
          dadosAnteriores: anteriores,
          dadosNovos: {
            ...novos,
            descricao: `Perfil/setor do usuário "${atualizado.nomeCompleto || atualizado.usuario}" atualizado.`,
          },
          ipAddress: contexto.ipAddress || null,
        }));
      }
      return atualizado;
    });

    await cacheService.delByPattern('rbac:*');
    await invalidarCacheUsuarioAutenticacao();
    return resultado;
  }

  /**
   * Concede ou revoga permissão individual de pausar o SLA de fábrica.
   */
  public static async atualizarPermissaoPausaSla(
    usuarioId: string,
    permitido: boolean,
    contexto: ContextoAuditoria
  ): Promise<{ id: string; podeInterromperSla: boolean }> {
    if (!contexto.isAutomationActor) {
      throw new AdminRbacError(
        'Somente ADMIN_AUTOMACAO pode definir quem pode interromper o SLA.',
        403,
        'RBAC_AUTOMACAO_REQUIRED'
      );
    }

    const userRepo = AppDataSource.getRepository(Usuario);
    const user = await userRepo.findOne({ where: { id: usuarioId }, relations: { perfil: true } });
    if (!user) {
      throw new AdminRbacError('Usuário não encontrado.', 404, 'USUARIO_NOT_FOUND');
    }

    if (!contexto.isAutomationActor && contexto.plantaId && user.plantaId !== contexto.plantaId) {
      throw new PlantaScopeError(
        'Não é permitido alterar colaboradores de outra unidade.',
        403,
        FORBIDDEN_PLANT_SCOPE_CODE,
      );
    }

    if (ehPerfilAdminAutomacao(user.perfil?.nome)) {
      throw new AdminRbacError(
        'Contas ADMIN_AUTOMACAO mantêm acesso permanente à interrupção do SLA.',
        409,
        'RBAC_AUTOMACAO_PERMISSION_PROTECTED'
      );
    }

    const anterior = user.podeInterromperSla;
    return await AppDataSource.transaction(async (manager) => {
      user.podeInterromperSla = permitido;
      const atualizado = await manager.getRepository(Usuario).save(user);
      await invalidarCacheUsuarioAutenticacao(atualizado.usuario);
      if (anterior !== permitido) {
        await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
          usuarioId: contexto.usuarioId || null,
          plantaId: atualizado.plantaId ?? contexto.plantaId ?? null,
          acao: 'RBAC_USUARIO_PAUSA_SLA_ALTERADA',
          entidadeTipo: 'usuarios',
          entidadeId: atualizado.id,
          dadosAnteriores: { podeInterromperSla: anterior },
          dadosNovos: {
            podeInterromperSla: permitido,
            descricao: `Permissão de pausa de SLA para "${atualizado.nomeCompleto || atualizado.usuario}" ${permitido ? 'habilitada' : 'revogada'}.`,
          },
          ipAddress: contexto.ipAddress || null,
        }));
      }
      return { id: atualizado.id, podeInterromperSla: atualizado.podeInterromperSla };
    });
  }
}

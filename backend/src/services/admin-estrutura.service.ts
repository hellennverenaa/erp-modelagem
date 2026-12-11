import { invalidarCacheUsuarioAutenticacao } from '../middlewares/auth.middleware';
import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Setor } from '../entities/Setor';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Planta } from '../entities/Planta';
import { Perfil } from '../entities/Perfil';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { AuditLog } from '../entities/AuditLog';
import { PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { assertPlantaScopeMatch } from '../middlewares/planta-scope';
import { AdminRbacService, type ListarUsuariosOptions } from './admin-rbac.service';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';

export class AdminEstruturaError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AdminEstruturaError';
  }
}

export class AdminEstruturaService {
  public async listarSetores(incluirInativos: boolean, plantaId?: string | null) {
    const where: Record<string, unknown> = {};
    if (!incluirInativos) where.ativo = true;
    if (plantaId) where.plantaId = plantaId;

    const setores = await AppDataSource.getRepository(Setor).find({
      where,
      order: { ordemFluxo: 'ASC' },
    });

    const tipoIds = [...new Set(setores.map((s) => s.tipoOpcaoId).filter(Boolean))];
    const opcoes = tipoIds.length > 0
      ? await AppDataSource.getRepository(ConfigOpcao).find({ where: { id: In(tipoIds) } })
      : [];
    const opcaoPorId = new Map(opcoes.map((o) => [o.id, o]));

    return setores.map((s) => {
      const opcao = opcaoPorId.get(s.tipoOpcaoId);
      return {
        ...s,
        slaPadraoMin: s.slaPadraoMin,
        tipoOpcaoValor: opcao?.valor ?? null,
        tipoOpcaoLabel: opcao?.label ?? null,
      };
    });
  }

  public async atualizarSetor(
    id: string,
    payload: {
      ativo?: boolean;
      nome?: string;
      ordemFluxo?: number;
      isCondicional?: boolean;
      slaPadraoMin?: number;
    },
    scope?: { plantaId?: string | null; isAdminAutomacao?: boolean },
    auditoria?: ContextoAuditoria,
  ) {
    const setorRepo = AppDataSource.getRepository(Setor);
    const setor = await setorRepo.findOne({ where: { id } });
    if (!setor) {
      throw new AdminEstruturaError(404, 'SETOR_NOT_FOUND', 'Setor não encontrado');
    }
    if (scope) {
      assertPlantaScopeMatch(scope.plantaId, setor.plantaId, Boolean(scope.isAdminAutomacao));
    }

    const dadosAnteriores = {
      nome: setor.nome,
      ativo: setor.ativo,
      ordemFluxo: setor.ordemFluxo,
      isCondicional: setor.isCondicional,
      slaPadraoMin: setor.slaPadraoMin,
    };

    if (payload.ativo !== undefined) setor.ativo = Boolean(payload.ativo);
    if (payload.nome !== undefined) setor.nome = String(payload.nome).trim();
    if (payload.ordemFluxo !== undefined) setor.ordemFluxo = Number(payload.ordemFluxo);
    if (payload.isCondicional !== undefined) setor.isCondicional = Boolean(payload.isCondicional);
    if (payload.slaPadraoMin !== undefined) setor.slaPadraoMin = Number(payload.slaPadraoMin);

    const dadosNovos = {
      nome: setor.nome,
      ativo: setor.ativo,
      ordemFluxo: setor.ordemFluxo,
      isCondicional: setor.isCondicional,
      slaPadraoMin: setor.slaPadraoMin,
    };

    const atualizado = await AppDataSource.transaction(async (manager) => {
      const salvo = await manager.getRepository(Setor).save(setor);
      if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosNovos)) {
        await registrarAuditoria(manager, {
          usuarioId: auditoria?.usuarioId ?? null,
          plantaId: salvo.plantaId,
          ipAddress: auditoria?.ipAddress ?? null,
          acao: 'SETOR_ATUALIZADO',
          entidadeTipo: 'setores',
          entidadeId: salvo.id,
          dadosAnteriores,
          dadosNovos: {
            ...dadosNovos,
            descricao: `Setor "${salvo.nome}" atualizado (SLA padrão: ${salvo.slaPadraoMin} min, ativo: ${salvo.ativo ? 'sim' : 'não'}).`,
          },
        });
      }
      return salvo;
    });

    await cacheService.delByPattern(`rota:*:${atualizado.plantaId}*`);
    return atualizado;
  }

  public async listarConfigOpcoes(categoria?: string, plantaId?: string | null): Promise<ConfigOpcao[]> {
    const configOpcaoRepo = AppDataSource.getRepository(ConfigOpcao);
    if (categoria) {
      const qb = configOpcaoRepo
        .createQueryBuilder('co')
        .innerJoin('co.categoria', 'cat')
        .where('cat.slug = :categoria', { categoria })
        .andWhere('cat.ativo = true')
        .andWhere('co.ativo = true');
      if (plantaId) {
        qb.andWhere('co.plantaId = :plantaId', { plantaId });
      }
      return qb.orderBy('co.ordem', 'ASC').getMany();
    }
    return configOpcaoRepo.find({
      where: plantaId ? { ativo: true, plantaId } : { ativo: true },
      order: { ordem: 'ASC' },
    });
  }

  public async listarPlantas(incluirInativas: boolean, plantaId?: string | null): Promise<Planta[]> {
    const where: Record<string, unknown> = {};
    if (!incluirInativas) where.ativo = true;
    if (plantaId) where.id = plantaId;

    return AppDataSource.getRepository(Planta).find({
      where,
      order: { nome: 'ASC' },
    });
  }

  public async atualizarPlanta(
    id: string,
    payload: { ativo?: boolean; nome?: string; endereco?: string; cidade?: string; estado?: string },
    scope?: { plantaId?: string | null; isAdminAutomacao?: boolean },
    auditoria?: ContextoAuditoria,
  ) {
    const plantaRepo = AppDataSource.getRepository(Planta);
    const planta = await plantaRepo.findOne({ where: { id } });
    if (!planta) {
      throw new AdminEstruturaError(404, 'PLANTA_NOT_FOUND', 'Planta não encontrada');
    }
    if (scope && !scope.isAdminAutomacao) {
      assertPlantaScopeMatch(scope.plantaId, planta.id);
    }

    const dadosAnteriores = {
      nome: planta.nome,
      ativo: planta.ativo,
      endereco: planta.endereco,
      cidade: planta.cidade,
      estado: planta.estado,
    };

    if (payload.ativo !== undefined) planta.ativo = Boolean(payload.ativo);
    if (payload.nome !== undefined) planta.nome = String(payload.nome).trim();
    if (payload.endereco !== undefined) planta.endereco = String(payload.endereco).trim();
    if (payload.cidade !== undefined) planta.cidade = String(payload.cidade).trim();
    if (payload.estado !== undefined) planta.estado = String(payload.estado).trim();

    const dadosNovos = {
      nome: planta.nome,
      ativo: planta.ativo,
      endereco: planta.endereco,
      cidade: planta.cidade,
      estado: planta.estado,
    };

    return AppDataSource.transaction(async (manager) => {
      const salva = await manager.getRepository(Planta).save(planta);
      if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosNovos)) {
        await registrarAuditoria(manager, {
          usuarioId: auditoria?.usuarioId ?? null,
          plantaId: salva.id,
          ipAddress: auditoria?.ipAddress ?? null,
          acao: 'PLANTA_ATUALIZADA',
          entidadeTipo: 'plantas',
          entidadeId: salva.id,
          dadosAnteriores,
          dadosNovos: {
            ...dadosNovos,
            descricao: `Planta "${salva.nome}" atualizada (ativa: ${salva.ativo ? 'sim' : 'não'}).`,
          },
        });
      }
      await invalidarCacheUsuarioAutenticacao();
      return salva;
    });
  }

  public async listarUsuarios(
    automationActor: boolean,
    plantaId?: string | null,
    options?: ListarUsuariosOptions,
  ) {
    return AdminRbacService.listarUsuarios(automationActor, plantaId, options);
  }

  public async listarPermissoesDoPerfil(perfilId: string, automationActor: boolean) {
    const profile = await AppDataSource.getRepository(Perfil).findOne({ where: { id: perfilId } });
    if (!profile) {
      throw new AdminEstruturaError(404, 'PERFIL_NOT_FOUND', 'Perfil não encontrado.');
    }
    if (!automationActor && profile.nome === PERFIL_ADMIN_AUTOMACAO) {
      throw new AdminEstruturaError(
        403,
        'RBAC_AUTOMACAO_PROFILE_PROTECTED',
        'A matriz do perfil ADMIN_AUTOMACAO é restrita à equipe de automação.',
      );
    }
    return AppDataSource.getRepository(PerfilPermissao).find({
      where: { perfilId },
      relations: { setor: true },
    });
  }

  public async listarAuditoriaRbac(offset: number, limit: number, plantaId?: string | null) {
    const qb = AppDataSource.getRepository(AuditLog)
      .createQueryBuilder('audit')
      .leftJoinAndSelect('audit.usuario', 'usuario')
      .where('left(audit.acao, 5) = :prefix', { prefix: 'RBAC_' });

    if (plantaId) {
      qb.andWhere(
        "(audit.plantaId = :plantaId OR (audit.plantaId IS NULL AND audit.entidadeTipo IN ('perfis', 'perfil_permissoes')))",
        { plantaId },
      );
    }

    const [rows, total] = await qb
      .orderBy('audit.createdAt', 'DESC')
      .addOrderBy('audit.id', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();

    return {
      total,
      items: rows.map((row) => ({
        id: row.id,
        acao: row.acao,
        entidadeTipo: row.entidadeTipo,
        entidadeId: row.entidadeId,
        dadosAnteriores: row.dadosAnteriores,
        dadosNovos: row.dadosNovos,
        createdAt: row.createdAt,
        usuario: row.usuario ? { nomeCompleto: row.usuario.nomeCompleto, usuario: row.usuario.usuario } : null,
      })),
    };
  }
}

export const adminEstruturaService = new AdminEstruturaService();

import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Setor } from '../entities/Setor';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Planta } from '../entities/Planta';
import { Usuario } from '../entities/Usuario';
import { Perfil } from '../entities/Perfil';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { AuditLog } from '../entities/AuditLog';
import { ehUsuarioAdminAutomacao, PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';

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
  public async listarSetores(incluirInativos: boolean) {
    const setores = await AppDataSource.getRepository(Setor).find({
      where: incluirInativos ? {} : { ativo: true },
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
  ) {
    const setorRepo = AppDataSource.getRepository(Setor);
    const setor = await setorRepo.findOne({ where: { id } });
    if (!setor) {
      throw new AdminEstruturaError(404, 'SETOR_NOT_FOUND', 'Setor não encontrado');
    }

    if (payload.ativo !== undefined) setor.ativo = Boolean(payload.ativo);
    if (payload.nome !== undefined) setor.nome = String(payload.nome).trim();
    if (payload.ordemFluxo !== undefined) setor.ordemFluxo = Number(payload.ordemFluxo);
    if (payload.isCondicional !== undefined) setor.isCondicional = Boolean(payload.isCondicional);
    if (payload.slaPadraoMin !== undefined) setor.slaPadraoMin = Number(payload.slaPadraoMin);

    return setorRepo.save(setor);
  }

  public async listarConfigOpcoes(categoria?: string): Promise<ConfigOpcao[]> {
    const configOpcaoRepo = AppDataSource.getRepository(ConfigOpcao);
    if (categoria) {
      return configOpcaoRepo
        .createQueryBuilder('co')
        .leftJoin('co.categoria', 'cat')
        .where('cat.valor = :categoria', { categoria })
        .andWhere('co.ativo = true')
        .orderBy('co.ordem', 'ASC')
        .getMany();
    }
    return configOpcaoRepo.find({ where: { ativo: true }, order: { ordem: 'ASC' } });
  }

  public async listarPlantas(incluirInativas: boolean): Promise<Planta[]> {
    return AppDataSource.getRepository(Planta).find({
      where: incluirInativas ? {} : { ativo: true },
      order: { nome: 'ASC' },
    });
  }

  public async atualizarPlanta(
    id: string,
    payload: { ativo?: boolean; nome?: string; endereco?: string; cidade?: string; estado?: string },
  ) {
    const plantaRepo = AppDataSource.getRepository(Planta);
    const planta = await plantaRepo.findOne({ where: { id } });
    if (!planta) {
      throw new AdminEstruturaError(404, 'PLANTA_NOT_FOUND', 'Planta não encontrada');
    }

    if (payload.ativo !== undefined) planta.ativo = Boolean(payload.ativo);
    if (payload.nome !== undefined) planta.nome = String(payload.nome).trim();
    if (payload.endereco !== undefined) planta.endereco = String(payload.endereco).trim();
    if (payload.cidade !== undefined) planta.cidade = String(payload.cidade).trim();
    if (payload.estado !== undefined) planta.estado = String(payload.estado).trim();

    return plantaRepo.save(planta);
  }

  public async listarUsuarios(automationActor: boolean) {
    const users = await AppDataSource.getRepository(Usuario).find({
      relations: { perfil: true, setor: true, planta: true },
      order: { nomeCompleto: 'ASC' },
    });

    const visibleUsers = automationActor
      ? users
      : users.filter((user) => user.perfil?.nome !== PERFIL_ADMIN_AUTOMACAO && !ehUsuarioAdminAutomacao(user.usuario));

    return visibleUsers.map((user) => ({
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
        user.podeInterromperSla ||
        (user.perfil?.nome === PERFIL_ADMIN_AUTOMACAO && ehUsuarioAdminAutomacao(user.usuario)),
    }));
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

  public async listarAuditoriaRbac(offset: number, limit: number) {
    const [rows, total] = await AppDataSource.getRepository(AuditLog)
      .createQueryBuilder('audit')
      .leftJoinAndSelect('audit.usuario', 'usuario')
      .where('left(audit.acao, 5) = :prefix', { prefix: 'RBAC_' })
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

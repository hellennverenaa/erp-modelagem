import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  assertPlantaAccess,
  FORBIDDEN_PLANT_SCOPE_CODE,
  isAdminAutomacao,
  isMultiPlantaAdmin,
  PlantaScopeError,
  resolvePlantaScope,
} from '../planta-scope';
import { AppDataSource } from '../../config/database';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { Usuario } from '../../entities/Usuario';
import { Planta } from '../../entities/Planta';
import { PerfilPermissao } from '../../entities/PerfilPermissao';
import { Setor } from '../../entities/Setor';
import { OcorrenciaProducao } from '../../entities/OcorrenciaProducao';
import { Inspecao } from '../../entities/Inspecao';
import { DossieModelo } from '../../entities/DossieModelo';
import { ConfiguracaoSistema } from '../../entities/ConfiguracaoSistema';
import { AuditLog } from '../../entities/AuditLog';
import { EtapaCorte } from '../../entities/EtapaCorte';
import { EstacaoTrabalho } from '../../entities/EstacaoTrabalho';
import { Peca } from '../../entities/Peca';
import { Divergencia } from '../../entities/Divergencia';
import { LotesController } from '../../controllers/lotes.controller';
import { RotasController } from '../../controllers/rotas.controller';
import { OcorrenciasController } from '../../controllers/ocorrencias.controller';
import { InspecoesController } from '../../controllers/inspecoes.controller';
import { AdminController } from '../../controllers/admin.controller';
import { DashboardController } from '../../controllers/dashboard.controller';
import { ConfiguracoesController } from '../../controllers/configuracoes.controller';
import { DossieController } from '../../controllers/dossie.controller';
import { obterStatusJobEtiqueta, downloadJobEtiqueta } from '../../controllers/etiqueta.controller';
import { ApoioController } from '../../controllers/apoio.controller';
import { CorteController } from '../../controllers/corte.controller';
import { documentosQueueService } from '../../queues/documentos.queue';
import { PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL } from '../../config/rbac.constants';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
    query: vi.fn(),
    manager: {},
  },
}));

vi.mock('../../config/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../services/cache.service', () => ({
  cacheService: {
    remember: vi.fn(async (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn()),
    delByPattern: vi.fn(),
    del: vi.fn(),
  },
}));

const PLANTA_SEST = '11111111-1111-4111-8111-111111111111';
const PLANTA_ITABUNA = '22222222-2222-4222-8222-222222222222';

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

describe('planta-scope — Isolamento Rigoroso de Unidade (plantaId)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('resolvePlantaScope e assertPlantaAccess', () => {
    it.each([
      'OPERADOR',
      'MODELISTA',
      'ENGENHARIA',
      'PCP',
      'QUALIDADE',
      'GESTOR',
    ])('ignora plantaId externo enviado por %s da unidade SEST e força sempre req.user.plantaId', (perfilNome) => {
      const req = {
        user: {
          userId: 'usr-sest',
          perfilId: 'perfil-comum',
          perfilNome,
          plantaId: PLANTA_SEST,
        },
      } as Pick<Request, 'user'>;

      expect(isAdminAutomacao(req.user)).toBe(false);
      expect(resolvePlantaScope(req, PLANTA_ITABUNA)).toBe(PLANTA_SEST);
      expect(resolvePlantaScope(req)).toBe(PLANTA_SEST);
    });

    it('lança 403 FORBIDDEN_PLANT_SCOPE para usuário comum sem plantaId associada', () => {
      const req = {
        user: {
          userId: 'usr-sem-planta',
          perfilId: 'perfil-comum',
          perfilNome: 'OPERADOR',
          plantaId: '',
        },
      } as unknown as Pick<Request, 'user'>;

      expect(() => resolvePlantaScope(req, PLANTA_ITABUNA)).toThrow(PlantaScopeError);
      try {
        resolvePlantaScope(req, PLANTA_ITABUNA);
      } catch (err) {
        expect(err).toBeInstanceOf(PlantaScopeError);
        expect((err as PlantaScopeError).statusCode).toBe(403);
        expect((err as PlantaScopeError).code).toBe(FORBIDDEN_PLANT_SCOPE_CODE);
      }
    });

    it('lança 401 AUTH_UNAUTHENTICATED quando não há usuário autenticado', () => {
      const req = { user: undefined } as Pick<Request, 'user'>;
      expect(() => resolvePlantaScope(req)).toThrow(
        expect.objectContaining({ statusCode: 401, code: 'AUTH_UNAUTHENTICATED' }),
      );
    });

    it('força req.user.plantaId para ADMIN_AUTOMACAO e rejeita plantaId vazio com 403', () => {
      const req = {
        user: {
          userId: 'usr-auto',
          perfilId: 'perfil-auto',
          perfilNome: PERFIL_ADMIN_AUTOMACAO,
          plantaId: PLANTA_SEST,
          usuario: 'hellen.magalhaes',
        },
      } as Pick<Request, 'user'>;

      expect(isAdminAutomacao(req.user)).toBe(true);
      expect(resolvePlantaScope(req, PLANTA_ITABUNA)).toBe(PLANTA_SEST);
      expect(resolvePlantaScope(req)).toBe(PLANTA_SEST);
      expect(() =>
        resolvePlantaScope({ user: { ...req.user, plantaId: '' } as Request['user'] }),
      ).toThrow(expect.objectContaining({ statusCode: 403, code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });

    it('bloqueia acesso direto a recurso de outra planta com 403 FORBIDDEN_PLANT_SCOPE mesmo para ADMIN_AUTOMACAO', () => {
      const reqSest = {
        user: {
          userId: 'usr-sest',
          perfilNome: 'QUALIDADE',
          plantaId: PLANTA_SEST,
        },
      } as Pick<Request, 'user'>;

      expect(() => assertPlantaAccess(reqSest, PLANTA_SEST)).not.toThrow();
      expect(() => assertPlantaAccess(reqSest, PLANTA_ITABUNA)).toThrow(
        expect.objectContaining({ statusCode: 403, code: FORBIDDEN_PLANT_SCOPE_CODE }),
      );

      const reqAdmin = {
        user: {
          userId: 'usr-auto',
          perfilNome: PERFIL_ADMIN_AUTOMACAO,
          plantaId: PLANTA_SEST,
        },
      } as Pick<Request, 'user'>;
      expect(() => assertPlantaAccess(reqAdmin, PLANTA_ITABUNA)).toThrow(
        expect.objectContaining({ statusCode: 403, code: FORBIDDEN_PLANT_SCOPE_CODE }),
      );
    });
  });

  describe('Isolamento nos Controllers Operacionais (SEST vs ADMIN_AUTOMACAO)', () => {
    it('LotesController.getLoteById bloqueia usuário SEST acessando ordem de Itabuna com 403 FORBIDDEN_PLANT_SCOPE', async () => {
      const ordemItabunaId = '33333333-3333-4333-8333-333333333333';
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === OrdemTeste) {
          return {
            findOne: vi.fn().mockResolvedValue({ id: ordemItabunaId, plantaId: PLANTA_ITABUNA }),
          } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new LotesController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'PCP', plantaId: PLANTA_SEST },
        params: { id: ordemItabunaId },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.getLoteById(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }),
      );
    });

    it('RotasController.getRota bloqueia usuário SEST consultando rota de Itabuna com 403 FORBIDDEN_PLANT_SCOPE', async () => {
      const modeloId = '44444444-4444-4444-8444-444444444444';
      const controller = new RotasController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'ENGENHARIA', plantaId: PLANTA_SEST },
        params: { modeloId },
        query: { plantaId: PLANTA_ITABUNA },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.getRota(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }),
      );
    });

    it('OcorrenciasController.resolverOcorrencia bloqueia usuário SEST tentando resolver ocorrência de Itabuna', async () => {
      const ocorrenciaId = '55555555-5555-4555-8555-555555555555';
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === OcorrenciaProducao) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: ocorrenciaId,
              ordemTeste: { plantaId: PLANTA_ITABUNA },
            }),
          } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new OcorrenciasController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'GESTOR', plantaId: PLANTA_SEST },
        params: { id: ocorrenciaId },
        body: { resolucaoDescricao: 'Tentativa indevida' },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.resolverOcorrencia(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }),
      );
    });

    it('InspecoesController.createInspecao bloqueia usuário SEST tentando inspecionar ordem de Itabuna', async () => {
      const ordemItabunaId = '66666666-6666-4666-8666-666666666666';
      const setorId = '77777777-7777-4777-8777-777777777777';

      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === Setor) {
          return { find: vi.fn().mockResolvedValue([{ id: setorId }]) } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const managerMock: any = {
        getRepository: vi.fn((entity: any) => {
          if (entity === OrdemTeste) {
            return {
              findOne: vi.fn().mockResolvedValue({ id: ordemItabunaId, plantaId: PLANTA_ITABUNA, status: 'COSTURA' }),
            };
          }
          if (entity === Inspecao) return {};
          throw new Error(`Repositório não mockado: ${entity?.name}`);
        }),
      };
      vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

      const controller = new InspecoesController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'QUALIDADE', plantaId: PLANTA_SEST },
        body: {
          ordemTesteId: ordemItabunaId,
          setorId,
          tipoInspecao: 'SAIDA_SETOR',
          tipoLote: 'LOTE_PRINCIPAL',
          resultado: 'APROVADO',
        },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.createInspecao(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }),
      );
    });

    it('AdminController.getUsuarios força filtro da planta ativa da sessão tanto para usuário comum quanto para ADMIN_AUTOMACAO', async () => {
      const qbMock: any = {
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue([]),
        getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
      };
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === Usuario) return { createQueryBuilder: vi.fn(() => qbMock) } as any;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new AdminController();

      // Gestor SEST tentando consultar colaboradores de Itabuna -> filtrado para SEST
      const reqSest = {
        user: {
          userId: 'usr-gestor',
          perfilId: 'p-gestor',
          perfilNome: 'GESTOR',
          plantaId: PLANTA_SEST,
          usuario: 'gestor.sest',
        },
        query: { plantaId: PLANTA_ITABUNA },
      } as unknown as Request;
      const resSest = criarResponseMock();

      await controller.getUsuarios(reqSest, resSest);

      expect(qbMock.andWhere).toHaveBeenCalledWith('u.plantaId = :plantaId', {
        plantaId: PLANTA_SEST,
      });

      // ADMIN_AUTOMACAO com unidade Itabuna selecionada via x-planta-id (req.user.plantaId) -> filtrado estritamente para Itabuna
      qbMock.andWhere.mockClear();
      const reqAdmin = {
        user: {
          userId: 'usr-auto',
          perfilId: 'p-auto',
          perfilNome: PERFIL_ADMIN_AUTOMACAO,
          plantaId: PLANTA_ITABUNA,
          usuario: 'hellen.magalhaes',
        },
        query: { plantaId: PLANTA_SEST },
      } as unknown as Request;
      const resAdmin = criarResponseMock();

      await controller.getUsuarios(reqAdmin, resAdmin);

      expect(qbMock.andWhere).toHaveBeenCalledWith('u.plantaId = :plantaId', {
        plantaId: PLANTA_ITABUNA,
      });
    });

    it('AdminController.getPlantas retorna todas as plantas apenas para ADMIN_AUTOMACAO/multi-planta (ACESSAR_TODAS_PLANTAS), e filtra para gestor local mesmo com ADMINISTRAR_CONFIGURACOES', async () => {
      const findPlantasMock = vi.fn().mockResolvedValue([]);
      const findPermissoesMock = vi.fn().mockResolvedValue([]);
      const findOnePermissaoMock = vi.fn().mockResolvedValue(null);
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === Planta) return { find: findPlantasMock } as any;
        if (entity === PerfilPermissao) {
          return { find: findPermissoesMock, findOne: findOnePermissaoMock } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new AdminController();

      const reqAdmin = {
        user: {
          userId: 'usr-auto',
          perfilId: 'p-auto',
          perfilNome: PERFIL_ADMIN_AUTOMACAO,
          plantaId: PLANTA_SEST,
          usuario: 'hellen.magalhaes',
        },
        query: { incluirInativas: 'true' },
      } as unknown as Request;
      const resAdmin = criarResponseMock();

      await controller.getPlantas(reqAdmin, resAdmin);

      expect(findPlantasMock).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );

      findPlantasMock.mockClear();
      findPermissoesMock.mockResolvedValueOnce([{ acao: 'ADMINISTRAR_CONFIGURACOES', permitido: true }]);
      findOnePermissaoMock.mockResolvedValueOnce(null);
      const reqAdminConfig = {
        user: {
          userId: 'usr-config',
          perfilId: 'p-config',
          perfilNome: 'COORDENADOR',
          plantaId: PLANTA_SEST,
          usuario: 'coord.sest',
        },
        query: { incluirInativas: 'true' },
      } as unknown as Request;
      const resAdminConfig = criarResponseMock();

      await controller.getPlantas(reqAdminConfig, resAdminConfig);

      expect(findPlantasMock).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: PLANTA_SEST } }),
      );

      findPlantasMock.mockClear();
      findPermissoesMock.mockResolvedValueOnce([{ acao: 'ACESSAR_TODAS_PLANTAS', permitido: true }]);
      const reqMultiPerm = {
        user: {
          userId: 'usr-multi',
          perfilId: 'p-multi',
          perfilNome: 'COORDENADOR_CORP',
          plantaId: PLANTA_SEST,
          usuario: 'corp.sest',
        },
        query: { incluirInativas: 'true' },
      } as unknown as Request;
      const resMultiPerm = criarResponseMock();

      await controller.getPlantas(reqMultiPerm, resMultiPerm);

      expect(findPlantasMock).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: PLANTA_SEST } }),
      );

      findPlantasMock.mockClear();
      findPermissoesMock.mockResolvedValueOnce([]);
      findOnePermissaoMock.mockResolvedValueOnce(null);
      const reqSest = {
        user: {
          userId: 'usr-sest',
          perfilId: 'p-gestor',
          perfilNome: 'GESTOR',
          plantaId: PLANTA_SEST,
          usuario: 'gestor.sest',
        },
        query: { incluirInativas: 'true' },
      } as unknown as Request;
      const resSest = criarResponseMock();

      await controller.getPlantas(reqSest, resSest);

      expect(findPlantasMock).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: PLANTA_SEST } }),
      );
    });

    it('DashboardController.getFilters ignora plantaId de Itabuna para usuário SEST e retorna apenas SEST', async () => {
      const findPlantasMock = vi.fn().mockResolvedValue([{ id: PLANTA_SEST, nome: 'SEST', ativo: true }]);
      const findSetoresMock = vi.fn().mockResolvedValue([]);
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity.name === 'Planta') return { find: findPlantasMock } as any;
        if (entity.name === 'Setor') return { find: findSetoresMock } as any;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new DashboardController();
      const reqSest = {
        user: {
          userId: 'usr-sest',
          perfilId: 'p-op',
          perfilNome: 'OPERADOR',
          plantaId: PLANTA_SEST,
        },
        query: { plantaId: PLANTA_ITABUNA },
      } as unknown as Request;
      const resSest = criarResponseMock();

      await controller.getFilters(reqSest, resSest);

      expect(findPlantasMock).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: PLANTA_SEST } }),
      );
      expect(resSest.json).toHaveBeenCalledWith(
        expect.objectContaining({
          acessoTodasPlantas: false,
          plantaId: PLANTA_SEST,
        }),
      );
    });

    it('isMultiPlantaAdmin reconhece exclusivamente ADMIN_AUTOMACAO e rejeita ADMIN_GLOBAL', () => {
      const reqGlobal = {
        user: {
          userId: 'usr-global',
          perfilId: 'perf-global',
          perfilNome: PERFIL_ADMIN_GLOBAL,
          plantaId: PLANTA_SEST,
        },
      } as Pick<Request, 'user'>;

      const reqAuto = {
        user: {
          userId: 'usr-auto',
          perfilId: 'perf-auto',
          perfilNome: PERFIL_ADMIN_AUTOMACAO,
          plantaId: PLANTA_SEST,
          usuario: 'qualquer.admin',
        },
      } as Pick<Request, 'user'>;

      expect(isMultiPlantaAdmin(reqGlobal.user)).toBe(false);
      expect(isMultiPlantaAdmin(reqAuto.user)).toBe(true);
      expect(resolvePlantaScope(reqAuto, PLANTA_ITABUNA)).toBe(PLANTA_SEST);
    });

    it('ConfiguracoesController.getConfiguracaoPorChave bloqueia consulta por setorId de outra planta com 403', async () => {
      const setorItabunaId = '88888888-8888-4888-8888-888888888888';
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === Setor) {
          return { findOne: vi.fn().mockResolvedValue({ id: setorItabunaId, plantaId: PLANTA_ITABUNA }) } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new ConfiguracoesController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'GESTOR', plantaId: PLANTA_SEST },
        params: { chave: 'SLA_PADRAO' },
        query: { setorId: setorItabunaId },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.getConfiguracaoPorChave(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });

    it('ConfiguracoesController.updateConfiguracao (PUT) bloqueia alteração de configuração de outra planta com 403', async () => {
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === ConfiguracaoSistema) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: 'cfg-1',
              chave: 'SLA_PLANTA',
              escopo: 'planta',
              escopoId: PLANTA_ITABUNA,
              editavel: true,
              tipo: 'number',
            }),
          } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new ConfiguracoesController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'GESTOR', plantaId: PLANTA_SEST },
        params: { chave: 'SLA_PLANTA' },
        body: { valor: 120 },
        ip: '127.0.0.1',
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.updateConfiguracao(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });

    it('AdminController.getAuditoriaRbac filtra auditoria pela planta do usuário comum', async () => {
      const qbMock = {
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
      };
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === AuditLog) return { createQueryBuilder: vi.fn(() => qbMock) } as any;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new AdminController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'GESTOR', plantaId: PLANTA_SEST },
        query: { offset: '0', limit: '20' },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.getAuditoriaRbac(req, res);

      expect(qbMock.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('audit.plantaId = :plantaId'),
        { plantaId: PLANTA_SEST },
      );
      expect(res.json).toHaveBeenCalledWith({ total: 0, items: [] });
    });

    it('DossieController.downloadDossie bloqueia download de dossiê de outra unidade com 403', async () => {
      const dossieId = '99999999-9999-4999-8999-999999999999';
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === DossieModelo) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: dossieId,
              caminhoPdf: '/tmp/fake.pdf',
              ordemTeste: { id: 'ord-1', plantaId: PLANTA_ITABUNA },
            }),
          } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new DossieController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'PCP', plantaId: PLANTA_SEST },
        params: { id: dossieId },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.downloadDossie(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });

    it('EtiquetaController bloqueia status e download de job de etiquetas de outra unidade com 403', async () => {
      const jobId = 'job-itabuna-1';
      vi.spyOn(documentosQueueService, 'obterStatusJob').mockResolvedValue({
        jobId,
        tipo: 'GERAR_ETIQUETAS' as any,
        status: 'CONCLUIDO',
        plantaId: PLANTA_ITABUNA,
      });

      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'PCP', plantaId: PLANTA_SEST },
        params: { jobId },
      } as unknown as Request;

      const resStatus = criarResponseMock();
      await obterStatusJobEtiqueta(req, resStatus);
      expect(resStatus.status).toHaveBeenCalledWith(403);
      expect(resStatus.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));

      const resDownload = criarResponseMock();
      await downloadJobEtiqueta(req, resDownload);
      expect(resDownload.status).toHaveBeenCalledWith(403);
      expect(resDownload.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });

    it('ApoioController.getStatus bloqueia consulta de ordem de outra unidade com 403', async () => {
      const ordemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === OrdemTeste) {
          return { findOne: vi.fn().mockResolvedValue({ id: ordemId, plantaId: PLANTA_ITABUNA }) } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new ApoioController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'OPERADOR', plantaId: PLANTA_SEST },
        params: { ordemTesteId: ordemId },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.getStatus(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });

    it('CorteController.getEficiencia força plantaId do usuário comum mesmo com query.plantaId de outra unidade', async () => {
      const qbCorteMock = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getCount: vi.fn().mockResolvedValue(10),
      };
      const qbDivMock = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getCount: vi.fn().mockResolvedValue(0),
      };
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === EtapaCorte) return { createQueryBuilder: vi.fn(() => qbCorteMock) } as any;
        if (entity === Divergencia) return { createQueryBuilder: vi.fn(() => qbDivMock) } as any;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new CorteController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'OPERADOR', plantaId: PLANTA_SEST },
        query: { plantaId: PLANTA_ITABUNA },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.getEficiencia(req, res);

      expect(qbCorteMock.where).toHaveBeenCalledWith('r.plantaId = :plantaId', { plantaId: PLANTA_SEST });
      expect(qbDivMock.where).toHaveBeenCalledWith('o.plantaId = :plantaId', { plantaId: PLANTA_SEST });
      expect(res.json).toHaveBeenCalledWith({
        eficienciaPercentual: 100,
        pecasCortadas: 10,
        divergenciasDetectadas: 0,
      });
    });

    it('LotesController.updateLote (PUT) bloqueia atualização de ordem de outra unidade com 403', async () => {
      const ordemId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === OrdemTeste) {
          return { findOne: vi.fn().mockResolvedValue({ id: ordemId, plantaId: PLANTA_ITABUNA }) } as any;
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });

      const controller = new LotesController();
      const req = {
        user: { userId: 'usr-sest', perfilId: 'p-1', perfilNome: 'PCP', plantaId: PLANTA_SEST },
        params: { id: ordemId },
        body: { observacoes: 'Alteração indevida' },
      } as unknown as Request;
      const res = criarResponseMock();

      await controller.updateLote(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }));
    });
  });

  it.each(['OPERADOR', PERFIL_ADMIN_AUTOMACAO])(
    'bipagem de corte consulta estação e peça pela planta efetiva de %s',
    async (perfilNome) => {
      const estacaoFind = vi.fn().mockResolvedValue({
        id: 'estacao-1', setorId: 'setor-1', setor: { plantaId: PLANTA_ITABUNA },
      });
      const pecaFind = vi.fn().mockResolvedValue(null);
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === EstacaoTrabalho) return { findOne: estacaoFind } as any;
        if (entity === Peca) return { findOne: pecaFind } as any;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      });
      const req = {
        user: { userId: 'usr-1', perfilNome, plantaId: PLANTA_ITABUNA, plantaLotacaoId: PLANTA_SEST },
        body: { codigoMaquina: 'MAQ-1', codigoPeca: 'PECA-1' },
      } as unknown as Request;
      const res = criarResponseMock();
      res.locals = { validated: { body: req.body } };

      await new CorteController().biparCorte(req, res);

      expect(estacaoFind).toHaveBeenCalledWith({
        where: { codigo: 'MAQ-1', plantaId: PLANTA_ITABUNA, ativo: true }, relations: { setor: true },
      });
      expect(pecaFind).toHaveBeenCalledWith({
        where: { codigoBarras: 'PECA-1', plantaId: PLANTA_ITABUNA }, select: { id: true, modeloId: true },
      });
      expect(res.status).toHaveBeenCalledWith(404);
    },
  );

});

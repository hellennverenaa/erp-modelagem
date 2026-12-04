import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  assertPlantaAccess,
  FORBIDDEN_PLANT_SCOPE_CODE,
  isAdminAutomacao,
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
import { LotesController } from '../../controllers/lotes.controller';
import { RotasController } from '../../controllers/rotas.controller';
import { OcorrenciasController } from '../../controllers/ocorrencias.controller';
import { InspecoesController } from '../../controllers/inspecoes.controller';
import { AdminController } from '../../controllers/admin.controller';
import { DashboardController } from '../../controllers/dashboard.controller';
import { PERFIL_ADMIN_AUTOMACAO } from '../../config/rbac.constants';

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

    it('permite ao ADMIN_AUTOMACAO consultar outra unidade opcionalmente, com fallback para req.user.plantaId', () => {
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
      expect(resolvePlantaScope(req, PLANTA_ITABUNA)).toBe(PLANTA_ITABUNA);
      expect(resolvePlantaScope(req)).toBe(PLANTA_SEST);
      expect(resolvePlantaScope({ user: { ...req.user, plantaId: '' } as Request['user'] })).toBeNull();
    });

    it('bloqueia acesso direto a recurso de outra planta com 403 FORBIDDEN_PLANT_SCOPE para usuário SEST', () => {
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
      expect(() => assertPlantaAccess(reqAdmin, PLANTA_ITABUNA)).not.toThrow();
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

    it('AdminController.getUsuarios força filtro da planta SEST para usuário comum e permite troca de planta para ADMIN_AUTOMACAO', async () => {
      const findUsuariosMock = vi.fn().mockResolvedValue([]);
      vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
        if (entity === Usuario) return { find: findUsuariosMock } as any;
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

      expect(findUsuariosMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { plantaId: PLANTA_SEST },
        }),
      );

      // ADMIN_AUTOMACAO consultando colaboradores de Itabuna -> permitido
      findUsuariosMock.mockClear();
      const reqAdmin = {
        user: {
          userId: 'usr-auto',
          perfilId: 'p-auto',
          perfilNome: PERFIL_ADMIN_AUTOMACAO,
          plantaId: PLANTA_SEST,
          usuario: 'hellen.magalhaes',
        },
        query: { plantaId: PLANTA_ITABUNA },
      } as unknown as Request;
      const resAdmin = criarResponseMock();

      await controller.getUsuarios(reqAdmin, resAdmin);

      expect(findUsuariosMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { plantaId: PLANTA_ITABUNA },
        }),
      );
    });

    it('AdminController.getPlantas retorna todas as plantas para ADMIN_AUTOMACAO e administradores de configurações, e filtra para usuário comum', async () => {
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
        expect.objectContaining({ where: {} }),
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
  });
});

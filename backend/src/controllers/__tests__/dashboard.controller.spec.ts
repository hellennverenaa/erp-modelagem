import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { perfilPossuiPermissao } from '../../services/rbac.service';
import { DashboardController } from '../dashboard.controller';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { OcorrenciaProducao } from '../../entities/OcorrenciaProducao';
import { Inspecao } from '../../entities/Inspecao';
import { Retrabalho } from '../../entities/Retrabalho';
import { Anexo } from '../../entities/Anexo';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

describe('DashboardController - Otimizações de KPIs e Agregações', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bloqueia pedido de outra planta sem ACESSAR_TODAS_PLANTAS', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);
    const controller = new DashboardController();
    const req = {
      user: {
        perfilId: 'perfil-operador',
        plantaId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
      query: { plantaId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
    } as unknown as Request;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    await controller.getKpis(req, res);

    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-operador', 'ACESSAR_TODAS_PLANTAS');
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'O usuário não tem acesso à planta informada.',
      code: 'PLANTA_FORA_DO_ESCOPO',
    });
    expect(AppDataSource.getRepository).not.toHaveBeenCalled();
  });

  it('calcula KPIs A, B, C e D agregados com sucesso para usuário autorizado', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(true);
    const controller = new DashboardController();

    const mockOrdemQB: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        {
          id: 'ord-1',
          codigoBarras: 'ORD-001',
          dataInicio: new Date('2026-11-01T10:00:00Z'),
          rastreamentos: [
            {
              tipoLote: 'LOTE_PRINCIPAL',
              dataEntrada: new Date('2026-11-01T10:00:00Z'),
              dataSaida: new Date('2026-11-01T12:00:00Z'),
              tempoPermanenciaMin: 120,
            },
          ],
          modelo: { id: 'mod-1', nome: 'Sneaker Pro', marca: { nome: 'Dass Footwear' } },
        },
      ]),
    };

    const mockOcorrenciaQB: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        {
          id: 'oc-1',
          titulo: 'Desvio de tonalidade',
          gravidade: 'ALTA',
          tipoOcorrencia: 'QUALIDADE',
          status: 'ABERTA',
          dataOcorrencia: new Date('2026-11-10T08:00:00Z'),
          setorId: 'set-1',
          setor: { nome: 'Costura' },
          ordemTeste: { plantaId: 'planta-1', planta: { nome: 'Planta Itabuna' } },
          reportadoPor: { nomeCompleto: 'João Silva' },
        },
      ]),
    };

    const mockInspecaoQB: any = {
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([
        {
          setorId: 'set-1',
          setor: 'Costura',
          plantaId: 'planta-1',
          planta: 'Planta Itabuna',
          total: 100,
          aprovadas: 92,
        },
      ]),
    };

    const mockRetrabalhoQB: any = {
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([
        {
          setorId: 'set-1',
          setorOrigem: 'Costura',
          plantaId: 'planta-1',
          planta: 'Planta Itabuna',
          totalRetrabalhos: 8,
          tempoMedioMin: 45,
          tiposDivergencia: 'Costura desalinhada, Ponto frouxo',
        },
      ]),
    };

    const mockAnexoRepo = {
      find: vi.fn().mockResolvedValue([
        { id: 'anx-1', entidadeId: 'oc-1', caminhoArquivo: '/uploads/foto1.jpg' },
      ]),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return { createQueryBuilder: () => mockOrdemQB } as any;
      if (entity === OcorrenciaProducao) return { createQueryBuilder: () => mockOcorrenciaQB } as any;
      if (entity === Inspecao) return { createQueryBuilder: () => mockInspecaoQB } as any;
      if (entity === Retrabalho) return { createQueryBuilder: () => mockRetrabalhoQB } as any;
      if (entity === Anexo) return mockAnexoRepo as any;
      return {} as any;
    });

    const req = {
      user: { perfilId: 'perfil-admin', plantaId: null },
      query: {},
    } as unknown as Request;

    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    await controller.getKpis(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        kpiA: expect.objectContaining({
          totalOrdensAtivas: 1,
          mediaLotePrincipal: 2,
          grafico: expect.arrayContaining([
            expect.objectContaining({
              codigoBarras: 'ORD-001',
              modelo: 'Sneaker Pro',
              leadTimeHoras: 2,
            }),
          ]),
        }),
        kpiB: expect.arrayContaining([
          expect.objectContaining({
            id: 'oc-1',
            titulo: 'Desvio de tonalidade',
            totalFotos: 1,
            fotos: ['/uploads/foto1.jpg'],
          }),
        ]),
        kpiC: expect.objectContaining({
          totalInspecoes: 100,
          fpyGlobal: 92,
          setores: expect.arrayContaining([
            expect.objectContaining({
              setor: 'Costura',
              fpyPercentual: 92,
              totalInspecoes: 100,
              aprovadasPrimeira: 92,
            }),
          ]),
        }),
        kpiD: expect.objectContaining({
          totalRetrabalhos: 8,
          setores: expect.arrayContaining([
            expect.objectContaining({
              setorOrigem: 'Costura',
              totalRetrabalhos: 8,
              tempoMedioMin: 45,
              tiposDivergencia: 'Costura desalinhada, Ponto frouxo',
              percentualDoTotal: 100,
            }),
          ]),
        }),
      })
    );
  });
});

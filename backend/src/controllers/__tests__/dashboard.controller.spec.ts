import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { perfilPossuiPermissao } from '../../services/rbac.service';
import { DashboardController } from '../dashboard.controller';
import { OcorrenciaProducao } from '../../entities/OcorrenciaProducao';
import { Inspecao } from '../../entities/Inspecao';
import { Retrabalho } from '../../entities/Retrabalho';
import { Anexo } from '../../entities/Anexo';
import { Setor } from '../../entities/Setor';
import { Planta } from '../../entities/Planta';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    query: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

describe('DashboardController - Otimizações de KPIs e Agregações', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ignora plantaId de outra planta para usuário comum e filtra pela própria planta', async () => {
    const plantaPropria = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const outraPlanta = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const controller = new DashboardController();

    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      { total_ordens_ativas: 0, media_caixa_teste: 0, media_lote_principal: 0, grafico: [] },
    ]);

    const emptyQb: any = {
      leftJoin: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
      getRawMany: vi.fn().mockResolvedValue([]),
    };
    emptyQb.clone = vi.fn(() => emptyQb);

    vi.mocked(AppDataSource.getRepository).mockImplementation(
      () => ({ createQueryBuilder: () => emptyQb, find: vi.fn().mockResolvedValue([]) }) as any,
    );

    const req = {
      user: {
        perfilId: 'perfil-operador',
        perfilNome: 'OPERADOR',
        plantaId: plantaPropria,
      },
      query: { plantaId: outraPlanta },
    } as unknown as Request;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    await controller.getKpis(req, res);

    const [, paramsExecutados] = vi.mocked(AppDataSource.query).mock.calls[0];
    expect(paramsExecutados).toEqual(['REPROVADO', plantaPropria]);
    expect(res.status).not.toHaveBeenCalledWith(403);
  });

  it.each([
    { linhas: [{ caminho: 'uploads/foto.jpg' }], resposta: { anexos: ['uploads/foto.jpg'] } },
    { linhas: [{ caminho: null }], resposta: { anexos: [] } },
    { linhas: [], resposta: { code: 'OCORRENCIA_NOT_FOUND' } },
  ])('lista anexos sob demanda na planta autorizada: $resposta', async ({ linhas, resposta }) => {
    const id = '11111111-1111-4111-8111-111111111111';
    const qb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue(linhas),
    };
    vi.mocked(AppDataSource.getRepository).mockReturnValue({
      createQueryBuilder: vi.fn(() => qb),
    } as any);
    const req = { params: { id }, user: { plantaId: 'planta-1' } } as unknown as Request;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;

    await new DashboardController().getAnexosOcorrencia(req, res);

    expect(qb.where).toHaveBeenCalledWith('oc.id = :ocorrenciaId', { ocorrenciaId: id });
    expect(qb.andWhere).toHaveBeenCalledWith('ordem.plantaId = :plantaId', { plantaId: 'planta-1' });
    expect(qb.leftJoin).toHaveBeenCalledWith(
      Anexo, 'anexo', expect.stringContaining('anexo.plantaId = ordem.plantaId'),
      { tipo: 'ocorrencias_producao' },
    );
    expect(qb.getRawMany).toHaveBeenCalledTimes(1);
    if (linhas.length === 0) expect(res.status).toHaveBeenCalledWith(404);
    else expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining(resposta));
  });

  it('calcula KPIs A (SQL CTE), B, C e D agregados com sucesso para usuário autorizado', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(true);
    const controller = new DashboardController();

    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      {
        total_ordens_ativas: 1,
        media_caixa_teste: 0,
        media_lote_principal: 2,
        grafico: [
          {
            ordemId: 'ord-1',
            codigoBarras: 'ORD-001',
            tipoLote: 'LOTE_PRINCIPAL',
            leadTimeHoras: 2,
            modelo: 'Sneaker Pro',
            marca: 'Dass Footwear',
            marcaCorHex: '#0f766e',
            dataInicio: '2026-11-01T10:00:00.000Z',
            status: 'EM_COSTURA',
            etapaAtual: 'Costura',
          },
        ],
        ordens_ativas: [
          {
            ordemId: 'ord-1',
            ordemCodigo: 'ORD-001',
            modeloNome: 'Sneaker Pro',
            marcaNome: 'Dass Footwear',
            marcaCorHex: '#0f766e',
            tipoLote: 'LOTE_PRINCIPAL',
            setorAtual: 'Costura',
            status: 'EM_COSTURA',
            dataInicio: '2026-11-01T10:00:00.000Z',
          },
        ],
        lotes_caixa_teste: [],
        lotes_lote_principal: [
          {
            ordemId: 'ord-1',
            ordemCodigo: 'ORD-001',
            modeloNome: 'Sneaker Pro',
            marcaNome: 'Dass Footwear',
            marcaCorHex: '#0f766e',
            leadTimeHoras: 2,
            dataInicio: '2026-11-01T10:00:00.000Z',
            dataFim: null,
          },
        ],
      },
    ]);

    const mockOcorrenciaQB: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        {
          id: 'oc-1',
          ordemTesteId: 'ord-1',
          titulo: 'Desvio de tonalidade',
          descricao: 'Variação de cor na gáspea',
          gravidade: 'ALTA',
          tipoOcorrencia: 'QUALIDADE',
          status: 'ABERTA',
          interrompeSla: true,
          pecasAfetadas: [{ id: 'p-1', nome: 'GÁSPEA', numero: '010' }],
          dataOcorrencia: new Date('2026-11-10T08:00:00Z'),
          setorId: 'set-1',
          setor: { nome: 'Costura' },
          ordemTeste: {
            id: 'ord-1',
            codigoBarras: 'ORD-001',
            plantaId: 'planta-1',
            planta: { nome: 'Planta Itabuna' },
            modelo: { nome: 'Sneaker Pro', marca: { nome: 'Dass Footwear' } },
          },
          reportadoPor: { nomeCompleto: 'João Silva' },
        },
      ]),
    };
    const mockOcorrenciaResumoQB: any = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([
        {
          setorId: 'set-1',
          setor: 'Costura',
          plantaId: 'planta-1',
          planta: 'Planta Itabuna',
          gravidade: 'ALTA',
          quantidade: '1',
        },
      ]),
    };
    mockOcorrenciaQB.clone = vi.fn(() => mockOcorrenciaResumoQB);

    const mockInspecaoQB: any = {
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      getRawMany: vi.fn()
        .mockResolvedValueOnce([
          {
            setorId: 'set-1',
            setor: 'Costura',
            plantaId: 'planta-1',
            planta: 'Planta Itabuna',
            total: 100,
            aprovadas: 92,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'insp-1',
            ordemId: 'ord-1',
            ordemCodigo: 'ORD-001',
            modeloNome: 'Sneaker Pro',
            marcaNome: 'Dass Footwear',
            setorId: 'set-1',
            setorNome: 'Costura',
            resultado: 'APROVADO',
            inspetoraNome: 'Ana Paula',
            dataInspecao: '2026-11-10T09:30:00.000Z',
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
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      getRawMany: vi.fn()
        .mockResolvedValueOnce([
          {
            setorId: 'set-1',
            setorOrigem: 'Costura',
            plantaId: 'planta-1',
            planta: 'Planta Itabuna',
            totalRetrabalhos: 8,
            tempoMedioMin: 45,
            tiposDivergencia: 'Costura desalinhada, Ponto frouxo',
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'rt-1',
            ordemId: 'ord-1',
            ordemCodigo: 'ORD-001',
            modeloNome: 'Sneaker Pro',
            marcaNome: 'Dass Footwear',
            setorOrigemId: 'set-1',
            setorOrigemNome: 'Costura',
            motivo: 'Costura desalinhada',
            pecaNome: 'GÁSPEA',
            dataHora: '2026-11-10T10:15:00.000Z',
            tempoMin: 45,
            status: 'CONCLUIDO',
          },
        ]),
    };

    const mockAnexoQB = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([{ ocorrenciaId: 'oc-1', total: '1' }]),
    };
    const mockAnexoRepo = { createQueryBuilder: vi.fn(() => mockAnexoQB), find: vi.fn() };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OcorrenciaProducao) return { createQueryBuilder: () => mockOcorrenciaQB } as any;
      if (entity === Inspecao) return { createQueryBuilder: () => mockInspecaoQB } as any;
      if (entity === Retrabalho) return { createQueryBuilder: () => mockRetrabalhoQB } as any;
      if (entity === Anexo) return mockAnexoRepo as any;
      return {} as any;
    });

    const req = {
      user: { perfilId: 'perfil-admin', perfilNome: 'ADMIN_AUTOMACAO', plantaId: 'planta-1' },
      query: {},
    } as unknown as Request;

    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    await controller.getKpis(req, res);

    expect(mockAnexoQB.addSelect).toHaveBeenCalledWith('COUNT(*)', 'total');
    expect(mockAnexoQB.getRawMany).toHaveBeenCalledTimes(1);
    expect(mockAnexoRepo.find).not.toHaveBeenCalled();
    const [payload] = vi.mocked(res.json).mock.calls[0];
    expect(payload.kpiB[0]).not.toHaveProperty('fotos');
    expect(payload.kpiB[0]).not.toHaveProperty('anexos');

    expect(mockOcorrenciaQB.take).toHaveBeenCalledWith(200);

    const [sqlExecutado, paramsExecutados] = vi.mocked(AppDataSource.query).mock.calls[0];
    expect(String(sqlExecutado)).toContain('COUNT(DISTINCT id)::int AS total_ordens_ativas');
    expect(String(sqlExecutado)).toContain('WHEN o.permitir_avanco_parcial THEN');
    expect(paramsExecutados).toEqual(['REPROVADO', 'planta-1']);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        kpiA: expect.objectContaining({
          totalOrdensAtivas: 1,
          mediaLotePrincipal: 2,
          grafico: expect.arrayContaining([
            expect.objectContaining({
              ordemId: 'ord-1',
              codigoBarras: 'ORD-001',
              modelo: 'Sneaker Pro',
              leadTimeHoras: 2,
              status: 'EM_COSTURA',
              etapaAtual: 'Costura',
            }),
          ]),
          ordensAtivas: expect.arrayContaining([
            expect.objectContaining({
              ordemId: 'ord-1',
              ordemCodigo: 'ORD-001',
              modeloNome: 'Sneaker Pro',
              setorAtual: 'Costura',
            }),
          ]),
          lotesCaixaTeste: [],
          lotesLotePrincipal: expect.arrayContaining([
            expect.objectContaining({
              ordemId: 'ord-1',
              ordemCodigo: 'ORD-001',
              leadTimeHoras: 2,
            }),
          ]),
        }),
        kpiB: expect.arrayContaining([
          expect.objectContaining({
            id: 'oc-1',
            ordemId: 'ord-1',
            ordemCodigo: 'ORD-001',
            modeloNome: 'Sneaker Pro',
            marcaNome: 'Dass Footwear',
            setorNome: 'Costura',
            responsavelNome: 'João Silva',
            titulo: 'Desvio de tonalidade',
            interrompeSla: true,
            pecasAfetadas: [{ id: 'p-1', nome: 'GÁSPEA', numero: '010' }],
            totalFotos: 1,
          }),
        ]),
        kpiBTotal: 1,
        kpiBResumo: [
          expect.objectContaining({
            setorId: 'set-1',
            gravidade: 'ALTA',
            quantidade: 1,
          }),
        ],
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
          inspecoes: expect.arrayContaining([
            expect.objectContaining({
              id: 'insp-1',
              ordemCodigo: 'ORD-001',
              setorNome: 'Costura',
              resultado: 'APROVADO',
              inspetoraNome: 'Ana Paula',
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
          casos: expect.arrayContaining([
            expect.objectContaining({
              id: 'rt-1',
              ordemCodigo: 'ORD-001',
              setorOrigemNome: 'Costura',
              motivo: 'Costura desalinhada',
              pecaNome: 'GÁSPEA',
              tempoMin: 45,
            }),
          ]),
        }),
      }),
    );
  });

  it('aplica filtros parametrizados de planta, período e setor na CTE do KPI A', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(true);
    const controller = new DashboardController();
    const plantaId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const setorId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      { total_ordens_ativas: 3, media_caixa_teste: 1.5, media_lote_principal: 4.2, grafico: [] },
    ]);

    const emptyQb: any = {
      leftJoin: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
      getRawMany: vi.fn().mockResolvedValue([]),
    };
    emptyQb.clone = vi.fn().mockReturnThis();

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Planta) return { findOneBy: vi.fn().mockResolvedValue({ id: plantaId }) } as any;
      if (entity === Setor) {
        return {
          createQueryBuilder: () => ({
            where: vi.fn().mockReturnThis(),
            andWhere: vi.fn().mockReturnThis(),
            getOne: vi.fn().mockResolvedValue({ id: setorId, plantaId }),
          }),
        } as any;
      }
      return { createQueryBuilder: () => emptyQb, find: vi.fn().mockResolvedValue([]) } as any;
    });

    const req = {
      user: { perfilId: 'perfil-admin', perfilNome: 'ADMIN_AUTOMACAO', plantaId },
      query: {
        plantaId,
        setorId,
        dataInicio: '2026-11-01',
        dataFim: '2026-11-15',
      },
    } as unknown as Request;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    await controller.getKpis(req, res);

    const [sqlExecutado, paramsExecutados] = vi.mocked(AppDataSource.query).mock.calls[0];
    expect(String(sqlExecutado)).toContain('o.planta_id = $2');
    expect(String(sqlExecutado)).toContain('o.data_inicio >= $3');
    expect(String(sqlExecutado)).toContain('o.data_inicio < $4');
    expect(String(sqlExecutado)).toContain("etapa->>'setorId' = $5");
    expect(paramsExecutados).toEqual(['REPROVADO', plantaId, '2026-11-01', '2026-11-16', setorId]);
  });
});

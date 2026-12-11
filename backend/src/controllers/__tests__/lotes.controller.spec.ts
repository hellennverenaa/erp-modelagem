import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { getMetadataArgsStorage } from 'typeorm';
import { AppDataSource } from '../../config/database';
import { perfilPossuiPermissao } from '../../services/rbac.service';
import { LotesController } from '../lotes.controller';
import { STATUS_FINAIS_ORDEM } from '../../services/lote-query.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Modelo } from '../../entities/Modelo';
import { Marca } from '../../entities/Marca';
import { Planta } from '../../entities/Planta';
import { Usuario } from '../../entities/Usuario';
import { Peca } from '../../entities/Peca';
import { RotaModelo } from '../../entities/RotaModelo';
import { Rastreamento, TipoLote } from '../../entities/Rastreamento';
import { DossieModelo } from '../../entities/DossieModelo';
import { AprovacaoFinal } from '../../entities/AprovacaoFinal';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

function assertSelectColunasValidas(selectCalls: any[][]) {
  const entityByAlias: Record<string, new (...args: never[]) => unknown> = {
    ordem: OrdemTeste,
    modelo: Modelo,
    marca: Marca,
    planta: Planta,
    criadoPor: Usuario,
  };
  const allColumns = getMetadataArgsStorage().columns;
  const arraySelectCall = selectCalls.find((call) => Array.isArray(call[0]));
  expect(arraySelectCall).toBeDefined();

  const selectedFields: string[] = arraySelectCall![0];
  expect(selectedFields.length).toBeGreaterThan(0);

  for (const field of selectedFields) {
    const [alias, propertyName] = field.split('.');
    const entity = entityByAlias[alias];
    expect(entity, `Alias desconhecido no select: ${alias}`).toBeDefined();
    const exists = allColumns.some((col) => col.target === entity && col.propertyName === propertyName);
    expect(exists, `Propriedade inexistente no select: ${field}`).toBe(true);
  }
}

describe('LotesController - Remoção de Produto Cartesiano e Projeção TV', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getLotes evita joins 1:N na query principal e carrega peças/rotas/rastreamentos em lote', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(true);

    const ordemMock: any = {
      id: 'ord-1',
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 2,
      codigoBarras: 'OP-100',
      status: OrdemTesteStatus.COSTURA,
      slasPorSetor: null,
      modelo: { id: 'mod-1', nome: 'Runner', codigoProduto: '1001' },
      planta: { id: 'planta-1', nome: 'Itabuna' },
    };

    const ordemQbMock: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      setParameters: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ total: '1', emAndamento: '1', aprovados: '0' }),
      getMany: vi.fn().mockResolvedValue([ordemMock]),
    };
    ordemQbMock.clone = vi.fn(() => ordemQbMock);

    const pecaRepoMock = {
      find: vi.fn().mockResolvedValue([{ id: 'p-1', modeloId: 'mod-1', nome: 'Cabedal' }]),
    };
    const rotaRepoMock = {
      find: vi.fn().mockResolvedValue([
        { id: 'r-v1', modeloId: 'mod-1', plantaId: 'planta-1', versao: 1, ordem: 1 },
        { id: 'r-v2', modeloId: 'mod-1', plantaId: 'planta-1', versao: 2, ordem: 1 },
        { id: 'r-outra', modeloId: 'mod-1', plantaId: 'planta-2', versao: 2, ordem: 1 },
      ]),
    };
    const rastQbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        { id: 'rast-1', ordemTesteId: 'ord-1', setorId: 'set-1', tipoLote: TipoLote.LOTE_PRINCIPAL },
      ]),
    };
    const rastRepoMock = {
      createQueryBuilder: vi.fn(() => rastQbMock),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return { createQueryBuilder: () => ordemQbMock } as any;
      if (entity === Peca) return pecaRepoMock as any;
      if (entity === RotaModelo) return rotaRepoMock as any;
      if (entity === Rastreamento) return rastRepoMock as any;
      if (entity === DossieModelo) return { find: vi.fn().mockResolvedValue([]) } as any;
      if (entity === AprovacaoFinal) return { find: vi.fn().mockResolvedValue([]) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const controller = new LotesController();
    const req = {
      user: { perfilId: 'perfil-admin', perfilNome: 'ADMIN_AUTOMACAO', plantaId: 'planta-1' },
      query: { page: '1', limit: '10' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getLotes(req, res);

    const joins = ordemQbMock.leftJoinAndSelect.mock.calls.map((c: any[]) => c[0]);
    expect(joins).toEqual(['ordem.modelo', 'modelo.marca', 'ordem.planta']);
    expect(ordemQbMock.leftJoin).toHaveBeenCalledWith('ordem.criadoPor', 'criadoPor');
    expect(joins).not.toContain('modelo.pecas');
    expect(joins).not.toContain('modelo.rotas');
    expect(joins).not.toContain('ordem.rastreamentos');

    expect(pecaRepoMock.find).toHaveBeenCalledTimes(1);
    expect(rotaRepoMock.find).toHaveBeenCalledTimes(1);
    expect(rastRepoMock.createQueryBuilder).toHaveBeenCalledTimes(1);

    expect(res.setHeader).toHaveBeenCalledWith('X-Total-Count', 1);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        total: 1,
        page: 1,
        limit: 10,
        data: [
          expect.objectContaining({
            id: 'ord-1',
            rastreamentos: [expect.objectContaining({ id: 'rast-1' })],
            modelo: expect.objectContaining({
              pecas: [expect.objectContaining({ id: 'p-1' })],
              rotas: [expect.objectContaining({ id: 'r-v2' })],
            }),
          }),
        ],
      }),
    );
  });

  it('getLotesRastreamentoTv filtra status finais no SQL, aplica projeção estrita e reaproveita rotaSnapshot', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);

    const ordemComSnapshot: any = {
      id: 'ord-tv-1',
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      codigoBarras: 'OP-TV-1',
      status: OrdemTesteStatus.COSTURA,
      possuiCaixaTeste: false,
      permitirAvancoParcial: true,
      slasPorSetor: null,
      rotaSnapshot: {
        versao: 1,
        plantaId: 'planta-1',
        etapas: [{ setorId: 'set-1', nome: 'Costura', ordem: 1, bipagemApenasSaida: false }],
        slasPorSetor: { 'set-1': 120 },
      },
      modelo: { id: 'mod-1', nome: 'Model TV', codigoProduto: '2002' },
    };

    const ordemQbMock: any = {
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([ordemComSnapshot]),
    };

    const rastQbMock: any = {
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        { id: 'r-1', ordemTesteId: 'ord-tv-1', setorId: 'set-1', tipoLote: TipoLote.LOTE_PRINCIPAL },
      ]),
    };

    const rotaRepoMock = { find: vi.fn() };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return { createQueryBuilder: () => ordemQbMock } as any;
      if (entity === Rastreamento) return { createQueryBuilder: () => rastQbMock } as any;
      if (entity === RotaModelo) return rotaRepoMock as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const controller = new LotesController();
    const req = {
      user: { perfilId: 'perfil-op', plantaId: 'planta-1' },
      query: { limit: '50' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getLotesRastreamentoTv(req, res);

    expect(ordemQbMock.where).toHaveBeenCalledWith(
      'ordem.status NOT IN (:...statusFinais)',
      expect.objectContaining({
        statusFinais: [
          OrdemTesteStatus.APROVADO,
          OrdemTesteStatus.APROVACAO_CONCESSAO,
          OrdemTesteStatus.REPROVADO,
          OrdemTesteStatus.LIBERADO_PRODUCAO,
        ],
      }),
    );
    expect(ordemQbMock.andWhere).toHaveBeenCalledWith('ordem.plantaId = :plantaId', { plantaId: 'planta-1' });
    expect(rotaRepoMock.find).not.toHaveBeenCalled();
    expect(ordemQbMock.getMany).toHaveBeenCalledTimes(1);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        total: 1,
        limit: 50,
        data: [
          expect.objectContaining({
            id: 'ord-tv-1',
            modelo: expect.objectContaining({
              rotas: [
                expect.objectContaining({
                  setorId: 'set-1',
                  ordem: 1,
                  slaAlvoMin: 120,
                }),
              ],
            }),
          }),
        ],
      }),
    );
  });

  it('getLotes com compact=true (page=1, limit=15) seleciona apenas colunas válidas, omite peças/rotas/rastreamentos e retorna kpis agregados reais', async () => {
    const ordemQbMock: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      setParameters: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ total: '42', emAndamento: '30', aprovados: '10' }),
      getMany: vi.fn().mockResolvedValue([
        { id: 'ord-1', modeloId: 'mod-1', plantaId: 'planta-1', status: OrdemTesteStatus.EM_CORTE },
      ]),
    };
    ordemQbMock.clone = vi.fn(() => ordemQbMock);

    const pecaRepoMock = { find: vi.fn() };
    const rotaRepoMock = { find: vi.fn() };
    const rastRepoMock = { createQueryBuilder: vi.fn() };
    const dossieRepoMock = { find: vi.fn().mockResolvedValue([]) };
    const aprovacaoRepoMock = { find: vi.fn().mockResolvedValue([]) };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return { createQueryBuilder: () => ordemQbMock } as any;
      if (entity === Peca) return pecaRepoMock as any;
      if (entity === RotaModelo) return rotaRepoMock as any;
      if (entity === Rastreamento) return rastRepoMock as any;
      if (entity === DossieModelo) return dossieRepoMock as any;
      if (entity === AprovacaoFinal) return aprovacaoRepoMock as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const controller = new LotesController();
    const req = {
      user: { perfilId: 'perfil-op', plantaId: 'planta-1' },
      query: { page: '1', limit: '15', compact: 'true' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getLotes(req, res);

    assertSelectColunasValidas(ordemQbMock.select.mock.calls);
    expect(ordemQbMock.skip).toHaveBeenCalledWith(0);
    expect(ordemQbMock.take).toHaveBeenCalledWith(15);
    expect(pecaRepoMock.find).not.toHaveBeenCalled();
    expect(rotaRepoMock.find).not.toHaveBeenCalled();
    expect(rastRepoMock.createQueryBuilder).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        total: 42,
        page: 1,
        limit: 15,
        totalPages: 3,
        data: [expect.objectContaining({ id: 'ord-1' })],
        kpis: { total: 42, emAndamento: 30, aprovados: 10 },
      }),
    );
  });

  it('getLotes com ativosOnly=true&compact=true&page=1&limit=100 filtra status finais, seleciona colunas válidas e retorna kpis', async () => {
    const ordemQbMock: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      setParameters: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ total: '12', emAndamento: '12', aprovados: '0' }),
      getMany: vi.fn().mockResolvedValue([
        { id: 'ord-2', modeloId: 'mod-2', plantaId: 'planta-1', status: OrdemTesteStatus.COSTURA },
      ]),
    };
    ordemQbMock.clone = vi.fn(() => ordemQbMock);

    const pecaRepoMock = { find: vi.fn() };
    const rotaRepoMock = { find: vi.fn() };
    const rastRepoMock = { createQueryBuilder: vi.fn() };
    const dossieRepoMock = { find: vi.fn().mockResolvedValue([]) };
    const aprovacaoRepoMock = { find: vi.fn().mockResolvedValue([]) };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return { createQueryBuilder: () => ordemQbMock } as any;
      if (entity === Peca) return pecaRepoMock as any;
      if (entity === RotaModelo) return rotaRepoMock as any;
      if (entity === Rastreamento) return rastRepoMock as any;
      if (entity === DossieModelo) return dossieRepoMock as any;
      if (entity === AprovacaoFinal) return aprovacaoRepoMock as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const controller = new LotesController();
    const req = {
      user: { perfilId: 'perfil-op', plantaId: 'planta-1' },
      query: { ativosOnly: 'true', compact: 'true', page: '1', limit: '100' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getLotes(req, res);

    assertSelectColunasValidas(ordemQbMock.select.mock.calls);
    expect(ordemQbMock.andWhere).toHaveBeenCalledWith('ordem.status NOT IN (:...statusFinais)', {
      statusFinais: STATUS_FINAIS_ORDEM,
    });
    expect(ordemQbMock.skip).toHaveBeenCalledWith(0);
    expect(ordemQbMock.take).toHaveBeenCalledWith(100);
    expect(pecaRepoMock.find).not.toHaveBeenCalled();
    expect(rotaRepoMock.find).not.toHaveBeenCalled();
    expect(rastRepoMock.createQueryBuilder).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        total: 12,
        page: 1,
        limit: 100,
        totalPages: 1,
        data: [expect.objectContaining({ id: 'ord-2' })],
        kpis: { total: 12, emAndamento: 12, aprovados: 0 },
      }),
    );
  });
});

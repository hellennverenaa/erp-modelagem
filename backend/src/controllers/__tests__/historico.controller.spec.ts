import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  buscarMovimentacoes,
  buscarSetorHistorico,
  exportarMovimentacoesCsv,
} from '../../services/historico.service';
import { HistoricoController } from '../historico.controller';

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

vi.mock('../../services/historico.service', () => ({
  buscarMovimentacoes: vi.fn(),
  buscarOpcoesHistorico: vi.fn(),
  buscarPlantaHistorico: vi.fn(),
  buscarSetorHistorico: vi.fn(),
  exportarMovimentacoesCsv: vi.fn(),
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

describe('HistoricoController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ignora filtro de outra planta para perfil comum e força a própria planta', async () => {
    vi.mocked(buscarMovimentacoes).mockResolvedValue({
      itens: [], pagina: 1, limite: 25, total: 0, totalPaginas: 0,
    });
    const plantaPropria = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const outraPlanta = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const controller = new HistoricoController();
    const req = {
      user: { perfilId: 'perfil-operador', perfilNome: 'OPERADOR', plantaId: plantaPropria },
      query: { plantaId: outraPlanta },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getMovimentacoes(req, res);

    expect(buscarMovimentacoes).toHaveBeenCalledWith(
      { acessoTodasPlantas: false, plantaId: plantaPropria },
      expect.objectContaining({ pagina: 1, limite: 25 }),
    );
    expect(res.status).not.toHaveBeenCalledWith(403);
  });

  it('nega setor pertencente a outra planta mesmo sem filtro de planta explícito', async () => {
    const setorExterno = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const plantaPropria = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const outraPlanta = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    vi.mocked(buscarSetorHistorico).mockResolvedValue({
      id: setorExterno,
      plantaId: outraPlanta,
    } as never);
    const controller = new HistoricoController();
    const req = {
      user: { perfilId: 'perfil-operador', perfilNome: 'OPERADOR', plantaId: plantaPropria },
      query: { setorId: setorExterno },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getMovimentacoes(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'O setor informado está fora do escopo autorizado.',
      code: 'FORBIDDEN_PLANT_SCOPE',
    });
    expect(buscarMovimentacoes).not.toHaveBeenCalled();
  });

  it('isola consulta de ADMIN_AUTOMACAO pela unidade selecionada na sessão e bloqueia se plantaId estiver ausente', async () => {
    vi.mocked(buscarMovimentacoes).mockResolvedValue({
      itens: [], pagina: 1, limite: 25, total: 0, totalPaginas: 0,
    });
    const controller = new HistoricoController();
    const plantaAdmin = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const reqComPlanta = {
      user: { perfilId: 'perfil-admin', perfilNome: 'ADMIN_AUTOMACAO', plantaId: plantaAdmin },
      query: {},
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getMovimentacoes(reqComPlanta, res);

    expect(buscarMovimentacoes).toHaveBeenCalledWith(
      { acessoTodasPlantas: false, plantaId: plantaAdmin },
      { pagina: 1, limite: 25 },
    );
    expect(res.json).toHaveBeenCalledWith({
      itens: [], pagina: 1, limite: 25, total: 0, totalPaginas: 0,
    });

    const reqSemPlanta = {
      user: { perfilId: 'perfil-admin', perfilNome: 'ADMIN_AUTOMACAO', plantaId: null },
      query: {},
    } as unknown as Request;
    const resSemPlanta = criarResponseMock();
    await controller.getMovimentacoes(reqSemPlanta, resSemPlanta);
    expect(resSemPlanta.status).toHaveBeenCalledWith(403);
  });

  it('repassa filtro modulo e exporta CSV respeitando o escopo da planta', async () => {
    vi.mocked(buscarMovimentacoes).mockResolvedValue({
      itens: [], pagina: 1, limite: 25, total: 0, totalPaginas: 0,
    });
    vi.mocked(exportarMovimentacoesCsv).mockResolvedValue('Data/Hora;Categoria\n2026-10-20;CONFIGURACAO');

    const plantaPropria = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const controller = new HistoricoController();
    const req = {
      user: { perfilId: 'perfil-operador', perfilNome: 'OPERADOR', plantaId: plantaPropria },
      query: { modulo: 'CONFIGURACOES' },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getMovimentacoes(req, res);
    expect(buscarMovimentacoes).toHaveBeenCalledWith(
      { acessoTodasPlantas: false, plantaId: plantaPropria },
      expect.objectContaining({ modulo: 'CONFIGURACOES' }),
    );

    const resCsv = criarResponseMock();
    await controller.exportarMovimentacoes(req, resCsv);
    expect(exportarMovimentacoesCsv).toHaveBeenCalledWith(
      { acessoTodasPlantas: false, plantaId: plantaPropria },
      expect.objectContaining({ modulo: 'CONFIGURACOES' }),
    );
    expect(resCsv.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
    expect(resCsv.status).toHaveBeenCalledWith(200);
  });
});

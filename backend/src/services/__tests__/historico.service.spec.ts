import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { buscarMovimentacoes } from '../historico.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    query: vi.fn(),
    getRepository: vi.fn(),
  },
}));

describe('buscarMovimentacoes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('aplica escopo, filtros e paginação ao consolidar os eventos', async () => {
    vi.mocked(AppDataSource.query)
      .mockResolvedValueOnce([{
        id: 'bipagem-entrada:registro-1',
        data_hora: '2026-10-20T12:00:00.000Z',
        categoria: 'BIPAGEM',
        acao: 'BIPAGEM_ENTRADA',
        descricao: 'Entrada registrada no setor',
        usuario_id: 'usuario-1',
        usuario_nome: 'Operador Teste',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: 'setor-1',
        setor_nome: 'Montagem',
        ordem_id: 'ordem-1',
        codigo_ordem: 'OP-123',
        entidade_tipo: 'rastreamentos',
        entidade_id: 'registro-1',
        dados_anteriores: null,
        dados_novos: null,
        detalhes: { tipoLote: 'LOTE_PRINCIPAL' },
        responsavel_nome: null,
        total_linhas: '1',
      }]);

    const resultado = await buscarMovimentacoes(
      { acessoTodasPlantas: false, plantaId: 'planta-1' },
      {
        pagina: 2,
        limite: 10,
        setorId: 'setor-1',
        dataInicio: '2026-10-01',
        categoria: 'BIPAGEM',
        busca: 'OP_123',
      },
    );

    expect(resultado).toMatchObject({ pagina: 2, limite: 10, total: 1, totalPaginas: 1 });
    expect(resultado.itens[0]).toMatchObject({
      id: 'bipagem-entrada:registro-1',
      rotuloAcao: 'Entrada bipada',
      ordem: { codigoBarras: 'OP-123' },
      setor: { nome: 'Montagem' },
      detalhes: { tipoLote: 'LOTE_PRINCIPAL' },
    });

    const chamadas = vi.mocked(AppDataSource.query).mock.calls;
    const consultaPaginada = String(chamadas[0][0]);
    expect(consultaPaginada).toContain('evento.planta_id = $1');
    expect(consultaPaginada).toContain("evento.entidade_tipo IN ('modelos', 'catalogo_pecas')");
    expect(consultaPaginada).toContain('evento.setor_id = $2');
    expect(consultaPaginada).toContain('rastreamento."tipoLote"');
    expect(consultaPaginada).toContain('inspecao."tipoInspecao"');
    expect(consultaPaginada).toContain('inspecao."tipoLote"');
    expect(consultaPaginada).toContain('COALESCE(estacao.descricao, estacao.codigo)');
    expect(consultaPaginada.match(/COALESCE\(estacao\.descricao, estacao\.codigo\)/g)).toHaveLength(3);
    expect(consultaPaginada.match(/lower\(etapa\.etapa::text\)/g)).toHaveLength(3);
    expect(consultaPaginada).toContain('ORDER BY evento.data_hora DESC, evento.id DESC');
    expect(consultaPaginada).toContain('LIMIT $6 OFFSET $7');
    expect(chamadas[0][1]).toEqual([
      'planta-1',
      'setor-1',
      '2026-10-01',
      'BIPAGEM',
      '%OP!_123%',
      10,
      10,
    ]);
  });

  it('não restringe a planta para um perfil com acesso global sem filtro de planta', async () => {
    vi.mocked(AppDataSource.query)
      .mockResolvedValueOnce([]);

    await buscarMovimentacoes(
      { acessoTodasPlantas: true, plantaId: null },
      { pagina: 1, limite: 25 },
    );

    const consultaPaginada = String(vi.mocked(AppDataSource.query).mock.calls[0][0]);
    expect(consultaPaginada).not.toContain('evento.planta_id = $1');
    expect(consultaPaginada).toContain('FROM eventos_transferencia evento_tx');
    expect(consultaPaginada).toContain('TRANSFERENCIA_PARCIAL');
    expect(consultaPaginada).toContain('TRANSFERENCIA_FINAL');
    expect(consultaPaginada).toContain('ORDER BY evento.data_hora DESC, evento.id DESC');
    expect(vi.mocked(AppDataSource.query).mock.calls[0][1]).toEqual([25, 0]);
  });

  it('rotula corretamente ações de transferência parcial, final, conclusão e reabertura', async () => {
    vi.mocked(AppDataSource.query)
      .mockResolvedValueOnce([
        {
          id: 'transferencia:tx-1',
          data_hora: '2026-10-20T12:00:00.000Z',
          categoria: 'BIPAGEM',
          acao: 'TRANSFERENCIA_PARCIAL',
          descricao: 'Transferência parcial: Corte → Costura',
          usuario_id: 'usr-1',
          usuario_nome: 'Operador',
          planta_id: 'planta-1',
          planta_nome: 'Planta A',
          setor_id: 'setor-b',
          setor_nome: 'Costura',
          ordem_id: 'ord-1',
          codigo_ordem: 'OP-1',
          entidade_tipo: 'eventos_transferencia',
          entidade_id: 'tx-1',
          dados_anteriores: null,
          dados_novos: null,
          detalhes: { declaracao: 'PARCIAL', setorOrigem: 'Corte', setorDestino: 'Costura' },
          responsavel_nome: null,
          total_linhas: '2',
        },
        {
          id: 'auditoria:aud-1',
          data_hora: '2026-10-20T12:05:00.000Z',
          categoria: 'CONFIGURACAO',
          acao: 'SETOR_REABERTO_FLUXO_PARCIAL',
          descricao: 'Setor reaberto no fluxo parcial',
          usuario_id: 'usr-2',
          usuario_nome: 'Supervisor',
          planta_id: 'planta-1',
          planta_nome: 'Planta A',
          setor_id: null,
          setor_nome: null,
          ordem_id: 'ord-1',
          codigo_ordem: 'OP-1',
          entidade_tipo: 'ordens_teste',
          entidade_id: 'ord-1',
          dados_anteriores: { status: 'CONCLUIDO' },
          dados_novos: { status: 'EM_PROCESSO', justificativa: 'Ajuste de lote' },
          detalhes: null,
          responsavel_nome: null,
          total_linhas: '2',
        },
      ]);

    const resultado = await buscarMovimentacoes(
      { acessoTodasPlantas: true, plantaId: null },
      { pagina: 1, limite: 10 },
    );

    expect(resultado.itens[0].rotuloAcao).toBe('Transferência parcial');
    expect(resultado.itens[1].rotuloAcao).toBe('Setor reaberto no fluxo parcial');
  });
});

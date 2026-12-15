import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import {
  buscarMovimentacoes,
  exportarMovimentacoesCsv,
  humanizarDescricao,
  rotularAcao,
} from '../historico.service';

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
        total_linhas: '11',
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

    expect(resultado).toMatchObject({ pagina: 2, limite: 10, total: 11, totalPaginas: 2 });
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
    expect(consultaPaginada).toContain(
      "evento.entidade_tipo IN ('modelos', 'catalogo_pecas', 'marcas', 'config_opcoes', 'configuracoes_sistema', 'perfis', 'perfil_permissoes')",
    );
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

  it('retorna total e página vazia fora do intervalo sem consultar a união novamente', async () => {
    vi.mocked(AppDataSource.query).mockResolvedValueOnce([{ id: null, total_linhas: '27' }]);

    const resultado = await buscarMovimentacoes(
      { acessoTodasPlantas: false, plantaId: 'planta-1' },
      { pagina: 9, limite: 10, dataFim: '2026-10-31' },
    );

    expect(resultado).toEqual({ itens: [], pagina: 9, limite: 10, total: 27, totalPaginas: 3 });
    expect(AppDataSource.query).toHaveBeenCalledTimes(1);
    const [sql, valores] = vi.mocked(AppDataSource.query).mock.calls[0];
    expect(String(sql)).toContain('filtrados AS MATERIALIZED');
    expect(String(sql)).toContain('SELECT COUNT(*) AS total_linhas FROM filtrados');
    expect(String(sql)).toContain('ON TRUE');
    expect(String(sql)).not.toContain('OVER()');
    expect(String(sql)).toContain('auditoria.planta_id AS planta_id');
    expect(String(sql)).toContain('rastreamento.created_at = etapa.rastreamento_created_at');
    expect(String(sql)).toContain("evento.data_hora < ($2::date + INTERVAL '1 day')");
    expect(valores).toEqual(['planta-1', '2026-10-31', 10, 80]);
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

  it('retorna bipagens e alterações de configurações/rotas na mesma timeline isolada por planta', async () => {
    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      {
        id: 'auditoria:aud-rota-1',
        data_hora: '2026-10-20T14:00:00.000Z',
        categoria: 'MODELAGEM_ROTAS',
        acao: 'ROTA_MODELO_ATUALIZADA',
        descricao: 'Rota do modelo MOD-01 atualizada (v2) com 6 etapas.',
        usuario_id: 'usr-mod',
        usuario_nome: 'Modelista',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: null,
        setor_nome: null,
        ordem_id: null,
        codigo_ordem: null,
        entidade_tipo: 'modelos',
        entidade_id: 'mod-1',
        dados_anteriores: { versao: 1 },
        dados_novos: { versao: 2 },
        detalhes: { versao: 2 },
        responsavel_nome: null,
        total_linhas: '3',
      },
      {
        id: 'auditoria:aud-setor-1',
        data_hora: '2026-10-20T13:30:00.000Z',
        categoria: 'CONFIGURACAO',
        acao: 'SETOR_ATUALIZADO',
        descricao: 'Setor "Costura" atualizado (SLA padrão: 360 min, ativo: sim).',
        usuario_id: 'usr-admin',
        usuario_nome: 'Admin',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: 'setor-costura',
        setor_nome: 'Costura',
        ordem_id: null,
        codigo_ordem: null,
        entidade_tipo: 'setores',
        entidade_id: 'setor-costura',
        dados_anteriores: { slaPadraoMin: 480 },
        dados_novos: { slaPadraoMin: 360 },
        detalhes: { slaPadraoMin: 360 },
        responsavel_nome: null,
        total_linhas: '3',
      },
      {
        id: 'bipagem-entrada:rast-1',
        data_hora: '2026-10-20T13:00:00.000Z',
        categoria: 'BIPAGEM',
        acao: 'BIPAGEM_ENTRADA',
        descricao: 'Entrada registrada no setor',
        usuario_id: 'usr-op',
        usuario_nome: 'Operador',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: 'setor-costura',
        setor_nome: 'Costura',
        ordem_id: 'ord-1',
        codigo_ordem: 'OP-100',
        entidade_tipo: 'rastreamentos',
        entidade_id: 'rast-1',
        dados_anteriores: null,
        dados_novos: null,
        detalhes: { tipoLote: 'LOTE_PRINCIPAL' },
        responsavel_nome: null,
        total_linhas: '3',
      },
    ]);

    const resultado = await buscarMovimentacoes(
      { acessoTodasPlantas: false, plantaId: 'planta-1' },
      { pagina: 1, limite: 25, modulo: 'TODOS' },
    );

    expect(resultado.itens).toHaveLength(3);
    expect(resultado.itens.map((i) => i.acao)).toEqual([
      'ROTA_MODELO_ATUALIZADA',
      'SETOR_ATUALIZADO',
      'BIPAGEM_ENTRADA',
    ]);
    expect(resultado.itens[0].rotuloAcao).toBe('Rota do modelo atualizada');
    expect(resultado.itens[1].rotuloAcao).toBe('Setor atualizado');
    const sql = String(vi.mocked(AppDataSource.query).mock.calls[0][0]);
    expect(sql).toContain('evento.planta_id = $1');
  });

  it('aplica corretamente filtros por módulo (PRODUCAO, MODELAGEM_ROTAS, CONFIGURACOES, RBAC)', async () => {
    vi.mocked(AppDataSource.query).mockResolvedValue([]);

    await buscarMovimentacoes({ acessoTodasPlantas: true, plantaId: null }, { pagina: 1, limite: 10, modulo: 'PRODUCAO' });
    await buscarMovimentacoes({ acessoTodasPlantas: true, plantaId: null }, { pagina: 1, limite: 10, modulo: 'MODELAGEM_ROTAS' });
    await buscarMovimentacoes({ acessoTodasPlantas: true, plantaId: null }, { pagina: 1, limite: 10, modulo: 'CONFIGURACOES' });
    await buscarMovimentacoes({ acessoTodasPlantas: true, plantaId: null }, { pagina: 1, limite: 10, modulo: 'RBAC' });

    const calls = vi.mocked(AppDataSource.query).mock.calls;
    expect(String(calls[0][0])).toContain("evento.categoria IN ('BIPAGEM', 'CORTE_APOIO', 'CHECKLIST')");
    expect(String(calls[1][0])).toContain("evento.categoria = 'MODELAGEM_ROTAS'");
    expect(String(calls[2][0])).toContain("evento.categoria = 'CONFIGURACAO'");
    expect(String(calls[3][0])).toContain("evento.categoria = 'RBAC'");
  });

  it('exporta movimentações em CSV respeitando escopo e sanitizando fórmulas', async () => {
    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      {
        id: 'auditoria:1',
        data_hora: '2026-10-20T14:00:00.000Z',
        categoria: 'CONFIGURACAO',
        acao: 'SETOR_ATUALIZADO',
        descricao: '=CMD() Teste',
        usuario_id: 'u1',
        usuario_nome: 'Admin',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: 's1',
        setor_nome: 'Costura',
        ordem_id: null,
        codigo_ordem: null,
        entidade_tipo: 'setores',
        entidade_id: 's1',
        dados_anteriores: null,
        dados_novos: null,
        detalhes: null,
        responsavel_nome: null,
        total_linhas: '1',
      },
    ]);

    const csv = await exportarMovimentacoesCsv(
      { acessoTodasPlantas: false, plantaId: 'planta-1' },
      { pagina: 1, limite: 100, modulo: 'CONFIGURACOES' },
    );

    expect(csv).toContain('Data/Hora;Categoria;Ação;Descrição');
    expect(csv).toContain(`"'=CMD() Teste"`);
  });

  it('usa a coluna evento_tx.tipo_lote no SQL e trata detalhes não-objeto/nulo com segurança', async () => {
    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      {
        id: 'transferencia:1',
        data_hora: '2026-10-20T14:00:00.000Z',
        categoria: 'BIPAGEM',
        acao: 'TRANSFERENCIA_PARCIAL',
        descricao: 'Transferência parcial: Corte → Costura',
        usuario_id: 'u1',
        usuario_nome: 'Operador',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: 's2',
        setor_nome: 'Costura',
        ordem_id: 'o1',
        codigo_ordem: 'ORD-01',
        entidade_tipo: 'eventos_transferencia',
        entidade_id: '1',
        dados_anteriores: null,
        dados_novos: null,
        detalhes: [] as unknown as Record<string, unknown>,
        responsavel_nome: null,
        total_linhas: '1',
      },
    ]);

    const resultado = await buscarMovimentacoes(
      { acessoTodasPlantas: true, plantaId: null },
      { pagina: 1, limite: 25 },
    );

    const [sql] = vi.mocked(AppDataSource.query).mock.calls[0];
    expect(String(sql)).toContain('evento_tx.tipo_lote');
    expect(String(sql)).not.toContain('evento_tx."tipoLote"');
    expect(resultado.itens[0].detalhes).toBeNull();
  });

  it('humaniza VEREDITO_FINAL_REGISTRADO, remove UUIDs/dossieId/tipos técnicos e capitaliza ações desconhecidas', async () => {
    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      {
        id: 'auditoria:ver-1',
        data_hora: '2026-12-09T10:00:00.000Z',
        categoria: 'QUALIDADE',
        acao: 'VEREDITO_FINAL_REGISTRADO',
        descricao: 'Veredito final (APROVADO) registrado na ordem OT-010.',
        usuario_id: 'u1',
        usuario_nome: 'Gerente',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: null,
        setor_nome: null,
        ordem_id: 'o1',
        codigo_ordem: 'OT-010',
        entidade_tipo: 'ordens_teste',
        entidade_id: 'o1',
        dados_anteriores: { status: 'AGUARDANDO_RESULTADO_FINAL', liberadoProducao: false },
        dados_novos: {
          status: 'LIBERADO_PRODUCAO',
          resultado: 'APROVADO',
          liberadoProducao: true,
          justificativa: 'Aprovado em reunião',
          dossieId: '11111111-1111-4111-8111-111111111111',
          descricao: 'Veredito final (APROVADO) registrado na ordem OT-010.',
        },
        detalhes: null,
        responsavel_nome: null,
        total_linhas: '2',
      },
      {
        id: 'inspecao:insp-1',
        data_hora: '2026-12-09T09:00:00.000Z',
        categoria: 'QUALIDADE',
        acao: 'INSPECAO_REGISTRADA',
        descricao: 'Inspeção de qualidade registrada',
        usuario_id: 'u2',
        usuario_nome: 'Inspetor',
        planta_id: 'planta-1',
        planta_nome: 'Planta A',
        setor_id: 's1',
        setor_nome: 'Costura',
        ordem_id: 'o1',
        codigo_ordem: 'OT-010',
        entidade_tipo: 'inspecoes',
        entidade_id: 'insp-1',
        dados_anteriores: null,
        dados_novos: null,
        detalhes: {
          tipo: 'SAIDA_SETOR',
          tipoLote: 'CAIXA_TESTE',
          resultado: 'APROVADO',
          pecaId: '22222222-2222-4222-8222-222222222222',
        },
        responsavel_nome: null,
        total_linhas: '2',
      },
    ]);

    const resultado = await buscarMovimentacoes(
      { acessoTodasPlantas: false, plantaId: 'planta-1' },
      { pagina: 1, limite: 25 },
    );

    expect(resultado.itens[0].rotuloAcao).toBe('Veredito final registrado');
    expect(resultado.itens[0].descricao).toBe('Veredito final (Aprovado) registrado na ordem OT-010.');
    expect(resultado.itens[0].dadosNovos).not.toHaveProperty('dossieId');
    expect(resultado.itens[0].dadosNovos).not.toHaveProperty('descricao');
    expect(resultado.itens[0].dadosNovos).toEqual({
      status: 'LIBERADO_PRODUCAO',
      resultado: 'APROVADO',
      liberadoProducao: true,
      justificativa: 'Aprovado em reunião',
    });

    expect(resultado.itens[1].detalhes).toEqual({
      tipoLote: 'CAIXA_TESTE',
      resultado: 'APROVADO',
    });

    expect(rotularAcao('VEREDITO_FINAL_REGISTRADO')).toBe('Veredito final registrado');
    expect(rotularAcao('ACAO_DESCONHECIDA_QUALQUER')).toBe('Acao desconhecida qualquer');
    expect(humanizarDescricao('Lote CAIXA_TESTE com status LIBERADO_PRODUCAO')).toBe(
      'Lote Caixa Teste com status Liberado para Produção',
    );
  });
});

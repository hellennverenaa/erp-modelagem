import { describe, it, expect } from 'vitest';
import { generateDossieHtml } from '../dossie.service';
import { DeclaracaoTransferencia, EventoTransferencia } from '../../entities/EventoTransferencia';
import { GravidadeOcorrencia, OcorrenciaProducao, StatusOcorrencia, TipoOcorrencia } from '../../entities/OcorrenciaProducao';
import { TipoLote } from '../../entities/Rastreamento';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { ResultadoAprovacao } from '../../entities/AprovacaoFinal';
import { Rastreamento, RastreamentoStatus } from '../../entities/Rastreamento';

describe('DossieService - generateDossieHtml', () => {
  it('inclui seção de transferências de fluxo parcial/final com escape HTML', () => {
    const ordem = {
      codigoBarras: 'OP-999',
      prioridadePcp: 'ALTA',
      status: 'COSTURA',
      possuiCaixaTeste: false,
      modelo: { nome: 'Runner X', codigoProduto: '12345', marca: { nome: 'Marca' }, rotas: [] },
    } as unknown as OrdemTeste;

    const eventosTransferencia = [
      {
        id: 'tx-1',
        setorOrigemId: 's-1',
        setorDestinoId: 's-2',
        setorOrigem: { nome: 'Corte' },
        setorDestino: { nome: 'Costura' },
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.PARCIAL,
        operador: { nomeCompleto: 'Maria <Operadora>' },
        observacao: 'Envio parcial <script>alert(1)</script>',
        createdAt: new Date('2026-11-20T10:00:00Z'),
      },
    ] as unknown as EventoTransferencia[];

    const html = generateDossieHtml(ordem, [], [], [], [], [], eventosTransferencia);

    expect(html).toContain('6. Transferências de Fluxo (Parcial / Final)');
    expect(html).toContain('Corte → Costura');
    expect(html).toContain('PARCIAL');
    expect(html).toContain('Maria &lt;Operadora&gt;');
    expect(html).toContain('Envio parcial &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('inclui peças afetadas nas ocorrências do dossiê com escape HTML', () => {
    const ordem = {
      codigoBarras: 'OP-1000',
      prioridadePcp: 'MEDIA',
      status: 'EM_CORTE',
      possuiCaixaTeste: false,
      modelo: { nome: 'Runner Y', codigoProduto: '999', marca: { nome: 'Marca' }, rotas: [] },
    } as unknown as OrdemTeste;

    const ocorrencias = [
      {
        id: 'oc-1',
        setor: { nome: 'Corte Balancim' },
        titulo: 'Faca danificada',
        descricao: 'Corte irregular nas peças',
        tipoOcorrencia: TipoOcorrencia.GARGALO_MAQUINA,
        gravidade: GravidadeOcorrencia.ALTA,
        status: StatusOcorrencia.ABERTA,
        dataOcorrencia: new Date('2026-12-07T10:00:00Z'),
        dataResolucao: null,
        pecasAfetadas: [
          { id: 'p-1', numero: '010', nome: 'GÁSPEA', setorCorte: 'Balancim' },
          { id: 'p-2', numero: null, nome: 'LINGUETA <TESTE>', setorCorte: 'Balancim' },
        ],
      },
    ] as unknown as OcorrenciaProducao[];

    const html = generateDossieHtml(ordem, [], [], ocorrencias, [], [], []);

    expect(html).toContain('Peças afetadas:');
    expect(html).toContain('010 - GÁSPEA');
    expect(html).toContain('LINGUETA &lt;TESTE&gt;');
  });

  it('compila cabeçalho completo, linha do tempo descontando SLA pausado, veredito, retrabalho e evidências offline', () => {
    const ordem = {
      codigoBarras: 'OP-3000',
      prioridadePcp: 'ALTA',
      status: 'LIBERADO_PRODUCAO',
      liberadoProducao: true,
      possuiCaixaTeste: true,
      dataInicio: new Date('2026-12-01T08:00:00Z'),
      dataFimReal: new Date('2026-12-02T17:00:00Z'),
      planta: { nome: 'Planta Sul' },
      slasPorSetor: { 'setor-lab': 60 },
      modelo: {
        nome: 'Runner Pro',
        codigoProduto: 'RP-01',
        marca: { nome: 'Dass Sports' },
        rotas: [],
      },
    } as unknown as OrdemTeste;

    const rastreamentos = [
      {
        id: 'r-1',
        setorId: 'setor-lab',
        setor: { nome: 'Laboratório' },
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        operadorEntrada: { nomeCompleto: 'João Silva' },
        operadorSaida: { nomeCompleto: 'Maria Souza' },
        dataEntrada: new Date('2026-12-02T10:00:00Z'),
        dataSaida: new Date('2026-12-02T11:30:00Z'),
        tempoPermanenciaMin: 90,
        tempoPausadoMin: 40,
        status: RastreamentoStatus.CONCLUIDO,
      },
    ] as unknown as Rastreamento[];

    const ocorrencias = [
      {
        id: 'oc-99',
        setor: { nome: 'Laboratório' },
        titulo: 'Falta de reagente',
        descricao: 'Pausa técnica aguardando insumo',
        tipoOcorrencia: TipoOcorrencia.FALTA_MATERIAL,
        gravidade: GravidadeOcorrencia.MEDIA,
        status: StatusOcorrencia.RESOLVIDA,
        interrompeSla: true,
        dataOcorrencia: new Date('2026-12-02T10:10:00Z'),
        dataResolucao: new Date('2026-12-02T10:50:00Z'),
        pecasAfetadas: [{ id: 'p-1', numero: '001', nome: 'SOLADO' }],
      },
    ] as unknown as OcorrenciaProducao[];

    const html = generateDossieHtml(ordem, rastreamentos, [], ocorrencias, [], [], [], {
      aprovacoesFinais: [
        {
          id: 'ap-1',
          resultado: ResultadoAprovacao.APROVADO_CONCESSAO,
          justificativa: 'Liberado com ajuste de colagem',
          dataAprovacao: new Date('2026-12-02T17:00:00Z'),
          aprovador: { nomeCompleto: 'Carlos Gerente' },
        } as any,
      ],
      divergencias: [
        {
          id: 'div-1',
          setor: { nome: 'Laboratório' },
          peca: { nome: 'SOLADO' },
          tipoDivergencia: 'VEREDITO_FINAL',
          gravidade: 'CRITICA',
          descricao: 'Descolamento leve na biqueira',
          resolvido: true,
          dataResolucao: new Date('2026-12-02T16:00:00Z'),
        } as any,
      ],
      retrabalhos: [
        {
          id: 'ret-1',
          setorOrigem: { nome: 'Laboratório' },
          setorDestino: { nome: 'Montagem' },
          peca: { nome: 'SOLADO' },
          descricao: 'Refazer prensagem',
          responsavel: { nomeCompleto: 'Carlos Gerente' },
          status: 'CONCLUIDO',
          dataInicio: new Date('2026-12-02T12:00:00Z'),
          dataFim: new Date('2026-12-02T15:00:00Z'),
        } as any,
      ],
      anexosPorEntidade: {
        'ocorrencias_producao:oc-99': [
          { nomeArquivo: 'evidencia.png', tipoMime: 'image/png', dataUri: 'data:image/png;base64,AAAA' },
        ],
      },
    });

    expect(html).toContain('Planta Sul');
    expect(html).toContain('Liberado para Produção');
    expect(html).toContain('Aprovado com Concessão');
    expect(html).toContain('Carlos Gerente');
    expect(html).toContain('50 min');
    expect(html).toContain('Pausa SLA: 40 min');
    expect(html).toContain('No Prazo');
    expect(html).toContain('Sim (40 min)');
    expect(html).toContain('001 - SOLADO');
    expect(html).toContain('Laboratório → Montagem');
    expect(html).toContain('data:image/png;base64,AAAA');
  });
});

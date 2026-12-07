import { describe, it, expect } from 'vitest';
import { generateDossieHtml } from '../dossie.service';
import { DeclaracaoTransferencia, EventoTransferencia } from '../../entities/EventoTransferencia';
import { GravidadeOcorrencia, OcorrenciaProducao, StatusOcorrencia, TipoOcorrencia } from '../../entities/OcorrenciaProducao';
import { TipoLote } from '../../entities/TipoLote';
import { OrdemTeste } from '../../entities/OrdemTeste';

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
});

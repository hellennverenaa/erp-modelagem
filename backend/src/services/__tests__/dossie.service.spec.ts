import { describe, it, expect } from 'vitest';
import { generateDossieHtml } from '../dossie.service';
import { DeclaracaoTransferencia, EventoTransferencia } from '../../entities/EventoTransferencia';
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
});

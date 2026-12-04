import { beforeEach, describe, expect, it, vi } from 'vitest';
import bwipjs from 'bwip-js';
import { EtiquetaDTO, EtiquetaService } from '../etiqueta.service';
import { PuppeteerService } from '../puppeteer.service';

vi.mock('bwip-js', () => ({
  default: {
    toBuffer: vi.fn(),
  },
}));

vi.mock('../puppeteer.service', () => ({
  PuppeteerService: {
    renderPdf: vi.fn(),
  },
}));

describe('EtiquetaService - Geração Rápida de Tickets LOTE_PRINCIPAL e Design Preservado', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (bwipjs.toBuffer as any).mockResolvedValue(Buffer.from('fake-png'));
    (PuppeteerService.renderPdf as any).mockResolvedValue(Buffer.from('%PDF-1.4'));
  });

  it('gera barcodes únicos em paralelo sem duplicação e preserva o layout/CSS aprovado dos tickets', async () => {
    const tickets: EtiquetaDTO[] = [
      {
        codigoPeca: 'TICKET DE SETOR',
        tamanho: 'U',
        quantidade: 1,
        modelo: 'Tênis Runner',
        versao: 'ROTA 2',
        produtoDescricao: '12345 Tênis Runner',
        ordemTeste: 'OT-890123',
        pacote: '1',
        documento: 'PCP-DASS',
        semana: '00',
        material: 'N/D',
        itens: 'N/A',
        talao: '1x1',
        codigoBarras: 'LP-890123-01-A4F9',
        plantaNome: 'Unidade SJE',
        tipoLote: 'LOTE_PRINCIPAL',
        tipoEtiqueta: 'SETOR',
        setorNome: 'Almoxarifado',
        ordemEtapa: 1,
        rotaVersao: 2,
        copias: 2,
      },
      {
        codigoPeca: 'TICKET DE SETOR',
        tamanho: 'U',
        quantidade: 1,
        modelo: 'Tênis Runner',
        versao: 'ROTA 2',
        produtoDescricao: '12345 Tênis Runner',
        ordemTeste: 'OT-890123',
        pacote: '1',
        documento: 'PCP-DASS',
        semana: '00',
        material: 'N/D',
        itens: 'N/A',
        talao: '1x1',
        codigoBarras: 'LP-890123-02-B7K2',
        plantaNome: 'Unidade SJE',
        tipoLote: 'LOTE_PRINCIPAL',
        tipoEtiqueta: 'SETOR',
        setorNome: 'Costura',
        ordemEtapa: 2,
        rotaVersao: 2,
        copias: 1,
      },
    ];

    const buffer = await EtiquetaService.gerarPdfEtiquetas(tickets);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    // 2 códigos únicos (mesmo com copias: 2 no primeiro) -> apenas 2 chamadas a bwipjs.toBuffer
    expect(bwipjs.toBuffer).toHaveBeenCalledTimes(2);
    expect(PuppeteerService.renderPdf).toHaveBeenCalledTimes(1);

    const htmlGerado = (PuppeteerService.renderPdf as any).mock.calls[0][0] as string;
    expect(htmlGerado).toContain('LP-890123-01-A4F9');
    expect(htmlGerado).toContain('LP-890123-02-B7K2');
    expect(htmlGerado).toContain('LOTE PRINCIPAL · ETAPA 1 · ROTA V2');
    expect(htmlGerado).toContain('.barcode-number--ticket {\n            font-size: 7px;\n            letter-spacing: 0.35px;\n          }');
  });
});

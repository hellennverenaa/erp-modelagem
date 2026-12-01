import { describe, it, expect } from 'vitest';
import {
  resolveCatalogoPecasCsvPath,
  parseCatalogoPecasCsv,
} from '../seeds/seedCatalogoPecas';
import { UNIDADES_OFICIAIS } from '../bootstrap';
import { SETORES_OPERACIONAIS_PADRAO } from '../../services/setor.service';

describe('db:bootstrap & fixture canônica de peças', () => {
  it('resolve catalogo-pecas.csv e faz parsing das 969 peças únicas sem erros', () => {
    const csvPath = resolveCatalogoPecasCsvPath();
    expect(csvPath).toMatch(/catalogo-pecas\.csv$/);

    const rows = parseCatalogoPecasCsv(csvPath);
    expect(rows).toHaveLength(969);

    const numerosUnicos = new Set(rows.map((r) => r.numero));
    expect(numerosUnicos.size).toBe(969);
    expect(rows[0]).toMatchObject({
      numero: '021',
      nome: 'BIQUEIRA-1',
    });
  });

  it('define exatamente as 6 unidades oficiais com apenas SEST ativa inicialmente', () => {
    expect(UNIDADES_OFICIAIS).toHaveLength(6);
    expect(UNIDADES_OFICIAIS.map((u) => u.codigo)).toEqual([
      'SEST',
      'ITB',
      'SAJ',
      'ITP',
      'VDC',
      'IVT',
    ]);

    const ativas = UNIDADES_OFICIAIS.filter((u) => u.ativo);
    expect(ativas).toHaveLength(1);
    expect(ativas[0].codigo).toBe('SEST');
  });

  it('define SLA padrão realista (> 0) para todos os 19 setores operacionais', () => {
    expect(SETORES_OPERACIONAIS_PADRAO).toHaveLength(19);
    for (const setor of SETORES_OPERACIONAIS_PADRAO) {
      expect(Number.isInteger(setor.slaPadraoMin)).toBe(true);
      expect(setor.slaPadraoMin).toBeGreaterThanOrEqual(60);
    }
  });
});

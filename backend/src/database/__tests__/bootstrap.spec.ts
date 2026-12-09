import { describe, it, expect, vi } from 'vitest';
import {
  resolveCatalogoPecasCsvPath,
  parseCatalogoPecasCsv,
} from '../seeds/seedCatalogoPecas';
import { DEFAULT_SYSTEM_CONFIGS, syncDefaultConfigs, UNIDADES_OFICIAIS } from '../bootstrap';
import { DEFAULT_SLA_PADRAO_MIN, SETORES_OPERACIONAIS_PADRAO } from '../../services/setor.service';
import { Planta } from '../../entities/Planta';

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

  it('define SLA padrão de 24h (1440 min) para todos os 20 setores operacionais (incluindo CORTE_BALANCIM) e configuração global', () => {
    expect(DEFAULT_SLA_PADRAO_MIN).toBe(1440);
    expect(SETORES_OPERACIONAIS_PADRAO).toHaveLength(20);
    expect(SETORES_OPERACIONAIS_PADRAO.some((s) => s.tipo === 'CORTE_BALANCIM')).toBe(true);
    for (const setor of SETORES_OPERACIONAIS_PADRAO) {
      expect(Number.isInteger(setor.slaPadraoMin)).toBe(true);
      expect(setor.slaPadraoMin).toBe(1440);
    }

    const slaGlobal = DEFAULT_SYSTEM_CONFIGS.find((c) => c.chave === 'SLA_PADRAO_SETOR_MINUTOS');
    expect(slaGlobal?.valor).toBe(1440);
  });

  it('syncDefaultConfigs insere configurações padrão por planta usando ON CONFLICT ("planta_id", "chave") DO NOTHING', async () => {
    const queryMock = vi.fn().mockResolvedValue([]);
    const findPlantasMock = vi.fn().mockResolvedValue([{ id: 'planta-1' }, { id: 'planta-2' }]);
    const managerMock = {
      connection: { options: { schema: 'erp_modelagem' } },
      getRepository: vi.fn((entity: unknown) => {
        if (entity === Planta) return { find: findPlantasMock };
        throw new Error('Repositório inesperado');
      }),
      query: queryMock,
    } as any;

    const total = await syncDefaultConfigs(managerMock);

    expect(total).toBe(2 * DEFAULT_SYSTEM_CONFIGS.length);
    expect(queryMock).toHaveBeenCalledTimes(2 * DEFAULT_SYSTEM_CONFIGS.length);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain('"planta_id"');
    expect(sql).toContain('ON CONFLICT ("planta_id", "chave") DO NOTHING');
    expect(params[1]).toBe('planta-1');
  });
});

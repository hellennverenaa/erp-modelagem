import { describe, expect, it } from 'vitest';
import { salvarRotaBodySchema } from '../rotas.schema';
import { importarFichaTecnicaJsonBodySchema } from '../admin.schema';
import { finalizarModelagemBodySchema, updateManutencaoBodySchema } from '../lotes.schema';

const UUID_1 = '01950f40-0000-7000-8000-000000000001';
const UUID_2 = '01950f40-0000-7000-8000-000000000002';

describe('Suporte completo a SLA em minutos (>= 1 min) nos schemas Zod', () => {
  it('aceita slaAlvoMin e slasPorSetor em minutos curtos (ex: 1, 5, 15, 1440) sem arredondar', () => {
    const rotaParsed = salvarRotaBodySchema.parse({
      plantaId: UUID_1,
      rota: [{ setorId: UUID_2, ordem: 1, slaAlvoMin: 5 }],
      slasPorSetor: { [UUID_2]: 15 },
    });
    expect(rotaParsed.rota[0].slaAlvoMin).toBe(5);
    expect(rotaParsed.slasPorSetor?.[UUID_2]).toBe(15);

    const importParsed = importarFichaTecnicaJsonBodySchema.parse({
      plantaId: UUID_1,
      modoAtualizacao: 'ATUALIZAR_PERMITIDOS',
      slasPorSetor: { [UUID_2]: 5 },
      modelo: { codigoProduto: '12345', nome: 'MODELO TESTE' },
      pecas: [{ catalogoPecaId: UUID_2, setorCorteOpcaoId: null }],
      rota: [{ setorId: UUID_2, ordem: 1, slaAlvoMin: 1 }],
    });
    expect(importParsed.rota[0].slaAlvoMin).toBe(1);
    expect(importParsed.slasPorSetor?.[UUID_2]).toBe(5);

    const modelagemParsed = finalizarModelagemBodySchema.parse({
      possuiCaixaTeste: false,
      rota: [{ setorId: UUID_2, ordem: 1, slaAlvoMin: 5 }],
      slasPorSetor: { [UUID_2]: 1440 },
    });
    expect(modelagemParsed.rota?.[0].slaAlvoMin).toBe(5);
    expect(modelagemParsed.slasPorSetor?.[UUID_2]).toBe(1440);

    const manutencaoParsed = updateManutencaoBodySchema.parse({
      slasPorSetor: { [UUID_2]: 5 },
    });
    expect(manutencaoParsed.slasPorSetor?.[UUID_2]).toBe(5);
  });

  it('rejeita slaAlvoMin ou slasPorSetor igual a 0', () => {
    expect(
      salvarRotaBodySchema.safeParse({
        plantaId: UUID_1,
        rota: [{ setorId: UUID_2, ordem: 1, slaAlvoMin: 0 }],
      }).success,
    ).toBe(false);

    expect(
      salvarRotaBodySchema.safeParse({
        plantaId: UUID_1,
        rota: [{ setorId: UUID_2, ordem: 1 }],
        slasPorSetor: { [UUID_2]: 0 },
      }).success,
    ).toBe(false);

    expect(
      finalizarModelagemBodySchema.safeParse({
        slasPorSetor: { [UUID_2]: 0 },
      }).success,
    ).toBe(false);
  });

  it('valida slaCorteAutomaticoMin, chaves de slasPorSetor e modo strict em salvarRotaBodySchema', () => {
    const validWithSla = salvarRotaBodySchema.parse({
      plantaId: UUID_1,
      rota: [{ setorId: UUID_2, ordem: 1 }],
      slasPorSetor: { [UUID_2]: 60, CORTE_AUTOMATICO: 180 },
      slaCorteAutomaticoMin: 180,
    });
    expect(validWithSla.slaCorteAutomaticoMin).toBe(180);
    expect(validWithSla.slasPorSetor?.CORTE_AUTOMATICO).toBe(180);

    const validWithNull = salvarRotaBodySchema.parse({
      plantaId: UUID_1,
      rota: [{ setorId: UUID_2, ordem: 1 }],
      slaCorteAutomaticoMin: null,
    });
    expect(validWithNull.slaCorteAutomaticoMin).toBeNull();

    const validWithoutSla = salvarRotaBodySchema.parse({
      plantaId: UUID_1,
      rota: [{ setorId: UUID_2, ordem: 1 }],
    });
    expect(validWithoutSla.slaCorteAutomaticoMin).toBeUndefined();

    expect(
      salvarRotaBodySchema.safeParse({
        plantaId: UUID_1,
        rota: [{ setorId: UUID_2, ordem: 1 }],
        slasPorSetor: { CHAVE_INVALIDA: 120 },
      }).success,
    ).toBe(false);

    expect(
      salvarRotaBodySchema.safeParse({
        plantaId: UUID_1,
        rota: [{ setorId: UUID_2, ordem: 1 }],
        slaCorteAutomaticoMin: 0,
      }).success,
    ).toBe(false);

    expect(
      salvarRotaBodySchema.safeParse({
        plantaId: UUID_1,
        rota: [{ setorId: UUID_2, ordem: 1 }],
        campoExtraDesconhecido: true,
      }).success,
    ).toBe(false);
  });
});

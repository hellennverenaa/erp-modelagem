import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { TipoLote } from '../../entities/Rastreamento';
import { Setor } from '../../entities/Setor';
import { TicketSetor } from '../../entities/TicketSetor';
import { garantirTicketsSetorDaOrdem } from '../ticket-setor.service';

describe('ticket-setor.service - garantirTicketsSetorDaOrdem', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function criarOrdemBase(possuiCaixaTeste = true): OrdemTeste {
    return {
      id: 'ordem-1',
      plantaId: 'planta-1',
      codigoBarras: 'OT-17890123',
      possuiCaixaTeste,
      rotaSnapshot: {
        versao: 2,
        etapas: [
          { setorId: 'setor-1', ordem: 1, nome: 'Corte' },
          { setorId: 'setor-2', ordem: 2, nome: 'Costura' },
        ],
      },
    } as unknown as OrdemTeste;
  }

  it('gera novos tickets no formato curto LP/CX e resolve colisão global', async () => {
    const ordem = criarOrdemBase(true);
    const setoresAtivos = [{ id: 'setor-1', plantaId: 'planta-1', ativo: true }, { id: 'setor-2', plantaId: 'planta-1', ativo: true }] as Setor[];
    const inseridos: TicketSetor[] = [];

    const spyCriar = vi.spyOn(TicketSetor, 'criarCodigoBarras')
      .mockReturnValueOnce({ id: 'tkt-1', codigoBarras: 'LP-890123-E1-COL' })
      .mockReturnValueOnce({ id: 'tkt-2', codigoBarras: 'CX-890123-E1-AAA' })
      .mockReturnValueOnce({ id: 'tkt-3', codigoBarras: 'LP-890123-E2-BBB' })
      .mockReturnValueOnce({ id: 'tkt-4', codigoBarras: 'CX-890123-E2-CCC' })
      .mockReturnValueOnce({ id: 'tkt-1-retry', codigoBarras: 'LP-890123-E1-DDD' });

    const ticketFind = vi
      .fn()
      .mockResolvedValueOnce([]) // ticketsExistentes
      .mockResolvedValueOnce([{ codigoBarras: 'LP-890123-E1-COL' }]) // colisão global tentativa 1
      .mockResolvedValueOnce([]); // tentativa 2 sem colisão

    const insertBuilder = {
      insert: vi.fn().mockReturnThis(),
      values: vi.fn((vals: TicketSetor[]) => {
        inseridos.push(...vals);
        return insertBuilder;
      }),
      orIgnore: vi.fn().mockReturnThis(),
      execute: vi.fn().mockResolvedValue(undefined),
    };

    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Setor) {
          return { find: vi.fn().mockResolvedValue(setoresAtivos) };
        }
        if (entity === TicketSetor) {
          return {
            find: ticketFind,
            create: vi.fn((data: any) => data),
            createQueryBuilder: vi.fn(() => insertBuilder),
          };
        }
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };

    await garantirTicketsSetorDaOrdem(manager, ordem);

    expect(spyCriar).toHaveBeenCalledTimes(5);
    expect(inseridos).toHaveLength(4);
    expect(inseridos.find((t) => t.id === 'tkt-1-retry')?.codigoBarras).toBe('LP-890123-E1-DDD');
    expect(inseridos.every((t) => /^(LP|CX)-890123-E[12]-[A-Z0-9]{3}$/.test(t.codigoBarras))).toBe(true);
  });

  it('atualiza em lote tickets legados longos preservando o id UUID original', async () => {
    const ordem = criarOrdemBase(false);
    const setoresAtivos = [{ id: 'setor-1', plantaId: 'planta-1', ativo: true }, { id: 'setor-2', plantaId: 'planta-1', ativo: true }] as Setor[];
    const ticketsExistentes = [
      {
        id: 'uuid-ticket-legado-1',
        setorId: 'setor-1',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoBarras: 'TKT-LP-01960F12ABCD1234567890ABCDEF12',
        ordemEtapa: 1,
      },
      {
        id: 'uuid-ticket-curto-2',
        setorId: 'setor-2',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoBarras: 'LP-890123-E2-OK1',
        ordemEtapa: 2,
      },
    ];

    let updateSetPayload: any = null;
    let updateWhereArgs: any = null;
    const updateBuilder = {
      update: vi.fn().mockReturnThis(),
      set: vi.fn((payload: any) => {
        updateSetPayload = payload;
        return updateBuilder;
      }),
      where: vi.fn((sql: string, params: any) => {
        updateWhereArgs = { sql, params };
        return updateBuilder;
      }),
      execute: vi.fn().mockResolvedValue(undefined),
    };

    const ticketFind = vi
      .fn()
      .mockResolvedValueOnce(ticketsExistentes)
      .mockResolvedValueOnce([]); // sem colisão global

    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Setor) {
          return { find: vi.fn().mockResolvedValue(setoresAtivos) };
        }
        if (entity === TicketSetor) {
          return {
            find: ticketFind,
            create: vi.fn((data: any) => data),
            createQueryBuilder: vi.fn(() => updateBuilder),
          };
        }
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };

    await garantirTicketsSetorDaOrdem(manager, ordem);

    expect(updateBuilder.update).toHaveBeenCalledWith(TicketSetor);
    expect(updateBuilder.execute).toHaveBeenCalledTimes(1);
    expect(updateWhereArgs.params.ids).toEqual(['uuid-ticket-legado-1']);
    expect(updateWhereArgs.params.id_0).toBe('uuid-ticket-legado-1');
    expect(updateWhereArgs.params.code_0).toMatch(/^LP-890123-E1-[A-Z0-9]{3}$/);
    expect(updateSetPayload.codigoBarras()).toContain('CASE id::text WHEN :id_0 THEN :code_0 ELSE codigo_barras END');
  });

  it('não executa UPDATE nem INSERT quando todos os tickets existem e já estão no formato curto', async () => {
    const ordem = criarOrdemBase(false);
    const setoresAtivos = [{ id: 'setor-1', plantaId: 'planta-1', ativo: true }, { id: 'setor-2', plantaId: 'planta-1', ativo: true }] as Setor[];
    const ticketsExistentes = [
      {
        id: 'uuid-1',
        setorId: 'setor-1',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoBarras: 'LP-890123-E1-A1B',
        ordemEtapa: 1,
      },
      {
        id: 'uuid-2',
        setorId: 'setor-2',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoBarras: 'LP-890123-E2-C2D',
        ordemEtapa: 2,
      },
    ];

    const createQueryBuilder = vi.fn();
    const manager: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Setor) {
          return { find: vi.fn().mockResolvedValue(setoresAtivos) };
        }
        if (entity === TicketSetor) {
          return {
            find: vi.fn().mockResolvedValueOnce(ticketsExistentes),
            createQueryBuilder,
          };
        }
        throw new Error(`Repositório inesperado: ${entity?.name}`);
      }),
    };

    await garantirTicketsSetorDaOrdem(manager, ordem);

    expect(createQueryBuilder).not.toHaveBeenCalled();
  });

  it('rejeita setor de outra planta no snapshot antes de criar ou atualizar tickets', async () => {
    const ordem = criarOrdemBase();
    const setorFind = vi.fn().mockResolvedValue([
      { id: 'setor-1', plantaId: 'planta-1', ativo: true },
      { id: 'setor-2', plantaId: 'planta-2', ativo: true },
    ]);
    const getRepository = vi.fn().mockReturnValue({ find: setorFind });
    const manager = { getRepository } as unknown as import('typeorm').EntityManager;

    await expect(garantirTicketsSetorDaOrdem(manager, ordem)).rejects.toThrow('setor de outra planta');
    expect(getRepository).toHaveBeenCalledTimes(1);
  });

});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { Modelo } from '../../entities/Modelo';
import { Peca } from '../../entities/Peca';
import { AdminModelosService } from '../admin-modelos.service';
import { updateModeloBodySchema } from '../../schemas/admin.schema';
import { codigoProdutoSchema } from '../../schemas/modelo.schema';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

describe('AdminModelosService & Schemas - Catálogo de Modelos e Código Alfanumérico', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listarTodosModelos agrega contagem de peças via COUNT e suporta paginação/busca mantendo retrocompatibilidade', async () => {
    const modelosMock = [
      { id: 'mod-1', nome: 'Runner A', codigoProduto: 'RUN-01', marca: { id: 'm-1', nome: 'Nike' } },
      { id: 'mod-2', nome: 'Runner B', codigoProduto: 'RUN-02', marca: { id: 'm-1', nome: 'Nike' } },
    ];

    const modeloQb = {
      where: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue(modelosMock),
      getManyAndCount: vi.fn().mockResolvedValue([modelosMock.slice(0, 1), 2]),
    };

    const pecaQb = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([{ modeloId: 'mod-1', total: 4 }]),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: unknown) => {
      if (entity === Modelo) return { createQueryBuilder: vi.fn(() => modeloQb) } as never;
      if (entity === Peca) return { createQueryBuilder: vi.fn(() => pecaQb) } as never;
      throw new Error(`Unexpected repo: ${(entity as { name?: string })?.name}`);
    });

    const service = new AdminModelosService();

    // Retrocompatibilidade: sem paginação retorna array com pecasCount
    const lista = await service.listarTodosModelos('planta-1');
    expect(Array.isArray(lista)).toBe(true);
    expect(lista.map((m) => ({ id: m.id, pecasCount: m.pecasCount }))).toEqual([
      { id: 'mod-1', pecasCount: 4 },
      { id: 'mod-2', pecasCount: 0 },
    ]);

    // Com paginação e busca
    const paginado = await service.listarTodosModelos('planta-1', { page: 1, limit: 1, search: 'Runner' });
    expect(paginado.total).toBe(2);
    expect(paginado.totalPages).toBe(2);
    expect(paginado.data).toHaveLength(1);
    expect(paginado.data[0].pecasCount).toBe(4);
    expect(modeloQb.andWhere).toHaveBeenCalledWith(
      '(m.nome ILIKE :search OR m.codigoProduto ILIKE :search OR marca.nome ILIKE :search)',
      { search: '%Runner%' },
    );
  });

  it('updateModeloBodySchema e codigoProdutoSchema aceitam códigos alfanuméricos de até 50 caracteres', () => {
    const valid = updateModeloBodySchema.safeParse({ codigoProduto: 'RUN-2026_A.01/B' });
    expect(valid.success).toBe(true);

    const tooLong = codigoProdutoSchema.safeParse('A'.repeat(51));
    expect(tooLong.success).toBe(false);

    const invalidChars = updateModeloBodySchema.safeParse({ codigoProduto: 'RUN 01!' });
    expect(invalidChars.success).toBe(false);
  });
});

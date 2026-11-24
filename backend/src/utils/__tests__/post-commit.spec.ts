import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { runWithPostCommit } from '../post-commit';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    transaction: vi.fn(),
  },
}));

describe('runWithPostCommit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('executa handlers registrados somente após o commit da transação', async () => {
    const eventos: string[] = [];
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => {
      const res = await cb({ id: 'manager' });
      eventos.push('commit');
      return res;
    });

    const resultado = await runWithPostCommit(async (_manager, onCommit) => {
      eventos.push('trabalho');
      onCommit(() => {
        eventos.push('pos-commit-1');
      });
      onCommit(async () => {
        eventos.push('pos-commit-2');
      });
      return 'ok';
    });

    expect(resultado).toBe('ok');
    expect(eventos).toEqual(['trabalho', 'commit', 'pos-commit-1', 'pos-commit-2']);
  });

  it('não executa nenhum handler se a transação falhar (rollback)', async () => {
    const handler = vi.fn();
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb({}));

    await expect(
      runWithPostCommit(async (_manager, onCommit) => {
        onCommit(handler);
        throw new Error('Falha no banco');
      }),
    ).rejects.toThrow('Falha no banco');

    expect(handler).not.toHaveBeenCalled();
  });

  it('isola falhas em handlers pós-commit sem descartar o resultado já persistido', async () => {
    const segundoHandler = vi.fn();
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb({}));

    const resultado = await runWithPostCommit(async (_manager, onCommit) => {
      onCommit(() => {
        throw new Error('Redis indisponível');
      });
      onCommit(segundoHandler);
      return 42;
    });

    expect(resultado).toBe(42);
    expect(segundoHandler).toHaveBeenCalledTimes(1);
  });
});

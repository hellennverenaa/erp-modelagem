import { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/database';
import { logger } from '../config/logger';

export type PostCommitHandler = () => void | Promise<void>;

/**
 * Executa trabalho transacional e garante que efeitos colaterais registrados via `onCommit`
 * (WebSockets, invalidação de cache, filas) só rodem após o COMMIT bem-sucedido.
 */
export async function runWithPostCommit<T>(
  work: (manager: EntityManager, onCommit: (handler: PostCommitHandler) => void) => Promise<T>,
): Promise<T> {
  const handlers: PostCommitHandler[] = [];
  const register = (handler: PostCommitHandler) => {
    handlers.push(handler);
  };

  const result = await AppDataSource.transaction(async (manager) => work(manager, register));

  for (const handler of handlers) {
    try {
      await handler();
    } catch (error) {
      logger.error({ err: error }, '[PostCommit] Falha ao executar handler pós-commit:');
    }
  }

  return result;
}

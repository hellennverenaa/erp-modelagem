import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppDataSource } from '../../config/database';
import { cacheService } from '../cache.service';
import { perfilPossuiAlgumaPermissao, perfilPossuiPermissao } from '../rbac.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../cache.service', () => ({
  cacheService: {
    remember: vi.fn(),
  },
}));

describe('rbac.service - Cache negativo sem fallback ao PostgreSQL', () => {
  const mockFind = vi.fn();
  const mockFindOne = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AppDataSource.getRepository).mockReturnValue({
      find: mockFind,
      findOne: mockFindOne,
    } as never);
  });

  it('confia no mapa cacheado do Redis para permissões false ou ausentes sem consultar o PostgreSQL', async () => {
    vi.mocked(cacheService.remember).mockResolvedValue({
      TELA_BIPAGEM: true,
      TELA_GESTAO_ORDENS: false,
    });

    expect(await perfilPossuiPermissao('perfil-1', 'TELA_BIPAGEM')).toBe(true);
    expect(await perfilPossuiPermissao('perfil-1', 'TELA_GESTAO_ORDENS')).toBe(false);
    expect(await perfilPossuiPermissao('perfil-1', 'PERMISSAO_INEXISTENTE')).toBe(false);

    expect(mockFindOne).not.toHaveBeenCalled();
    expect(mockFind).not.toHaveBeenCalled();
  });

  it('perfilPossuiAlgumaPermissao confia apenas no mapa cacheado do Redis para negações', async () => {
    vi.mocked(cacheService.remember).mockResolvedValue({
      TELA_BIPAGEM: false,
    });

    expect(await perfilPossuiAlgumaPermissao('perfil-1', ['TELA_BIPAGEM', 'TELA_ORDENS'])).toBe(false);
    expect(mockFindOne).not.toHaveBeenCalled();

    vi.mocked(cacheService.remember).mockResolvedValue({
      TELA_ORDENS: true,
    });
    expect(await perfilPossuiAlgumaPermissao('perfil-1', ['TELA_BIPAGEM', 'TELA_ORDENS'])).toBe(true);
    expect(mockFindOne).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { garantirSetoresOperacionaisPlantas, SETORES_OPERACIONAIS_PADRAO } from '../setor.service';
import { Planta } from '../../entities/Planta';
import { Setor } from '../../entities/Setor';
import { ConfigCategoria } from '../../entities/ConfigCategoria';
import { ConfigOpcao } from '../../entities/ConfigOpcao';

describe('SetorService - garantirSetoresOperacionaisPlantas', () => {
  let mockManager: any;
  let mockPlantaRepo: any;
  let mockSetorRepo: any;
  let mockCatRepo: any;
  let mockOpcaoRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockPlantaRepo = {
      find: vi.fn(),
    };
    mockSetorRepo = {
      find: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: `setor-${Math.random()}` })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };
    mockCatRepo = {
      findOne: vi.fn(),
    };
    mockOpcaoRepo = {
      find: vi.fn(),
    };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Planta) return mockPlantaRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === ConfigCategoria) return mockCatRepo;
        if (entity === ConfigOpcao) return mockOpcaoRepo;
        throw new Error(`Repositório não mapeado no mock: ${entity.name}`);
      }),
    };
  });

  it('deve retornar sem erro se nenhuma planta for encontrada', async () => {
    mockPlantaRepo.find.mockResolvedValueOnce([]);
    await expect(garantirSetoresOperacionaisPlantas(mockManager)).resolves.not.toThrow();
    expect(mockSetorRepo.save).not.toHaveBeenCalled();
  });

  it('deve criar os 19 setores quando a planta não tiver nenhum setor', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Planta Padrão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);

    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(
      SETORES_OPERACIONAIS_PADRAO.map((s, idx) => ({
        id: `opcao-${idx}`,
        categoriaId: 'cat-setor-tipo',
        valor: s.tipo,
        label: s.nome,
      }))
    );
    mockSetorRepo.find.mockResolvedValueOnce([]);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1');

    expect(mockPlantaRepo.find).toHaveBeenCalledWith({ where: { id: 'planta-1', ativo: true } });
    expect(mockSetorRepo.create).toHaveBeenCalledTimes(19);
    expect(mockSetorRepo.save).toHaveBeenCalledTimes(1);
    const salvos = mockSetorRepo.save.mock.calls[0][0];
    expect(salvos).toHaveLength(19);
  });

  it('deve reativar e atualizar setores preexistentes que estejam inativos ou desatualizados', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Planta Padrão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);

    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(
      SETORES_OPERACIONAIS_PADRAO.map((s) => ({
        id: `opcao-${s.tipo}`,
        categoriaId: 'cat-setor-tipo',
        valor: s.tipo,
        label: s.nome,
      }))
    );

    // Todos os setores já existem, mas Almoxarifado está inativo
    const setoresExistentes = SETORES_OPERACIONAIS_PADRAO.map((s) => ({
      id: `id-${s.tipo}`,
      plantaId: 'planta-1',
      nome: s.nome,
      tipoOpcaoId: `opcao-${s.tipo}`,
      ordemFluxo: s.ordem,
      isCondicional: s.condicional,
      ativo: s.tipo !== 'ALMOXARIFADO_MODELAGEM', // Almoxarifado inativo
    }));
    mockSetorRepo.find.mockResolvedValueOnce(setoresExistentes);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1');

    expect(mockSetorRepo.create).not.toHaveBeenCalled();
    expect(mockSetorRepo.save).toHaveBeenCalledTimes(1);
    const atualizados = mockSetorRepo.save.mock.calls[0][0];
    expect(atualizados).toHaveLength(1);
    expect(atualizados[0].nome).toBe('Almoxarifado da Modelagem');
    expect(atualizados[0].ativo).toBe(true);
  });

  it('não deve salvar nada se todos os setores já existirem e estiverem perfeitamente atualizados', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Planta Padrão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);

    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(
      SETORES_OPERACIONAIS_PADRAO.map((s) => ({
        id: `opcao-${s.tipo}`,
        categoriaId: 'cat-setor-tipo',
        valor: s.tipo,
        label: s.nome,
      }))
    );

    const setoresExistentes = SETORES_OPERACIONAIS_PADRAO.map((s) => ({
      id: `id-${s.tipo}`,
      plantaId: 'planta-1',
      nome: s.nome,
      tipoOpcaoId: `opcao-${s.tipo}`,
      ordemFluxo: s.ordem,
      isCondicional: s.condicional,
      ativo: true,
    }));
    mockSetorRepo.find.mockResolvedValueOnce(setoresExistentes);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1');

    expect(mockSetorRepo.create).not.toHaveBeenCalled();
    expect(mockSetorRepo.save).not.toHaveBeenCalled();
  });
});

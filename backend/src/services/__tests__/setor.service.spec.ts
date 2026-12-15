import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import type { DeepPartial, FindManyOptions } from 'typeorm';
import { garantirSetoresOperacionaisPlantas, SETORES_OPERACIONAIS_PADRAO } from '../setor.service';
import { Planta } from '../../entities/Planta';
import { Setor } from '../../entities/Setor';
import { ConfigCategoria } from '../../entities/ConfigCategoria';
import { ConfigOpcao } from '../../entities/ConfigOpcao';

describe('SetorService - garantirSetoresOperacionaisPlantas', () => {
  let mockManager: any;
  let mockPlantaRepo: any;
  let mockSetorRepo: {
    find: Mock<(options?: FindManyOptions<Setor>) => Promise<DeepPartial<Setor>[]>>;
    create: Mock<(entityLike: DeepPartial<Setor>) => DeepPartial<Setor>>;
    save: Mock<(entities: DeepPartial<Setor>[]) => Promise<DeepPartial<Setor>[]>>;
  };
  let mockCatRepo: any;
  let mockOpcaoRepo: any;

  const opcoesPadraoDaPlanta = (plantaId: string) =>
    SETORES_OPERACIONAIS_PADRAO.map((setor) => ({
      id: `${plantaId}-opcao-${setor.tipo}`,
      plantaId,
      categoriaId: 'cat-setor-tipo',
      valor: setor.tipo,
      label: setor.nome,
    }));

  beforeEach(() => {
    vi.clearAllMocks();

    mockPlantaRepo = {
      find: vi.fn(),
    };
    mockSetorRepo = {
      find: vi.fn<(options?: FindManyOptions<Setor>) => Promise<DeepPartial<Setor>[]>>(),
      create: vi.fn<(entityLike: DeepPartial<Setor>) => DeepPartial<Setor>>((data) => ({
        ...data,
        id: `setor-${Math.random()}`,
      })),
      save: vi.fn<(entities: DeepPartial<Setor>[]) => Promise<DeepPartial<Setor>[]>>((entities) =>
        Promise.resolve(entities),
      ),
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

  it('seleciona opções do tipo correto em cada planta, mesmo quando os valores se repetem', async () => {
    const plantas = [
      { id: 'planta-1', nome: 'Planta 1', ativo: true },
      { id: 'planta-2', nome: 'Planta 2', ativo: true },
    ];
    mockPlantaRepo.find.mockResolvedValueOnce(plantas);

    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce([
      ...opcoesPadraoDaPlanta('planta-1'),
      ...opcoesPadraoDaPlanta('planta-2'),
    ]);
    mockSetorRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await garantirSetoresOperacionaisPlantas(mockManager);

    expect(mockPlantaRepo.find).toHaveBeenCalledWith({ where: { ativo: true } });
    expect(mockSetorRepo.create).toHaveBeenCalledTimes(40);
    expect(mockSetorRepo.save).toHaveBeenCalledTimes(2);

    for (const [indice, planta] of plantas.entries()) {
      const setoresSalvos = mockSetorRepo.save.mock.calls[indice][0];
      expect(setoresSalvos).toHaveLength(SETORES_OPERACIONAIS_PADRAO.length);
      for (const setor of setoresSalvos) {
        const tipo = SETORES_OPERACIONAIS_PADRAO.find((cfg) => cfg.nome === setor.nome)?.tipo;
        expect(setor.plantaId).toBe(planta.id);
        expect(setor.tipoOpcaoId).toBe(`${planta.id}-opcao-${tipo}`);
      }
    }
  });

  it('deve reativar e atualizar setores preexistentes que estejam inativos ou desatualizados', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Planta Padrão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);

    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(opcoesPadraoDaPlanta('planta-1'));

    // Todos os setores já existem, mas Almoxarifado está inativo
    const setoresExistentes = SETORES_OPERACIONAIS_PADRAO.map((s) => ({
      id: `id-${s.tipo}`,
      plantaId: 'planta-1',
      nome: s.nome,
      tipoOpcaoId: `planta-1-opcao-${s.tipo}`,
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

  it('preserva configurações de setores existentes e cria apenas os ausentes quando solicitado', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Santo Estêvão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);
    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(opcoesPadraoDaPlanta('planta-1'));

    const setorExistente = {
      id: 'setor-configurado',
      plantaId: 'planta-1',
      nome: SETORES_OPERACIONAIS_PADRAO[0].nome,
      tipoOpcaoId: 'planta-1-opcao-ALMOXARIFADO_MODELAGEM',
      ordemFluxo: 77,
      isCondicional: true,
      slaPadraoMin: 95,
      ativo: false,
    };
    mockSetorRepo.find.mockResolvedValueOnce([setorExistente]);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1', {
      preservarConfiguracoesExistentes: true,
    });

    expect(setorExistente).toMatchObject({
      ordemFluxo: 77,
      isCondicional: true,
      slaPadraoMin: 95,
      ativo: false,
    });
    expect(mockSetorRepo.create).toHaveBeenCalledTimes(SETORES_OPERACIONAIS_PADRAO.length - 1);
    expect(mockSetorRepo.save).toHaveBeenCalledTimes(1);
    expect(mockSetorRepo.save.mock.calls[0][0]).not.toContain(setorExistente);
  });

  it('corrige associação de outra planta sem alterar associação válida, SLA ou estado do setor', async () => {
    const planta = { id: 'planta-1', nome: 'Planta 1', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([planta]);
    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    const opcoesPlanta1 = opcoesPadraoDaPlanta('planta-1');
    const opcaoValidaAlternativa = {
      ...opcoesPlanta1[1],
      id: 'planta-1-opcao-navalha-alternativa',
      valor: opcoesPlanta1[1].valor.toLowerCase(),
    };
    mockOpcaoRepo.find.mockResolvedValueOnce([
      ...opcoesPlanta1,
      opcaoValidaAlternativa,
      ...opcoesPadraoDaPlanta('planta-2'),
    ]);

    const setorComVinculoInvalido = {
      id: 'setor-invalido',
      plantaId: 'planta-1',
      nome: SETORES_OPERACIONAIS_PADRAO[0].nome,
      tipoOpcaoId: 'planta-2-opcao-ALMOXARIFADO_MODELAGEM',
      ordemFluxo: 77,
      isCondicional: true,
      slaPadraoMin: 95,
      ativo: false,
    };
    const setorComVinculoValido = {
      id: 'setor-validamente-customizado',
      plantaId: 'planta-1',
      nome: SETORES_OPERACIONAIS_PADRAO[1].nome,
      tipoOpcaoId: opcaoValidaAlternativa.id,
      ordemFluxo: 78,
      isCondicional: true,
      slaPadraoMin: 120,
      ativo: false,
    };
    mockSetorRepo.find.mockResolvedValueOnce([setorComVinculoInvalido, setorComVinculoValido]);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1', {
      preservarConfiguracoesExistentes: true,
    });

    expect(setorComVinculoInvalido).toMatchObject({
      tipoOpcaoId: 'planta-1-opcao-ALMOXARIFADO_MODELAGEM',
      ordemFluxo: 77,
      isCondicional: true,
      slaPadraoMin: 95,
      ativo: false,
    });
    expect(setorComVinculoValido).toMatchObject({
      tipoOpcaoId: opcaoValidaAlternativa.id,
      ordemFluxo: 78,
      isCondicional: true,
      slaPadraoMin: 120,
      ativo: false,
    });
    expect(mockSetorRepo.save.mock.calls.flatMap(([setores]) => setores)).toContain(setorComVinculoInvalido);
    expect(mockSetorRepo.save.mock.calls.flatMap(([setores]) => setores)).not.toContain(setorComVinculoValido);
  });

  it('não corrige associação inválida quando o valor esperado é ambíguo na planta', async () => {
    const planta = { id: 'planta-1', nome: 'Planta 1', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([planta]);
    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce([
      ...opcoesPadraoDaPlanta('planta-1'),
      {
        ...opcoesPadraoDaPlanta('planta-1')[0],
        id: 'planta-1-opcao-duplicada',
        valor: ` ${SETORES_OPERACIONAIS_PADRAO[0].tipo.toLowerCase()} `,
      },
    ]);

    const setorComVinculoInvalido = {
      id: 'setor-ambiguo',
      plantaId: 'planta-1',
      nome: SETORES_OPERACIONAIS_PADRAO[0].nome,
      tipoOpcaoId: 'opcao-inexistente',
      ordemFluxo: 77,
      isCondicional: true,
      slaPadraoMin: 95,
      ativo: false,
    };
    mockSetorRepo.find.mockResolvedValueOnce([setorComVinculoInvalido]);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1', {
      preservarConfiguracoesExistentes: true,
    });

    expect(setorComVinculoInvalido).toMatchObject({
      tipoOpcaoId: 'opcao-inexistente',
      slaPadraoMin: 95,
      ativo: false,
    });
    expect(mockSetorRepo.save.mock.calls.flatMap(([setores]) => setores)).not.toContain(setorComVinculoInvalido);
  });

  it('mantém os setores sem novas gravações quando o provisionamento do bootstrap é repetido', async () => {
    const planta = { id: 'planta-1', nome: 'Planta 1', ativo: true };
    const setoresPersistidos: DeepPartial<Setor>[] = [];
    mockPlantaRepo.find.mockResolvedValue([planta]);
    mockCatRepo.findOne.mockResolvedValue({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValue(opcoesPadraoDaPlanta('planta-1'));
    mockSetorRepo.find.mockImplementation(async () => [...setoresPersistidos]);
    mockSetorRepo.save.mockImplementation(async (setores) => {
      setoresPersistidos.push(...setores);
      return setores;
    });

    await garantirSetoresOperacionaisPlantas(mockManager, undefined, {
      preservarConfiguracoesExistentes: true,
    });
    const chamadasDeSaveAposPrimeiraExecucao = mockSetorRepo.save.mock.calls.length;

    await garantirSetoresOperacionaisPlantas(mockManager, undefined, {
      preservarConfiguracoesExistentes: true,
    });

    expect(setoresPersistidos).toHaveLength(SETORES_OPERACIONAIS_PADRAO.length);
    expect(chamadasDeSaveAposPrimeiraExecucao).toBe(1);
    expect(mockSetorRepo.save).toHaveBeenCalledTimes(chamadasDeSaveAposPrimeiraExecucao);
    expect(mockSetorRepo.create).toHaveBeenCalledTimes(SETORES_OPERACIONAIS_PADRAO.length);
  });

  it('preenche apenas o SLA ausente sem alterar o restante da configuração existente', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Santo Estêvão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);
    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(opcoesPadraoDaPlanta('planta-1'));

    const setoresExistentes = SETORES_OPERACIONAIS_PADRAO.map((s) => ({
      id: `id-${s.tipo}`,
      plantaId: 'planta-1',
      nome: s.nome,
      tipoOpcaoId: `planta-1-opcao-${s.tipo}`,
      ordemFluxo: s.ordem + 50,
      isCondicional: !s.condicional,
      slaPadraoMin: s.tipo === 'ALMOXARIFADO_MODELAGEM' ? 0 : s.slaPadraoMin,
      ativo: false,
    }));
    mockSetorRepo.find.mockResolvedValueOnce(setoresExistentes);

    await garantirSetoresOperacionaisPlantas(mockManager, 'planta-1', {
      preservarConfiguracoesExistentes: true,
    });

    expect(setoresExistentes[0]).toMatchObject({
      ordemFluxo: SETORES_OPERACIONAIS_PADRAO[0].ordem + 50,
      isCondicional: true,
      slaPadraoMin: SETORES_OPERACIONAIS_PADRAO[0].slaPadraoMin,
      ativo: false,
    });
    expect(mockSetorRepo.create).not.toHaveBeenCalled();
    expect(mockSetorRepo.save).toHaveBeenCalledTimes(1);
    expect(mockSetorRepo.save.mock.calls[0][0]).toEqual([setoresExistentes[0]]);
  });

  it('não deve salvar nada se todos os setores já existirem e estiverem perfeitamente atualizados', async () => {
    const mockPlanta = { id: 'planta-1', nome: 'Planta Padrão', ativo: true };
    mockPlantaRepo.find.mockResolvedValueOnce([mockPlanta]);

    mockCatRepo.findOne.mockResolvedValueOnce({ id: 'cat-setor-tipo', slug: 'setor_tipo' });
    mockOpcaoRepo.find.mockResolvedValueOnce(opcoesPadraoDaPlanta('planta-1'));

    const setoresExistentes = SETORES_OPERACIONAIS_PADRAO.map((s) => ({
      id: `id-${s.tipo}`,
      plantaId: 'planta-1',
      nome: s.nome,
      tipoOpcaoId: `planta-1-opcao-${s.tipo}`,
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

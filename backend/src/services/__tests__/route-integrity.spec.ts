import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getPersistedModelRoute,
  validateRouteIntegrity,
  resolveEffectiveOrderRoute,
  findBlockingPredecessor,
  setorPertenceARotaOuCorte,
  RouteIntegrityError,
  RotaEtapaInput,
  PecaCorteInput,
} from '../route-integrity.service';
import { EntityManager } from 'typeorm';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Setor } from '../../entities/Setor';
import { Planta } from '../../entities/Planta';
import { Peca } from '../../entities/Peca';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { RotaModelo, TipoExecucao } from '../../entities/RotaModelo';

describe('validateRouteIntegrity - Regras de Validação de Rota e Peças de Corte', () => {
  let mockManager: EntityManager;
  let mockOpcoesRepo: any;
  let mockSetorRepo: any;
  let mockPlantaRepo: any;

  beforeEach(() => {
    mockOpcoesRepo = {
      find: vi.fn(),
    };
    mockSetorRepo = {
      find: vi.fn(),
    };
    mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: 'planta-1', ativo: true }),
    };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === ConfigOpcao) return mockOpcoesRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === Planta) return mockPlantaRepo;
        throw new Error(`Repositório não mockado para ${entity.name}`);
      }),
    } as unknown as EntityManager;
  });

  it('omite setores inativos da rota efetiva sem retroceder a versão', async () => {
    const rotaRepo = {
      findOne: vi.fn().mockResolvedValue({ versao: 2 }),
      find: vi.fn().mockResolvedValue([
        { id: 'inativo', setorId: 'setor-inativo', versao: 2, setor: { ativo: false } },
        { id: 'atual', setorId: 'setor-atual', versao: 2, setor: { ativo: true } },
      ]),
    };
    const manager = { getRepository: vi.fn().mockReturnValue(rotaRepo) } as unknown as EntityManager;

    const resultado = await getPersistedModelRoute(manager, 'modelo-1', 'planta-1');

    expect(rotaRepo.findOne).toHaveBeenCalledWith({
      where: { modeloId: 'modelo-1', plantaId: 'planta-1' },
      select: { versao: true },
      order: { versao: 'DESC' },
    });
    expect(rotaRepo.find).toHaveBeenCalledWith({
      where: { modeloId: 'modelo-1', plantaId: 'planta-1', versao: 2 },
      relations: { setor: true },
      order: { ordem: 'ASC' },
    });
    expect(resultado.versao).toBe(2);
    expect(resultado.etapas.map((etapa) => etapa.setorId)).toEqual(['setor-atual']);
  });

  it('deve rejeitar rota vazia ou peças vazias', async () => {
    await expect(validateRouteIntegrity(mockManager, [], [{ setorCorteOpcaoId: 'opt-1' }]))
      .rejects
      .toThrow(new RouteIntegrityError('Cadastre peças e construa a rota antes de criar a ordem.'));

    await expect(validateRouteIntegrity(mockManager, [{ setorId: 's-1', ordem: 1 }], []))
      .rejects
      .toThrow(new RouteIntegrityError('Cadastre peças e construa a rota antes de criar a ordem.'));
  });

  it('deve rejeitar peça sem setor de corte', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: '' }];
    const rota: RotaEtapaInput[] = [{ setorId: 's-1', ordem: 1 }];

    await expect(validateRouteIntegrity(mockManager, rota, pecas))
      .rejects
      .toThrow(new RouteIntegrityError('Todas as peças precisam de um sub-setor de corte.'));
  });

  it('deve rejeitar se categoria do sub-setor não for subsetor_corte ou inativa', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-invalid' }];
    const rota: RotaEtapaInput[] = [{ setorId: 's-1', ordem: 1 }];

    mockOpcoesRepo.find.mockResolvedValueOnce([
      {
        id: 'opt-invalid',
        valor: 'OUTRO',
        ativo: true,
        categoria: { slug: 'categoria_incorreta', ativo: true }
      }
    ]);

    await expect(validateRouteIntegrity(mockManager, rota, pecas))
      .rejects
      .toThrow(new RouteIntegrityError('Uma ou mais peças usam um sub-setor de corte inválido.'));
  });

  it('deve rejeitar se plantaId fornecido for inativo ou inexistente', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
    ];
    const rota: RotaEtapaInput[] = [{ setorId: 's-1', ordem: 1 }];

    mockOpcoesRepo.find.mockResolvedValueOnce([
      { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
    ]);
    mockPlantaRepo.findOne.mockResolvedValueOnce(null);

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-999'))
      .rejects
      .toThrow(new RouteIntegrityError('A planta da rota não existe ou está inativa.', 'ROUTE_PLANT_MISMATCH'));
  });

  it('deve aceitar modelo com peças apenas em LECTRA sem exigir peça em PONTE', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-lectra-only' }];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra-only', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);
    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .resolves
      .toBeUndefined();
  });

  it('deve aceitar modelo com peças apenas em PONTE sem exigir peça em LECTRA', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-ponte-only' }];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-ponte-only', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);
    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .resolves
      .toBeUndefined();
  });

  it('deve rejeitar peça vinculada a um sub-setor de corte não suportado', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-desconhecido' }];
    const rota: RotaEtapaInput[] = [{ setorId: 's-1', ordem: 1 }];

    mockOpcoesRepo.find.mockResolvedValueOnce([
      { id: 'opt-desconhecido', valor: 'DESCONHECIDO', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
    ]);

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(new RouteIntegrityError('Há peças vinculadas a um sub-setor de corte não suportado.'));
  });

  it('deve aceitar modelo com peças vinculadas a BALANCIM (CORTE_BALANCIM)', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-balancim' }];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-balancim', valor: 'Balancim', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-balancim', valor: 'CORTE_BALANCIM' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-3', plantaId: 'planta-1', tipoOpcaoId: 't-corte-balancim', ativo: true },
      { id: 's-4', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = [
      { setorId: 's-1', ordem: 1 },
      { setorId: 's-2', ordem: 1 },
      { setorId: 's-3', ordem: 2 },
      { setorId: 's-4', ordem: 3 },
      { setorId: 's-5', ordem: 4 },
      { setorId: 's-6', ordem: 5 },
    ];

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .resolves
      .toBeUndefined();
  });

  it('deve validar com sucesso rota sem CORTE_DUBLAGEM e sem APOIO (apenas obrigatórios + corte em paralelo)', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-couro' },
      { setorCorteOpcaoId: 'opt-ponte' },
      { setorCorteOpcaoId: 'opt-lectra' },
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-couro', valor: 'COURO', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-couro', valor: 'CORTE_COURO' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-3', plantaId: 'planta-1', tipoOpcaoId: 't-corte-couro', ativo: true },
      { id: 's-4', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = [
      { setorId: 's-1', ordem: 1 },
      { setorId: 's-2', ordem: 1 },
      { setorId: 's-3', ordem: 2 },
      { setorId: 's-4', ordem: 2 },
      { setorId: 's-5', ordem: 2 },
      { setorId: 's-6', ordem: 3 },
      { setorId: 's-7', ordem: 4 },
      { setorId: 's-8', ordem: 5 },
    ];

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .resolves
      .toBeUndefined();
  });

  it('deve rejeitar quando LABORATORIO estiver ausente na rota', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-lectra' }];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-3', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-4', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);
    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(new RouteIntegrityError('A rota está incompleta. Setores ausentes: LABORATORIO.'));
  });

  it('deve rejeitar se CORTE_DUBLAGEM estiver presente fora de posição (após sub-setor de corte)', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-lectra' }];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-3', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-4', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);
    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(new RouteIntegrityError('O setor Corte Dublagem deve ser posicionado após a Conferência Inicial e antes dos sub-setores de corte.'));
  });

  it('deve rejeitar se APOIO estiver presente fora de posição (após COSTURA)', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-lectra' }];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-3', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-4', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);
    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(new RouteIntegrityError('O setor Apoio deve ser posicionado após os sub-setores de corte e antes da Costura.'));
  });

  it('deve validar com sucesso quando rota contiver todos os setores obrigatórios e corte compatível', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      // Segunda chamada: tipos de setores da rota
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .resolves
      .toBeUndefined();
  });

  it('deve rejeitar se TELAS estiver presente sem SERIGRAFIA', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
        { id: 't-telas', valor: 'TELAS' }, // Sem SERIGRAFIA!
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
      { id: 's-12', plantaId: 'planta-1', tipoOpcaoId: 't-telas', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(new RouteIntegrityError('O setor Telas deve estar presente somente quando Serigrafia estiver ativa.'));
  });

  it('deve aceitar quando SERIGRAFIA e TELAS estiverem ambos presentes', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
        { id: 't-serigrafia', valor: 'SERIGRAFIA' },
        { id: 't-telas', valor: 'TELAS' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
      { id: 's-12', plantaId: 'planta-1', tipoOpcaoId: 't-serigrafia', ativo: true },
      { id: 's-13', plantaId: 'planta-1', tipoOpcaoId: 't-telas', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .resolves
      .toBeUndefined();
  });

  it('deve rejeitar se SERIGRAFIA estiver presente sem TELAS', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
        { id: 't-serigrafia', valor: 'SERIGRAFIA' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
      { id: 's-12', plantaId: 'planta-1', tipoOpcaoId: 't-serigrafia', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(RouteIntegrityError);
  });

  it('mantém compatibilidade ao validar versão histórica fixada na ordem com allowLegacyConditionalSectors', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
        { id: 't-telas', valor: 'TELAS' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
      { id: 's-12', plantaId: 'planta-1', tipoOpcaoId: 't-telas', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(
      validateRouteIntegrity(mockManager, rota, pecas, 'planta-1', {
        allowLegacyConditionalSectors: true,
      }),
    )
      .resolves
      .toBeUndefined();
  });

  it('deve rejeitar se sub-setor de corte estiver na rota sem ter peças vinculadas', async () => {
    const pecas: PecaCorteInput[] = [
      { setorCorteOpcaoId: 'opt-lectra' },
      { setorCorteOpcaoId: 'opt-ponte' }
      // NÃO temos peças vinculadas a CORTE_LASER
    ];

    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
        { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce([
        { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
        { id: 't-navalha', valor: 'NAVALHA' },
        { id: 't-corte-dub', valor: 'CORTE_DUBLAGEM' },
        { id: 't-corte-ponte', valor: 'CORTE_PONTE' },
        { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
        { id: 't-corte-laser', valor: 'CORTE_LASER' }, // Na rota, mas sem peças!
        { id: 't-apoio', valor: 'APOIO' },
        { id: 't-costura', valor: 'COSTURA' },
        { id: 't-montagem', valor: 'MONTAGEM' },
        { id: 't-lab', valor: 'LABORATORIO' },
      ]);

    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-corte-dub', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-corte-ponte', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-8', plantaId: 'planta-1', tipoOpcaoId: 't-corte-laser', ativo: true },
      { id: 's-9', plantaId: 'planta-1', tipoOpcaoId: 't-apoio', ativo: true },
      { id: 's-10', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-11', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-12', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    const rota: RotaEtapaInput[] = setoresMock.map((s, idx) => ({ setorId: s.id, ordem: idx + 1 }));

    await expect(validateRouteIntegrity(mockManager, rota, pecas, 'planta-1'))
      .rejects
      .toThrow(new RouteIntegrityError('O sub-setor CORTE_LASER deve constar na rota somente quando tiver peças vinculadas.'));
  });

  it('deve rejeitar quando PRE_FABRICADO compartilha ordem com sub-setor de corte ou aparece antes do corte', async () => {
    const pecas: PecaCorteInput[] = [{ setorCorteOpcaoId: 'opt-lectra' }];
    const opcoesMock = [
      { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
      { id: 't-navalha', valor: 'NAVALHA' },
      { id: 't-corte-lectra', valor: 'CORTE_LECTRA' },
      { id: 't-prefab', valor: 'PRE_FABRICADO' },
      { id: 't-costura', valor: 'COSTURA' },
      { id: 't-montagem', valor: 'MONTAGEM' },
      { id: 't-lab', valor: 'LABORATORIO' },
    ];
    const setoresMock = [
      { id: 's-1', plantaId: 'planta-1', tipoOpcaoId: 't-almox', ativo: true },
      { id: 's-2', plantaId: 'planta-1', tipoOpcaoId: 't-navalha', ativo: true },
      { id: 's-3', plantaId: 'planta-1', tipoOpcaoId: 't-corte-lectra', ativo: true },
      { id: 's-4', plantaId: 'planta-1', tipoOpcaoId: 't-prefab', ativo: true },
      { id: 's-5', plantaId: 'planta-1', tipoOpcaoId: 't-costura', ativo: true },
      { id: 's-6', plantaId: 'planta-1', tipoOpcaoId: 't-montagem', ativo: true },
      { id: 's-7', plantaId: 'planta-1', tipoOpcaoId: 't-lab', ativo: true },
    ];

    // 1. PRE_FABRICADO compartilhando mesma ordem (2) com CORTE_LECTRA
    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce(opcoesMock);
    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    await expect(
      validateRouteIntegrity(
        mockManager,
        [
          { setorId: 's-1', ordem: 1 },
          { setorId: 's-2', ordem: 1 },
          { setorId: 's-3', ordem: 2 },
          { setorId: 's-4', ordem: 2 },
          { setorId: 's-5', ordem: 3 },
          { setorId: 's-6', ordem: 4 },
          { setorId: 's-7', ordem: 5 },
        ],
        pecas,
        'planta-1',
      ),
    ).rejects.toThrow(
      new RouteIntegrityError(
        'Os sub-setores de corte só podem executar em paralelo entre si e não podem compartilhar ordem com outros setores.',
      ),
    );

    // 2. PRE_FABRICADO posicionado antes do sub-setor de corte (ordem 2 < ordem 3)
    mockOpcoesRepo.find
      .mockResolvedValueOnce([
        { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      ])
      .mockResolvedValueOnce(opcoesMock);
    mockSetorRepo.find.mockResolvedValueOnce(setoresMock);

    await expect(
      validateRouteIntegrity(
        mockManager,
        [
          { setorId: 's-1', ordem: 1 },
          { setorId: 's-2', ordem: 1 },
          { setorId: 's-4', ordem: 2 },
          { setorId: 's-3', ordem: 3 },
          { setorId: 's-5', ordem: 4 },
          { setorId: 's-6', ordem: 5 },
          { setorId: 's-7', ordem: 6 },
        ],
        pecas,
        'planta-1',
      ),
    ).rejects.toThrow(
      new RouteIntegrityError(
        'Os sub-setores de corte devem ser posicionados após a Conferência Inicial (e Dublagem) e antes das etapas posteriores da rota.',
      ),
    );
  });
});

describe('Helpers de rota efetiva, predecessores e pertencimento (TASK-048)', () => {
  it('resolveEffectiveOrderRoute prioriza rotaSnapshot sem consultar RotaModelo ou Peca', async () => {
    const getRepository = vi.fn();
    const manager = { getRepository } as unknown as EntityManager;

    const resultado = await resolveEffectiveOrderRoute(manager, {
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 2,
      rotaSnapshot: {
        versao: 2,
        plantaId: 'planta-1',
        etapas: [
          { setorId: 's-2', nome: 'Costura', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
          { setorId: 's-1', nome: 'Corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
        ],
        slasPorSetor: {},
      },
    });

    expect(resultado.fromSnapshot).toBe(true);
    expect(resultado.versao).toBe(2);
    expect(resultado.etapas.map((e) => e.setorId)).toEqual(['s-1', 's-2']);
    expect(getRepository).not.toHaveBeenCalled();
  });

  it('resolveEffectiveOrderRoute faz fallback para RotaModelo quando rotaSnapshot for nulo', async () => {
    const opcoes = [
      { id: 'opt-lectra', valor: 'LECTRA', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
      { id: 'opt-ponte', valor: 'PONTE', ativo: true, categoria: { slug: 'subsetor_corte', ativo: true } },
    ];
    const tipos = [
      { id: 't-almox', valor: 'ALMOXARIFADO_MODELAGEM' },
      { id: 't-navalha', valor: 'NAVALHA' },
      { id: 't-dub', valor: 'CORTE_DUBLAGEM' },
      { id: 't-ponte', valor: 'CORTE_PONTE' },
      { id: 't-lectra', valor: 'CORTE_LECTRA' },
      { id: 't-apoio', valor: 'APOIO' },
      { id: 't-costura', valor: 'COSTURA' },
      { id: 't-montagem', valor: 'MONTAGEM' },
      { id: 't-lab', valor: 'LABORATORIO' },
    ];
    const setores = tipos.map((t, idx) => ({
      id: `s-${idx + 1}`,
      plantaId: 'planta-1',
      tipoOpcaoId: t.id,
      ativo: true,
      nome: t.valor,
    }));
    const rotas = setores.map((s, idx) => ({
      id: `r-${idx + 1}`,
      setorId: s.id,
      ordem: idx + 1,
      versao: 1,
      obrigatorio: true,
      tipoExecucao: TipoExecucao.SEQUENCIAL,
      bipagemApenasSaida: false,
      setor: s,
    }));

    const configOpcaoRepo = {
      find: vi.fn()
        .mockResolvedValueOnce(opcoes)
        .mockResolvedValueOnce(tipos),
    };
    const manager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === RotaModelo) return { find: vi.fn().mockResolvedValue(rotas) };
        if (entity === Peca) {
          return {
            find: vi.fn().mockResolvedValue([
              { id: 'p-1', setorCorteOpcaoId: 'opt-lectra' },
              { id: 'p-2', setorCorteOpcaoId: 'opt-ponte' },
            ]),
          };
        }
        if (entity === ConfigOpcao) return configOpcaoRepo;
        if (entity === Planta) return { findOne: vi.fn().mockResolvedValue({ id: 'planta-1', ativo: true }) };
        if (entity === Setor) return { find: vi.fn().mockResolvedValue(setores) };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    } as unknown as EntityManager;

    const resultado = await resolveEffectiveOrderRoute(manager, {
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 1,
      rotaSnapshot: null,
    });

    expect(resultado.fromSnapshot).toBe(false);
    expect(resultado.versao).toBe(1);
    expect(resultado.etapas).toHaveLength(9);
  });

  it('findBlockingPredecessor retorna null quando predecessores obrigatórios estão concluídos e identifica bloqueador em aberto', async () => {
    const etapas = [
      { setorId: 's-1', nome: 'Corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
      { setorId: 's-2', nome: 'Apoio', ordem: 2, obrigatorio: false, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
      { setorId: 's-3', nome: 'Costura', ordem: 3, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
    ];

    const rastRepo = {
      find: vi.fn()
        .mockResolvedValueOnce([{ id: 'r-1', setorId: 's-1', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() }])
        .mockResolvedValueOnce([{ id: 'r-1', setorId: 's-1', status: RastreamentoStatus.EM_PROCESSO, dataSaida: null }]),
    };
    const manager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Rastreamento) return rastRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    } as unknown as EntityManager;

    const semBloqueio = await findBlockingPredecessor(manager, 'ord-1', TipoLote.LOTE_PRINCIPAL, 3, etapas);
    expect(semBloqueio).toBeNull();

    const bloqueado = await findBlockingPredecessor(manager, 'ord-1', TipoLote.LOTE_PRINCIPAL, 3, etapas);
    expect(bloqueado).toEqual({ setorBloqueadorId: 's-1', setorBloqueadorNome: 'Corte' });
  });

  it('findBlockingPredecessor resolve nome do setor bloqueador em lote único sem findOne em loop', async () => {
    const etapas = [
      { setorId: 's-1', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
      { setorId: 's-2', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
    ];
    const rastRepo = { find: vi.fn().mockResolvedValue([]) };
    const setorRepo = {
      find: vi.fn().mockResolvedValue([{ id: 's-1', nome: 'Almoxarifado' }]),
      findOne: vi.fn(),
    };
    const manager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Rastreamento) return rastRepo;
        if (entity === Setor) return setorRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    } as unknown as EntityManager;

    const bloqueado = await findBlockingPredecessor(manager, 'ord-1', TipoLote.LOTE_PRINCIPAL, 2, etapas);
    expect(bloqueado).toEqual({ setorBloqueadorId: 's-1', setorBloqueadorNome: 'Almoxarifado' });
    expect(setorRepo.findOne).not.toHaveBeenCalled();
    expect(setorRepo.find).toHaveBeenCalledTimes(1);
  });

  it('setorPertenceARotaOuCorte valida pertencimento na rota ou rejeita setor de outra planta', async () => {
    const etapas = [
      { setorId: 's-1', nome: 'Costura', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
    ];

    const setorRepo = {
      findOne: vi.fn().mockResolvedValue({ id: 's-outro', plantaId: 'planta-2', tipoOpcaoId: 't-1' }),
    };
    const manager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Setor) return setorRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    } as unknown as EntityManager;

    const ordem = { modeloId: 'mod-1', plantaId: 'planta-1', pecasRemanejadas: null };

    expect(await setorPertenceARotaOuCorte(manager, ordem, 's-1', etapas)).toBe(true);
    expect(await setorPertenceARotaOuCorte(manager, ordem, 's-outro', etapas)).toBe(false);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ConfiguracoesService,
  ConfigOpcaoError,
  ConfiguracaoNaoEncontradaError,
  ConfiguracaoNaoEditavelError,
  ValorConfiguracaoInvalidoError,
} from '../configuracoes.service';
import { AppDataSource } from '../../config/database';
import { ConfiguracaoSistema } from '../../entities/ConfiguracaoSistema';
import { ConfiguracaoHistorico } from '../../entities/ConfiguracaoHistorico';
import { ConfigCategoria } from '../../entities/ConfigCategoria';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { Setor } from '../../entities/Setor';
import { Peca } from '../../entities/Peca';
import { ChecklistTemplate } from '../../entities/ChecklistTemplate';
import { CatalogoItemChecklist } from '../../entities/CatalogoItemChecklist';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { Checklist } from '../../entities/Checklist';
import { AuditLog } from '../../entities/AuditLog';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

describe('ConfiguracoesService - Governança e Resolução Dinâmica de Configurações', () => {
  let service: ConfiguracoesService;
  let mockConfigRepo: any;
  let mockHistoricoRepo: any;
  let mockCategoriaRepo: any;
  let mockOpcaoRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockConfigRepo = {
      createQueryBuilder: vi.fn(),
      findOne: vi.fn(),
      find: vi.fn(),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockHistoricoRepo = {
      find: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'hist-mock-uuid' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockCategoriaRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
    };

    mockOpcaoRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn((data: any) => ({ ...data, id: 'op-mock-uuid' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === ConfiguracaoSistema) return mockConfigRepo;
      if (entity === ConfiguracaoHistorico) return mockHistoricoRepo;
      if (entity === ConfigCategoria) return mockCategoriaRepo;
      if (entity === ConfigOpcao) return mockOpcaoRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    service = new ConfiguracoesService();
  });

  describe('validarEConverterValor', () => {
    it('deve converter e validar tipo number', () => {
      expect(service.validarEConverterValor('number', 42)).toBe(42);
      expect(service.validarEConverterValor('number', '120.5')).toBe(120.5);
      expect(() => service.validarEConverterValor('number', 'abc')).toThrow(ValorConfiguracaoInvalidoError);
    });

    it('deve converter e validar tipo boolean', () => {
      expect(service.validarEConverterValor('boolean', true)).toBe(true);
      expect(service.validarEConverterValor('boolean', false)).toBe(false);
      expect(service.validarEConverterValor('boolean', 'true')).toBe(true);
      expect(service.validarEConverterValor('boolean', 'false')).toBe(false);
      expect(() => service.validarEConverterValor('boolean', 'sim')).toThrow(ValorConfiguracaoInvalidoError);
    });

    it('deve converter tipo string', () => {
      expect(service.validarEConverterValor('string', 'teste')).toBe('teste');
      expect(service.validarEConverterValor('string', 123)).toBe('123');
    });

    it('deve converter e validar tipo json', () => {
      const obj = { chave: 'valor', ativo: true };
      expect(service.validarEConverterValor('json', obj)).toEqual(obj);
      expect(service.validarEConverterValor('json', '{"a": 1}')).toEqual({ a: 1 });
      expect(() => service.validarEConverterValor('json', '{invalido}')).toThrow(ValorConfiguracaoInvalidoError);
    });

    it('deve rejeitar valor nulo ou indefinido', () => {
      expect(() => service.validarEConverterValor('string', null)).toThrow(ValorConfiguracaoInvalidoError);
      expect(() => service.validarEConverterValor('string', undefined)).toThrow(ValorConfiguracaoInvalidoError);
    });
  });

  describe('obterPorChave - Resolução Hierárquica de Escopo', () => {
    it('deve priorizar configuração com escopo de setor se disponível', async () => {
      const mockSetor = { chave: 'SLA_CORTE_MINUTOS', escopo: 'setor', escopoId: 'setor-corte-id', valorJson: 15 };
      mockConfigRepo.findOne.mockResolvedValueOnce(mockSetor);

      const res = await service.obterPorChave('SLA_CORTE_MINUTOS', { setorId: 'setor-corte-id', plantaId: 'planta-1' });

      expect(res).toEqual(mockSetor);
      expect(mockConfigRepo.findOne).toHaveBeenCalledWith({
        where: { chave: 'SLA_CORTE_MINUTOS', escopo: 'setor', escopoId: 'setor-corte-id', plantaId: 'planta-1', ativo: true },
      });
    });

    it('deve fazer fallback para escopo de planta se setor não tiver override', async () => {
      const mockPlanta = { chave: 'SLA_CORTE_MINUTOS', escopo: 'planta', escopoId: 'planta-1', valorJson: 20 };
      mockConfigRepo.findOne
        .mockResolvedValueOnce(null) // Setor não tem override
        .mockResolvedValueOnce(mockPlanta); // Planta tem override

      const res = await service.obterPorChave('SLA_CORTE_MINUTOS', { setorId: 'setor-costura-id', plantaId: 'planta-1' });

      expect(res).toEqual(mockPlanta);
      expect(mockConfigRepo.findOne).toHaveBeenCalledTimes(2);
    });

    it('deve fazer fallback para escopo global se nem setor nem planta tiverem override', async () => {
      const mockGlobal = { chave: 'SLA_CORTE_MINUTOS', escopo: 'global', valorJson: 30 };
      mockConfigRepo.findOne
        .mockResolvedValueOnce(null) // Setor não encontrado
        .mockResolvedValueOnce(null) // Planta não encontrada
        .mockResolvedValueOnce(mockGlobal); // Global encontrado

      const res = await service.obterPorChave('SLA_CORTE_MINUTOS', { setorId: 's1', plantaId: 'p1' });

      expect(res).toEqual(mockGlobal);
      expect(mockConfigRepo.findOne).toHaveBeenCalledWith({
        where: { chave: 'SLA_CORTE_MINUTOS', escopo: 'global', plantaId: 'p1', ativo: true },
      });
    });

    it('deve lançar ConfiguracaoNaoEncontradaError se nem no escopo global existir', async () => {
      mockConfigRepo.findOne.mockResolvedValue(null);

      await expect(service.obterPorChave('CHAVE_INEXISTENTE')).rejects.toThrow(ConfiguracaoNaoEncontradaError);
    });
  });

  describe('listar', () => {
    it('deve aplicar filtros corretamente na query', async () => {
      const qbMock: any = {
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue([{ chave: 'CFG_1' }]),
      };
      mockConfigRepo.createQueryBuilder.mockReturnValue(qbMock);

      const res = await service.listar({ categoria: 'PCP', escopo: 'global', apenasAtivos: true });

      expect(res).toHaveLength(1);
      expect(qbMock.andWhere).toHaveBeenCalledWith('c.ativo = true');
      expect(qbMock.andWhere).toHaveBeenCalledWith('c.categoria = :categoria', { categoria: 'PCP' });
      expect(qbMock.andWhere).toHaveBeenCalledWith('c.escopo = :escopo', { escopo: 'global' });
    });
  });

  describe('atualizar', () => {
    it('deve atualizar valor, incrementar versão e registrar histórico em transação', async () => {
      const configExistente: any = {
        id: 'cfg-uuid-1',
        chave: 'SLA_PADRAO',
        tipo: 'number',
        valorJson: 20,
        versao: 1,
        editavel: true,
      };

      mockConfigRepo.findOne.mockResolvedValue(configExistente);

      const txAuditRepo = {
        create: vi.fn((data: any) => data),
        save: vi.fn((data: any) => Promise.resolve(data)),
      };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) => {
        const txConfigRepo = {
          save: vi.fn((data: any) => Promise.resolve(data)),
        };
        const txHistoricoRepo = {
          create: vi.fn((data: any) => ({ ...data, id: 'hist-uuid-1' })),
          save: vi.fn((data: any) => Promise.resolve(data)),
        };
        return callback({
          getRepository: (entity: any) => {
            if (entity === ConfiguracaoSistema) return txConfigRepo;
            if (entity === ConfiguracaoHistorico) return txHistoricoRepo;
            if (entity === AuditLog) return txAuditRepo;
            return null;
          },
        });
      });

      const usuario = { id: 'usr-1', nome: 'Operador Teste' };
      const atualizado = await service.atualizar('SLA_PADRAO', { valor: 35, justificativa: 'Ajuste de capacidade' }, usuario, {
        usuarioId: 'usr-1',
        plantaId: 'planta-1',
      });

      expect(atualizado.valorJson).toBe(35);
      expect(atualizado.versao).toBe(2);
      expect(atualizado.atualizadoPorId).toBe('usr-1');
      expect(txAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'CONFIGURACAO_SISTEMA_ATUALIZADA',
          entidadeTipo: 'configuracoes_sistema',
          entidadeId: 'cfg-uuid-1',
          usuarioId: 'usr-1',
          plantaId: 'planta-1',
        }),
      );
    });

    it('deve retornar sem disparar transação se o valor for idêntico ao atual', async () => {
      const configExistente: any = {
        id: 'cfg-uuid-1',
        chave: 'FORMATO_CODIGO',
        tipo: 'string',
        valorJson: 'OT-',
        versao: 1,
        editavel: true,
      };

      mockConfigRepo.findOne.mockResolvedValue(configExistente);

      const usuario = { id: 'usr-1', nome: 'Admin' };
      const resultado = await service.atualizar('FORMATO_CODIGO', { valor: 'OT-' }, usuario);

      expect(resultado).toBe(configExistente);
      expect(AppDataSource.transaction).not.toHaveBeenCalled();
    });

    it('deve lançar ConfiguracaoNaoEditavelError se a configuração for protegida', async () => {
      const configProtegida: any = {
        id: 'cfg-uuid-2',
        chave: 'SISTEMA_TRAVA_SEGURANCA',
        tipo: 'boolean',
        valorJson: true,
        versao: 1,
        editavel: false,
      };

      mockConfigRepo.findOne.mockResolvedValue(configProtegida);

      await expect(
        service.atualizar('SISTEMA_TRAVA_SEGURANCA', { valor: false }, { id: 'usr-1', nome: 'Admin' })
      ).rejects.toThrow(ConfiguracaoNaoEditavelError);
    });

    it('deve lançar ConfiguracaoNaoEncontradaError se a chave não existir', async () => {
      mockConfigRepo.findOne.mockResolvedValue(null);

      await expect(
        service.atualizar('CHAVE_INEXISTENTE', { valor: 10 }, { id: 'usr-1', nome: 'Admin' })
      ).rejects.toThrow(ConfiguracaoNaoEncontradaError);
    });
  });

  describe('obterHistorico', () => {
    it('deve retornar histórico diretamente quando passado UUID', async () => {
      const mockHistorico = [{ id: 'h1', valorAnterior: 10, valorNovo: 20 }];
      mockConfigRepo.findOne.mockResolvedValue({
        id: '11111111-2222-3333-4444-555555555555',
        escopo: 'global',
        escopoId: null,
      });
      mockHistoricoRepo.find.mockResolvedValue(mockHistorico);

      const res = await service.obterHistorico('11111111-2222-3333-4444-555555555555');

      expect(res).toEqual(mockHistorico);
      expect(mockHistoricoRepo.find).toHaveBeenCalledWith({
        where: { configuracaoId: '11111111-2222-3333-4444-555555555555' },
        order: { createdAt: 'DESC' },
      });
    });

    it('deve resolver chave para UUID antes de buscar histórico quando informada chave textual', async () => {
      mockConfigRepo.findOne.mockResolvedValue({ id: 'uuid-resolvido', escopo: 'global', escopoId: null });
      mockHistoricoRepo.find.mockResolvedValue([{ id: 'h2' }]);

      const res = await service.obterHistorico('SLA_CORTE_MINUTOS');

      expect(mockConfigRepo.findOne).toHaveBeenCalledWith({
        where: { chave: 'SLA_CORTE_MINUTOS' },
        select: { id: true, escopo: true, escopoId: true },
      });
      expect(mockHistoricoRepo.find).toHaveBeenCalledWith({
        where: { configuracaoId: 'uuid-resolvido' },
        order: { createdAt: 'DESC' },
      });
      expect(res).toHaveLength(1);
    });
  });

  describe('listarHistoricoRecente', () => {
    it('deve listar registros recentes com limite respeitado', async () => {
      const mockHistoricos = [{ id: 'h-1' }, { id: 'h-2' }];
      const qbMock = {
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue(mockHistoricos),
      };
      mockHistoricoRepo.createQueryBuilder = vi.fn().mockReturnValue(qbMock);

      const res = await service.listarHistoricoRecente(25);

      expect(res).toEqual(mockHistoricos);
      expect(qbMock.leftJoinAndSelect).toHaveBeenCalledWith('h.configuracao', 'c');
      expect(qbMock.orderBy).toHaveBeenCalledWith('h.createdAt', 'DESC');
      expect(qbMock.take).toHaveBeenCalledWith(25);
    });
  });

  describe('listarCategoriasComOpcoes', () => {
    it('deve listar categorias com relacionamento de opcoes ordenado por nomeExibicao', async () => {
      const mockCategorias = [{ id: 'cat-1', slug: 'subsetor_corte', opcoes: [] }];
      mockCategoriaRepo.find.mockResolvedValue(mockCategorias);

      const res = await service.listarCategoriasComOpcoes();

      expect(res).toEqual(mockCategorias);
      expect(mockCategoriaRepo.find).toHaveBeenCalledWith({
        relations: { opcoes: true },
        order: { nomeExibicao: 'ASC' },
      });
    });
  });

  describe('criarOpcao', () => {
    it('deve criar e persistir opcao vinculada a categoria pelo slug com AuditLog', async () => {
      mockCategoriaRepo.findOne.mockResolvedValue({ id: 'cat-uuid-1', slug: 'subsetor_corte' });
      mockOpcaoRepo.count.mockResolvedValue(2);
      const txAuditRepo = {
        create: vi.fn((data: any) => data),
        save: vi.fn((data: any) => Promise.resolve(data)),
      };
      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === ConfigOpcao) return mockOpcaoRepo;
            if (entity === AuditLog) return txAuditRepo;
            return null;
          },
        }),
      );

      const res = await service.criarOpcao(
        'subsetor_corte',
        {
          valor: 'NOVA_MAQUINA',
          label: 'Nova Máquina',
        },
        { usuarioId: 'usr-admin', plantaId: 'planta-1' },
      );

      expect(mockOpcaoRepo.create).toHaveBeenCalledWith({
        categoriaId: 'cat-uuid-1',
        plantaId: 'planta-1',
        valor: 'NOVA_MAQUINA',
        label: 'Nova Máquina',
        ordem: 3,
        ativo: true,
      });
      expect(res).toBeDefined();
      expect(txAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'CONFIG_OPCAO_CRIADA',
          entidadeTipo: 'config_opcoes',
          usuarioId: 'usr-admin',
          plantaId: 'planta-1',
        }),
      );
    });

    it('deve lançar erro se a categoria não for encontrada', async () => {
      mockCategoriaRepo.findOne.mockResolvedValue(null);

      await expect(
        service.criarOpcao('cat_inexistente', { valor: 'V', label: 'L' })
      ).rejects.toThrow("Categoria 'cat_inexistente' não encontrada.");
    });
  });

  describe('atualizarOpcao', () => {
    it('deve atualizar label e status ativo de uma opcao existente com AuditLog', async () => {
      const mockOpcao = { id: 'op-1', valor: 'ANTIGO', label: 'Antigo', ativo: true, ordem: 1 };
      mockOpcaoRepo.findOne.mockResolvedValue(mockOpcao);
      const txAuditRepo = {
        create: vi.fn((data: any) => data),
        save: vi.fn((data: any) => Promise.resolve(data)),
      };
      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === ConfigOpcao) return mockOpcaoRepo;
            if (entity === AuditLog) return txAuditRepo;
            return null;
          },
        }),
      );

      const res = await service.atualizarOpcao(
        'op-1',
        { label: 'Novo', ativo: false },
        { usuarioId: 'usr-admin', plantaId: 'planta-1' },
      );

      expect(mockOpcao.label).toBe('Novo');
      expect(mockOpcao.ativo).toBe(false);
      expect(mockOpcaoRepo.save).toHaveBeenCalledWith(mockOpcao);
      expect(res).toEqual(mockOpcao);
      expect(txAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'CONFIG_OPCAO_INATIVADA',
          entidadeTipo: 'config_opcoes',
          entidadeId: 'op-1',
          usuarioId: 'usr-admin',
          plantaId: 'planta-1',
        }),
      );
    });

    it('deve lançar erro se opcao nao for localizada', async () => {
      mockOpcaoRepo.findOne.mockResolvedValue(null);

      await expect(
        service.atualizarOpcao('op-inexistente', { ativo: true })
      ).rejects.toThrow("Opção com ID 'op-inexistente' não encontrada.");
    });
  });

  describe('excluirOpcao', () => {
    it('deve lançar 404 (CONFIG_OPCAO_NOT_FOUND) se a opção não existir', async () => {
      mockOpcaoRepo.findOne.mockResolvedValue(null);
      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === ConfigOpcao) return mockOpcaoRepo;
            return null;
          },
        }),
      );

      await expect(service.excluirOpcao('op-inexistente'))
        .rejects
        .toThrow(new ConfigOpcaoError("Opção com ID 'op-inexistente' não encontrada.", 404, 'CONFIG_OPCAO_NOT_FOUND'));
    });

    it('deve bloquear exclusão (409 CONFIG_OPCAO_IN_USE) quando houver setores ativos vinculados', async () => {
      mockOpcaoRepo.findOne.mockResolvedValue({
        id: 'op-1',
        valor: 'LECTRA',
        label: 'Corte Lectra',
        categoriaId: 'cat-1',
        categoria: { slug: 'subsetor_corte' },
      });
      const mockSetorRepo = { count: vi.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(0) };
      const mockPecaRepo = { find: vi.fn().mockResolvedValue([]) };
      const mockTemplateRepo = { count: vi.fn().mockResolvedValue(0) };
      const mockCatalogoRepo = { count: vi.fn().mockResolvedValue(0) };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === ConfigOpcao) return mockOpcaoRepo;
            if (entity === Setor) return mockSetorRepo;
            if (entity === Peca) return mockPecaRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            if (entity === CatalogoItemChecklist) return mockCatalogoRepo;
            return null;
          },
        }),
      );

      await expect(service.excluirOpcao('op-1'))
        .rejects
        .toThrow(new ConfigOpcaoError(
          'Existem 2 setores ativos usando esta opção. Inative-a ou altere os setores antes de excluir.',
          409,
          'CONFIG_OPCAO_IN_USE',
        ));
    });

    it('deve desvincular peças de modelos inativos sem ordens ativas e limpar templates/itens inativos antes de excluir', async () => {
      mockOpcaoRepo.findOne.mockResolvedValue({
        id: 'op-2',
        valor: 'TESTE_TMP',
        label: 'Opção Temporária',
        ordem: 9,
        ativo: true,
        categoriaId: 'cat-1',
        categoria: { slug: 'subsetor_corte' },
      });
      mockOpcaoRepo.delete = vi.fn().mockResolvedValue({ affected: 1 });
      const mockSetorRepo = { count: vi.fn().mockResolvedValue(0) };
      const mockPecaRepo = {
        find: vi.fn().mockResolvedValue([
          { id: 'peca-inativa-1', modeloId: 'mod-inativo-1', modelo: { id: 'mod-inativo-1', ativo: false } },
        ]),
        update: vi.fn().mockResolvedValue({ affected: 1 }),
      };
      const mockOrdemRepo = { find: vi.fn().mockResolvedValue([]) };
      const mockTemplateRepo = {
        count: vi.fn().mockResolvedValue(0),
        find: vi.fn().mockResolvedValue([{ id: 'tpl-inativo-1' }]),
        delete: vi.fn().mockResolvedValue({ affected: 1 }),
      };
      const mockChecklistRepo = { count: vi.fn().mockResolvedValue(0) };
      const mockCatalogoRepo = {
        count: vi.fn().mockResolvedValue(0),
        find: vi.fn().mockResolvedValue([{ id: 'cat-item-inativo-1' }]),
        delete: vi.fn().mockResolvedValue({ affected: 1 }),
      };
      const txAuditRepo = {
        create: vi.fn((data: any) => data),
        save: vi.fn((data: any) => Promise.resolve(data)),
      };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === ConfigOpcao) return mockOpcaoRepo;
            if (entity === Setor) return mockSetorRepo;
            if (entity === Peca) return mockPecaRepo;
            if (entity === OrdemTeste) return mockOrdemRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            if (entity === Checklist) return mockChecklistRepo;
            if (entity === CatalogoItemChecklist) return mockCatalogoRepo;
            if (entity === AuditLog) return txAuditRepo;
            return null;
          },
        }),
      );

      const res = await service.excluirOpcao('op-2', { usuarioId: 'usr-admin', plantaId: 'planta-1' });

      expect(res).toEqual({ id: 'op-2', valor: 'TESTE_TMP', label: 'Opção Temporária' });
      expect(mockPecaRepo.update).toHaveBeenCalled();
      expect(mockTemplateRepo.delete).toHaveBeenCalled();
      expect(mockCatalogoRepo.delete).toHaveBeenCalled();
      expect(mockOpcaoRepo.delete).toHaveBeenCalledWith({ id: 'op-2' });
      expect(txAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'CONFIG_OPCAO_EXCLUIDA',
          dadosNovos: expect.objectContaining({
            pecasDesvinculadas: 1,
            templatesInativosRemovidos: 1,
            itensCatalogoInativosRemovidos: 1,
          }),
        }),
      );
    });

    it('deve excluir opção sem vínculos e gravar AuditLog CONFIG_OPCAO_EXCLUIDA', async () => {
      mockOpcaoRepo.findOne.mockResolvedValue({
        id: 'op-2',
        valor: 'TESTE_TMP',
        label: 'Opção Temporária',
        ordem: 9,
        ativo: true,
        categoriaId: 'cat-1',
        categoria: { slug: 'subsetor_corte' },
      });
      mockOpcaoRepo.delete = vi.fn().mockResolvedValue({ affected: 1 });
      const mockSetorRepo = { count: vi.fn().mockResolvedValue(0) };
      const mockPecaRepo = { find: vi.fn().mockResolvedValue([]) };
      const mockTemplateRepo = {
        count: vi.fn().mockResolvedValue(0),
        find: vi.fn().mockResolvedValue([]),
      };
      const mockCatalogoRepo = {
        count: vi.fn().mockResolvedValue(0),
        find: vi.fn().mockResolvedValue([]),
      };
      const txAuditRepo = {
        create: vi.fn((data: any) => data),
        save: vi.fn((data: any) => Promise.resolve(data)),
      };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === ConfigOpcao) return mockOpcaoRepo;
            if (entity === Setor) return mockSetorRepo;
            if (entity === Peca) return mockPecaRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            if (entity === CatalogoItemChecklist) return mockCatalogoRepo;
            if (entity === AuditLog) return txAuditRepo;
            return null;
          },
        }),
      );

      const res = await service.excluirOpcao('op-2', { usuarioId: 'usr-admin', plantaId: 'planta-1' });

      expect(res).toEqual({ id: 'op-2', valor: 'TESTE_TMP', label: 'Opção Temporária' });
      expect(mockOpcaoRepo.delete).toHaveBeenCalledWith({ id: 'op-2' });
      expect(txAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'CONFIG_OPCAO_EXCLUIDA',
          entidadeTipo: 'config_opcoes',
          entidadeId: 'op-2',
          usuarioId: 'usr-admin',
          plantaId: 'planta-1',
        }),
      );
    });
  });
});

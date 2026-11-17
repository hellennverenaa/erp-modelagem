import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ConfiguracoesService,
  ConfiguracaoNaoEncontradaError,
  ConfiguracaoNaoEditavelError,
  ValorConfiguracaoInvalidoError,
} from '../configuracoes.service';
import { AppDataSource } from '../../config/database';
import { ConfiguracaoSistema } from '../../entities/ConfiguracaoSistema';
import { ConfiguracaoHistorico } from '../../entities/ConfiguracaoHistorico';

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

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === ConfiguracaoSistema) return mockConfigRepo;
      if (entity === ConfiguracaoHistorico) return mockHistoricoRepo;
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
        where: { chave: 'SLA_CORTE_MINUTOS', escopo: 'setor', escopoId: 'setor-corte-id', ativo: true },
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
        where: { chave: 'SLA_CORTE_MINUTOS', escopo: 'global', ativo: true },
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
            return null;
          },
        });
      });

      const usuario = { id: 'usr-1', nome: 'Operador Teste' };
      const atualizado = await service.atualizar('SLA_PADRAO', { valor: 35, justificativa: 'Ajuste de capacidade' }, usuario);

      expect(atualizado.valorJson).toBe(35);
      expect(atualizado.versao).toBe(2);
      expect(atualizado.atualizadoPorId).toBe('usr-1');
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
      mockHistoricoRepo.find.mockResolvedValue(mockHistorico);

      const res = await service.obterHistorico('11111111-2222-3333-4444-555555555555');

      expect(res).toEqual(mockHistorico);
      expect(mockHistoricoRepo.find).toHaveBeenCalledWith({
        where: { configuracaoId: '11111111-2222-3333-4444-555555555555' },
        order: { createdAt: 'DESC' },
      });
    });

    it('deve resolver chave para UUID antes de buscar histórico quando informada chave textual', async () => {
      mockConfigRepo.findOne.mockResolvedValue({ id: 'uuid-resolvido' });
      mockHistoricoRepo.find.mockResolvedValue([{ id: 'h2' }]);

      const res = await service.obterHistorico('SLA_CORTE_MINUTOS');

      expect(mockConfigRepo.findOne).toHaveBeenCalledWith({
        where: { chave: 'SLA_CORTE_MINUTOS' },
        select: { id: true },
      });
      expect(mockHistoricoRepo.find).toHaveBeenCalledWith({
        where: { configuracaoId: 'uuid-resolvido' },
        order: { createdAt: 'DESC' },
      });
      expect(res).toHaveLength(1);
    });
  });
});

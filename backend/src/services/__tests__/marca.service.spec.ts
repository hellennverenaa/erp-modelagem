import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MarcaService, MarcaServiceError } from '../marca.service';
import { AppDataSource } from '../../config/database';
import { Marca } from '../../entities/Marca';
import { AuditLog } from '../../entities/AuditLog';
import { Modelo } from '../../entities/Modelo';
import { ChecklistTemplate } from '../../entities/ChecklistTemplate';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { DossieModelo } from '../../entities/DossieModelo';
import { Rastreamento } from '../../entities/Rastreamento';
import { Checklist } from '../../entities/Checklist';
import { cacheService } from '../cache.service';

vi.mock('../cache.service', () => ({
  cacheService: {
    del: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

describe('MarcaService - Normalização, Validação e Gestão de Marcas', () => {
  let mockMarcaRepo: any;
  let mockAuditRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockMarcaRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'marca-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockAuditRepo = {
      create: vi.fn((data: any) => data),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === Marca) return mockMarcaRepo;
      throw new Error(`Repositório não mockado: ${entity.name}`);
    });

    (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
      callback({
        getRepository: (entity: any) => {
          if (entity === Marca) return mockMarcaRepo;
          if (entity === AuditLog) return mockAuditRepo;
          throw new Error(`Repositório tx não mockado: ${entity.name}`);
        },
      }),
    );
  });

  describe('normalização e comparação de nomes', () => {
    it('deve normalizar espaços múltiplos e bordas', () => {
      expect(MarcaService.normalizarNome('   Nike    Air   ')).toBe('Nike Air');
    });

    it('deve comparar marcas de forma case-insensitive respeitando pt-BR', () => {
      expect(MarcaService.nomesIguais('FILA', 'fila')).toBe(true);
      expect(MarcaService.nomesIguais('São Paulo', 'são paulo')).toBe(true);
      expect(MarcaService.nomesIguais('Adidas', 'Puma')).toBe(false);
    });
  });

  describe('criarMarca', () => {
    it('deve impedir cadastro de marca duplicada ignorando caixa e espaços', async () => {
      mockMarcaRepo.find.mockResolvedValueOnce([{ id: 'm-1', nome: 'NIKE' }]);

      await expect(MarcaService.criarMarca('   nike   ', 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME'));
    });

    it('deve cadastrar nova marca com corHex normalizada e gravar AuditLog', async () => {
      mockMarcaRepo.find.mockResolvedValueOnce([{ id: 'm-1', nome: 'NIKE' }]);

      const nova = await MarcaService.criarMarca(
        'Adidas',
        'planta-1',
        { usuarioId: 'usr-admin', plantaId: 'planta-1' },
        '#0F766E',
      );
      expect(nova.nome).toBe('Adidas');
      expect(nova.corHex).toBe('#0f766e');
      expect(nova.ativo).toBe(true);
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'MARCA_CRIADA',
          entidadeTipo: 'marcas',
          entidadeId: 'marca-id',
          usuarioId: 'usr-admin',
          dadosNovos: expect.objectContaining({
            corHex: '#0f766e',
          }),
        }),
      );
    });

    it('deve rejeitar corHex inválida com 400 MARCA_INVALID_COLOR', async () => {
      await expect(MarcaService.criarMarca('Adidas', 'planta-1', undefined, 'azul'))
        .rejects
        .toThrow(new MarcaServiceError('Informe uma cor hexadecimal válida no formato #RRGGBB.', 400, 'MARCA_INVALID_COLOR'));
    });

    it('deve converter erro 23505 do PostgreSQL em 409 MARCA_DUPLICATE_NAME dentro da transação', async () => {
      mockMarcaRepo.find.mockResolvedValueOnce([]);
      mockMarcaRepo.save.mockRejectedValueOnce({ code: '23505' });

      await expect(MarcaService.criarMarca('Adidas', 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME'));
    });
  });

  describe('atualizarMarca', () => {
    it('deve retornar 404 para marca inexistente', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce(null);

      await expect(MarcaService.atualizarMarca('marca-inexistente', { nome: 'Nova' }, 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError('Marca não encontrada.', 404, 'MARCA_NOT_FOUND'));
    });

    it('deve impedir renomear marca para um nome já utilizado por outra marca', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Fila Original', ativo: true });
      mockMarcaRepo.find.mockResolvedValueOnce([
        { id: 'm-1', nome: 'Fila Original' },
        { id: 'm-2', nome: 'Olympikus' },
      ]);

      await expect(MarcaService.atualizarMarca('m-1', { nome: 'Olympikus' }, 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError('Já existe uma marca com esse nome.', 409, 'MARCA_DUPLICATE_NAME'));
    });

    it('deve atualizar corHex da marca e permitir limpar para null', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Fila', corHex: '#2563eb', ativo: true });

      const atualizada = await MarcaService.atualizarMarca(
        'm-1',
        { corHex: '#D97706' },
        'planta-1',
        { usuarioId: 'usr-admin', plantaId: 'planta-1' },
      );

      expect(atualizada.corHex).toBe('#d97706');
      expect(cacheService.del).toHaveBeenCalledWith('modelos:ativos:planta-1');
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'MARCA_ATUALIZADA',
          dadosAnteriores: expect.objectContaining({ corHex: '#2563eb' }),
          dadosNovos: expect.objectContaining({ corHex: '#d97706' }),
        }),
      );

      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Fila', corHex: '#d97706', ativo: true });
      const limpa = await MarcaService.atualizarMarca('m-1', { corHex: null }, 'planta-1');
      expect(limpa.corHex).toBeNull();
    });

    it('deve inativar marca existente e gravar AuditLog MARCA_INATIVADA', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Fila', ativo: true });

      const atualizada = await MarcaService.atualizarMarca(
        'm-1',
        { ativo: false },
        'planta-1',
        { usuarioId: 'usr-admin', plantaId: 'planta-1' },
      );

      expect(atualizada.ativo).toBe(false);
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'MARCA_INATIVADA',
          entidadeTipo: 'marcas',
          entidadeId: 'm-1',
          usuarioId: 'usr-admin',
        }),
      );
    });
  });

  describe('excluirMarca', () => {
    it('deve retornar 404 quando a marca não existir', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce(null);
      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === Marca) return mockMarcaRepo;
            throw new Error(`Repositório tx não mockado: ${entity.name}`);
          },
        }),
      );

      await expect(MarcaService.excluirMarca('m-inexistente', 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError('Marca não encontrada.', 404, 'MARCA_NOT_FOUND'));
    });

    it('deve bloquear exclusão (409) quando a marca possuir modelos ativos vinculados', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Fila', ativo: true });
      const mockModeloRepo = { count: vi.fn().mockResolvedValueOnce(2) };
      const mockTemplateRepo = { count: vi.fn().mockResolvedValueOnce(0) };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === Marca) return mockMarcaRepo;
            if (entity === Modelo) return mockModeloRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            throw new Error(`Repositório tx não mockado: ${entity.name}`);
          },
        }),
      );

      await expect(MarcaService.excluirMarca('m-1', 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError(
          'Existem 2 modelos ativos usando esta marca. Inative-a ou altere os modelos antes de excluir.',
          409,
          'MARCA_IN_USE',
        ));
    });

    it('deve bloquear exclusão (409) quando modelos inativos possuírem ordens de teste ativas', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Fila', ativo: true });
      const mockModeloRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
        find: vi.fn().mockResolvedValueOnce([{ id: 'mod-inativo-1' }]),
      };
      const mockTemplateRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
      };
      const mockOrdemRepo = {
        count: vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(1),
      };
      const mockDossieRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
      };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === Marca) return mockMarcaRepo;
            if (entity === Modelo) return mockModeloRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            if (entity === OrdemTeste) return mockOrdemRepo;
            if (entity === DossieModelo) return mockDossieRepo;
            throw new Error(`Repositório tx não mockado: ${entity.name}`);
          },
        }),
      );

      await expect(MarcaService.excluirMarca('m-1', 'planta-1'))
        .rejects
        .toThrow(new MarcaServiceError(
          'Existe 1 ordem de teste ativa vinculada a modelos desta marca. Conclua a ordem ou inative a marca.',
          409,
          'MARCA_IN_USE',
        ));
    });

    it('deve limpar modelos e templates inativos sem ordens/checklists e excluir a marca com AuditLog', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Umbro', ativo: true });
      mockMarcaRepo.delete = vi.fn().mockResolvedValueOnce({ affected: 1 });
      const mockModeloRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
        find: vi.fn().mockResolvedValueOnce([{ id: 'mod-inativo-1' }]),
        delete: vi.fn().mockResolvedValueOnce({ affected: 1 }),
      };
      const mockTemplateRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
        find: vi.fn().mockResolvedValueOnce([{ id: 'tpl-inativo-1' }]),
        delete: vi.fn().mockResolvedValueOnce({ affected: 1 }),
      };
      const mockOrdemRepo = {
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(0),
      };
      const mockDossieRepo = { count: vi.fn().mockResolvedValueOnce(0) };
      const mockPecaRepo = {
        find: vi.fn().mockResolvedValueOnce([{ id: 'peca-1' }]),
        delete: vi.fn().mockResolvedValueOnce({ affected: 1 }),
      };
      const mockRastreamentoRepo = { count: vi.fn().mockResolvedValueOnce(0) };
      const mockChecklistRepo = { count: vi.fn().mockResolvedValueOnce(0) };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === Marca) return mockMarcaRepo;
            if (entity === Modelo) return mockModeloRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            if (entity === OrdemTeste) return mockOrdemRepo;
            if (entity === DossieModelo) return mockDossieRepo;
            if (entity === Peca) return mockPecaRepo;
            if (entity === Rastreamento) return mockRastreamentoRepo;
            if (entity === Checklist) return mockChecklistRepo;
            if (entity === AuditLog) return mockAuditRepo;
            throw new Error(`Repositório tx não mockado: ${entity.name}`);
          },
        }),
      );

      const res = await MarcaService.excluirMarca('m-1', 'planta-1', { usuarioId: 'usr-admin', plantaId: 'planta-1' });

      expect(res).toEqual({ id: 'm-1', nome: 'Umbro' });
      expect(mockPecaRepo.delete).toHaveBeenCalled();
      expect(mockModeloRepo.delete).toHaveBeenCalled();
      expect(mockTemplateRepo.delete).toHaveBeenCalled();
      expect(mockMarcaRepo.delete).toHaveBeenCalledWith({ id: 'm-1' });
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'MARCA_EXCLUIDA',
          dadosNovos: expect.objectContaining({
            modelosInativosRemovidos: 1,
            templatesInativosRemovidos: 1,
          }),
        }),
      );
    });

    it('deve excluir marca sem vínculos e gravar AuditLog MARCA_EXCLUIDA', async () => {
      mockMarcaRepo.findOne.mockResolvedValueOnce({ id: 'm-1', nome: 'Umbro', ativo: true });
      mockMarcaRepo.delete = vi.fn().mockResolvedValueOnce({ affected: 1 });
      const mockModeloRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
        find: vi.fn().mockResolvedValueOnce([]),
      };
      const mockTemplateRepo = {
        count: vi.fn().mockResolvedValueOnce(0),
        find: vi.fn().mockResolvedValueOnce([]),
      };

      (AppDataSource.transaction as any).mockImplementation(async (callback: any) =>
        callback({
          getRepository: (entity: any) => {
            if (entity === Marca) return mockMarcaRepo;
            if (entity === Modelo) return mockModeloRepo;
            if (entity === ChecklistTemplate) return mockTemplateRepo;
            if (entity === AuditLog) return mockAuditRepo;
            throw new Error(`Repositório tx não mockado: ${entity.name}`);
          },
        }),
      );

      const res = await MarcaService.excluirMarca('m-1', 'planta-1', { usuarioId: 'usr-admin', plantaId: 'planta-1' });

      expect(res).toEqual({ id: 'm-1', nome: 'Umbro' });
      expect(mockMarcaRepo.delete).toHaveBeenCalledWith({ id: 'm-1' });
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'MARCA_EXCLUIDA',
          entidadeTipo: 'marcas',
          entidadeId: 'm-1',
          usuarioId: 'usr-admin',
        }),
      );
    });
  });
});

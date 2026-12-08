import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  DocumentosQueueService,
  DocumentoJobType,
} from '../documentos.queue';
import { processarJobDocumento } from '../../workers/documentos.worker';
import { webSocketService } from '../../services/websocket.service';
import { EtiquetaService, EtiquetaDTO } from '../../services/etiqueta.service';
import * as dossieService from '../../services/dossie.service';
import { AppDataSource } from '../../config/database';
import { DossieStatus } from '../../entities/DossieModelo';

vi.mock('../../services/websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
    emitToUser: vi.fn(),
  },
}));

vi.mock('../../services/etiqueta.service', () => ({
  EtiquetaService: {
    gerarPdfEtiquetas: vi.fn(),
  },
}));

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/dossie.service', () => ({
  processarGeracaoDossie: vi.fn(),
  triggerGeracaoDossie: vi.fn(),
}));

vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs');
  return {
    ...actual,
    default: {
      ...actual,
      existsSync: vi.fn().mockReturnValue(true),
      mkdirSync: vi.fn(),
      promises: {
        writeFile: vi.fn().mockResolvedValue(undefined),
      },
    },
  };
});

describe('Fila BullMQ e Worker Assíncrono de Renderização (Documentos)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('DocumentosQueueService - Fallback e Enfileiramento', () => {
    it('deve enfileirar solicitação de dossiê em modo fallback assíncrono e retornar jobId válido', async () => {
      const queueService = new DocumentosQueueService();
      const mockProcessor = vi.fn().mockResolvedValue({
        downloadUrl: '/api/dossies/download/dos-123',
        status: 'CONCLUIDO',
      });
      queueService.setFallbackProcessor(mockProcessor);

      const jobId = await queueService.adicionarJobDossie('dos-123', {
        ordemTesteId: 'ot-456',
        userId: 'usr-789',
        requestId: 'req-001',
      });

      expect(jobId).toBeDefined();
      expect(typeof jobId).toBe('string');

      // Status inicial em processamento
      const statusInicial = await queueService.obterStatusJob(jobId);
      expect(statusInicial).toBeDefined();
      expect(statusInicial?.tipo).toBe(DocumentoJobType.GERAR_DOSSIE);
      expect(statusInicial?.status).toBe('PROCESSANDO');

      // Aguarda execução do fallback no event-loop
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mockProcessor).toHaveBeenCalledWith(
        expect.objectContaining({
          id: jobId,
          data: expect.objectContaining({
            tipo: DocumentoJobType.GERAR_DOSSIE,
            dossieId: 'dos-123',
            userId: 'usr-789',
          }),
        })
      );

      const statusFinal = await queueService.obterStatusJob(jobId);
      expect(statusFinal?.status).toBe('CONCLUIDO');
      expect(statusFinal?.downloadUrl).toBe('/api/dossies/download/dos-123');
    });

    it('deve enfileirar solicitação de etiquetas em modo fallback assíncrono e retornar jobId válido', async () => {
      const queueService = new DocumentosQueueService();
      const mockProcessor = vi.fn().mockResolvedValue({
        downloadUrl: '/api/etiquetas/jobs/job-123/download',
        totalEtiquetas: 2,
        status: 'CONCLUIDO',
      });
      queueService.setFallbackProcessor(mockProcessor);

      const etiquetasExemplo: EtiquetaDTO[] = [
        {
          codigoPeca: 'PECA 1',
          tamanho: '40',
          quantidade: 1,
          modelo: 'AIR DASS',
          versao: 'V1',
          produtoDescricao: 'CALCADO TESTE',
          ordemTeste: '12345678',
          pacote: '1',
          documento: 'DOC-1',
          semana: '01',
          material: 'COURO',
          itens: 'PAR',
          talao: '1',
          codigoBarras: '12345678-LP',
        },
      ];

      const jobId = await queueService.adicionarJobEtiquetas(etiquetasExemplo, {
        userId: 'usr-789',
        nomeArquivo: 'etiquetas.pdf',
      });

      expect(jobId).toBeDefined();

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mockProcessor).toHaveBeenCalledTimes(1);
      const statusFinal = await queueService.obterStatusJob(jobId);
      expect(statusFinal?.status).toBe('CONCLUIDO');
      expect(statusFinal?.totalEtiquetas).toBe(2);
    });

    it('deve registrar erro no status se o processamento do fallback falhar', async () => {
      const queueService = new DocumentosQueueService();
      const mockProcessor = vi.fn().mockRejectedValue(new Error('Falha no motor Puppeteer'));
      queueService.setFallbackProcessor(mockProcessor);

      const jobId = await queueService.adicionarJobDossie('dos-falha');
      await new Promise((resolve) => setTimeout(resolve, 50));

      const status = await queueService.obterStatusJob(jobId);
      expect(status?.status).toBe('ERRO');
      expect(status?.erro).toContain('Falha no motor Puppeteer');
    });
  });

  describe('DocumentosWorker - Processamento de Jobs e Notificação WebSocket', () => {
    it('deve processar job de DOSSIÊ com sucesso e emitir dossie:concluido via WebSocket', async () => {
      const mockDossieRepo = {
        findOne: vi.fn().mockResolvedValue({
          id: 'dos-100',
          ordemTesteId: 'ot-200',
          status: DossieStatus.CONCLUIDO,
          tamanhoBytes: 15420,
        }),
      };
      (AppDataSource.getRepository as any).mockReturnValue(mockDossieRepo);
      (dossieService.processarGeracaoDossie as any).mockResolvedValue(undefined);

      const resultado = await processarJobDocumento({
        id: 'job-dossie-1',
        data: {
          tipo: DocumentoJobType.GERAR_DOSSIE,
          dossieId: 'dos-100',
          userId: 'user-supervisor',
        },
      });

      expect(dossieService.processarGeracaoDossie).toHaveBeenCalledWith('dos-100');
      expect(resultado.status).toBe('CONCLUIDO');
      expect(resultado.downloadUrl).toBe('/api/dossies/download/dos-100');

      // Notificação global por sala
      expect(webSocketService.emit).toHaveBeenCalledWith(
        'dossie:concluido',
        expect.objectContaining({
          dossieId: 'dos-100',
          ordemTesteId: 'ot-200',
          downloadUrl: '/api/dossies/download/dos-100',
        }),
        undefined,
      );

      // Notificação direcionada ao usuário solicitante
      expect(webSocketService.emitToUser).toHaveBeenCalledWith(
        'user-supervisor',
        'dossie:concluido',
        expect.objectContaining({
          dossieId: 'dos-100',
        })
      );
    });

    it('deve emitir dossie:erro via WebSocket caso o dossiê termine com status ERRO', async () => {
      const mockDossieRepo = {
        findOne: vi.fn().mockResolvedValue({
          id: 'dos-falha',
          ordemTesteId: 'ot-falha',
          status: DossieStatus.ERRO,
          metadadosCompilacao: { error: 'Chromium out of memory' },
        }),
      };
      (AppDataSource.getRepository as any).mockReturnValue(mockDossieRepo);
      (dossieService.processarGeracaoDossie as any).mockResolvedValue(undefined);

      await expect(
        processarJobDocumento({
          id: 'job-falha-dossie',
          data: {
            tipo: DocumentoJobType.GERAR_DOSSIE,
            dossieId: 'dos-falha',
            userId: 'user-pcp',
          },
        })
      ).rejects.toThrow('Dossiê finalizou com status de falha: Chromium out of memory');

      expect(webSocketService.emit).toHaveBeenCalledWith(
        'dossie:erro',
        expect.objectContaining({
          dossieId: 'dos-falha',
          status: 'ERRO',
          erro: 'Chromium out of memory',
        }),
        undefined,
      );
      expect(webSocketService.emitToUser).toHaveBeenCalledWith(
        'user-pcp',
        'dossie:erro',
        expect.any(Object)
      );
    });

    it('deve processar job de ETIQUETAS, salvar PDF e emitir etiquetas:concluida via WebSocket', async () => {
      const fakePdfBuffer = Buffer.from('%PDF-1.4 Fake Label Document');
      (EtiquetaService.gerarPdfEtiquetas as any).mockResolvedValue(fakePdfBuffer);

      const etiquetasExemplo: EtiquetaDTO[] = [
        {
          codigoPeca: 'TICKET CORTE',
          tamanho: 'U',
          quantidade: 1,
          modelo: 'CALCADO MODELO',
          versao: 'V1',
          produtoDescricao: 'PRODUTO TESTE',
          ordemTeste: '88889999',
          pacote: '1',
          documento: 'PCP',
          semana: '10',
          material: 'EVA',
          itens: 'PAR',
          talao: '1',
          codigoBarras: '88889999-LP',
        },
      ];

      const resultado = await processarJobDocumento({
        id: 'job-etiquetas-99',
        data: {
          tipo: DocumentoJobType.GERAR_ETIQUETAS,
          etiquetas: etiquetasExemplo,
          userId: 'user-operador',
        },
      });

      expect(EtiquetaService.gerarPdfEtiquetas).toHaveBeenCalledWith(etiquetasExemplo);
      expect(resultado.status).toBe('CONCLUIDO');
      expect(resultado.downloadUrl).toBe('/api/etiquetas/jobs/job-etiquetas-99/download');
      expect(resultado.totalEtiquetas).toBe(1);

      expect(webSocketService.emit).toHaveBeenCalledWith(
        'etiquetas:concluida',
        expect.objectContaining({
          jobId: 'job-etiquetas-99',
          downloadUrl: '/api/etiquetas/jobs/job-etiquetas-99/download',
          totalEtiquetas: 1,
        }),
        undefined,
      );

      expect(webSocketService.emitToUser).toHaveBeenCalledWith(
        'user-operador',
        'etiquetas:concluida',
        expect.any(Object)
      );
    });

    it('deve emitir etiquetas:erro e propagar erro caso o Puppeteer falhe ao gerar etiquetas', async () => {
      (EtiquetaService.gerarPdfEtiquetas as any).mockRejectedValue(new Error('Timeout de renderização'));

      await expect(
        processarJobDocumento({
          id: 'job-etiquetas-falha',
          data: {
            tipo: DocumentoJobType.GERAR_ETIQUETAS,
            etiquetas: [],
            userId: 'user-operador-2',
          },
        })
      ).rejects.toThrow('Timeout de renderização');

      expect(webSocketService.emit).toHaveBeenCalledWith(
        'etiquetas:erro',
        expect.objectContaining({
          jobId: 'job-etiquetas-falha',
          status: 'ERRO',
          erro: 'Timeout de renderização',
        }),
        undefined,
      );
      expect(webSocketService.emitToUser).toHaveBeenCalledWith(
        'user-operador-2',
        'etiquetas:erro',
        expect.any(Object)
      );
    });
  });
});

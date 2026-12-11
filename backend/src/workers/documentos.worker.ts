import { Worker, Job } from 'bullmq';
import path from 'path';
import fs from 'fs';
import { getRedisConfig, isRedisReady } from '../config/redis';
import { logger } from '../config/logger';
import { uploadDir } from '../config/uploads';
import {
  DocumentoJobData,
  DocumentoJobType,
  QUEUE_NAME_DOCUMENTOS,
  documentosQueueService,
} from '../queues/documentos.queue';
import { EtiquetaService } from '../services/etiqueta.service';
import { processarGeracaoDossie } from '../services/dossie.service';
import { AppDataSource } from '../config/database';
import { DossieModelo, DossieStatus } from '../entities/DossieModelo';
import { webSocketService } from '../services/websocket.service';

let workerInstance: Worker<DocumentoJobData> | null = null;

/**
 * Processador central para jobs de renderização de documentos (Puppeteer Cluster).
 * Compartilhado entre o Worker BullMQ e o mecanismo de fallback assíncrono.
 */
export async function processarJobDocumento(job: { id?: string; data: DocumentoJobData }): Promise<any> {
  const { id = 'job-local', data } = job;
  const startTime = Date.now();

  logger.info({ jobId: id, tipo: data.tipo, userId: data.userId }, '[DocumentosWorker] Iniciando processamento do job.');

  if (data.tipo === DocumentoJobType.GERAR_DOSSIE) {
    try {
      await processarGeracaoDossie(data.dossieId);

      const dossieRepo = AppDataSource.getRepository(DossieModelo);
      const dossie = await dossieRepo.findOne({
        where: { id: data.dossieId },
        relations: { ordemTeste: true },
      });
      const plantaIdDossie = data.plantaId ?? dossie?.ordemTeste?.plantaId;

      if (dossie && dossie.status === DossieStatus.CONCLUIDO) {
        const payload = {
          jobId: id,
          dossieId: data.dossieId,
          ordemTesteId: dossie.ordemTesteId,
          plantaId: plantaIdDossie,
          status: 'CONCLUIDO',
          downloadUrl: `/api/dossies/download/${data.dossieId}`,
          tamanhoBytes: dossie.tamanhoBytes,
          duracaoMs: Date.now() - startTime,
        };

        webSocketService.emit('dossie:concluido', payload, plantaIdDossie);
        if (data.userId) {
          webSocketService.emitToUser(data.userId, 'dossie:concluido', payload);
        }

        logger.info({ jobId: id, dossieId: data.dossieId, duracaoMs: payload.duracaoMs }, '[DocumentosWorker] Dossiê gerado com sucesso.');
        return payload;
      } else {
        const erroMsg = dossie?.metadadosCompilacao?.error || 'Falha desconhecida na compilação do dossiê';
        const payloadErro = {
          jobId: id,
          dossieId: data.dossieId,
          plantaId: plantaIdDossie,
          status: 'ERRO',
          erro: erroMsg,
        };

        webSocketService.emit('dossie:erro', payloadErro, plantaIdDossie);
        if (data.userId) {
          webSocketService.emitToUser(data.userId, 'dossie:erro', payloadErro);
        }

        throw new Error(`Dossiê finalizou com status de falha: ${erroMsg}`);
      }
    } catch (err: any) {
      logger.error({ jobId: id, err: err.message, dossieId: data.dossieId }, '[DocumentosWorker] Erro ao processar dossiê:');
      const payloadErro = {
        jobId: id,
        dossieId: data.dossieId,
        plantaId: data.plantaId,
        status: 'ERRO',
        erro: err.message || String(err),
      };
      webSocketService.emit('dossie:erro', payloadErro, data.plantaId);
      if (data.userId) {
        webSocketService.emitToUser(data.userId, 'dossie:erro', payloadErro);
      }
      throw err;
    }
  }

  if (data.tipo === DocumentoJobType.GERAR_ETIQUETAS) {
    try {
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }

      const fileName = `etiquetas_${id}.pdf`;
      const fullPath = path.join(uploadDir, fileName);

      const pdfBuffer = await EtiquetaService.gerarPdfEtiquetas(data.etiquetas);
      await fs.promises.writeFile(fullPath, pdfBuffer);

      const downloadUrl = `/api/etiquetas/jobs/${id}/download`;
      const payload = {
        jobId: id,
        plantaId: data.plantaId,
        status: 'CONCLUIDO',
        downloadUrl,
        totalEtiquetas: data.etiquetas.length,
        tamanhoBytes: pdfBuffer.length,
        duracaoMs: Date.now() - startTime,
      };

      webSocketService.emit('etiquetas:concluida', payload, data.plantaId);
      if (data.userId) {
        webSocketService.emitToUser(data.userId, 'etiquetas:concluida', payload);
      }

      logger.info({ jobId: id, total: data.etiquetas.length, duracaoMs: payload.duracaoMs }, '[DocumentosWorker] Lote de etiquetas gerado com sucesso.');
      return payload;
    } catch (err: any) {
      logger.error({ jobId: id, err: err.message, total: data.etiquetas.length }, '[DocumentosWorker] Erro ao gerar etiquetas:');
      const payloadErro = {
        jobId: id,
        plantaId: data.plantaId,
        status: 'ERRO',
        erro: err.message || String(err),
      };
      webSocketService.emit('etiquetas:erro', payloadErro, data.plantaId);
      if (data.userId) {
        webSocketService.emitToUser(data.userId, 'etiquetas:erro', payloadErro);
      }
      throw err;
    }
  }

  throw new Error(`Tipo de documento desconhecido para renderização: ${(data as any).tipo}`);
}

// Conecta o fallback processor da fila
documentosQueueService.setFallbackProcessor(processarJobDocumento);

/**
 * Inicializa o Worker BullMQ quando o ambiente possui Redis ativo.
 */
export function initDocumentosWorker(): Worker<DocumentoJobData> | null {
  if (workerInstance) {
    return workerInstance;
  }

  if (process.env.NODE_ENV === 'test' || process.env.REDIS_ENABLED === 'false') {
    logger.info('[DocumentosWorker] Redis desativado pelo ambiente. Worker em modo fallback direto.');
    return null;
  }

  if (!isRedisReady()) {
    logger.warn('[DocumentosWorker] Redis não está pronto. Worker não inicializado.');
    return null;
  }

  const concurrency = Number(process.env.PUPPETEER_CONCURRENCY) || 2;

  try {
    workerInstance = new Worker<DocumentoJobData>(
      QUEUE_NAME_DOCUMENTOS,
      async (job: Job<DocumentoJobData>) => {
        return processarJobDocumento(job);
      },
      {
        connection: getRedisConfig() as any,
        concurrency,
      }
    );

    workerInstance.on('completed', (job) => {
      logger.info({ jobId: job.id, tipo: job.data.tipo }, '[DocumentosWorker] Job finalizado com sucesso.');
    });

    workerInstance.on('failed', (job, err) => {
      logger.error({ jobId: job?.id, err: err.message }, '[DocumentosWorker] Job falhou.');
    });

    workerInstance.on('error', (err) => {
      logger.error({ err: err.message }, '[DocumentosWorker] Erro interno no worker:');
    });

    logger.info({ concurrency, queue: QUEUE_NAME_DOCUMENTOS }, '[DocumentosWorker] Worker de documentos inicializado.');
    return workerInstance;
  } catch (err: any) {
    logger.error({ err: err.message }, '[DocumentosWorker] Falha ao instanciar worker:');
    workerInstance = null;
    return null;
  }
}

/**
 * Encerra o Worker graciosamente liberando event listeners e conexões.
 */
export async function closeDocumentosWorker(): Promise<void> {
  if (workerInstance) {
    try {
      await workerInstance.close();
      logger.info('[DocumentosWorker] Worker encerrado graciosamente.');
    } catch (err: any) {
      logger.error({ err: err.message }, '[DocumentosWorker] Erro ao encerrar worker:');
    }
    workerInstance = null;
  }
}

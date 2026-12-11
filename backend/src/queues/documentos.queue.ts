import { Queue } from 'bullmq';
import crypto from 'crypto';
import { getRedisConfig, isRedisReady } from '../config/redis';
import { logger } from '../config/logger';
import { EtiquetaDTO } from '../services/etiqueta.service';

export const QUEUE_NAME_DOCUMENTOS = 'documentos-renderizacao';

export enum DocumentoJobType {
  GERAR_DOSSIE = 'GERAR_DOSSIE',
  GERAR_ETIQUETAS = 'GERAR_ETIQUETAS',
}

export interface DossieJobData {
  tipo: DocumentoJobType.GERAR_DOSSIE;
  dossieId: string;
  ordemTesteId?: string;
  plantaId?: string;
  userId?: string;
  requestId?: string;
}

export interface EtiquetasJobData {
  tipo: DocumentoJobType.GERAR_ETIQUETAS;
  etiquetas: EtiquetaDTO[];
  nomeArquivo?: string;
  plantaId?: string;
  userId?: string;
  requestId?: string;
}

export type DocumentoJobData = DossieJobData | EtiquetasJobData;

export interface JobStatusResponse {
  jobId: string;
  tipo: DocumentoJobType;
  status: 'PENDENTE' | 'PROCESSANDO' | 'CONCLUIDO' | 'ERRO';
  plantaId?: string;
  progresso?: number;
  downloadUrl?: string;
  tamanhoBytes?: number;
  totalEtiquetas?: number;
  erro?: string;
  criadoEm?: Date | number;
  concluidoEm?: Date | number;
}

export class DocumentosQueueService {
  private queue: Queue<any, any, string> | null = null;
  private fallbackJobs = new Map<string, JobStatusResponse>();
  private fallbackProcessor: ((job: { id: string; data: DocumentoJobData }) => Promise<any>) | null = null;

  constructor() {
    this.initQueue();
  }

  private isRedisUsable(): boolean {
    if (process.env.NODE_ENV === 'test' || process.env.REDIS_ENABLED === 'false') {
      return false;
    }
    return isRedisReady();
  }

  private initQueue(): Queue<any, any, string> | null {
    if (this.queue) {
      return this.queue;
    }

    if (!this.isRedisUsable()) {
      return null;
    }

    try {
      const q = new Queue<any, any, string>(QUEUE_NAME_DOCUMENTOS, {
        connection: getRedisConfig() as any,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 2000,
          },
          removeOnComplete: 200,
          removeOnFail: 500,
        },
      });

      q.on('error', (err) => {
        logger.error({ err: err.message }, '[DocumentosQueue] Erro na fila BullMQ:');
      });

      this.queue = q;
      logger.info({ queueName: QUEUE_NAME_DOCUMENTOS }, '[DocumentosQueue] Fila BullMQ inicializada.');
      return this.queue;
    } catch (err: any) {
      logger.warn({ err: err.message }, '[DocumentosQueue] Falha ao conectar BullMQ no Redis. Operando com fallback in-memory.');
      this.queue = null;
      return null;
    }
  }

  public setFallbackProcessor(processor: (job: { id: string; data: DocumentoJobData }) => Promise<any>): void {
    this.fallbackProcessor = processor;
  }

  /**
   * Adiciona solicitação de geração de Dossiê compilado (PDF).
   */
  public async adicionarJobDossie(
    dossieId: string,
    options?: { ordemTesteId?: string; plantaId?: string; userId?: string; requestId?: string }
  ): Promise<string> {
    const data: DossieJobData = {
      tipo: DocumentoJobType.GERAR_DOSSIE,
      dossieId,
      ordemTesteId: options?.ordemTesteId,
      plantaId: options?.plantaId,
      userId: options?.userId,
      requestId: options?.requestId,
    };

    const queue = this.initQueue();
    if (queue) {
      try {
        const job = await queue.add(DocumentoJobType.GERAR_DOSSIE, data, {
          jobId: `dossie-${dossieId}-${Date.now()}`,
        });
        logger.info({ jobId: job.id, dossieId }, '[DocumentosQueue] Job de dossiê enfileirado no BullMQ.');
        return job.id!;
      } catch (err: any) {
        logger.warn({ err: err.message, dossieId }, '[DocumentosQueue] Falha ao enfileirar no BullMQ, alternando para fallback direto.');
      }
    }

    return this.executarFallback(data);
  }

  /**
   * Adiciona solicitação de lote de Etiquetas ou Tickets (PDF).
   */
  public async adicionarJobEtiquetas(
    etiquetas: EtiquetaDTO[],
    options?: { nomeArquivo?: string; plantaId?: string; userId?: string; requestId?: string }
  ): Promise<string> {
    const data: EtiquetasJobData = {
      tipo: DocumentoJobType.GERAR_ETIQUETAS,
      etiquetas,
      nomeArquivo: options?.nomeArquivo,
      plantaId: options?.plantaId,
      userId: options?.userId,
      requestId: options?.requestId,
    };

    const queue = this.initQueue();
    if (queue) {
      try {
        const job = await queue.add(DocumentoJobType.GERAR_ETIQUETAS, data);
        logger.info({ jobId: job.id, total: etiquetas.length }, '[DocumentosQueue] Job de etiquetas enfileirado no BullMQ.');
        return job.id!;
      } catch (err: any) {
        logger.warn({ err: err.message, total: etiquetas.length }, '[DocumentosQueue] Falha ao enfileirar no BullMQ, alternando para fallback direto.');
      }
    }

    return this.executarFallback(data);
  }

  /**
   * Consulta o status de um job no BullMQ ou no repositório de fallback in-memory.
   */
  public async obterStatusJob(jobId: string): Promise<JobStatusResponse | null> {
    if (this.fallbackJobs.has(jobId)) {
      return this.fallbackJobs.get(jobId)!;
    }

    const queue = this.initQueue();
    if (!queue) {
      return null;
    }

    try {
      const job = await queue.getJob(jobId);
      if (!job) {
        return null;
      }

      const state = await job.getState();
      const jobData = job.data;
      const result = job.returnvalue;

      let status: JobStatusResponse['status'] = 'PROCESSANDO';
      if (state === 'completed') status = 'CONCLUIDO';
      else if (state === 'failed') status = 'ERRO';
      else if (state === 'waiting' || state === 'delayed') status = 'PENDENTE';
      else if (state === 'active') status = 'PROCESSANDO';

      return {
        jobId: job.id || jobId,
        tipo: jobData.tipo,
        status,
        plantaId: jobData.plantaId,
        progresso: typeof job.progress === 'number' ? job.progress : undefined,
        downloadUrl: result?.downloadUrl,
        tamanhoBytes: result?.tamanhoBytes,
        totalEtiquetas: result?.totalEtiquetas,
        erro: job.failedReason || undefined,
        criadoEm: job.timestamp,
        concluidoEm: job.finishedOn,
      };
    } catch (err: any) {
      logger.error({ err: err.message, jobId }, '[DocumentosQueue] Erro ao consultar status do job no BullMQ:');
      return null;
    }
  }

  /**
   * Executa o processamento em background diretamente quando o Redis não estiver disponível.
   */
  private executarFallback(data: DocumentoJobData): string {
    const fallbackId = crypto.randomUUID();
    const statusInicial: JobStatusResponse = {
      jobId: fallbackId,
      tipo: data.tipo,
      status: 'PROCESSANDO',
      plantaId: data.plantaId,
      criadoEm: Date.now(),
    };
    this.fallbackJobs.set(fallbackId, statusInicial);

    setImmediate(async () => {
      try {
        let processor = this.fallbackProcessor;
        if (!processor) {
          // Importa dinamicamente para evitar dependência cíclica prematura
          const { processarJobDocumento } = await import('../workers/documentos.worker');
          processor = processarJobDocumento;
        }

        const resultado = await processor({ id: fallbackId, data });
        this.fallbackJobs.set(fallbackId, {
          jobId: fallbackId,
          tipo: data.tipo,
          status: 'CONCLUIDO',
          plantaId: data.plantaId,
          downloadUrl: resultado?.downloadUrl,
          tamanhoBytes: resultado?.tamanhoBytes,
          totalEtiquetas: resultado?.totalEtiquetas,
          concluidoEm: Date.now(),
        });
      } catch (err: any) {
        logger.error({ err: err.message, fallbackId }, '[DocumentosQueue] Falha no fallback assíncrono:');
        this.fallbackJobs.set(fallbackId, {
          jobId: fallbackId,
          tipo: data.tipo,
          status: 'ERRO',
          plantaId: data.plantaId,
          erro: err.message || String(err),
          concluidoEm: Date.now(),
        });
      }
    });

    return fallbackId;
  }

  /**
   * Encerramento gracioso da fila.
   */
  public async close(): Promise<void> {
    if (this.queue) {
      try {
        await this.queue.close();
      } catch (err: any) {
        logger.error({ err: err.message }, '[DocumentosQueue] Erro ao fechar fila BullMQ:');
      }
      this.queue = null;
    }
  }
}

export const documentosQueueService = new DocumentosQueueService();

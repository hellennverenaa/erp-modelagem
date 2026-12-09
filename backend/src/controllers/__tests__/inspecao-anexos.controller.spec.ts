import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import fs from 'node:fs/promises';
import path from 'node:path';

const { tempUploadDir } = vi.hoisted(() => {
  const fsSync = require('node:fs');
  const osNode = require('node:os');
  const pathNode = require('node:path');
  return {
    tempUploadDir: fsSync.mkdtempSync(pathNode.join(osNode.tmpdir(), 'erp-inspecao-anexos-')),
  };
});

vi.mock('../../config/uploads', () => ({
  uploadDir: tempUploadDir,
}));

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

vi.mock('../../config/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

import { AppDataSource } from '../../config/database';
import { Inspecao } from '../../entities/Inspecao';
import { Anexo } from '../../entities/Anexo';
import { perfilPossuiPermissao } from '../../services/rbac.service';
import router from '../../routes/inspecoes.routes';

const inspectionId = '00000000-0000-4000-8000-000000000001';
const otherInspectionId = '00000000-0000-4000-8000-000000000002';
const defaultUser = { userId: 'operator', perfilId: 'profile', plantaId: 'plant' };

let permissions: string[] = [];
let saved: any[] = [];
let exists = true;
let resourcePlantaId = 'plant';
let failSave = false;
let lastLookup: any = null;

function dispatchRouteRequest(
  method: 'GET' | 'POST',
  {
    id = inspectionId,
    currentUser = defaultUser as any,
    mime = 'image/png',
    field = 'file',
    content = Buffer.from('image'),
    file = true,
  } = {},
): Promise<{ status: number; value: any }> {
  const boundary = 'test-boundary';
  const body = file
    ? Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="photo.png"\r\nContent-Type: ${mime}\r\n\r\n`,
        ),
        content,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ])
    : Buffer.from(`--${boundary}--\r\n`);

  const req: any = Readable.from([body]);
  Object.assign(req, {
    params: { id },
    user: currentUser,
    method,
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      'content-length': String(body.length),
    },
  });

  const layer = (router as any).stack.find(
    (entry: any) => entry.route?.path === '/:id/anexos' && entry.route.methods[method.toLowerCase()],
  );
  if (!layer) {
    throw new Error(`Rota ${method} /:id/anexos não encontrada`);
  }
  const route = layer.route;

  return new Promise((resolve, reject) => {
    const res: any = {
      code: 200,
      status(code: number) {
        this.code = code;
        return this;
      },
      json(value: any) {
        resolve({ status: this.code, value });
        return this;
      },
    };

    let index = 0;
    const next = (error?: any) => {
      if (error) return reject(error);
      const handler = route.stack[index++]?.handle;
      if (!handler) return reject(new Error('No response'));
      try {
        Promise.resolve(handler(req, res, next)).catch(reject);
      } catch (err) {
        reject(err);
      }
    };
    next();
  });
}

describe('Inspeções - Contrato de Anexos, Autorização, Multipart e Limpeza', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    permissions = ['EDITAR_TELA_INSPECAO_QUALIDADE'];
    saved = [];
    exists = true;
    resourcePlantaId = 'plant';
    failSave = false;
    lastLookup = null;

    const existingFiles = await fs.readdir(tempUploadDir);
    await Promise.all(existingFiles.map((fileName) => fs.rm(path.join(tempUploadDir, fileName), { force: true })));

    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, action) =>
      permissions.includes(action),
    );

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Inspecao) {
        return {
          findOne: async (options: any) => {
            lastLookup = options;
            return exists ? { id: inspectionId, ordemTeste: { plantaId: resourcePlantaId } } : null;
          },
        } as any;
      }
      if (entity === Anexo) {
        return {
          create: (value: any) => value,
          save: async (value: any) => {
            if (failSave) throw new Error('simulated persistence failure');
            saved.push(value);
            return value;
          },
          find: async (options: any) =>
            saved.filter(
              (a) =>
                a.entidadeTipo === options.where.entidadeTipo &&
                a.entidadeId === options.where.entidadeId,
            ),
        } as any;
      }
      throw new Error(`Unexpected repository: ${entity?.name}`);
    });
  });

  afterAll(async () => {
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  it('rejeita requisição sem sessão autenticada (401)', async () => {
    const res = await dispatchRouteRequest('POST', { currentUser: null });
    expect(res.status).toBe(401);
  });

  it('rejeita usuário sem permissão de edição (403)', async () => {
    permissions = [];
    const res = await dispatchRouteRequest('POST');
    expect(res.status).toBe(403);
  });

  it('rejeita identificador de inspeção inválido (400)', async () => {
    const res = await dispatchRouteRequest('POST', { id: 'invalid' });
    expect(res.status).toBe(400);
  });

  it('rejeita usuário sem planta associada (403)', async () => {
    const res = await dispatchRouteRequest('POST', {
      currentUser: { ...defaultUser, plantaId: undefined },
    });
    expect(res.status).toBe(403);
  });

  it('retorna 403 FORBIDDEN_PLANT_SCOPE para inspeção fora do escopo da planta sem gravar arquivo em disco', async () => {
    resourcePlantaId = 'other-plant';
    const res = await dispatchRouteRequest('POST');
    expect(res.status).toBe(403);
    expect(res.value.code).toBe('FORBIDDEN_PLANT_SCOPE');
    expect(lastLookup.where).toEqual({ id: inspectionId });
    expect(await fs.readdir(tempUploadDir)).toEqual([]);
  });

  it('retorna FILE_MISSING quando nenhum arquivo é enviado', async () => {
    const res = await dispatchRouteRequest('POST', { file: false });
    expect(res.status).toBe(400);
    expect(res.value.code).toBe('FILE_MISSING');
  });

  it('rejeita tipo de arquivo não suportado (400)', async () => {
    const res = await dispatchRouteRequest('POST', { mime: 'application/pdf' });
    expect(res.status).toBe(400);
  });

  it('rejeita campo multipart incorreto (400)', async () => {
    const res = await dispatchRouteRequest('POST', { field: 'foto' });
    expect(res.status).toBe(400);
  });

  it('rejeita arquivo acima do limite de 10 MB (413)', async () => {
    const res = await dispatchRouteRequest('POST', {
      content: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    expect(res.status).toBe(413);
  });

  it('realiza upload e vínculo do anexo e lista isolado por inspeção', async () => {
    const uploadRes = await dispatchRouteRequest('POST');
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.value.entidadeTipo).toBe('inspecoes');
    expect(uploadRes.value.entidadeId).toBe(inspectionId);
    expect(uploadRes.value.uploadedPorId).toBe(defaultUser.userId);
    expect((await fs.readdir(tempUploadDir)).length).toBe(1);

    const listSame = await dispatchRouteRequest('GET');
    expect(listSame.status).toBe(200);
    expect(listSame.value).toHaveLength(1);

    const listOther = await dispatchRouteRequest('GET', { id: otherInspectionId });
    expect(listOther.status).toBe(200);
    expect(listOther.value).toHaveLength(0);
  });

  it('bloqueia listagem sem planta mesmo para ADMIN_AUTOMACAO (403 FORBIDDEN_PLANT_SCOPE) e permite com plantaId da unidade', async () => {
    const resSemPlanta = await dispatchRouteRequest('GET', {
      currentUser: { ...defaultUser, perfilNome: 'ADMIN_AUTOMACAO', plantaId: undefined },
    });
    expect(resSemPlanta.status).toBe(403);
    expect(resSemPlanta.value.code).toBe('FORBIDDEN_PLANT_SCOPE');

    const resComPlanta = await dispatchRouteRequest('GET', {
      currentUser: { ...defaultUser, perfilNome: 'ADMIN_AUTOMACAO', plantaId: 'plant' },
    });
    expect(resComPlanta.status).toBe(200);
    expect(lastLookup.where).toEqual({ id: inspectionId });
  });

  it('remove o arquivo recém-gravado em disco se a persistência no banco falhar (500)', async () => {
    failSave = true;
    const res = await dispatchRouteRequest('POST');
    expect(res.status).toBe(500);
    expect(await fs.readdir(tempUploadDir)).toEqual([]);
    expect(saved).toHaveLength(0);
  });
});

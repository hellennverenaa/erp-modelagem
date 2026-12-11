import { Request, Response, NextFunction } from 'express';
import path from 'path';
import { realpath } from 'fs/promises';
import { AppDataSource } from '../config/database';
import { uploadDir } from '../config/uploads';
import { Anexo } from '../entities/Anexo';
import { isMultiPlantaAdmin } from './planta-scope';

// Apenas entidades registradas e vínculos conhecidos podem resolver anexos legados.
async function plantaDaEntidade(tipo: string, id: string, depth = 0): Promise<string | null> {
  if (depth > 3) return null;
  const metadata = AppDataSource.entityMetadatas.find((entity) => entity.tableName === tipo);
  if (!metadata || !metadata.columns.some((column) => column.databaseName === 'id')) return null;
  const [row] = await AppDataSource.query(
    `SELECT * FROM "erp_modelagem"."${metadata.tableName.replace(/"/g, '""')}" WHERE id = $1 LIMIT 1`, [id],
  );
  if (!row) return null;
  if (row.planta_id) return row.planta_id;
  for (const [column, table] of [
    ['ordem_teste_id', 'ordens_teste'], ['rastreamento_id', 'rastreamentos'],
    ['inspecao_id', 'inspecoes'], ['modelo_id', 'modelos'], ['setor_id', 'setores'],
  ]) {
    if (row[column]) {
      const planta = await plantaDaEntidade(table, row[column], depth + 1);
      if (planta) return planta;
    }
  }
  return null;
}

export async function serveAuthenticatedUpload(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      res.sendStatus(405);
      return;
    }
    const filename = req.path.slice(1);
    const decoded = decodeURIComponent(filename);
    if (!decoded || decoded !== path.basename(decoded) || /[\\/]/.test(decoded) || decoded.includes('\0') || decoded === '.' || decoded === '..') {
      res.sendStatus(400);
      return;
    }
    const anexo = await AppDataSource.getRepository(Anexo).findOne({
      where: [{ caminhoArquivo: `uploads/${decoded}` }, { caminhoArquivo: `/uploads/${decoded}` }],
    });
    if (!anexo) {
      res.sendStatus(404);
      return;
    }
    const plantaId = anexo.plantaId ?? await plantaDaEntidade(anexo.entidadeTipo, anexo.entidadeId);
    if (!isMultiPlantaAdmin(req.user) && (!plantaId || plantaId !== req.user?.plantaId)) {
      res.sendStatus(403);
      return;
    }
    // realpath também impede que um link simbólico saia da pasta de uploads.
    const root = await realpath(uploadDir);
    const file = await realpath(path.resolve(root, decoded));
    if (!file.startsWith(`${root}${path.sep}`)) {
      res.sendStatus(403);
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(decoded)}`);
    res.sendFile(file, (error) => { if (error) next(error); });
  } catch (error: any) {
    if (error instanceof URIError) { res.sendStatus(400); return; }
    if (error?.code === 'ENOENT') { res.sendStatus(404); return; }
    next(error);
  }
}

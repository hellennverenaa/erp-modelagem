import { EntityManager } from 'typeorm';
import { Planta } from '../entities/Planta';
import { Setor } from '../entities/Setor';
import { ConfigCategoria } from '../entities/ConfigCategoria';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { logger } from '../config/logger';

export interface SetorConfigPadrao {
  nome: string;
  tipo: string;
  ordem: number;
  condicional: boolean;
}

export const SETORES_OPERACIONAIS_PADRAO: readonly SetorConfigPadrao[] = [
  { nome: 'Almoxarifado da Modelagem', tipo: 'ALMOXARIFADO_MODELAGEM', ordem: 1, condicional: false },
  { nome: 'Navalha', tipo: 'NAVALHA', ordem: 1, condicional: false },
  { nome: 'Telas', tipo: 'TELAS', ordem: 1, condicional: true },
  { nome: 'Corte Dublagem', tipo: 'CORTE_DUBLAGEM', ordem: 4, condicional: false },
  { nome: 'Corte Ponte', tipo: 'CORTE_PONTE', ordem: 5, condicional: false },
  { nome: 'Corte Lectra', tipo: 'CORTE_LECTRA', ordem: 5, condicional: false },
  { nome: 'Corte Atom', tipo: 'CORTE_ATOM', ordem: 5, condicional: true },
  { nome: 'Corte CN', tipo: 'CORTE_CN', ordem: 5, condicional: true },
  { nome: 'Corte Couro', tipo: 'CORTE_COURO', ordem: 5, condicional: true },
  { nome: 'Corte Laser', tipo: 'CORTE_LASER', ordem: 5, condicional: true },
  { nome: 'Serigrafia', tipo: 'SERIGRAFIA', ordem: 6, condicional: true },
  { nome: 'Apoio', tipo: 'APOIO', ordem: 7, condicional: false },
  { nome: 'Bordado', tipo: 'BORDADO', ordem: 8, condicional: true },
  { nome: 'Costura Programada', tipo: 'COSTURA_PROGRAMADA', ordem: 8, condicional: true },
  { nome: 'Costura', tipo: 'COSTURA', ordem: 9, condicional: false },
  { nome: 'Pré-Fabricado', tipo: 'PRE_FABRICADO', ordem: 10, condicional: true },
  { nome: 'Montagem', tipo: 'MONTAGEM', ordem: 11, condicional: false },
  { nome: 'Vulcanizado', tipo: 'VULCANIZADO', ordem: 11, condicional: true },
  { nome: 'Laboratório', tipo: 'LABORATORIO', ordem: 12, condicional: false },
] as const;

/**
 * Garante de forma idempotente que todas as plantas ativas (ou uma planta específica)
 * possuam os 19 setores operacionais da esteira de modelagem e produção.
 */
export async function garantirSetoresOperacionaisPlantas(
  manager: EntityManager,
  plantaId?: string,
): Promise<void> {
  const plantaRepo = manager.getRepository(Planta);
  const setorRepo = manager.getRepository(Setor);
  const catRepo = manager.getRepository(ConfigCategoria);
  const opcaoRepo = manager.getRepository(ConfigOpcao);

  const plantas = plantaId
    ? await plantaRepo.find({ where: { id: plantaId, ativo: true } })
    : await plantaRepo.find({ where: { ativo: true } });

  if (plantas.length === 0) return;

  const categoriaSetor = await catRepo.findOne({ where: { slug: 'setor_tipo' } });
  if (!categoriaSetor) {
    logger.warn('[SetorService] Categoria config setor_tipo não encontrada ao provisionar setores.');
    return;
  }

  const opcoes = await opcaoRepo.find({
    where: {
      categoriaId: categoriaSetor.id,
    },
  });

  const opcaoPorValor = new Map<string, ConfigOpcao>();
  for (const op of opcoes) {
    opcaoPorValor.set(op.valor.trim().toUpperCase(), op);
  }

  for (const planta of plantas) {
    const setoresExistentes = await setorRepo.find({
      where: { plantaId: planta.id },
    });
    const setorPorNome = new Map<string, Setor>();
    for (const s of setoresExistentes) {
      setorPorNome.set(s.nome.trim().toLowerCase(), s);
    }

    const novosSetores: Setor[] = [];
    const setoresParaAtualizar: Setor[] = [];

    for (const cfg of SETORES_OPERACIONAIS_PADRAO) {
      const opcao = opcaoPorValor.get(cfg.tipo.toUpperCase());
      if (!opcao) {
        logger.warn({ tipo: cfg.tipo }, '[SetorService] Opção de setor_tipo não encontrada.');
        continue;
      }

      const existente = setorPorNome.get(cfg.nome.trim().toLowerCase());
      if (!existente) {
        novosSetores.push(
          setorRepo.create({
            plantaId: planta.id,
            nome: cfg.nome,
            tipoOpcaoId: opcao.id,
            ordemFluxo: cfg.ordem,
            isCondicional: cfg.condicional,
            ativo: true,
          }),
        );
      } else {
        let mudou = false;
        if (!existente.ativo) {
          existente.ativo = true;
          mudou = true;
        }
        if (existente.tipoOpcaoId !== opcao.id) {
          existente.tipoOpcaoId = opcao.id;
          mudou = true;
        }
        if (existente.ordemFluxo !== cfg.ordem) {
          existente.ordemFluxo = cfg.ordem;
          mudou = true;
        }
        if (existente.isCondicional !== cfg.condicional) {
          existente.isCondicional = cfg.condicional;
          mudou = true;
        }
        if (mudou) {
          setoresParaAtualizar.push(existente);
        }
      }
    }

    if (novosSetores.length > 0) {
      await setorRepo.save(novosSetores);
      logger.info(
        { plantaId: planta.id, count: novosSetores.length },
        '[SetorService] Setores operacionais criados com sucesso.',
      );
    }
    if (setoresParaAtualizar.length > 0) {
      await setorRepo.save(setoresParaAtualizar);
      logger.info(
        { plantaId: planta.id, count: setoresParaAtualizar.length },
        '[SetorService] Setores operacionais atualizados com sucesso.',
      );
    }
  }
}

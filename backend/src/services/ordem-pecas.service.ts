import { EntityManager } from 'typeorm';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';

export function getSetorCorteOpcaoEfetiva(
  ordem: Pick<OrdemTeste, 'pecasRemanejadas'>,
  peca: Pick<Peca, 'id' | 'setorCorteOpcaoId'>,
): string | null {
  return ordem.pecasRemanejadas?.[peca.id] || peca.setorCorteOpcaoId || null;
}

/** Resolve a opção de subsetor escolhida para o tipo de setor da planta. */
export async function mapearSubsetoresParaTiposDeSetor(
  manager: EntityManager,
  subsetorOpcaoIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(subsetorOpcaoIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const opcoes = await manager.getRepository(ConfigOpcao).createQueryBuilder('opcao')
    .innerJoinAndSelect('opcao.categoria', 'categoria')
    .where('opcao.id IN (:...ids)', { ids })
    .andWhere('opcao.ativo = TRUE')
    .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
    .andWhere('categoria.ativo = TRUE')
    .getMany();

  const valorPorSubsetor = new Map(opcoes.map((opcao) => [
    opcao.id,
    `CORTE_${opcao.valor.trim().toUpperCase().replace(/^CORTE_/, '')}`,
  ]));
  const valoresTipoSetor = [...new Set(valorPorSubsetor.values())];
  if (valoresTipoSetor.length === 0) return new Map();

  const tiposSetor = await manager.getRepository(ConfigOpcao).createQueryBuilder('opcao')
    .innerJoin('opcao.categoria', 'categoria')
    .where('opcao.valor IN (:...valores)', { valores: valoresTipoSetor })
    .andWhere('opcao.ativo = TRUE')
    .andWhere('categoria.slug = :slug', { slug: 'setor_tipo' })
    .andWhere('categoria.ativo = TRUE')
    .getMany();
  const idPorValor = new Map(tiposSetor.map((tipo) => [tipo.valor, tipo.id]));

  const resultado = new Map<string, string>();
  for (const [subsetorId, tipoValor] of valorPorSubsetor) {
    const tipoId = idPorValor.get(tipoValor);
    if (tipoId) resultado.set(subsetorId, tipoId);
  }
  return resultado;
}

/** Resolve subsetores e tipos de setor em uma única consulta para validações em lote. */
export async function mapearSubsetoresParaTiposDeSetorEmLote(
  manager: EntityManager,
  subsetorOpcaoIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(subsetorOpcaoIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const opcoes = await manager.getRepository(ConfigOpcao).createQueryBuilder('opcao')
    .innerJoinAndSelect('opcao.categoria', 'categoria')
    .where(
      '((categoria.slug = :slugSubsetor AND opcao.id IN (:...ids)) OR categoria.slug = :slugTipoSetor)',
      { slugSubsetor: 'subsetor_corte', ids, slugTipoSetor: 'setor_tipo' },
    )
    .andWhere('opcao.ativo = TRUE')
    .andWhere('categoria.ativo = TRUE')
    .getMany();

  const subsetorIdsSet = new Set(ids);
  const tiposSetorPorValor = new Map(
    opcoes
      .filter((opcao) => opcao.categoria.slug === 'setor_tipo')
      .map((opcao) => [opcao.valor, opcao.id]),
  );
  const resultado = new Map<string, string>();

  for (const opcao of opcoes) {
    if (opcao.categoria.slug !== 'subsetor_corte' || !subsetorIdsSet.has(opcao.id)) continue;

    const valorTipoSetor = `CORTE_${opcao.valor.trim().toUpperCase().replace(/^CORTE_/, '')}`;
    const tipoSetorId = tiposSetorPorValor.get(valorTipoSetor);
    if (tipoSetorId) resultado.set(opcao.id, tipoSetorId);
  }

  return resultado;
}

export function getSetorCorteOpcaoIdsDaOrdem(ordem: Pick<OrdemTeste, 'pecasRemanejadas'>, pecas: Peca[]): string[] {
  return [...new Set(pecas.map((peca) => getSetorCorteOpcaoEfetiva(ordem, peca)).filter((id): id is string => Boolean(id)))];
}

export async function getTipoSetorIdsCorteDaOrdem(
  manager: EntityManager,
  ordem: Pick<OrdemTeste, 'pecasRemanejadas'>,
  pecas: Peca[],
): Promise<string[]> {
  const idsPorSubsetor = await mapearSubsetoresParaTiposDeSetor(
    manager,
    getSetorCorteOpcaoIdsDaOrdem(ordem, pecas),
  );
  return [...new Set(idsPorSubsetor.values())];
}

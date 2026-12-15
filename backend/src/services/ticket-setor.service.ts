import { EntityManager, In } from 'typeorm';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Setor } from '../entities/Setor';
import { TipoLote } from '../entities/Rastreamento';
import { TicketSetor } from '../entities/TicketSetor';

/** Garante um ticket estável por setor da rota congelada da ordem. */
export async function garantirTicketsSetorDaOrdem(manager: EntityManager, ordem: OrdemTeste): Promise<void> {
  const snapshot = ordem.rotaSnapshot;
  if (!snapshot || snapshot.etapas.length === 0) {
    throw new Error(`A ordem ${ordem.id} não possui etapas no snapshot da rota para gerar tickets.`);
  }

  const etapasPorSetor = new Map<string, (typeof snapshot.etapas)[number]>();
  const setorIds = [...new Set(snapshot.etapas.map((etapa) => etapa.setorId))];
  const setores = await manager.getRepository(Setor).find({
    where: { id: In(setorIds) },
    select: { id: true, plantaId: true, ativo: true },
  });
  if (setores.some((setor) => setor.plantaId !== ordem.plantaId)) {
    throw new Error(`A rota da ordem ${ordem.id} contém setor de outra planta; tickets não foram gerados.`);
  }
  const setorIdsAtivos = new Set(setores.filter((setor) => setor.ativo).map((setor) => setor.id));
  for (const etapa of snapshot.etapas) {
    if (setorIdsAtivos.has(etapa.setorId) && !etapasPorSetor.has(etapa.setorId)) {
      etapasPorSetor.set(etapa.setorId, etapa);
    }
  }

  const ticketRepo = manager.getRepository(TicketSetor);
  const tiposLote: TipoLote[] = [TipoLote.LOTE_PRINCIPAL];
  if (ordem.possuiCaixaTeste) tiposLote.push(TipoLote.CAIXA_TESTE);

  const ticketsExistentes = await ticketRepo.find({
    where: { ordemTesteId: ordem.id },
    select: { id: true, setorId: true, tipoLote: true, codigoBarras: true, ordemEtapa: true },
  });
  const ticketsExistentesPorChave = new Set(
    ticketsExistentes.map((ticket) => `${ticket.setorId}:${ticket.tipoLote}`),
  );
  const codigosUsados = new Set(ticketsExistentes.map((ticket) => ticket.codigoBarras));
  const ticketsLegados = ticketsExistentes.filter((ticket) =>
    TicketSetor.isCodigoLegadoOuLongo(ticket.codigoBarras),
  );
  const etapasSemTicket = [...etapasPorSetor.values()].flatMap((etapa) =>
    tiposLote
      .filter((tipoLote) => !ticketsExistentesPorChave.has(`${etapa.setorId}:${tipoLote}`))
      .map((tipoLote) => ({ etapa, tipoLote })),
  );
  if (etapasSemTicket.length === 0 && ticketsLegados.length === 0) return;

  const gerarCodigoUnico = (tipoLote: TipoLote, ordemEtapa: number) => {
    let gerado = TicketSetor.criarCodigoBarras(undefined, tipoLote, {
      ordemCodigoBarras: ordem.codigoBarras,
      ordemEtapa,
    });
    while (codigosUsados.has(gerado.codigoBarras)) {
      gerado = TicketSetor.criarCodigoBarras(undefined, tipoLote, {
        ordemCodigoBarras: ordem.codigoBarras,
        ordemEtapa,
      });
    }
    codigosUsados.add(gerado.codigoBarras);
    return gerado;
  };

  const ticketsParaAtualizar = ticketsLegados.map((ticket) => {
    const ordemEtapa = ticket.ordemEtapa ?? etapasPorSetor.get(ticket.setorId)?.ordem ?? 0;
    const gerado = gerarCodigoUnico(ticket.tipoLote, ordemEtapa);
    return {
      id: ticket.id,
      tipoLote: ticket.tipoLote,
      ordemEtapa,
      codigoBarras: gerado.codigoBarras,
    };
  });

  const ticketsParaInserir = etapasSemTicket.map(({ etapa, tipoLote }) => {
    const gerado = gerarCodigoUnico(tipoLote, etapa.ordem);
    return ticketRepo.create({
      id: gerado.id,
      codigoBarras: gerado.codigoBarras,
      ordemTesteId: ordem.id,
      setorId: etapa.setorId,
      tipoLote,
      rotaVersao: snapshot.versao,
      ordemEtapa: etapa.ordem,
      setorNomeSnapshot: etapa.nome,
    });
  });

  // Garante ausência de colisão global no banco em uma única query em lote
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const candidatos = [
      ...ticketsParaAtualizar.map((t) => t.codigoBarras),
      ...ticketsParaInserir.map((t) => t.codigoBarras),
    ];
    if (candidatos.length === 0) break;

    const existentesGlobais = await ticketRepo.find({
      where: { codigoBarras: In(candidatos) },
      select: { codigoBarras: true },
    });
    const colisoes = new Set(
      existentesGlobais
        .map((t) => t.codigoBarras)
        .filter((code) => candidatos.includes(code)),
    );
    if (colisoes.size === 0) break;

    for (const colisao of colisoes) {
      codigosUsados.add(colisao);
    }
    for (const ticket of ticketsParaAtualizar) {
      if (colisoes.has(ticket.codigoBarras)) {
        const novo = gerarCodigoUnico(ticket.tipoLote, ticket.ordemEtapa);
        ticket.codigoBarras = novo.codigoBarras;
      }
    }
    for (const ticket of ticketsParaInserir) {
      if (colisoes.has(ticket.codigoBarras)) {
        const novo = gerarCodigoUnico(ticket.tipoLote, ticket.ordemEtapa);
        ticket.id = novo.id;
        ticket.codigoBarras = novo.codigoBarras;
      }
    }
  }

  if (ticketsParaAtualizar.length > 0) {
    const params: Record<string, string | string[]> = {
      ids: ticketsParaAtualizar.map((t) => t.id),
    };
    const casesSql = ticketsParaAtualizar
      .map((ticket, index) => {
        const idParam = `id_${index}`;
        const codeParam = `code_${index}`;
        params[idParam] = ticket.id;
        params[codeParam] = ticket.codigoBarras;
        return `WHEN :${idParam} THEN :${codeParam}`;
      })
      .join(' ');

    await ticketRepo
      .createQueryBuilder()
      .update(TicketSetor)
      .set({
        codigoBarras: () => `CASE id::text ${casesSql} ELSE codigo_barras END`,
      })
      .where('id IN (:...ids)', params)
      .execute();
  }

  if (ticketsParaInserir.length > 0) {
    await ticketRepo.createQueryBuilder()
      .insert()
      .values(ticketsParaInserir)
      .orIgnore()
      .execute();
  }
}

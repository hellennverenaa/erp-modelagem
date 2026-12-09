import { uploadDir } from '../config/uploads';
import { AppDataSource } from '../config/database';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Rastreamento, TipoLote } from '../entities/Rastreamento';
import { Checklist } from '../entities/Checklist';
import { OcorrenciaProducao, TipoOcorrencia } from '../entities/OcorrenciaProducao';
import { Inspecao } from '../entities/Inspecao';
import { DossieModelo, DossieStatus } from '../entities/DossieModelo';
import { AuditLog } from '../entities/AuditLog';
import { EventoTransferencia } from '../entities/EventoTransferencia';
import { AprovacaoFinal, ResultadoAprovacao } from '../entities/AprovacaoFinal';
import { Divergencia } from '../entities/Divergencia';
import { Retrabalho } from '../entities/Retrabalho';
import { Anexo } from '../entities/Anexo';
import { In } from 'typeorm';
import { PuppeteerService } from './puppeteer.service';
import path from 'path';
import fs from 'fs';
import { logger } from '../config/logger';
import { documentosQueueService } from '../queues/documentos.queue';
import { calcularTempoLiquidoSlaMin } from './tracking-state-machine.service';

const tiposOcorrenciaLegiveis: Partial<Record<TipoOcorrencia, string>> = {
  [TipoOcorrencia.LIBERACAO_PARCIAL]: 'Liberação parcial',
  [TipoOcorrencia.AGUARDANDO_RESPOSTA_SUL]: 'Aguardando resposta do Sul',
  [TipoOcorrencia.GARGALO_MAQUINA]: 'Gargalo de máquina',
  [TipoOcorrencia.FALTA_MATERIAL]: 'Falta de material',
  [TipoOcorrencia.PROBLEMA_QUALIDADE]: 'Problema de qualidade',
  [TipoOcorrencia.BLOQUEIO_PROCESSO]: 'Bloqueio de processo',
  [TipoOcorrencia.ACIDENTE_TRABALHO]: 'Acidente de trabalho',
  [TipoOcorrencia.OUTRO]: 'Outro',
};

const resultadosAprovacaoLegiveis: Record<string, string> = {
  [ResultadoAprovacao.APROVADO]: 'Aprovado para Produção',
  [ResultadoAprovacao.APROVADO_CONCESSAO]: 'Aprovado com Concessão',
  [ResultadoAprovacao.REPROVADO]: 'Reprovado (Retrabalho)',
};

const tiposLoteLegiveis: Record<string, string> = {
  [TipoLote.CAIXA_TESTE]: 'Caixa Teste',
  [TipoLote.LOTE_PRINCIPAL]: 'Lote Principal',
};

export interface DossieAnexoInline {
  nomeArquivo: string;
  dataUri: string | null;
  tipoMime: string;
}

export interface DossieHtmlExtras {
  aprovacoesFinais?: AprovacaoFinal[];
  divergencias?: Divergencia[];
  retrabalhos?: Retrabalho[];
  anexosPorEntidade?: Record<string, DossieAnexoInline[]>;
}

function escaparHtml(valor: unknown): string {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatarSla(minutos: unknown): string {
  const valor = Number(minutos);
  if (!Number.isFinite(valor)) return '—';
  if (valor >= 1440 && valor % 1440 === 0) return `${valor / 1440} dia(s)`;
  if (valor >= 60 && valor % 60 === 0) return `${valor / 60} h`;
  return `${valor} min`;
}

function formatarDuracao(minutos: number | null | undefined): string {
  if (minutos === null || minutos === undefined || !Number.isFinite(Number(minutos))) return '—';
  const total = Math.max(0, Math.round(Number(minutos)));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

function formatarDataHora(valor: Date | string | null | undefined): string {
  if (!valor) return '—';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR');
}

function resolverSlaAlvoEtapa(testOrder: OrdemTeste, setorId: string): number | null {
  const slaOrdem = testOrder.slasPorSetor?.[setorId];
  if (typeof slaOrdem === 'number' && Number.isFinite(slaOrdem) && slaOrdem > 0) {
    return slaOrdem;
  }
  const slaSnap = testOrder.rotaSnapshot?.slasPorSetor?.[setorId];
  if (typeof slaSnap === 'number' && Number.isFinite(slaSnap) && slaSnap > 0) {
    return slaSnap;
  }
  const rota = testOrder.modelo?.rotas?.find((r) => r.setorId === setorId);
  if (rota && typeof rota.slaAlvoMin === 'number' && rota.slaAlvoMin > 0) {
    return rota.slaAlvoMin;
  }
  return null;
}

function calcularPausaOcorrenciaMin(oc: OcorrenciaProducao): number | null {
  if (!oc.interrompeSla || !oc.dataOcorrencia) return null;
  const inicio = new Date(oc.dataOcorrencia).getTime();
  const fim = oc.dataResolucao ? new Date(oc.dataResolucao).getTime() : Date.now();
  if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim <= inicio) return 0;
  return Math.floor((fim - inicio) / 60_000);
}

function lerAnexoComoDataUri(anexo: Anexo): string | null {
  try {
    if (!anexo.tipoMime?.startsWith('image/')) {
      return null;
    }
    const nomeArquivoSeguro = path.basename(anexo.caminhoArquivo || '');
    if (!nomeArquivoSeguro) return null;
    const caminhoResolvido = path.resolve(uploadDir, nomeArquivoSeguro);
    const uploadDirResolvido = path.resolve(uploadDir);
    if (!caminhoResolvido.startsWith(uploadDirResolvido + path.sep) && caminhoResolvido !== uploadDirResolvido) {
      return null;
    }
    if (!fs.existsSync(caminhoResolvido)) {
      return null;
    }
    const stat = fs.statSync(caminhoResolvido);
    if (stat.size > 10 * 1024 * 1024) {
      return null;
    }
    const base64 = fs.readFileSync(caminhoResolvido).toString('base64');
    return `data:${anexo.tipoMime};base64,${base64}`;
  } catch {
    return null;
  }
}

function renderEvidenciasHtml(anexos: DossieAnexoInline[] | undefined): string {
  if (!anexos || anexos.length === 0) return '';
  const itens = anexos
    .map((anexo) => {
      if (anexo.dataUri) {
        return `
          <div class="evidencia-card">
            <img src="${anexo.dataUri}" alt="${escaparHtml(anexo.nomeArquivo)}" />
            <span>${escaparHtml(anexo.nomeArquivo)}</span>
          </div>
        `;
      }
      return `<span class="evidencia-tag">${escaparHtml(anexo.nomeArquivo)}</span>`;
    })
    .join('');
  return `<div class="evidencias-grid">${itens}</div>`;
}

/**
 * Monta o HTML com os dados consolidados do teste para renderização no PDF
 */
export function generateDossieHtml(
  testOrder: OrdemTeste,
  rastreamentos: Rastreamento[],
  checklists: Checklist[],
  ocorrencias: OcorrenciaProducao[],
  inspecoes: Inspecao[],
  auditoriaConfiguracao: AuditLog[],
  eventosTransferencia: EventoTransferencia[] = [],
  extras: DossieHtmlExtras = {},
): string {
  const aprovacoesFinais = extras.aprovacoesFinais ?? [];
  const divergencias = extras.divergencias ?? [];
  const retrabalhos = extras.retrabalhos ?? [];
  const anexosPorEntidade = extras.anexosPorEntidade ?? {};
  const ultimoVeredito = aprovacoesFinais[0] ?? null;

  const liberacaoTexto = testOrder.liberadoProducao ? 'Liberado para Produção' : 'Não Liberado';
  const vereditoResumo = ultimoVeredito
    ? `${resultadosAprovacaoLegiveis[ultimoVeredito.resultado] ?? ultimoVeredito.resultado} — ${
        ultimoVeredito.aprovador?.nomeCompleto || ultimoVeredito.aprovador?.usuario || 'Gerência de Modelagem'
      } (${formatarDataHora(ultimoVeredito.dataAprovacao)})`
    : 'Aguardando veredito final';

  // Capa e identificação
  const capHtml = `
    <div class="section capa">
      <div class="capa-badge-row">
        <span class="capa-tag">DOSSIÊ TÉCNICO DE MODELAGEM</span>
        <span class="capa-status">${escaparHtml(testOrder.status)}</span>
      </div>
      <h1>RELATÓRIO FINAL DA ORDEM DE TESTE</h1>
      <h2>OP ${escaparHtml(testOrder.codigoBarras)} · ${escaparHtml(testOrder.modelo?.nome || 'Modelo N/A')}</h2>
      <hr/>
      <table class="info-table">
        <tr>
          <td><strong>Modelo:</strong> ${escaparHtml(testOrder.modelo?.nome || 'N/A')}</td>
          <td><strong>Código Produto:</strong> ${escaparHtml(testOrder.modelo?.codigoProduto || 'N/A')}</td>
        </tr>
        <tr>
          <td><strong>Marca:</strong> ${escaparHtml(testOrder.modelo?.marca?.nome || 'N/A')}</td>
          <td><strong>Planta:</strong> ${escaparHtml(testOrder.planta?.nome || 'N/A')}</td>
        </tr>
        <tr>
          <td><strong>Prioridade PCP:</strong> ${escaparHtml(testOrder.prioridadePcp || 'N/A')}</td>
          <td><strong>Caixa Teste:</strong> ${testOrder.possuiCaixaTeste ? 'Sim' : 'Não'}</td>
        </tr>
        <tr>
          <td><strong>Data Início:</strong> ${formatarDataHora(testOrder.dataInicio)}</td>
          <td><strong>Data Fim Real:</strong> ${formatarDataHora(testOrder.dataFimReal)}</td>
        </tr>
        <tr>
          <td><strong>Liberação Produção:</strong> ${escaparHtml(liberacaoTexto)}</td>
          <td><strong>Veredito Gerência:</strong> ${escaparHtml(vereditoResumo)}</td>
        </tr>
      </table>
      ${
        ultimoVeredito?.justificativa
          ? `<div class="veredito-box"><strong>Justificativa / Parecer Final:</strong> ${escaparHtml(ultimoVeredito.justificativa)}</div>`
          : ''
      }
      ${testOrder.observacoes ? `<p class="obs-ordem"><strong>Observações da Ordem:</strong> ${escaparHtml(testOrder.observacoes)}</p>` : ''}
    </div>
  `;

  // 1. Linha do tempo completa (Caixa Teste e Lote Principal)
  const rastRows = rastreamentos
    .map((r) => {
      const duracaoBruta = Number(r.tempoPermanenciaMin);
      const pausaMin = Math.min(
        Number.isFinite(duracaoBruta) ? Math.max(0, duracaoBruta) : 0,
        Math.max(0, Number(r.tempoPausadoMin ?? 0)),
      );
      const duracaoLiquida =
        r.tempoPermanenciaMin !== null && r.tempoPermanenciaMin !== undefined
          ? calcularTempoLiquidoSlaMin(duracaoBruta, pausaMin)
          : null;
      const slaAlvoMin = resolverSlaAlvoEtapa(testOrder, r.setorId);

      let statusPrazo = 'Em Processo';
      if (r.dataSaida) {
        if (slaAlvoMin && duracaoLiquida !== null) {
          statusPrazo = duracaoLiquida <= slaAlvoMin ? 'No Prazo' : `Atrasado (+${duracaoLiquida - slaAlvoMin} min)`;
        } else {
          statusPrazo = 'Concluído';
        }
      }

      const responsavelEntrada = r.operadorEntrada?.nomeCompleto || r.operadorEntrada?.usuario || '—';
      const responsavelSaida = r.operadorSaida?.nomeCompleto || r.operadorSaida?.usuario || '—';
      const responsaveis =
        responsavelEntrada === responsavelSaida
          ? responsavelEntrada
          : `Ent: ${responsavelEntrada}<br/>Saí: ${responsavelSaida}`;

      const duracaoTexto =
        duracaoLiquida !== null
          ? `${formatarDuracao(duracaoLiquida)}${pausaMin > 0 ? `<br/><span class="muted">(Pausa SLA: ${formatarDuracao(pausaMin)})</span>` : ''}`
          : '—';

      return `
        <tr>
          <td>${escaparHtml(r.setor?.nome || 'N/A')}</td>
          <td>${escaparHtml(tiposLoteLegiveis[r.tipoLote] ?? r.tipoLote)}</td>
          <td>${responsaveis}</td>
          <td>${formatarDataHora(r.dataEntrada)}</td>
          <td>${r.dataSaida ? formatarDataHora(r.dataSaida) : 'Em Processo'}</td>
          <td>${duracaoTexto}</td>
          <td>${slaAlvoMin ? escaparHtml(formatarSla(slaAlvoMin)) : '—'}</td>
          <td>${escaparHtml(statusPrazo)} · <span class="muted">${escaparHtml(r.status)}</span></td>
        </tr>
      `;
    })
    .join('');

  const rastHtml = `
    <div class="section">
      <h3>1. Linha do Tempo de Produção Executada</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th>Setor</th>
            <th>Lote</th>
            <th>Responsável</th>
            <th>Entrada</th>
            <th>Saída</th>
            <th>Duração Real</th>
            <th>SLA Alvo</th>
            <th>Prazo / Status</th>
          </tr>
        </thead>
        <tbody>
          ${rastRows.length ? rastRows : '<tr><td colspan="8" style="text-align:center;">Nenhum rastreamento registrado.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  // 2. Checklists históricos
  const chkHtml = checklists
    .map((c) => {
      const itemRows = c.itens
        .map(
          (it) => `
          <tr>
            <td>${escaparHtml(it.templateItem?.descricao || it.descricaoAvulsa || 'Item Avulso')}</td>
            <td style="text-align: center;">${it.conforme ? 'Conforme' : 'Não Conforme'}</td>
            <td>${escaparHtml(it.valorResposta || '-')}</td>
            <td>${escaparHtml(it.observacao || '-')}</td>
          </tr>
        `,
        )
        .join('');
      return `
        <div class="checklist-box">
          <h4>Setor: ${escaparHtml(c.setor?.nome || 'N/A')} (Preenchido por: ${escaparHtml(c.preenchidoPor?.nomeCompleto || 'N/A')})</h4>
          <p><strong>Status:</strong> ${escaparHtml(c.status)} | <strong>Data:</strong> ${formatarDataHora(c.dataPreenchimento)}</p>
          <table class="data-table">
            <thead>
              <tr>
                <th>Item de Verificação</th>
                <th style="width: 110px; text-align: center;">Resultado</th>
                <th>Resposta</th>
                <th>Observação</th>
              </tr>
            </thead>
            <tbody>
              ${itemRows.length ? itemRows : '<tr><td colspan="4" style="text-align:center;">Nenhum item respondido.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    })
    .join('');

  const checklistsHtml = `
    <div class="section">
      <h3>2. Checklists Históricos de Conferência</h3>
      ${chkHtml.length ? chkHtml : '<p class="empty-note">Nenhum checklist preenchido para esta ordem.</p>'}
    </div>
  `;

  // 3. Ocorrências e Gargalos (com peças afetadas, pausa de SLA e evidências)
  const ocRows = ocorrencias
    .map((o) => {
      const pecasHtml =
        Array.isArray(o.pecasAfetadas) && o.pecasAfetadas.length > 0
          ? `<div class="sub-info"><strong>Peças afetadas:</strong> ${o.pecasAfetadas
              .map((p) => escaparHtml(p.numero ? `${p.numero} - ${p.nome}` : p.nome))
              .join(', ')}</div>`
          : '';
      const pausaMin = calcularPausaOcorrenciaMin(o);
      const pausaTexto = o.interrompeSla ? `Sim (${formatarDuracao(pausaMin)})` : 'Não';
      const evidenciasHtml = renderEvidenciasHtml(anexosPorEntidade[`ocorrencias_producao:${o.id}`]);

      return `
        <tr>
          <td>${escaparHtml(o.setor?.nome || 'N/A')}</td>
          <td>
            <strong>${escaparHtml(o.titulo)}</strong><br/>
            ${escaparHtml(o.descricao)}
            ${pecasHtml}
            ${evidenciasHtml}
          </td>
          <td>${escaparHtml(tiposOcorrenciaLegiveis[o.tipoOcorrencia] ?? o.tipoOcorrencia)}</td>
          <td>${escaparHtml(o.gravidade)}</td>
          <td>${escaparHtml(pausaTexto)}</td>
          <td>${escaparHtml(o.status)}</td>
          <td>${formatarDataHora(o.dataOcorrencia)}</td>
          <td>${formatarDataHora(o.dataResolucao)}</td>
        </tr>
      `;
    })
    .join('');

  const ocorrenciasHtml = `
    <div class="section">
      <h3>3. Ocorrências, Peças Afetadas e Evidências</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th>Setor</th>
            <th>Evento / Peças / Evidências</th>
            <th>Tipo</th>
            <th>Gravidade</th>
            <th>Pausa SLA</th>
            <th>Status</th>
            <th>Data Ocorrência</th>
            <th>Data Resolução</th>
          </tr>
        </thead>
        <tbody>
          ${ocRows.length ? ocRows : '<tr><td colspan="8" style="text-align:center;">Nenhuma ocorrência registrada.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  // 4. Qualidade: Inspeções, Divergências e Retrabalhos Cirúrgicos
  const inspRows = inspecoes
    .map((i) => {
      const evidenciasHtml = renderEvidenciasHtml(anexosPorEntidade[`inspecoes:${i.id}`]);
      return `
        <tr>
          <td>${escaparHtml(i.setor?.nome || 'N/A')}</td>
          <td>${escaparHtml(i.tipoInspecao)}</td>
          <td>${escaparHtml(tiposLoteLegiveis[i.tipoLote] ?? i.tipoLote)}</td>
          <td style="font-weight: 700; color: ${i.resultado === 'REPROVADO' ? '#991b1b' : '#1e3a8a'};">${escaparHtml(i.resultado)}</td>
          <td>${escaparHtml(i.inspetor?.nomeCompleto || 'N/A')}</td>
          <td>${formatarDataHora(i.dataInspecao)}</td>
          <td>${escaparHtml(i.observacoes || '-')}${evidenciasHtml}</td>
        </tr>
      `;
    })
    .join('');

  const divRows = divergencias
    .map(
      (d) => `
      <tr>
        <td>${escaparHtml(d.setor?.nome || d.setorId)}</td>
        <td>${escaparHtml(d.peca?.nome || 'Lote Geral')}</td>
        <td>${escaparHtml(d.tipoDivergencia)} (${escaparHtml(d.gravidade)})</td>
        <td>${escaparHtml(d.descricao)}</td>
        <td>${d.resolvido ? `Resolvida (${formatarDataHora(d.dataResolucao)})` : 'Aberta'}</td>
      </tr>
    `,
    )
    .join('');

  const retRows = retrabalhos
    .map((ret) => {
      const origem = ret.setorOrigem?.nome || ret.setorOrigemId;
      const destino = ret.setorDestino?.nome || ret.setorDestinoId;
      return `
        <tr>
          <td>${escaparHtml(origem)} → ${escaparHtml(destino)}</td>
          <td>${escaparHtml(ret.peca?.nome || 'N/A')}</td>
          <td>${escaparHtml(ret.descricao)}</td>
          <td>${escaparHtml(ret.responsavel?.nomeCompleto || 'N/A')}</td>
          <td>${escaparHtml(ret.status)}</td>
          <td>${formatarDataHora(ret.dataInicio)} / ${formatarDataHora(ret.dataFim)}</td>
        </tr>
      `;
    })
    .join('');

  const inspecoesHtml = `
    <div class="section">
      <h3>4. Qualidade: Inspeções, Divergências e Retrabalhos Cirúrgicos</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th>Setor</th>
            <th>Tipo Inspeção</th>
            <th>Lote</th>
            <th>Resultado</th>
            <th>Inspetor</th>
            <th>Data Inspeção</th>
            <th>Observações / Evidências</th>
          </tr>
        </thead>
        <tbody>
          ${inspRows.length ? inspRows : '<tr><td colspan="7" style="text-align:center;">Nenhuma inspeção de qualidade registrada.</td></tr>'}
        </tbody>
      </table>
      ${
        divRows.length
          ? `
        <h4>Divergências Registradas</h4>
        <table class="data-table">
          <thead>
            <tr>
              <th>Setor</th>
              <th>Peça</th>
              <th>Tipo / Gravidade</th>
              <th>Descrição</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${divRows}</tbody>
        </table>
      `
          : ''
      }
      ${
        retRows.length
          ? `
        <h4>Retrabalhos Cirúrgicos</h4>
        <table class="data-table">
          <thead>
            <tr>
              <th>Origem → Retorno</th>
              <th>Peça</th>
              <th>Motivo</th>
              <th>Responsável</th>
              <th>Status</th>
              <th>Início / Conclusão</th>
            </tr>
          </thead>
          <tbody>${retRows}</tbody>
        </table>
      `
          : ''
      }
    </div>
  `;

  const nomesSetores = new Map<string, string>(
    (testOrder.modelo?.rotas || []).map((rota) => [rota.setorId, rota.setor?.nome || rota.setorId] as const),
  );
  const auditoriaRows = auditoriaConfiguracao
    .map((log) => {
      const anteriores = log.dadosAnteriores || {};
      const novos = log.dadosNovos || {};
      let detalhes = 'Alteração de configuração';

      if (log.acao === 'PECA_REMANEJADA') {
        const nomePeca = novos.pecaNome || anteriores.pecaNome || 'Peça';
        const maquinaAnterior = anteriores.maquinaNome || 'Sem máquina';
        const maquinaNova = novos.maquinaNome || 'Sem máquina';
        detalhes = `Peça <strong>${escaparHtml(nomePeca)}</strong>: ${escaparHtml(maquinaAnterior)} → ${escaparHtml(maquinaNova)}`;
      } else if (log.acao === 'SLA_ALTERADO') {
        const chaves = [...new Set([...Object.keys(anteriores), ...Object.keys(novos)])].filter((chave) => chave !== 'default');
        detalhes = chaves.length
          ? `<ul>${chaves
              .map((chave) => {
                const nomeSetor = nomesSetores.get(chave) || chave;
                const slaAnterior = formatarSla(anteriores[chave] ?? 0);
                const slaNovo = formatarSla(novos[chave] ?? 0);
                return `<li><strong>${escaparHtml(nomeSetor)}</strong>: ${escaparHtml(slaAnterior)} → ${escaparHtml(slaNovo)}</li>`;
              })
              .join('')}</ul>`
          : 'Alteração de SLA';
      } else if (log.acao === 'SETOR_REABERTO_FLUXO_PARCIAL') {
        const nomeSetor = nomesSetores.get(String(novos.setorId || '')) || String(novos.setorNome || novos.setorId || 'Setor');
        const justificativa = String(novos.justificativa || 'Sem justificativa');
        detalhes = `Setor <strong>${escaparHtml(nomeSetor)}</strong> reaberto (${escaparHtml(novos.tipoLote || '')}): ${escaparHtml(justificativa)}`;
      }

      const tipo =
        log.acao === 'PECA_REMANEJADA'
          ? 'Remanejamento'
          : log.acao === 'SETOR_REABERTO_FLUXO_PARCIAL'
            ? 'Reabertura controlada'
            : 'SLA alterado';
      const operador = log.usuario?.nomeCompleto || log.usuario?.usuario || 'Sistema';
      return `
        <tr>
          <td>${formatarDataHora(log.createdAt)}</td>
          <td>${escaparHtml(operador)}</td>
          <td>${tipo}</td>
          <td>${detalhes}</td>
        </tr>
      `;
    })
    .join('');

  const auditoriaConfiguracaoHtml = `
    <div class="section">
      <h3>5. Histórico de Configurações e Remanejamentos</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th>Data</th>
            <th>Operador</th>
            <th>Evento</th>
            <th>Detalhes</th>
          </tr>
        </thead>
        <tbody>
          ${auditoriaRows || '<tr><td colspan="4" style="text-align:center;">Nenhuma alteração de SLA ou remanejamento registrado.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  const transferenciasRows = eventosTransferencia
    .map((tx) => {
      const origemNome = tx.setorOrigem?.nome || tx.setorOrigemId;
      const destinoNome = tx.setorDestino?.nome || tx.setorDestinoId;
      const trajeto =
        tx.setorOrigemId === tx.setorDestinoId
          ? `${escaparHtml(destinoNome)} (Conclusão final)`
          : `${escaparHtml(origemNome)} → ${escaparHtml(destinoNome)}`;
      const operadorNome = tx.operador?.nomeCompleto || tx.operador?.usuario || 'Sistema';
      return `
        <tr>
          <td>${formatarDataHora(tx.createdAt)}</td>
          <td>${trajeto}</td>
          <td>${escaparHtml(tx.tipoLote)}</td>
          <td><strong>${escaparHtml(tx.declaracao)}</strong></td>
          <td>${escaparHtml(operadorNome)}</td>
          <td>${tx.observacao ? escaparHtml(tx.observacao) : '—'}</td>
        </tr>
      `;
    })
    .join('');

  const transferenciasHtml = `
    <div class="section">
      <h3>6. Transferências de Fluxo (Parcial / Final)</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th>Data</th>
            <th>Origem → Destino</th>
            <th>Lote</th>
            <th>Declaração</th>
            <th>Operador</th>
            <th>Justificativa / Observação</th>
          </tr>
        </thead>
        <tbody>
          ${transferenciasRows || '<tr><td colspan="6" style="text-align:center;">Nenhuma transferência de fluxo parcial/final registrada.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body {
          font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
          color: #0f172a;
          line-height: 1.45;
          font-size: 10.5px;
          margin: 24px;
          background: #ffffff;
        }
        h1, h2, h3, h4 {
          color: #1e3a8a;
          margin-top: 0;
        }
        h1 {
          font-size: 18px;
          margin: 8px 0 4px 0;
          letter-spacing: 0.02em;
        }
        h2 {
          font-size: 12.5px;
          color: #334155;
          font-weight: 600;
          margin-bottom: 14px;
        }
        h3 {
          font-size: 12px;
          border-bottom: 2px solid #1d4ed8;
          padding-bottom: 4px;
          margin-top: 20px;
          margin-bottom: 10px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        h4 {
          font-size: 11px;
          margin: 12px 0 6px 0;
          color: #1d4ed8;
        }
        hr {
          border: 0;
          border-top: 1px solid #cbd5e1;
          margin: 12px 0;
        }
        .section {
          margin-bottom: 18px;
        }
        .capa {
          border: 1.5px solid #1d4ed8;
          padding: 18px 20px;
          border-radius: 6px;
          background-color: #f8fafc;
          margin-bottom: 22px;
          page-break-inside: avoid;
        }
        .capa-badge-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 6px;
        }
        .capa-tag {
          font-size: 9px;
          font-weight: 700;
          letter-spacing: 0.08em;
          color: #1d4ed8;
        }
        .capa-status {
          font-size: 9px;
          font-weight: 700;
          padding: 2px 8px;
          border-radius: 999px;
          background: #dbeafe;
          color: #1e3a8a;
          border: 1px solid #bfdbfe;
        }
        .info-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 10px;
        }
        .info-table td {
          padding: 4px 6px;
          font-size: 10.5px;
          width: 50%;
          color: #1e293b;
        }
        .veredito-box {
          margin-top: 8px;
          padding: 8px 10px;
          border-left: 3px solid #1d4ed8;
          background: #eff6ff;
          color: #1e3a8a;
          font-size: 10px;
        }
        .obs-ordem {
          margin: 8px 0 0 0;
          font-size: 10px;
          color: #334155;
        }
        .data-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 6px;
          margin-bottom: 10px;
        }
        .data-table th, .data-table td {
          border: 1px solid #cbd5e1;
          padding: 6px 7px;
          text-align: left;
          vertical-align: top;
        }
        .data-table th {
          background-color: #1e3a8a;
          color: #ffffff;
          font-weight: 700;
          font-size: 9.5px;
          text-transform: uppercase;
        }
        .data-table tr:nth-child(even) {
          background-color: #f8fafc;
        }
        .sub-info {
          margin-top: 4px;
          font-size: 9.5px;
          color: #334155;
        }
        .muted {
          color: #64748b;
          font-size: 9px;
        }
        .empty-note {
          color: #64748b;
          font-size: 10px;
        }
        .evidencias-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: 6px;
        }
        .evidencia-card {
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          padding: 3px;
          background: #ffffff;
          max-width: 110px;
          text-align: center;
        }
        .evidencia-card img {
          max-width: 100px;
          max-height: 70px;
          display: block;
          margin: 0 auto 2px auto;
          object-fit: cover;
        }
        .evidencia-card span {
          display: block;
          font-size: 8px;
          color: #475569;
          word-break: break-all;
        }
        .evidencia-tag {
          display: inline-block;
          padding: 2px 6px;
          border-radius: 4px;
          background: #f1f5f9;
          border: 1px solid #cbd5e1;
          font-size: 8.5px;
          color: #334155;
        }
        .checklist-box {
          margin-bottom: 12px;
          padding: 8px 10px;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          background: #ffffff;
          page-break-inside: avoid;
        }
        .checklist-box p {
          margin: 0 0 6px 0;
          font-size: 9.5px;
          color: #475569;
        }
        .footer-note {
          text-align: center;
          font-size: 9px;
          color: #64748b;
          margin-top: 28px;
          border-top: 1px solid #cbd5e1;
          padding-top: 8px;
        }
      </style>
    </head>
    <body>
      ${capHtml}
      ${rastHtml}
      ${checklistsHtml}
      ${ocorrenciasHtml}
      ${inspecoesHtml}
      ${auditoriaConfiguracaoHtml}
      ${transferenciasHtml}
      <div class="footer-note">
        ERP Dass de Modelagem de Calçados — Dossiê Técnico Consolidado da Ordem de Teste.
      </div>
    </body>
    </html>
  `;
}

/**
 * Coleta os dados do banco e aciona o Puppeteer para converter em PDF de forma offline
 */
export async function processarGeracaoDossie(dossieId: string): Promise<void> {
  const dossieRepo = AppDataSource.getRepository(DossieModelo);
  const checklistRepo = AppDataSource.getRepository(Checklist);
  const occurrenceRepo = AppDataSource.getRepository(OcorrenciaProducao);
  const inspecaoRepo = AppDataSource.getRepository(Inspecao);
  const trackingRepo = AppDataSource.getRepository(Rastreamento);
  const auditRepo = AppDataSource.getRepository(AuditLog);
  const transferenciaRepo = AppDataSource.getRepository(EventoTransferencia);
  const aprovacaoRepo = AppDataSource.getRepository(AprovacaoFinal);
  const divergenciaRepo = AppDataSource.getRepository(Divergencia);
  const retrabalhoRepo = AppDataSource.getRepository(Retrabalho);
  const anexoRepo = AppDataSource.getRepository(Anexo);

  const startTime = Date.now();

  try {
    // 1. Busca o registro do Dossiê no banco
    const dossie = await dossieRepo.findOne({
      where: { id: dossieId },
      relations: {
        ordemTeste: { planta: true, modelo: { marca: true, rotas: { setor: true } } },
      },
    });

    if (!dossie) {
      logger.error({ dossieId }, `[DossieService] Dossiê com ID ${dossieId} não encontrado.`);
      return;
    }

    const { ordemTesteId } = dossie;
    const testOrder = dossie.ordemTeste;

    // 2. Coleta dados consolidados no banco de dados local em paralelo
    const [
      rastreamentos,
      checklists,
      ocorrencias,
      inspecoes,
      auditoriaConfiguracao,
      eventosTransferencia,
      aprovacoesFinais,
      divergencias,
      retrabalhos,
    ] = await Promise.all([
      trackingRepo.find({
        where: { ordemTesteId },
        relations: { setor: true, operadorEntrada: true, operadorSaida: true, estacao: true },
        order: { dataEntrada: 'ASC' },
      }),
      checklistRepo.find({
        where: { ordemTesteId },
        relations: { itens: { templateItem: true }, setor: true, preenchidoPor: true },
        order: { dataPreenchimento: 'ASC' },
      }),
      occurrenceRepo.find({
        where: { ordemTesteId },
        relations: { setor: true, reportadoPor: true },
        order: { dataOcorrencia: 'ASC' },
      }),
      inspecaoRepo.find({
        where: { ordemTesteId },
        relations: { setor: true, inspetor: true },
        order: { dataInspecao: 'ASC' },
      }),
      auditRepo.find({
        where: {
          entidadeTipo: 'ordens_teste',
          entidadeId: ordemTesteId,
          acao: In(['SLA_ALTERADO', 'PECA_REMANEJADA', 'SETOR_REABERTO_FLUXO_PARCIAL']),
        },
        relations: { usuario: true },
        order: { createdAt: 'ASC' },
      }),
      transferenciaRepo.find({
        where: { ordemTesteId },
        relations: { setorOrigem: true, setorDestino: true, operador: true },
        order: { createdAt: 'ASC' },
      }),
      aprovacaoRepo.find({
        where: { ordemTesteId },
        relations: { aprovador: true },
        order: { dataAprovacao: 'DESC', createdAt: 'DESC' },
      }),
      divergenciaRepo.find({
        where: { ordemTesteId },
        relations: { setor: true, peca: true, reportadoPor: true },
        order: { createdAt: 'ASC' },
      }),
      retrabalhoRepo.find({
        where: { ordemTesteId },
        relations: { setorOrigem: true, setorDestino: true, peca: true, responsavel: true },
        order: { createdAt: 'ASC' },
      }),
    ]);

    const ocorrenciaIds = ocorrencias.map((o) => o.id);
    const inspecaoIds = inspecoes.map((i) => i.id);
    const anexosQueries: Promise<Anexo[]>[] = [];

    if (ocorrenciaIds.length > 0) {
      anexosQueries.push(
        anexoRepo.find({
          where: { entidadeTipo: 'ocorrencias_producao', entidadeId: In(ocorrenciaIds) },
          order: { createdAt: 'ASC' },
        }),
      );
    }
    if (inspecaoIds.length > 0) {
      anexosQueries.push(
        anexoRepo.find({
          where: { entidadeTipo: 'inspecoes', entidadeId: In(inspecaoIds) },
          order: { createdAt: 'ASC' },
        }),
      );
    }

    const anexosLista = (await Promise.all(anexosQueries)).flat();
    const anexosPorEntidade: Record<string, DossieAnexoInline[]> = {};
    for (const anexo of anexosLista) {
      const chave = `${anexo.entidadeTipo}:${anexo.entidadeId}`;
      if (!anexosPorEntidade[chave]) {
        anexosPorEntidade[chave] = [];
      }
      anexosPorEntidade[chave].push({
        nomeArquivo: anexo.nomeArquivo,
        tipoMime: anexo.tipoMime,
        dataUri: lerAnexoComoDataUri(anexo),
      });
    }

    // 3. Garante diretório de saída local
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const fileName = `dossie_${ordemTesteId}.pdf`;
    const fullPath = path.join(uploadDir, fileName);

    // 4. Cria HTML com Template Literals (100% offline, sem URLs externas)
    const htmlContent = generateDossieHtml(
      testOrder,
      rastreamentos,
      checklists,
      ocorrencias,
      inspecoes,
      auditoriaConfiguracao,
      eventosTransferencia,
      {
        aprovacoesFinais,
        divergencias,
        retrabalhos,
        anexosPorEntidade,
      },
    );

    // 5. Executa Puppeteer para converter HTML -> PDF reutilizando a instância compartilhada
    const pdfBuffer = await PuppeteerService.renderPdf(
      htmlContent,
      {
        format: 'A4',
        margin: {
          top: '16mm',
          bottom: '16mm',
          left: '14mm',
          right: '14mm',
        },
        printBackground: true,
      },
      'domcontentloaded',
    );

    fs.writeFileSync(fullPath, pdfBuffer);

    // 6. Calcula o tamanho do arquivo gerado
    const stats = fs.statSync(fullPath);
    const duration = Date.now() - startTime;

    // 7. Atualiza o registro do Dossiê para CONCLUIDO
    dossie.status = DossieStatus.CONCLUIDO;
    dossie.caminhoPdf = fullPath;
    dossie.tamanhoBytes = stats.size;
    dossie.geradoEm = new Date();
    dossie.metadadosCompilacao = {
      durationMs: duration,
      sectionsCount: 6,
      sectionsIncluded: [
        'capa',
        'rastreamentos',
        'checklists',
        'ocorrencias',
        'inspecoes_divergencias_retrabalhos',
        'transferencias',
      ],
    };

    await dossieRepo.save(dossie);
    logger.info({ dossieId, fullPath, size: stats.size }, '[DossieService] Dossiê gerado e concluído com sucesso.');
  } catch (error: any) {
    logger.error({ err: error, dossieId }, `[DossieService] Falha ao gerar dossiê para ID ${dossieId}:`);

    try {
      const dossie = await dossieRepo.findOne({ where: { id: dossieId } });
      if (dossie) {
        dossie.status = DossieStatus.ERRO;
        dossie.metadadosCompilacao = {
          error: error.message || String(error),
          durationMs: Date.now() - startTime,
        };
        await dossieRepo.save(dossie);
      }
    } catch (dbErr) {
      logger.error({ err: dbErr, dossieId }, '[DossieService] Erro ao salvar status de falha do dossiê no banco:');
    }
  }
}

/**
 * Wrapper assíncrono para acionar a geração de PDF em background via fila BullMQ / Worker
 */
export async function triggerGeracaoDossie(
  dossieId: string,
  options?: { ordemTesteId?: string; plantaId?: string; userId?: string; requestId?: string },
): Promise<string> {
  logger.info({ dossieId, options }, '[DossieService] Disparando geração do dossiê na fila de documentos.');
  return documentosQueueService.adicionarJobDossie(dossieId, options);
}

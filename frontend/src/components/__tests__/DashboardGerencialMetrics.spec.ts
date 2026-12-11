import { describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import DashboardGerencialMetrics from '../DashboardGerencialMetrics.vue'
import type { GargaloItem, KpiAData, KpiCData, KpiDData } from '../../types/dashboardGerencial'

function mountMetrics(props: Record<string, any> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const Wrapper = defineComponent({
    components: { DashboardGerencialMetrics },
    setup() {
      return { props }
    },
    template: `<DashboardGerencialMetrics v-bind="props" />`,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    container,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('DashboardGerencialMetrics', () => {
  it('renderiza sem erros com payload nulo, indefinido ou vazio', () => {
    const { container, unmount } = mountMetrics({
      kpiA: null,
      kpiB: null,
      kpiC: null,
      kpiD: null,
    })

    expect(container.textContent).toContain('WIP Total')
    expect(container.textContent).toContain('Lead Time · Caixa Teste')
    expect(container.textContent).toContain('Lead Time · Lote Principal')
    expect(container.textContent).toContain('Ainda não há modelos com Lote Principal em acompanhamento.')
    expect(container.textContent).toContain('Nenhuma ocorrência aberta no período e escopo selecionados.')
    expect(container.textContent).toContain('Aguardando registros de inspeção por setor')
    expect(container.textContent).toContain('Monitoramento estável')
    expect(container.querySelector('footer[aria-label="Detalhes do modelo selecionado"]')).toBeNull()
    expect(container.innerHTML).not.toContain('NaN')

    unmount()
  })

  it('renderiza sem erros com objetos parciais e campos undefined/NaN', () => {
    const { container, unmount } = mountMetrics({
      kpiA: {
        totalOrdensAtivas: undefined,
        mediaCaixaTeste: Number.NaN,
        mediaLotePrincipal: null,
        grafico: [
          null,
          {
            codigoBarras: undefined,
            tipoLote: undefined,
            leadTimeHoras: Number.NaN,
            modelo: undefined,
            marca: undefined,
            dataInicio: undefined,
          },
        ],
      },
      kpiB: [
        {
          id: undefined,
          titulo: undefined,
          descricao: undefined,
          gravidade: undefined,
          setor: undefined,
          planta: undefined,
          dataOcorrencia: undefined,
          fotos: undefined,
        },
      ],
      kpiC: {
        fpyGlobal: undefined,
        totalInspecoes: undefined,
        setores: undefined,
      },
      kpiD: {
        totalRetrabalhos: undefined,
        setores: undefined,
      },
    })

    expect(container.innerHTML).not.toContain('NaN')
    expect(container.textContent).toContain('Modelo não informado')
    expect(container.textContent).toContain('Ocorrência sem título')
    expect(container.textContent).toContain('Aguardando registros de inspeção por setor')

    unmount()
  })

  it('renderiza colunas verticais com tênis, escala suavizada para outliers e rodapé compacto ao clicar', async () => {
    const onAbrirGaleria = vi.fn()

    const kpiA: KpiAData = {
      totalOrdensAtivas: 42,
      mediaCaixaTeste: 6.5,
      mediaLotePrincipal: 18.25,
      grafico: [
        {
          codigoBarras: 'OP-001',
          tipoLote: 'LOTE_PRINCIPAL',
          leadTimeHoras: 120,
          modelo: 'Modelo Integração Esportiva Pro',
          marca: 'Nike',
          marcaCorHex: '#ef4444',
          dataInicio: '2026-11-28T10:00:00Z',
        },
        {
          codigoBarras: 'OP-002',
          tipoLote: 'LOTE_PRINCIPAL',
          leadTimeHoras: 9000,
          modelo: 'Fila Kr6 Speed Edition Modelo Nome Longo Completo',
          marca: 'Fila',
          marcaCorHex: '#2563eb',
          dataInicio: '2026-11-01T08:00:00Z',
        },
        {
          codigoBarras: 'OP-003',
          tipoLote: 'CAIXA_TESTE',
          leadTimeHoras: 0,
          modelo: 'Classic Trail Zero',
          marca: 'Outra',
          marcaCorHex: null,
          dataInicio: '2026-11-25T14:30:00Z',
        },
      ],
    }

    const kpiB: GargaloItem[] = [
      {
        id: 'oc-1',
        titulo: 'Atraso na costura',
        descricao: 'Falta de matriz na linha 2',
        tipoOcorrencia: 'GARGALO',
        gravidade: 'CRITICA',
        status: 'ABERTA',
        dataOcorrencia: '2026-11-30T12:00:00Z',
        setorId: 's-1',
        setor: 'Costura',
        plantaId: 'p-1',
        planta: 'Planta Sul',
        reportadoPor: 'Maria',
        interrompeSla: true,
        pecasAfetadas: [{ id: 'p-1', numero: '010', nome: 'GÁSPEA' }],
        totalFotos: 2,
        fotos: ['uploads/foto1.jpg', 'uploads/foto2.jpg'],
      },
    ]

    const kpiC: KpiCData = {
      fpyGlobal: 96.4,
      totalInspecoes: 120,
      setores: [
        {
          setorId: 's-1',
          setor: 'Costura',
          plantaId: 'p-1',
          planta: 'Planta Sul',
          totalInspecoes: 120,
          aprovadasPrimeira: 116,
          fpyPercentual: 96.4,
        },
      ],
    }

    const kpiD: KpiDData = {
      totalRetrabalhos: 3,
      setores: [
        {
          setorId: 's-2',
          setorOrigem: 'Montagem',
          plantaId: 'p-1',
          planta: 'Planta Sul',
          totalRetrabalhos: 3,
          tempoMedioMin: null,
          tiposDivergencia: 'Descolamento',
          percentualDoTotal: 100,
        },
      ],
    }

    const { container, unmount } = mountMetrics({
      kpiA,
      kpiB,
      kpiC,
      kpiD,
      formatHour: (v: number | null | undefined) => `${v ?? 0}h`,
      formatDate: (d: string) => (d ? '30/11/26' : '—'),
      'onAbrir-galeria': onAbrirGaleria,
    })

    expect(container.innerHTML).not.toContain('NaN')
    expect(container.textContent).toContain('42')
    expect(container.textContent).toContain('Modelo Integração Esportiva Pro')
    expect(container.textContent).toContain('Fila Kr6 Speed Edition Modelo Nome Longo Completo')

    const botoesColunas = container.querySelectorAll('ul[aria-label="Lead time por modelo"] button')
    expect(botoesColunas.length).toBe(3)

    // Cada coluna vertical possui o ícone do tênis e o nome do modelo com line-clamp-2
    const shoeIcons = container.querySelectorAll('ul[aria-label="Lead time por modelo"] .leadtime-shoe-icon') as NodeListOf<HTMLElement>
    expect(shoeIcons.length).toBe(3)
    expect(shoeIcons[0]?.style.color).toBe('#ef4444')
    expect(shoeIcons[1]?.style.color).toBe('#2563eb')
    expect(shoeIcons[2]?.style.color).toBe('#64748b')
    expect(botoesColunas[0]?.querySelector('p.line-clamp-2')).not.toBeNull()

    // Legenda superior reflete dinamicamente as marcas retornadas no gráfico
    const legendaContainer = container.querySelector('[aria-label="Legenda por marca"]')
    expect(legendaContainer?.textContent).toContain('Nike')
    expect(legendaContainer?.textContent).toContain('Fila')
    expect(legendaContainer?.textContent).toContain('Outra')
    const legendaSwatches = legendaContainer?.querySelectorAll('span.rounded-sm') as NodeListOf<HTMLElement>
    expect(legendaSwatches[0]?.style.backgroundColor).toBe('#ef4444')
    expect(legendaSwatches[1]?.style.backgroundColor).toBe('#2563eb')
    expect(legendaSwatches[2]?.style.backgroundColor).toBe('#64748b')

    // Escala suavizada mantém barra de 120h visível (>= 12%) mesmo diante do outlier de 9.000h
    const barras = container.querySelectorAll('ul[aria-label="Lead time por modelo"] .leadtime-bar') as NodeListOf<HTMLElement>
    expect(barras.length).toBe(3)
    expect(barras[0]?.style.background).toContain('#ef4444')
    expect(barras[1]?.style.background).toContain('#2563eb')
    expect(barras[2]?.style.background).toContain('#64748b')
    const altura120h = Number.parseFloat(barras[0]?.style.height || '0')
    const altura9000h = Number.parseFloat(barras[1]?.style.height || '0')
    const altura0h = Number.parseFloat(barras[2]?.style.height || '0')
    expect(altura120h).toBeGreaterThanOrEqual(12)
    expect(altura9000h).toBe(100)
    expect(altura0h).toBe(0)

    const footerSelecionado = container.querySelector('footer[aria-label="Detalhes do modelo selecionado"]')
    expect(footerSelecionado?.textContent).toContain('OP-001')
    expect(footerSelecionado?.className).toContain('bg-slate-50')
    expect(footerSelecionado?.className).toContain('border-slate-200')
    expect(footerSelecionado?.className).toContain('text-slate-700')
    expect(footerSelecionado?.className).not.toContain('bg-[#0f172a]')

    // Badges principais usam tags neutras/discretas sem pastel colorido
    const metricBadges = Array.from(container.querySelectorAll('section span')).filter((el) =>
      ['Em acompanhamento', 'Lote Piloto', 'Produção em Escala', 'Dentro da faixa', 'Outlier ativo', 'Na meta'].some((txt) =>
        el.textContent?.includes(txt),
      ),
    )
    expect(metricBadges.length).toBeGreaterThanOrEqual(5)
    for (const badge of metricBadges) {
      expect(badge.className).toContain('bg-slate-50')
      expect(badge.className).toContain('border-slate-200')
      expect(badge.className).not.toMatch(/bg-sky-50|bg-amber-50|bg-orange-50|bg-emerald-50/)
    }

    // Clica na segunda coluna (OP-002) e verifica fixação no rodapé
    botoesColunas[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(footerSelecionado?.textContent).toContain('OP-002')
    expect(footerSelecionado?.textContent).toContain('Fila Kr6 Speed Edition Modelo Nome Longo Completo')

    // Saúde operacional: badge de gravidade, SLA Pausado, peças afetadas, setor/planta, data e galeria
    expect(container.textContent).toContain('CRITICA')
    expect(container.textContent).toContain('SLA Pausado')
    expect(container.textContent).toContain('010 - GÁSPEA')
    expect(container.textContent).toContain('Costura · Planta Sul')
    expect(container.textContent).toContain('30/11/26')

    const btnGaleria = container.querySelector('button[aria-label*="fotos da ocorrência"]') as HTMLButtonElement | null
    expect(btnGaleria).not.toBeNull()
    btnGaleria?.click()
    expect(onAbrirGaleria).toHaveBeenCalledWith(['uploads/foto1.jpg', 'uploads/foto2.jpg'])

    // FPY e Retrabalho
    expect(container.textContent).toContain('96.4%')
    expect(container.textContent).toContain('Montagem · Planta Sul')
    expect(container.textContent).toContain('indisponível')

    unmount()
  })

  it('emite abrir-detalhe ao clicar em todos os 7 cards da Torre de Controle e isola o clique na galeria', async () => {
    const onAbrirDetalhe = vi.fn()
    const onAbrirGaleria = vi.fn()

    const kpiA: KpiAData = {
      totalOrdensAtivas: 2,
      mediaCaixaTeste: 4.5,
      mediaLotePrincipal: 12.0,
      grafico: [
        {
          ordemId: 'ord-1',
          codigoBarras: 'OP-100',
          tipoLote: 'LOTE_PRINCIPAL',
          leadTimeHoras: 12,
          modelo: 'Runner X',
          marca: 'Fila',
          marcaCorHex: '#2563eb',
          dataInicio: '2026-12-01T08:00:00Z',
          status: 'COSTURA',
          etapaAtual: 'Costura',
        },
      ],
      ordensAtivas: [
        {
          ordemId: 'ord-1',
          ordemCodigo: 'OP-100',
          modeloNome: 'Runner X',
          marcaNome: 'Fila',
          tipoLote: 'LOTE_PRINCIPAL',
          setorAtual: 'Costura',
          status: 'COSTURA',
          dataInicio: '2026-12-01T08:00:00Z',
        },
      ],
      lotesCaixaTeste: [
        {
          ordemId: 'ord-ct',
          ordemCodigo: 'OP-CT1',
          modeloNome: 'Runner X',
          marcaNome: 'Fila',
          leadTimeHoras: 4.5,
          dataInicio: '2026-12-01T08:00:00Z',
          dataFim: '2026-12-01T12:30:00Z',
        },
      ],
      lotesLotePrincipal: [
        {
          ordemId: 'ord-1',
          ordemCodigo: 'OP-100',
          modeloNome: 'Runner X',
          marcaNome: 'Fila',
          leadTimeHoras: 12,
          dataInicio: '2026-12-01T08:00:00Z',
          dataFim: null,
        },
      ],
    }

    const kpiB: GargaloItem[] = [
      {
        id: 'oc-1',
        ordemId: 'ord-1',
        ordemCodigo: 'OP-100',
        modeloNome: 'Runner X',
        marcaNome: 'Fila',
        titulo: 'Falta de componente',
        descricao: 'Aguardando reposição',
        tipoOcorrencia: 'FALTA_MATERIAL',
        gravidade: 'ALTA',
        status: 'ABERTA',
        dataOcorrencia: '2026-12-02T10:15:00Z',
        criadoEm: '2026-12-02T10:15:00Z',
        setorId: 's-1',
        setor: 'Costura',
        setorNome: 'Costura',
        plantaId: 'p-1',
        planta: 'Planta Sul',
        reportadoPor: 'Carlos',
        responsavelNome: 'Carlos',
        interrompeSla: true,
        pecasAfetadas: [],
        totalFotos: 1,
        fotos: ['uploads/oc1.jpg'],
        anexos: ['uploads/oc1.jpg'],
      },
    ]

    const kpiC: KpiCData = {
      fpyGlobal: 90,
      totalInspecoes: 10,
      setores: [
        {
          setorId: 's-1',
          setor: 'Costura',
          plantaId: 'p-1',
          planta: 'Planta Sul',
          totalInspecoes: 10,
          aprovadasPrimeira: 9,
          fpyPercentual: 90,
        },
      ],
      inspecoes: [
        {
          id: 'insp-1',
          ordemId: 'ord-1',
          ordemCodigo: 'OP-100',
          modeloNome: 'Runner X',
          marcaNome: 'Fila',
          setorId: 's-1',
          setorNome: 'Costura',
          resultado: 'APROVADO',
          inspetoraNome: 'Ana',
          dataInspecao: '2026-12-02T11:00:00Z',
        },
      ],
    }

    const kpiD: KpiDData = {
      totalRetrabalhos: 1,
      setores: [
        {
          setorId: 's-2',
          setorOrigem: 'Montagem',
          plantaId: 'p-1',
          planta: 'Planta Sul',
          totalRetrabalhos: 1,
          tempoMedioMin: 25,
          tiposDivergencia: 'Descolamento',
          percentualDoTotal: 100,
        },
      ],
      casos: [
        {
          id: 'rt-1',
          ordemId: 'ord-1',
          ordemCodigo: 'OP-100',
          modeloNome: 'Runner X',
          marcaNome: 'Fila',
          setorOrigemId: 's-2',
          setorOrigemNome: 'Montagem',
          motivo: 'Descolamento',
          pecaNome: 'SOLADO',
          dataHora: '2026-12-02T14:00:00Z',
          tempoMin: 25,
          status: 'CONCLUIDO',
        },
      ],
    }

    const { container, unmount } = mountMetrics({
      kpiA,
      kpiB,
      kpiC,
      kpiD,
      'onAbrir-detalhe': onAbrirDetalhe,
      'onAbrir-galeria': onAbrirGaleria,
    })

    // 1. WIP Total
    ;(container.querySelector('section[aria-label="WIP Total"]') as HTMLElement)?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({ tipo: 'wip', totalOrdensAtivas: 2 }),
    )

    // 2. Lead Time Caixa Teste
    ;(container.querySelector('section[aria-label="Lead Time Caixa Teste"]') as HTMLElement)?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({ tipo: 'lead_time_caixa_teste', mediaHoras: 4.5 }),
    )

    // 3. Lead Time Lote Principal
    ;(container.querySelector('section[aria-label="Lead Time Lote Principal"]') as HTMLElement)?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({ tipo: 'lead_time_lote_principal', mediaHoras: 12 }),
    )

    // 4. Variação do Lead Time (barra)
    ;(container.querySelector('ul[aria-label="Lead time por modelo"] button') as HTMLElement)?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tipo: 'variacao_lead_time',
        item: expect.objectContaining({ codigoBarras: 'OP-100' }),
      }),
    )

    // 5. Saúde Operacional (clique na foto não abre detalhe; clique no card abre detalhe)
    const countBeforePhoto = onAbrirDetalhe.mock.calls.length
    ;(container.querySelector('button[aria-label*="fotos da ocorrência"]') as HTMLElement)?.click()
    expect(onAbrirGaleria).toHaveBeenCalledWith(['uploads/oc1.jpg'])
    expect(onAbrirDetalhe.mock.calls.length).toBe(countBeforePhoto)

    ;(container.querySelector('section[aria-label="Saúde Operacional"] article') as HTMLElement)?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tipo: 'ocorrencia',
        ocorrencia: expect.objectContaining({ id: 'oc-1', ordemCodigo: 'OP-100' }),
      }),
    )

    // 6. First Pass Yield (FPY)
    ;(container.querySelector('section[aria-label="First Pass Yield"]') as HTMLElement)?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({ tipo: 'fpy', fpyGlobal: 90, totalInspecoes: 10 }),
    )

    // 7. Distribuição dos Retrabalhos (item de setor)
    const retrabalhoItem = container.querySelector('section[aria-label="Distribuição dos retrabalhos por setor de origem"] [role="button"]') as HTMLElement
    retrabalhoItem?.click()
    expect(onAbrirDetalhe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tipo: 'retrabalho',
        setorFiltro: expect.objectContaining({ setorOrigem: 'Montagem' }),
      }),
    )

    unmount()
  })
})

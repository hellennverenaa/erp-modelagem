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
})

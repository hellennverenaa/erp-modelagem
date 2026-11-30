<script setup lang="ts">
import { ref } from 'vue'
import {
  ShieldCheck,
  Scan,
  CheckCircle2,
  AlertTriangle,
  AlertCircle
} from '@lucide/vue'
import ModalAuthQuiosque from '../components/ModalAuthQuiosque.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import InspecaoScannerPanel from '../components/inspecao/InspecaoScannerPanel.vue'
import InspecaoAvaliacaoPanel from '../components/inspecao/InspecaoAvaliacaoPanel.vue'
import InspecaoCameraModal from '../components/inspecao/InspecaoCameraModal.vue'
import { useInspecaoQualidade } from '../composables/useInspecaoQualidade'

const scannerPanelRef = ref<InstanceType<typeof InspecaoScannerPanel> | null>(null)

const {
  codigoLeitura,
  opAgrupadaAtiva,
  setoresList,
  loadingSubmissao,
  resultadoDecisao,
  setorOrigemFalhaId,
  observacaoDivergencia,
  fotosEvidencias,
  fotosPendentes,
  inspecaoFotosPendentesId,
  loadingFotosPendentes,
  showModalQuiosque,
  showCameraModal,
  cameraError,
  showToast,
  toastMsg,
  toastType,
  isReprovado,
  podeSubmeter,
  opsPendentesAgrupadas,
  modalQuiosqueSubtitulo,
  forcarFocoInput,
  iniciarCamera,
  pararCamera,
  selecionarOpAgrupada,
  buscarEAtivarLote,
  resetarOrdemAtiva,
  resetarFormularioDecisao,
  processarArquivosFotos,
  removerFoto,
  reenviarFotosPendentes,
  solicitarAutenticacaoESalvar,
  onInspetoraAutenticadaSucesso
} = useInspecaoQualidade({
  onFocusInput: () => scannerPanelRef.value?.focusInput()
})
</script>

<template>
  <div class="iq-root">
    <!-- ══ TOAST NOTIFICATION ═══════════════════════════════════════════ -->
    <Transition name="toast-slide">
      <div v-if="showToast" class="iq-toast" :class="`iq-toast--${toastType}`" role="alert">
        <AlertTriangle v-if="toastType === 'error'" :size="20" class="flex-shrink-0" />
        <AlertCircle v-else-if="toastType === 'info'" :size="20" class="flex-shrink-0 text-amber-500" />
        <CheckCircle2 v-else :size="20" class="flex-shrink-0" />
        <span class="text-xs font-semibold leading-snug">{{ toastMsg }}</span>
      </div>
    </Transition>

    <div class="w-full max-w-6xl space-y-6">
      <div v-if="fotosPendentes.length" role="alert" class="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900">
        <p>Inspeção registrada. {{ fotosPendentes.length }} foto(s) não foram enviadas; elas permanecem apenas nesta sessão.</p>
        <button type="button" class="mt-2 underline font-semibold" :disabled="loadingFotosPendentes || !inspecaoFotosPendentesId" @click="reenviarFotosPendentes">
          {{ loadingFotosPendentes ? 'Enviando...' : 'Reenviar fotos' }}
        </button>
      </div>

      <!-- ══ HEADER DA CENTRAL DE QUALIDADE ════════════════════════════════ -->
      <PageHeader
        title="Central de Inspeção de Qualidade"
        subtitle="Avaliação técnica de lote, liberação de produção e retrabalho cirúrgico"
        :icon="ShieldCheck"
        :breadcrumbs="[{ label: 'Produção' }, { label: 'Inspeção de Qualidade' }]"
        :badges="[{ label: 'Posto Ativo', status: 'ONLINE', dot: true }]"
      >
        <template #actions>
          <button
            type="button"
            class="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-control bg-brand-primary-dark hover:bg-slate-800 text-xs font-semibold text-white transition shadow-card cursor-pointer"
            @click="forcarFocoInput"
          >
            <Scan :size="16" class="text-indigo-300" aria-hidden="true" />
            <span>Focar Leitor (Scanner)</span>
          </button>
        </template>
      </PageHeader>

      <!-- ══ PAINEL DE BIPAGEM / SELEÇÃO DA OP ══════════════════════════════ -->
      <InspecaoScannerPanel
        ref="scannerPanelRef"
        v-model:codigo-leitura="codigoLeitura"
        :op-agrupada-ativa="opAgrupadaAtiva"
        :ops-pendentes-agrupadas="opsPendentesAgrupadas"
        @buscar="buscarEAtivarLote"
        @resetar="resetarOrdemAtiva"
        @iniciar-camera="iniciarCamera"
        @selecionar-op="selecionarOpAgrupada"
      />

      <!-- ══ DETALHES DA OP SELECIONADA & AVALIAÇÃO DE QUALIDADE ════════════ -->
      <InspecaoAvaliacaoPanel
        v-if="opAgrupadaAtiva"
        :op-agrupada-ativa="opAgrupadaAtiva"
        v-model:resultado-decisao="resultadoDecisao"
        :is-reprovado="isReprovado"
        :setores-list="setoresList"
        v-model:setor-origem-falha-id="setorOrigemFalhaId"
        v-model:observacao-divergencia="observacaoDivergencia"
        :fotos-evidencias="fotosEvidencias"
        :pode-submeter="podeSubmeter"
        :loading-submissao="loadingSubmissao"
        @resetar-ordem="resetarOrdemAtiva"
        @resetar-formulario="resetarFormularioDecisao"
        @adicionar-fotos="processarArquivosFotos"
        @remover-foto="removerFoto"
        @submeter="solicitarAutenticacaoESalvar"
      />
    </div>

    <!-- ── MODAL CÂMERA SCANNER (TABLET / MOBILE) ── -->
    <InspecaoCameraModal
      :show="showCameraModal"
      :camera-error="cameraError"
      @close="pararCamera"
    />

    <!-- ── MODAL QUIOSQUE (AUTENTICAÇÃO DA INSPETORA DE QUALIDADE) ── -->
    <ModalAuthQuiosque
      :show="showModalQuiosque"
      titulo="Autenticação da Inspetora"
      :subtitulo="modalQuiosqueSubtitulo"
      @fechar="showModalQuiosque = false"
      @sucesso="onInspetoraAutenticadaSucesso"
    />
  </div>
</template>

<style scoped>
.iq-root {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  width: 100%;
  min-height: calc(100vh - 8rem);
  padding: 1.5rem 1rem;
}

.iq-toast {
  position: fixed;
  top: 1.5rem;
  right: 1.5rem;
  z-index: 9999;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.875rem 1.25rem;
  border-radius: 0.875rem;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.15);
  max-width: 26rem;
  backdrop-filter: blur(8px);
}

.iq-toast--success {
  background-color: rgba(6, 78, 59, 0.95);
  border: 1px solid #059669;
  color: #ecfdf5;
}

.iq-toast--error {
  background-color: rgba(136, 19, 55, 0.95);
  border: 1px solid #e11d48;
  color: #fff1f2;
}

.iq-toast--info {
  background-color: rgba(30, 41, 59, 0.95);
  border: 1px solid #475569;
  color: #f8fafc;
}

.toast-slide-enter-active,
.toast-slide-leave-active {
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.toast-slide-enter-from {
  opacity: 0;
  transform: translateY(-1rem) scale(0.95);
}

.toast-slide-leave-to {
  opacity: 0;
  transform: translateY(-0.5rem) scale(0.95);
}
</style>

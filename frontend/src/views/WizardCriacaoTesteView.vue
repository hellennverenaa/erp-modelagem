<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { CheckCircle, ClipboardCheck, Layers, ListOrdered, Loader2, Scissors } from '@lucide/vue'
import BrandManagerModal from '../components/BrandManagerModal.vue'
import FichaTecnicaImportModal from '../components/modelos/FichaTecnicaImportModal.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import WizardModelagemQueue from '../components/wizard/WizardModelagemQueue.vue'
import WizardStepModelo from '../components/wizard/WizardStepModelo.vue'
import WizardStepOrdem from '../components/wizard/WizardStepOrdem.vue'
import WizardStepPecas from '../components/wizard/WizardStepPecas.vue'
import WizardStepRota from '../components/wizard/WizardStepRota.vue'
import WizardSuccessCard from '../components/wizard/WizardSuccessCard.vue'
import WizardToastList from '../components/wizard/WizardToastList.vue'
import { useWizardCriacaoTeste } from '../composables/useWizardCriacaoTeste'

const router = useRouter()
const {
  podeCriarPcp,
  podeConfigurarModelagem,
  podeAdministrarModelos,
  podeTrocarPlanta,
  podeEditarSla,
  temAcessoAosDoisFluxos,
  activeMode,
  currentStep,
  loadingInit,
  loadingModelo,
  loadingOrdem,
  loadingPecas,
  loadingRota,
  loadingPdf,
  loadingResumoModelo,
  errorModelo,
  errorOrdem,
  errorPecas,
  errorRota,
  marcas,
  selectedInactiveBrandName,
  plantasPermitidas,
  modelosDisponiveis,
  ordensPendentes,
  selectedExistingModelId,
  activeModelId,
  selectedOrder,
  completedOrder,
  showBrandManager,
  showImportModal,
  formModelo,
  formOrdem,
  modeloPecasResumo,
  modeloRotaResumo,
  slasExcecaoOrdem,
  catalogoPecas,
  maquinasCorte,
  pecasSelecionadas,
  loadingCatalogo,
  loadingMaquinas,
  errorCatalogo,
  errorMaquinas,
  caixaTeste,
  maquinasUsadas,
  routeBuilderKey,
  toasts,
  toast,
  marcaCriada,
  marcaAtualizada,
  carregarOrdensPendentes,
  carregarDadosIniciais,
  abrirImportacaoFichaTecnica,
  handleFichaTecnicaImported,
  selecionarModeloExistente,
  atualizarSlaExcecao,
  submitModelo,
  submitOrdem,
  carregarCatalogo,
  selecionarOrdemPendente,
  addPeca,
  removerPeca,
  atualizarSetorPeca,
  salvarPecasEAvancar,
  finalizarModelagem,
  imprimirEtiqueta,
  iniciarNovaOrdem,
  voltarParaFilaModelagem,
  trocarModo,
} = useWizardCriacaoTeste()

onMounted(carregarDadosIniciais)
</script>

<template>
  <div class="wiz-root">
    <WizardToastList :toasts="toasts" />

    <PageHeader
      title="Nova Ordem de Teste"
      subtitle="Cadastre o modelo, gere a ordem de produção, vincule peças e configure a rota fabril."
      :breadcrumbs="[{ label: 'Produção' }, { label: 'Nova Ordem de Teste' }]"
    />

    <div v-if="temAcessoAosDoisFluxos" class="flow-tabs" role="tablist" aria-label="Fluxo de trabalho">
      <button type="button" :class="{ active: activeMode === 'pcp' }" @click="trocarModo('pcp')">PCP · Nova ordem</button>
      <button type="button" :class="{ active: activeMode === 'modelagem' }" @click="trocarModo('modelagem')">
        Modelagem · Pendências <span>{{ ordensPendentes.length }}</span>
      </button>
    </div>

    <div v-if="loadingInit" class="wiz-loading-block" role="status">
      <Loader2 :size="30" class="wiz-spinner" aria-hidden="true" />
      <span>Carregando dados necessários...</span>
    </div>

    <template v-else>
      <WizardSuccessCard
        v-if="completedOrder"
        :completedOrder="completedOrder"
        :formModelo="formModelo"
        :podeCriarPcp="podeCriarPcp"
        :podeConfigurarModelagem="podeConfigurarModelagem"
        :loadingPdf="loadingPdf"
        @configurar="selecionarOrdemPendente"
        @imprimir-etiqueta="imprimirEtiqueta"
        @nova-ordem="iniciarNovaOrdem"
        @voltar-fila="voltarParaFilaModelagem"
      />

      <WizardModelagemQueue
        v-else-if="activeMode === 'modelagem' && !selectedOrder"
        :ordensPendentes="ordensPendentes"
        @atualizar="carregarOrdensPendentes"
        @selecionar="selecionarOrdemPendente"
      />

      <template v-else-if="activeMode === 'pcp' && podeCriarPcp && currentStep > 0">
        <div class="wiz-stepper-header" aria-label="Etapas do PCP">
          <div
            v-for="(label, index) in ['Modelo', 'Ordem']"
            :key="label"
            class="wiz-step"
            :class="{ 'wiz-step--active': currentStep === index + 1, 'wiz-step--completed': currentStep > index + 1 }"
          >
            <div class="wiz-step-bubble">
              <CheckCircle v-if="currentStep > index + 1" :size="16" aria-hidden="true" />
              <Layers v-else-if="index === 0" :size="16" aria-hidden="true" />
              <ClipboardCheck v-else :size="16" aria-hidden="true" />
            </div>
            <div class="wiz-step-info">
              <span class="wiz-step-number">Passo {{ index + 1 }}</span>
              <span class="wiz-step-name">{{ label }}</span>
            </div>
          </div>
        </div>

        <div class="wiz-card">
          <WizardStepModelo
            v-if="currentStep === 1"
            v-model:selectedExistingModelId="selectedExistingModelId"
            v-model:formModelo="formModelo"
            :errorModelo="errorModelo"
            :modelosDisponiveis="modelosDisponiveis"
            :activeModelId="activeModelId"
            :loadingModelo="loadingModelo"
            :podeCriarPcp="podeCriarPcp"
            :podeAdministrarModelos="podeAdministrarModelos"
            :marcas="marcas"
            :selectedInactiveBrandName="selectedInactiveBrandName"
            @clear-inactive-brand="selectedInactiveBrandName = ''"
            @selecionar-modelo="selecionarModeloExistente"
            @open-brand-manager="showBrandManager = true"
            @open-import-modal="abrirImportacaoFichaTecnica"
            @submit="submitModelo"
            @cancelar="router.push('/dashboard/ordens')"
          />

          <WizardStepOrdem
            v-else-if="currentStep === 2"
            v-model:formModelo="formModelo"
            v-model:formOrdem="formOrdem"
            :errorOrdem="errorOrdem"
            :plantasPermitidas="plantasPermitidas"
            :podeTrocarPlanta="podeTrocarPlanta"
            :podeEditarSla="podeEditarSla"
            :modeloPecasResumo="modeloPecasResumo"
            :modeloRotaResumo="modeloRotaResumo"
            :slasExcecaoOrdem="slasExcecaoOrdem"
            :loadingResumoModelo="loadingResumoModelo"
            :loadingOrdem="loadingOrdem"
            @update-sla-excecao="atualizarSlaExcecao"
            @voltar="currentStep = 1"
            @submit="submitOrdem"
          />
        </div>
      </template>

      <div v-else-if="activeMode === 'modelagem' && selectedOrder && !completedOrder" class="wiz-stepper-header" aria-label="Etapas da Modelagem">
        <div class="wiz-step" :class="{ 'wiz-step--active': currentStep === 3, 'wiz-step--completed': currentStep > 3 }">
          <div class="wiz-step-bubble"><Scissors :size="16" aria-hidden="true" /></div>
          <div class="wiz-step-info"><span class="wiz-step-number">Passo 3</span><span class="wiz-step-name">Peças</span></div>
        </div>
        <div class="wiz-step-connector" :class="{ 'wiz-step-connector--active': currentStep > 3 }"></div>
        <div class="wiz-step" :class="{ 'wiz-step--active': currentStep === 4 }">
          <div class="wiz-step-bubble"><ListOrdered :size="16" aria-hidden="true" /></div>
          <div class="wiz-step-info"><span class="wiz-step-number">Passo 4</span><span class="wiz-step-name">Rota</span></div>
        </div>
      </div>

      <div v-if="activeMode === 'modelagem' && selectedOrder && !completedOrder" class="wiz-card">
        <WizardStepPecas
          v-if="currentStep === 3"
          v-model:caixaTeste="caixaTeste"
          :selectedOrder="selectedOrder"
          :formModelo="formModelo"
          :errorPecas="errorPecas"
          :errorCatalogo="errorCatalogo"
          :errorMaquinas="errorMaquinas"
          :catalogoPecas="catalogoPecas"
          :maquinasCorte="maquinasCorte"
          :pecasSelecionadas="pecasSelecionadas"
          :podeCadastrarPecasLivres="podeAdministrarModelos"
          :loadingCatalogo="loadingCatalogo"
          :loadingMaquinas="loadingMaquinas"
          :loadingPecas="loadingPecas"
          @recarregar-catalogo="carregarCatalogo"
          @add-peca="addPeca"
          @remover-peca="removerPeca"
          @update-setor-peca="atualizarSetorPeca"
          @voltar="voltarParaFilaModelagem"
          @avancar="salvarPecasEAvancar"
        />

        <WizardStepRota
          v-show="currentStep === 4"
          :selectedOrder="selectedOrder"
          :errorRota="errorRota"
          :routeBuilderKey="routeBuilderKey"
          :maquinasUsadas="maquinasUsadas"
          :loadingRota="loadingRota"
          @voltar="currentStep = 3"
          @rota-salva="finalizarModelagem"
        />
      </div>
    </template>

    <BrandManagerModal
      v-if="showBrandManager && podeCriarPcp"
      @close="showBrandManager = false"
      @created="marcaCriada"
      @updated="marcaAtualizada"
    />

    <FichaTecnicaImportModal
      v-if="podeAdministrarModelos"
      v-model="showImportModal"
      :marcas="marcas"
      :maquinas-corte="maquinasCorte"
      :plantas="plantasPermitidas"
      @imported="handleFichaTecnicaImported"
      @error="(msg) => toast('error', msg)"
    />
  </div>
</template>

<style scoped>
.wiz-root { display: flex; flex-direction: column; gap: 1rem; width: 100%; color: #0f172a; }
.wiz-card { position: relative; overflow: visible; background: #fff; border: 1px solid #e2e8f0; border-radius: 1rem; padding: clamp(1.25rem, 3vw, 2rem); box-shadow: 0 8px 24px rgba(15, 23, 42, .05); }
.flow-tabs { display: flex; gap: .35rem; align-self: flex-start; border: 1px solid #dbe3ef; border-radius: .8rem; padding: .25rem; background: #fff; }
.flow-tabs button { display: flex; align-items: center; gap: .5rem; border: 0; border-radius: .6rem; padding: .6rem .8rem; background: transparent; color: #64748b; font: inherit; font-size: .8rem; font-weight: 700; cursor: pointer; }
.flow-tabs button.active { color: #fff; background: #1d4ed8; }
.flow-tabs span { display: inline-grid; min-width: 1.2rem; height: 1.2rem; place-items: center; border-radius: 999px; background: rgba(255, 255, 255, .2); font-size: .68rem; }
.wiz-stepper-header { display: flex; align-items: center; gap: .3rem; padding: 1rem 1.4rem; border: 1px solid #e2e8f0; border-radius: .9rem; background: #fff; box-shadow: 0 1px 3px rgba(15, 23, 42, .04); }
.wiz-step { display: flex; align-items: center; gap: .65rem; flex: 1; opacity: .52; }
.wiz-step--active, .wiz-step--completed { opacity: 1; }
.wiz-step--completed { color: #1d4ed8; }
.wiz-step-bubble { width: 2.15rem; height: 2.15rem; flex: 0 0 auto; display: grid; place-items: center; border: 1px solid #cbd5e1; border-radius: .7rem; color: #64748b; background: #f8fafc; }
.wiz-step--active .wiz-step-bubble { color: #fff; border-color: #1d4ed8; background: #1d4ed8; box-shadow: 0 3px 10px rgba(29, 78, 216, .2); }
.wiz-step--completed .wiz-step-bubble { color: #1d4ed8; border-color: #bfdbfe; background: #eff6ff; }
.wiz-step-info { display: flex; flex-direction: column; gap: .1rem; min-width: 0; }
.wiz-step-number { color: #64748b; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.wiz-step-name { font-size: .82rem; font-weight: 750; }
.wiz-step-connector { height: 1px; flex: .3; background: #e2e8f0; }
.wiz-step-connector--active { background: #93c5fd; }
.wiz-loading-block { display: flex; align-items: center; justify-content: center; gap: .75rem; min-height: 16rem; color: #64748b; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .wiz-stepper-header { align-items: flex-start; overflow-x: auto; padding: .8rem; }
  .wiz-step { min-width: 6.7rem; gap: .4rem; }
  .wiz-step-name { font-size: .72rem; }
  .wiz-step-connector { min-width: .6rem; margin-top: 1rem; }
}
</style>

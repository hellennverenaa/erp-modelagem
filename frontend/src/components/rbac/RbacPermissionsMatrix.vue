<script setup lang="ts">
import { ArrowRight, CheckCircle2, ChevronDown, RefreshCw, ShieldCheck } from '@lucide/vue'
import {
  formatChangeCount,
  wizardSteps,
  type PendingChangeItem,
  type RbacSector,
  type ScreenDefinition,
  type WizardStep,
} from '../../composables/useAdminRbac'

defineProps<{
  loadingRBAC: boolean
  permissionLoadError: string
  savingConfiguration: boolean
  configurationJustSaved: boolean
  expandedWizardStep: WizardStep | null
  activeWizardIndex: number
  pendingChanges: PendingChangeItem[]
  pendingChangesByStep: Record<WizardStep, number>
  screenDefinitions: ScreenDefinition[]
  globalActions: string[]
  sectorActions: string[]
  sectors: RbacSector[]
  isAdminAutomacao: boolean
  isSelectedPerfilAdminAutomacao?: boolean
  isAllowed: (setorId: string | null, acao: string) => boolean
  getActionLabel: (action: string) => string
}>()

const emit = defineEmits<{
  'toggle-step': [step: WizardStep]
  'move-step': [direction: -1 | 1]
  'toggle-permission': [setorId: string | null, acao: string]
  discard: []
  save: []
}>()
</script>

<template>
  <div>
    <div v-if="loadingRBAC" class="loading-state card-loading">
      <RefreshCw :size="32" class="spin-anim loading-spinner" />
      <span>Carregando permissões do perfil...</span>
    </div>
    <div v-else-if="permissionLoadError" class="field-hint-text" role="alert">
      {{ permissionLoadError }}
    </div>
    <div v-else class="permission-wizard">
      <div
        v-if="isSelectedPerfilAdminAutomacao"
        role="note"
        class="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs leading-relaxed text-slate-700"
      >
        <ShieldCheck :size="16" class="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
        <p class="m-0">
          Perfil Superadministrador: possui acesso irrestrito a todas as telas, ações globais, setores e unidades do sistema.
        </p>
      </div>

      <div class="wizard-overview">
        <div class="wizard-overview-copy">
          <span class="wizard-eyebrow">Configuração de acesso</span>
          <strong>
            {{
              expandedWizardStep
                ? `Etapa ${activeWizardIndex + 1} de ${wizardSteps.length}`
                : 'Escolha uma etapa'
            }}
          </strong>
          <span>As mudanças ficam em rascunho até a confirmação final.</span>
        </div>
        <div
          class="wizard-progress"
          role="progressbar"
          aria-label="Progresso da configuração"
          :aria-valuenow="expandedWizardStep ? activeWizardIndex + 1 : 0"
          aria-valuemin="0"
          :aria-valuemax="wizardSteps.length"
        >
          <span
            :style="{
              width: `${expandedWizardStep ? ((activeWizardIndex + 1) / wizardSteps.length) * 100 : 0}%`,
            }"
          ></span>
        </div>
      </div>

      <section
        v-for="(step, index) in wizardSteps"
        :key="step.id"
        class="wizard-step"
        :class="{
          'wizard-step--active': expandedWizardStep === step.id,
          'wizard-step--review': step.id === 'revisao',
        }"
      >
        <h3 class="wizard-step-heading">
          <button
            :id="`rbac-step-heading-${step.id}`"
            type="button"
            class="wizard-step-trigger"
            :aria-expanded="expandedWizardStep === step.id"
            :aria-controls="`rbac-step-panel-${step.id}`"
            @click="emit('toggle-step', step.id)"
          >
            <span class="wizard-step-number">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="wizard-step-title">
              <strong>{{ step.title }}</strong>
              <small>{{ step.description }}</small>
            </span>
            <span
              class="wizard-step-count"
              :class="{ 'wizard-step-count--pending': pendingChangesByStep[step.id] > 0 }"
            >
              {{
                pendingChangesByStep[step.id]
                  ? formatChangeCount(pendingChangesByStep[step.id])
                  : 'Sem mudanças'
              }}
            </span>
            <ChevronDown
              :size="18"
              class="wizard-chevron"
              :class="{ 'chevron-open': expandedWizardStep === step.id }"
              aria-hidden="true"
            />
          </button>
        </h3>

        <div
          v-show="expandedWizardStep === step.id"
          :id="`rbac-step-panel-${step.id}`"
          class="wizard-step-panel"
          role="region"
          :aria-labelledby="`rbac-step-heading-${step.id}`"
        >
          <template v-if="step.id === 'telas'">
            <div class="step-panel-intro">
              <span class="step-panel-kicker">Etapa 1</span>
              <p>Escolha o que este perfil pode consultar e editar em cada tela.</p>
            </div>
            <div class="table-container">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Tela</th>
                    <th class="text-center" style="width: 120px;">Visualizar</th>
                    <th class="text-center" style="width: 120px;">Editar</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="screen in screenDefinitions" :key="screen.viewPermission">
                    <td class="font-medium text-slate-900">
                      {{ screen.label }}
                    </td>
                    <td class="text-center">
                      <button
                        type="button"
                        class="matrix-toggle"
                        :class="{
                          'matrix-toggle--active':
                            isSelectedPerfilAdminAutomacao || isAllowed(null, screen.viewPermission),
                        }"
                        :disabled="
                          savingConfiguration ||
                          isSelectedPerfilAdminAutomacao ||
                          (screen.viewPermission === 'TELA_GESTAO_RBAC' && !isAdminAutomacao)
                        "
                        :aria-label="`Permitir visualizar ${screen.label}`"
                        :aria-pressed="
                          isSelectedPerfilAdminAutomacao || isAllowed(null, screen.viewPermission)
                        "
                        @click="emit('toggle-permission', null, screen.viewPermission)"
                      >
                        <span class="matrix-toggle-thumb"></span>
                      </button>
                    </td>
                    <td class="text-center">
                      <button
                        v-if="screen.editPermission"
                        type="button"
                        class="matrix-toggle"
                        :class="{
                          'matrix-toggle--active':
                            isSelectedPerfilAdminAutomacao || isAllowed(null, screen.editPermission),
                        }"
                        :disabled="
                          savingConfiguration ||
                          isSelectedPerfilAdminAutomacao ||
                          (screen.editPermission === 'TELA_GESTAO_RBAC' && !isAdminAutomacao)
                        "
                        :aria-label="`Permitir edição em ${screen.label}`"
                        :aria-pressed="
                          isSelectedPerfilAdminAutomacao || isAllowed(null, screen.editPermission)
                        "
                        @click="emit('toggle-permission', null, screen.editPermission)"
                      >
                        <span class="matrix-toggle-thumb"></span>
                      </button>
                      <span v-else class="text-muted">Somente leitura</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <template v-else-if="step.id === 'globais'">
            <div class="step-panel-intro">
              <span class="step-panel-kicker">Etapa 2</span>
              <p>Essas ações não ficam vinculadas a um setor específico.</p>
            </div>
            <div class="global-actions-grid">
              <div v-for="action in globalActions" :key="action" class="global-action-card">
                <div class="action-info">
                  <h4 class="action-title-label">{{ getActionLabel(action) }}</h4>
                </div>
                <div class="action-control">
                  <button
                    type="button"
                    class="matrix-toggle"
                    :class="{ 'matrix-toggle--active': isSelectedPerfilAdminAutomacao || isAllowed(null, action) }"
                    :disabled="savingConfiguration || isSelectedPerfilAdminAutomacao"
                    :aria-label="`Permitir ação global ${getActionLabel(action)}`"
                    :aria-pressed="isSelectedPerfilAdminAutomacao || isAllowed(null, action)"
                    @click="emit('toggle-permission', null, action)"
                  >
                    <span class="matrix-toggle-thumb"></span>
                  </button>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="step.id === 'setores'">
            <div class="step-panel-intro">
              <span class="step-panel-kicker">Etapa 3</span>
              <p>
                Os setores ativos vêm do cadastro do sistema. Cada permissão vale somente para a
                linha correspondente.
              </p>
            </div>
            <div v-if="sectors.length" class="table-container">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Setor de produção</th>
                    <th v-for="action in sectorActions" :key="action" class="text-center">
                      {{ getActionLabel(action) }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="sector in sectors" :key="sector.id">
                    <td>
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-medium text-slate-900">{{ sector.nome }}</span>
                        <span v-if="sector.isCondicional" class="text-xs text-slate-500">
                          Condicional
                        </span>
                      </div>
                    </td>
                    <td v-for="action in sectorActions" :key="action" class="text-center">
                      <button
                        type="button"
                        class="matrix-toggle"
                        :class="{
                          'matrix-toggle--active':
                            isSelectedPerfilAdminAutomacao || isAllowed(sector.id, action),
                        }"
                        :disabled="savingConfiguration || isSelectedPerfilAdminAutomacao"
                        :aria-label="`Permitir ação ${getActionLabel(action)} no setor ${sector.nome}`"
                        :aria-pressed="
                          isSelectedPerfilAdminAutomacao || isAllowed(sector.id, action)
                        "
                        @click="emit('toggle-permission', sector.id, action)"
                      >
                        <span class="matrix-toggle-thumb"></span>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-else class="wizard-empty-state">
              <strong>Nenhum setor ativo disponível</strong>
              <span>Cadastre ou ative setores para configurar permissões operacionais.</span>
            </div>
          </template>

          <template v-else>
            <div class="step-panel-intro review-intro">
              <span class="step-panel-kicker">Etapa 4</span>
              <p>Confira cada mudança. Nada será gravado até você confirmar abaixo.</p>
            </div>
            <div
              v-if="configurationJustSaved && !pendingChanges.length"
              class="review-success"
              role="status"
            >
              <CheckCircle2 :size="18" aria-hidden="true" />
              <span>Configuração salva. Não há mudanças pendentes.</span>
            </div>
            <div v-else-if="!pendingChanges.length" class="wizard-empty-state">
              <strong>Nenhuma mudança para salvar</strong>
              <span>Volte a uma etapa e altere as permissões que deseja configurar.</span>
            </div>
            <div v-else class="review-list" aria-label="Mudanças pendentes">
              <article v-for="change in pendingChanges" :key="change.key" class="review-change">
                <div class="review-change-info">
                  <span class="review-category">{{ change.section }}</span>
                  <strong>{{ change.label }}</strong>
                  <small v-if="change.scope">{{ change.scope }}</small>
                </div>
                <div class="review-diff">
                  <span class="review-before">{{ change.before }}</span>
                  <ArrowRight :size="15" aria-hidden="true" />
                  <span
                    :class="[
                      'review-after',
                      change.permitido ? 'review-after--allowed' : 'review-after--blocked',
                    ]"
                  >
                    {{ change.after }}
                  </span>
                </div>
              </article>
            </div>
            <div class="wizard-review-actions">
              <button
                type="button"
                class="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                :disabled="loadingRBAC || savingConfiguration || isSelectedPerfilAdminAutomacao"
                @click="emit('discard')"
              >
                Descartar rascunho
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
                :disabled="
                  !pendingChanges.length || savingConfiguration || isSelectedPerfilAdminAutomacao
                "
                @click="emit('save')"
              >
                {{ savingConfiguration ? 'Salvando...' : 'Salvar configuração' }}
              </button>
            </div>
          </template>

          <div class="wizard-navigation">
            <button
              v-if="index > 0"
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              @click="emit('move-step', -1)"
            >
              Voltar
            </button>
            <span v-else class="wizard-navigation-note">
              {{
                pendingChanges.length
                  ? `${formatChangeCount(pendingChanges.length)} em rascunho`
                  : 'Nenhuma mudança em rascunho'
              }}
            </span>
            <button
              v-if="index < wizardSteps.length - 1"
              type="button"
              class="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700"
              @click="emit('move-step', 1)"
            >
              Continuar <ArrowRight :size="15" aria-hidden="true" />
            </button>
            <span v-else class="wizard-navigation-note wizard-navigation-note--end">
              {{
                pendingChanges.length
                  ? `${formatChangeCount(pendingChanges.length)} aguardando confirmação`
                  : 'Revisão concluída'
              }}
            </span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

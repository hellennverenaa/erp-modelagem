<script setup lang="ts">
import draggable from 'vuedraggable'
import {
  ChevronRight,
  Flame,
  FlaskConical,
  GripVertical,
  Layers,
  ListOrdered,
  Lock,
  Scissors,
  Shirt,
  Trash2,
  Wrench,
} from '@lucide/vue'
import RouteStepSlaControl from './RouteStepSlaControl.vue'
import {
  fixedEnd,
  fixedStart,
  getBlockBg,
  getBlockBorder,
  type RouteBlock,
  type RouteZoneId,
  type SlaConfig,
  type SlaUnit,
  type TimelineBlock,
} from '../../composables/useRouteBuilder'

defineProps<{
  fullTimeline: TimelineBlock[]
  plantaSelecionadaNome: string
  fixedStartDescription: string
  toggleCorteDublagem: boolean
  toggleApoio: boolean
  toggleSerigrafia: boolean
  toggleVulcanizado: boolean
  isDragging: boolean
  maquinasAtivas: {
    ponte: boolean
    lectra: boolean
    atom: boolean
    cn: boolean
    couro: boolean
    laser: boolean
  }
  zoneAntesApoio: RouteBlock[]
  zoneJuntoApoio: RouteBlock[]
  zoneEntreApoioCostura: RouteBlock[]
  zoneJuntoCostura: RouteBlock[]
  zoneEntreCosturaMontagem: RouteBlock[]
  zoneJuntoMontagem: RouteBlock[]
  zonePosMontagem: RouteBlock[]
  getSlaConfigForBlock: (block: RouteBlock | string) => SlaConfig
}>()

const emit = defineEmits<{
  'drag-start': []
  'drag-end': []
  'add-item': [evt: any, zonaId: RouteZoneId]
  'remove-sector': [block: RouteBlock]
  'update-sla-valor': [block: RouteBlock | string, valor: number]
  'update-sla-unidade': [block: RouteBlock | string, unit: SlaUnit]
}>()
</script>

<template>
  <div class="rb-timeline-area">
    <div class="timeline-header">
      <span class="timeline-label-text">
        <ListOrdered :size="14" aria-hidden="true" />
        Preview da Rota em Tempo Real
      </span>
      <span class="timeline-count">
        {{ fullTimeline.length }} etapas · {{ plantaSelecionadaNome }}
      </span>
    </div>

    <div class="timeline-track">
      <!-- 1. Conferência Inicial -->
      <div class="tl-item">
        <div class="tl-block tl-block--fixo" aria-label="Etapa fixa: Conferência Inicial">
          <div class="tl-block-left">
            <div class="tl-block-icon" style="background: #eff6ff; color: #1e40af">
              <component :is="fixedStart.icon" :size="18" aria-hidden="true" />
            </div>
            <div class="tl-block-text">
              <span class="tl-block-name">{{ fixedStart.label }}</span>
              <span class="tl-block-sub">{{ fixedStartDescription }}</span>
            </div>
          </div>
          <div class="tl-block-right flex-row-layout">
            <RouteStepSlaControl
              :sla-config="getSlaConfigForBlock(fixedStart)"
              @update-valor="emit('update-sla-valor', fixedStart, $event)"
              @update-unidade="emit('update-sla-unidade', fixedStart, $event)"
            />
            <span class="badge badge--fixo">
              <Lock :size="10" aria-hidden="true" />
              Fixo
            </span>
          </div>
        </div>
        <div class="tl-connector"></div>
      </div>

      <!-- Corte Dublagem (Condicional) -->
      <Transition name="block-pop">
        <div v-if="toggleCorteDublagem" class="tl-item">
          <div class="tl-block tl-block--condicional" aria-label="Corte Dublagem – setor condicional">
            <div class="tl-block-left">
              <div class="tl-block-icon" style="background: #f0f9ff; color: #0284c7">
                <Layers :size="18" aria-hidden="true" />
              </div>
              <div class="tl-block-text">
                <span class="tl-block-name">Corte Dublagem</span>
                <span class="tl-block-sub">Preparação de materiais dublados</span>
              </div>
            </div>
            <div class="tl-block-right flex-row-layout">
              <RouteStepSlaControl
                :sla-config="getSlaConfigForBlock('Corte Dublagem')"
                @update-valor="emit('update-sla-valor', 'Corte Dublagem', $event)"
                @update-unidade="emit('update-sla-unidade', 'Corte Dublagem', $event)"
              />
              <span class="badge badge--condicional">Condicional</span>
            </div>
          </div>
          <div class="tl-connector"></div>
        </div>
      </Transition>

      <!-- 2. Corte Automático -->
      <div class="tl-item">
        <div class="tl-block tl-block--fixo">
          <div class="tl-block-left">
            <div class="tl-block-icon" style="background: #f8fafc; color: #0f172a">
              <Scissors :size="18" aria-hidden="true" />
            </div>
            <div class="tl-block-text">
              <span class="tl-block-name">Corte Automático</span>
              <span class="tl-block-sub">Máquinas de corte</span>
              <div
                class="tl-corte-submachines"
                style="margin-top: 0.5rem; display: flex; flex-wrap: wrap; gap: 0.375rem"
              >
                <span
                  v-if="maquinasAtivas.ponte"
                  class="badge badge--fixo"
                  style="
                    font-size: 0.6875rem;
                    background: #f1f5f9;
                    border-color: #cbd5e1;
                    color: #475569;
                  "
                >
                  Ponte
                </span>
                <span
                  v-if="maquinasAtivas.lectra"
                  class="badge badge--fixo"
                  style="
                    font-size: 0.6875rem;
                    background: #f1f5f9;
                    border-color: #cbd5e1;
                    color: #475569;
                  "
                >
                  Lectra
                </span>
                <span
                  v-if="maquinasAtivas.atom"
                  class="badge badge--flutuante"
                  style="
                    font-size: 0.6875rem;
                    background: #eff6ff;
                    border-color: #bfdbfe;
                    color: #1d4ed8;
                  "
                >
                  Atom
                </span>
                <span
                  v-if="maquinasAtivas.cn"
                  class="badge badge--flutuante"
                  style="
                    font-size: 0.6875rem;
                    background: #eff6ff;
                    border-color: #bfdbfe;
                    color: #1d4ed8;
                  "
                >
                  CN
                </span>
                <span
                  v-if="maquinasAtivas.couro"
                  class="badge badge--flutuante"
                  style="
                    font-size: 0.6875rem;
                    background: #eff6ff;
                    border-color: #bfdbfe;
                    color: #1d4ed8;
                  "
                >
                  Couro
                </span>
                <span
                  v-if="maquinasAtivas.laser"
                  class="badge badge--flutuante"
                  style="
                    font-size: 0.6875rem;
                    background: #eff6ff;
                    border-color: #bfdbfe;
                    color: #1d4ed8;
                  "
                >
                  Laser
                </span>
              </div>
            </div>
          </div>
          <div class="tl-block-right flex-row-layout">
            <span class="badge badge--fixo">
              <Lock :size="10" aria-hidden="true" />
              Fixo
            </span>
          </div>
        </div>
        <div class="tl-connector"></div>
      </div>

      <!-- Serigrafia (Conditional) -->
      <Transition name="block-pop">
        <div v-if="toggleSerigrafia" class="tl-item">
          <div class="tl-block tl-block--condicional" aria-label="Serigrafia – setor condicional">
            <div class="tl-block-left">
              <div class="tl-block-icon" style="background: #fff7ed; color: #dc2626">
                <Flame :size="18" aria-hidden="true" />
              </div>
              <div class="tl-block-text">
                <span class="tl-block-name">Serigrafia</span>
                <span class="tl-block-sub">Após Corte Automático</span>
              </div>
            </div>
            <div class="tl-block-right flex-row-layout">
              <RouteStepSlaControl
                :sla-config="getSlaConfigForBlock('Serigrafia')"
                @update-valor="emit('update-sla-valor', 'Serigrafia', $event)"
                @update-unidade="emit('update-sla-unidade', 'Serigrafia', $event)"
              />
              <span class="badge badge--condicional">Condicional</span>
            </div>
          </div>
          <div class="tl-connector"></div>
        </div>
      </Transition>

      <!-- DROPZONE 1: Antes do Apoio -->
      <div class="tl-dropzone-container">
        <draggable
          :list="zoneAntesApoio"
          group="sectors"
          item-key="id"
          handle=".drag-handle"
          ghost-class="drag-ghost"
          drag-class="drag-active"
          class="intercalated-drop-area"
          :class="{
            'intercalated-drop-area--empty': zoneAntesApoio.length === 0,
            'intercalated-drop-area--visible': isDragging && zoneAntesApoio.length === 0,
          }"
          @start="emit('drag-start')"
          @end="emit('drag-end')"
          @add="emit('add-item', $event, 'zoneAntesApoio')"
        >
          <template #item="{ element }">
            <div class="tl-intercalated-item">
              <div
                class="tl-block tl-block--flutuante"
                :style="{ borderColor: getBlockBorder(element) }"
              >
                <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                  <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                </span>
                <div class="tl-block-left">
                  <div
                    class="tl-block-icon"
                    :style="{ background: getBlockBg(element), color: element.color }"
                  >
                    <component :is="element.icon" :size="18" aria-hidden="true" />
                  </div>
                  <div class="tl-block-text">
                    <span class="tl-block-name">{{ element.label }}</span>
                    <span class="tl-block-sub">{{ element.description }}</span>
                  </div>
                </div>
                <div class="tl-block-right flex-row-layout">
                  <RouteStepSlaControl
                    :sla-config="getSlaConfigForBlock(element)"
                    @update-valor="emit('update-sla-valor', element, $event)"
                    @update-unidade="emit('update-sla-unidade', element, $event)"
                  />
                  <span class="badge badge--flutuante">Flutuante</span>
                  <button
                    class="btn-remove-sector"
                    type="button"
                    title="Remover"
                    @click="emit('remove-sector', element)"
                  >
                    <Trash2 :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div class="tl-connector"></div>
            </div>
          </template>
          <template #footer>
            <div
              v-if="zoneAntesApoio.length === 0 && isDragging"
              class="intercalated-placeholder"
            >
              <span>Solte antes do Apoio</span>
            </div>
          </template>
        </draggable>
      </div>

      <!-- 3. Apoio (Condicional) & DROPZONE 2: Junto ao Apoio (Paralelo) -->
      <Transition name="block-pop">
        <div v-if="toggleApoio" class="tl-item">
          <div
            class="tl-parallel-wrapper"
            :class="{ 'tl-parallel-wrapper--active': zoneJuntoApoio.length > 0 }"
          >
            <div class="tl-block tl-block--condicional" style="flex: 1" aria-label="Apoio – setor condicional">
              <div class="tl-block-left">
                <div class="tl-block-icon" style="background: #fff7ed; color: #0f172a">
                  <Wrench :size="18" aria-hidden="true" />
                </div>
                <div class="tl-block-text">
                  <span class="tl-block-name">Apoio</span>
                  <span class="tl-block-sub">Etapas de suporte ao corte</span>
                </div>
              </div>
              <div class="tl-block-right flex-row-layout">
                <RouteStepSlaControl
                  :sla-config="getSlaConfigForBlock('Apoio')"
                  @update-valor="emit('update-sla-valor', 'Apoio', $event)"
                  @update-unidade="emit('update-sla-unidade', 'Apoio', $event)"
                />
                <span class="badge badge--condicional">Condicional</span>
              </div>
            </div>

            <draggable
              :list="zoneJuntoApoio"
              group="sectors"
              item-key="id"
              handle=".drag-handle"
              ghost-class="drag-ghost"
              drag-class="drag-active"
              class="parallel-drop-area"
              :class="{
                'parallel-drop-area--active': zoneJuntoApoio.length > 0,
                'parallel-drop-area--visible': isDragging && zoneJuntoApoio.length === 0,
              }"
              @start="emit('drag-start')"
              @end="emit('drag-end')"
              @add="emit('add-item', $event, 'zoneJuntoApoio')"
            >
              <template #item="{ element }">
                <div
                  class="tl-block tl-block--flutuante tl-block--parallel"
                  :style="{ borderColor: getBlockBorder(element) }"
                >
                  <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                    <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                  </span>
                  <div class="tl-block-left">
                    <div
                      class="tl-block-icon"
                      :style="{ background: getBlockBg(element), color: element.color }"
                    >
                      <component :is="element.icon" :size="18" aria-hidden="true" />
                    </div>
                    <div class="tl-block-text">
                      <span class="tl-block-name">{{ element.label }}</span>
                      <span class="tl-block-sub">{{ element.description }}</span>
                    </div>
                  </div>
                  <div class="tl-block-right flex-row-layout">
                    <RouteStepSlaControl
                      :sla-config="getSlaConfigForBlock(element)"
                      @update-valor="emit('update-sla-valor', element, $event)"
                      @update-unidade="emit('update-sla-unidade', element, $event)"
                    />
                    <span class="badge badge--parallel">Paralelo</span>
                    <button
                      class="btn-remove-sector"
                      type="button"
                      title="Remover"
                      @click="emit('remove-sector', element)"
                    >
                      <Trash2 :size="14" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </template>
            </draggable>
          </div>
          <div class="tl-connector"></div>
        </div>
      </Transition>

      <!-- DROPZONE 3: Entre Apoio e Costura -->
      <div class="tl-dropzone-container">
        <draggable
          :list="zoneEntreApoioCostura"
          group="sectors"
          item-key="id"
          handle=".drag-handle"
          ghost-class="drag-ghost"
          drag-class="drag-active"
          class="intercalated-drop-area"
          :class="{
            'intercalated-drop-area--empty': zoneEntreApoioCostura.length === 0,
            'intercalated-drop-area--visible': isDragging && zoneEntreApoioCostura.length === 0,
          }"
          @start="emit('drag-start')"
          @end="emit('drag-end')"
          @add="emit('add-item', $event, 'zoneEntreApoioCostura')"
        >
          <template #item="{ element }">
            <div class="tl-intercalated-item">
              <div
                class="tl-block tl-block--flutuante"
                :style="{ borderColor: getBlockBorder(element) }"
              >
                <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                  <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                </span>
                <div class="tl-block-left">
                  <div
                    class="tl-block-icon"
                    :style="{ background: getBlockBg(element), color: element.color }"
                  >
                    <component :is="element.icon" :size="18" aria-hidden="true" />
                  </div>
                  <div class="tl-block-text">
                    <span class="tl-block-name">{{ element.label }}</span>
                    <span class="tl-block-sub">{{ element.description }}</span>
                  </div>
                </div>
                <div class="tl-block-right flex-row-layout">
                  <RouteStepSlaControl
                    :sla-config="getSlaConfigForBlock(element)"
                    @update-valor="emit('update-sla-valor', element, $event)"
                    @update-unidade="emit('update-sla-unidade', element, $event)"
                  />
                  <span class="badge badge--flutuante">Flutuante</span>
                  <button
                    class="btn-remove-sector"
                    type="button"
                    title="Remover"
                    @click="emit('remove-sector', element)"
                  >
                    <Trash2 :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div class="tl-connector"></div>
            </div>
          </template>
          <template #footer>
            <div
              v-if="zoneEntreApoioCostura.length === 0 && isDragging"
              class="intercalated-placeholder"
            >
              <span>{{ toggleApoio ? 'Solte entre Apoio e Costura' : 'Solte entre Corte e Costura' }}</span>
            </div>
          </template>
        </draggable>
      </div>

      <!-- 4. Costura & DROPZONE 4: Junto à Costura (Paralelo) -->
      <div class="tl-item">
        <div
          class="tl-parallel-wrapper"
          :class="{ 'tl-parallel-wrapper--active': zoneJuntoCostura.length > 0 }"
        >
          <div class="tl-block tl-block--fixo" style="flex: 1">
            <div class="tl-block-left">
              <div class="tl-block-icon" style="background: #f8fafc; color: #0f172a">
                <Shirt :size="18" aria-hidden="true" />
              </div>
              <div class="tl-block-text">
                <span class="tl-block-name">Costura</span>
                <span class="tl-block-sub">Costura Principal</span>
              </div>
            </div>
            <div class="tl-block-right flex-row-layout">
              <RouteStepSlaControl
                :sla-config="getSlaConfigForBlock('Costura')"
                @update-valor="emit('update-sla-valor', 'Costura', $event)"
                @update-unidade="emit('update-sla-unidade', 'Costura', $event)"
              />
              <span class="badge badge--fixo">
                <Lock :size="10" aria-hidden="true" />
                Fixo
              </span>
            </div>
          </div>

          <draggable
            :list="zoneJuntoCostura"
            group="sectors"
            item-key="id"
            handle=".drag-handle"
            ghost-class="drag-ghost"
            drag-class="drag-active"
            class="parallel-drop-area"
            :class="{
              'parallel-drop-area--active': zoneJuntoCostura.length > 0,
              'parallel-drop-area--visible': isDragging && zoneJuntoCostura.length === 0,
            }"
            @start="emit('drag-start')"
            @end="emit('drag-end')"
            @add="emit('add-item', $event, 'zoneJuntoCostura')"
          >
            <template #item="{ element }">
              <div
                class="tl-block tl-block--flutuante tl-block--parallel"
                :style="{ borderColor: getBlockBorder(element) }"
              >
                <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                  <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                </span>
                <div class="tl-block-left">
                  <div
                    class="tl-block-icon"
                    :style="{ background: getBlockBg(element), color: element.color }"
                  >
                    <component :is="element.icon" :size="18" aria-hidden="true" />
                  </div>
                  <div class="tl-block-text">
                    <span class="tl-block-name">{{ element.label }}</span>
                    <span class="tl-block-sub">{{ element.description }}</span>
                  </div>
                </div>
                <div class="tl-block-right flex-row-layout">
                  <RouteStepSlaControl
                    :sla-config="getSlaConfigForBlock(element)"
                    @update-valor="emit('update-sla-valor', element, $event)"
                    @update-unidade="emit('update-sla-unidade', element, $event)"
                  />
                  <span class="badge badge--parallel">Paralelo</span>
                  <button
                    class="btn-remove-sector"
                    type="button"
                    title="Remover"
                    @click="emit('remove-sector', element)"
                  >
                    <Trash2 :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </template>
          </draggable>
        </div>
        <div class="tl-connector"></div>
      </div>

      <!-- DROPZONE 5: Entre Costura e Montagem -->
      <div class="tl-dropzone-container">
        <draggable
          :list="zoneEntreCosturaMontagem"
          group="sectors"
          item-key="id"
          handle=".drag-handle"
          ghost-class="drag-ghost"
          drag-class="drag-active"
          class="intercalated-drop-area"
          :class="{
            'intercalated-drop-area--empty': zoneEntreCosturaMontagem.length === 0,
            'intercalated-drop-area--visible':
              isDragging && zoneEntreCosturaMontagem.length === 0,
          }"
          @start="emit('drag-start')"
          @end="emit('drag-end')"
          @add="emit('add-item', $event, 'zoneEntreCosturaMontagem')"
        >
          <template #item="{ element }">
            <div class="tl-intercalated-item">
              <div
                class="tl-block tl-block--flutuante"
                :style="{ borderColor: getBlockBorder(element) }"
              >
                <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                  <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                </span>
                <div class="tl-block-left">
                  <div
                    class="tl-block-icon"
                    :style="{ background: getBlockBg(element), color: element.color }"
                  >
                    <component :is="element.icon" :size="18" aria-hidden="true" />
                  </div>
                  <div class="tl-block-text">
                    <span class="tl-block-name">{{ element.label }}</span>
                    <span class="tl-block-sub">{{ element.description }}</span>
                  </div>
                </div>
                <div class="tl-block-right flex-row-layout">
                  <RouteStepSlaControl
                    :sla-config="getSlaConfigForBlock(element)"
                    @update-valor="emit('update-sla-valor', element, $event)"
                    @update-unidade="emit('update-sla-unidade', element, $event)"
                  />
                  <span class="badge badge--flutuante">Flutuante</span>
                  <button
                    class="btn-remove-sector"
                    type="button"
                    title="Remover"
                    @click="emit('remove-sector', element)"
                  >
                    <Trash2 :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div class="tl-connector"></div>
            </div>
          </template>
          <template #footer>
            <div
              v-if="zoneEntreCosturaMontagem.length === 0 && isDragging"
              class="intercalated-placeholder"
            >
              <span>Solte entre Costura e Montagem</span>
            </div>
          </template>
        </draggable>
      </div>

      <!-- 5. Montagem & DROPZONE 6: Junto à Montagem (Paralelo) + Vulcanizado -->
      <div class="tl-item">
        <div
          class="tl-parallel-wrapper"
          :class="{
            'tl-parallel-wrapper--active': zoneJuntoMontagem.length > 0 || toggleVulcanizado,
          }"
        >
          <div class="tl-block tl-block--fixo" style="flex: 1">
            <div class="tl-block-left">
              <div class="tl-block-icon" style="background: #f8fafc; color: #0f172a">
                <Layers :size="18" aria-hidden="true" />
              </div>
              <div class="tl-block-text">
                <span class="tl-block-name">Montagem</span>
                <span class="tl-block-sub">Montagem Final do Produto</span>
              </div>
            </div>
            <div class="tl-block-right flex-row-layout">
              <RouteStepSlaControl
                :sla-config="getSlaConfigForBlock('Montagem')"
                @update-valor="emit('update-sla-valor', 'Montagem', $event)"
                @update-unidade="emit('update-sla-unidade', 'Montagem', $event)"
              />
              <span class="badge badge--fixo">
                <Lock :size="10" aria-hidden="true" />
                Fixo
              </span>
            </div>
          </div>

          <draggable
            :list="zoneJuntoMontagem"
            group="sectors"
            item-key="id"
            handle=".drag-handle"
            ghost-class="drag-ghost"
            drag-class="drag-active"
            class="parallel-drop-area"
            :class="{
              'parallel-drop-area--active': zoneJuntoMontagem.length > 0,
              'parallel-drop-area--visible': isDragging && zoneJuntoMontagem.length === 0,
            }"
            @start="emit('drag-start')"
            @end="emit('drag-end')"
            @add="emit('add-item', $event, 'zoneJuntoMontagem')"
          >
            <template #item="{ element }">
              <div
                class="tl-block tl-block--flutuante tl-block--parallel"
                :style="{ borderColor: getBlockBorder(element) }"
              >
                <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                  <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                </span>
                <div class="tl-block-left">
                  <div
                    class="tl-block-icon"
                    :style="{ background: getBlockBg(element), color: element.color }"
                  >
                    <component :is="element.icon" :size="18" aria-hidden="true" />
                  </div>
                  <div class="tl-block-text">
                    <span class="tl-block-name">{{ element.label }}</span>
                    <span class="tl-block-sub">{{ element.description }}</span>
                  </div>
                </div>
                <div class="tl-block-right flex-row-layout">
                  <RouteStepSlaControl
                    :sla-config="getSlaConfigForBlock(element)"
                    @update-valor="emit('update-sla-valor', element, $event)"
                    @update-unidade="emit('update-sla-unidade', element, $event)"
                  />
                  <span class="badge badge--parallel">Paralelo</span>
                  <button
                    class="btn-remove-sector"
                    type="button"
                    title="Remover"
                    @click="emit('remove-sector', element)"
                  >
                    <Trash2 :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </template>
          </draggable>

          <!-- Vulcanizado Condicional Paralelo -->
          <Transition name="block-pop">
            <div
              v-if="toggleVulcanizado"
              class="tl-block tl-block--condicional tl-block--parallel"
              aria-label="Vulcanizado – paralelo com Montagem"
            >
              <div class="tl-block-left">
                <div class="tl-block-icon" style="background: #fff7ed; color: #ea580c">
                  <Flame :size="18" aria-hidden="true" />
                </div>
                <div class="tl-block-text">
                  <span class="tl-block-name">Vulcanizado</span>
                  <span class="tl-block-sub">Paralelo com Montagem</span>
                </div>
              </div>
              <div class="tl-block-right flex-row-layout">
                <RouteStepSlaControl
                  :sla-config="getSlaConfigForBlock('Vulcanizado')"
                  @update-valor="emit('update-sla-valor', 'Vulcanizado', $event)"
                  @update-unidade="emit('update-sla-unidade', 'Vulcanizado', $event)"
                />
                <span class="badge badge--parallel">Paralelo</span>
              </div>
            </div>
          </Transition>
        </div>
        <div class="tl-connector"></div>
      </div>

      <!-- DROPZONE 7: Após a Montagem -->
      <div class="tl-dropzone-container">
        <draggable
          :list="zonePosMontagem"
          group="sectors"
          item-key="id"
          handle=".drag-handle"
          ghost-class="drag-ghost"
          drag-class="drag-active"
          class="intercalated-drop-area"
          :class="{
            'intercalated-drop-area--empty': zonePosMontagem.length === 0,
            'intercalated-drop-area--visible': isDragging && zonePosMontagem.length === 0,
          }"
          @start="emit('drag-start')"
          @end="emit('drag-end')"
          @add="emit('add-item', $event, 'zonePosMontagem')"
        >
          <template #item="{ element }">
            <div class="tl-intercalated-item">
              <div
                class="tl-block tl-block--flutuante"
                :style="{ borderColor: getBlockBorder(element) }"
              >
                <span class="drag-handle tl-drag-handle" title="Arraste para reordenar ou remover">
                  <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
                </span>
                <div class="tl-block-left">
                  <div
                    class="tl-block-icon"
                    :style="{ background: getBlockBg(element), color: element.color }"
                  >
                    <component :is="element.icon" :size="18" aria-hidden="true" />
                  </div>
                  <div class="tl-block-text">
                    <span class="tl-block-name">{{ element.label }}</span>
                    <span class="tl-block-sub">{{ element.description }}</span>
                  </div>
                </div>
                <div class="tl-block-right flex-row-layout">
                  <RouteStepSlaControl
                    :sla-config="getSlaConfigForBlock(element)"
                    @update-valor="emit('update-sla-valor', element, $event)"
                    @update-unidade="emit('update-sla-unidade', element, $event)"
                  />
                  <span class="badge badge--flutuante">Flutuante</span>
                  <button
                    class="btn-remove-sector"
                    type="button"
                    title="Remover"
                    @click="emit('remove-sector', element)"
                  >
                    <Trash2 :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div class="tl-connector"></div>
            </div>
          </template>
          <template #footer>
            <div
              v-if="zonePosMontagem.length === 0 && isDragging"
              class="intercalated-placeholder"
            >
              <span>Solte após a Montagem</span>
            </div>
          </template>
        </draggable>
      </div>

      <!-- 6. Laboratório -->
      <div class="tl-item">
        <div
          class="tl-block tl-block--fixo tl-block--end"
          aria-label="Etapa fixa final: Laboratório"
        >
          <div class="tl-block-left">
            <div class="tl-block-icon" style="background: #f0fdf4; color: #166534">
              <FlaskConical :size="18" aria-hidden="true" />
            </div>
            <div class="tl-block-text">
              <span class="tl-block-name">{{ fixedEnd.label }}</span>
              <span class="tl-block-sub">{{ fixedEnd.description }}</span>
            </div>
          </div>
          <div class="tl-block-right flex-row-layout">
            <RouteStepSlaControl
              :sla-config="getSlaConfigForBlock(fixedEnd)"
              @update-valor="emit('update-sla-valor', fixedEnd, $event)"
              @update-unidade="emit('update-sla-unidade', fixedEnd, $event)"
            />
            <span class="badge badge--fixo badge--end">
              <Lock :size="10" aria-hidden="true" />
              Fixo · Final
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- ROUTE SUMMARY -->
    <div class="route-summary">
      <div class="summary-title">
        <ChevronRight :size="14" aria-hidden="true" />
        Resumo da Rota — {{ fullTimeline.length }} etapas definidas
      </div>
      <div class="summary-chips">
        <span
          v-for="(block, i) in fullTimeline"
          :key="block.id"
          class="summary-chip"
          :class="`summary-chip--${block.tipo}`"
        >
          <span class="chip-num">{{ i + 1 }}</span>
          {{ block.label }}
          <span v-if="block.tipoExecucao === 'PARALELO'" class="chip-parallel-indicator">
            (Paralelo)
          </span>
        </span>
      </div>
    </div>
  </div>
</template>

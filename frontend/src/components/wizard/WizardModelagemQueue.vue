<script setup lang="ts">
import { ArrowRight, CheckCircle } from '@lucide/vue'
import type { OrdemTeste } from '../../composables/useWizardCriacaoTeste'

defineProps<{
  ordensPendentes: OrdemTeste[]
}>()

defineEmits<{
  atualizar: []
  selecionar: [ordem: OrdemTeste]
}>()
</script>

<template>
  <section class="wiz-card queue-card">
    <div class="wiz-panel-header">
      <div>
        <p class="eyebrow">FILA DA MODELAGEM</p>
        <h1 class="wiz-panel-title">Ordens aguardando configuração</h1>
        <p class="wiz-panel-subtitle">Selecione uma ordem criada pelo PCP para cadastrar peças, definir Caixa Teste e construir a rota da planta.</p>
      </div>
      <button type="button" class="btn-secondary" @click="$emit('atualizar')">Atualizar fila</button>
    </div>
    <div v-if="ordensPendentes.length === 0" class="queue-empty">
      <CheckCircle :size="25" aria-hidden="true" />
      <span>Não há ordens aguardando Modelagem.</span>
    </div>
    <div v-else class="queue-list">
      <article v-for="ordem in ordensPendentes" :key="ordem.id" class="queue-item">
        <div>
          <span class="queue-code">{{ ordem.codigoBarras }}</span>
          <h2>{{ ordem.modelo?.nome || 'Modelo sem nome' }}</h2>
          <p>Código {{ ordem.modelo?.codigoProduto || '—' }} · {{ ordem.planta?.nome || 'Planta' }} · Prioridade {{ ordem.prioridadePcp }}</p>
        </div>
        <button type="button" class="btn-primary" @click="$emit('selecionar', ordem)">
          Configurar <ArrowRight :size="15" />
        </button>
      </article>
    </div>
  </section>
</template>

<style scoped>
.wiz-card { position: relative; overflow: visible; background: #fff; border: 1px solid #e2e8f0; border-radius: 1rem; padding: clamp(1.25rem, 3vw, 2rem); box-shadow: 0 8px 24px rgba(15, 23, 42, .05); }
.wiz-panel-header { margin-bottom: 1.3rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .88rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.55rem; border-radius: .65rem; padding: .6rem .9rem; font: inherit; font-size: .78rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.queue-card { min-height: 17rem; }
.queue-empty { display: flex; align-items: center; justify-content: center; gap: .65rem; min-height: 10rem; border: 1px dashed #cbd5e1; border-radius: .8rem; color: #64748b; font-size: .85rem; }
.queue-list { display: flex; flex-direction: column; gap: .65rem; }
.queue-item { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 1rem; border: 1px solid #e2e8f0; border-radius: .8rem; background: #fbfdff; }
.queue-item h2 { margin: .25rem 0; font-size: 1rem; font-weight: 800; }
.queue-item p { margin: 0; color: #64748b; font-size: .75rem; }
.queue-code { color: #1d4ed8; font: 750 .72rem ui-monospace, SFMono-Regular, monospace; }
@media (max-width: 700px) {
  .queue-item { align-items: flex-start; flex-direction: column; }
}
</style>

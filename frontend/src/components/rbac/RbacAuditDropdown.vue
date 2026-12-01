<script setup lang="ts">
import type { AuditEntry } from '../../composables/useAdminRbac'

defineProps<{
  showAudit: boolean
  auditLoading: boolean
  auditError: string
  auditItems: AuditEntry[]
  auditTotal: number
}>()

const emit = defineEmits<{
  toggle: []
  refresh: []
  'load-more': []
}>()
</script>

<template>
  <div class="audit-control">
    <button
      type="button"
      class="btn-edit-user"
      :aria-expanded="showAudit"
      @click="emit('toggle')"
    >
      Auditoria de acessos
    </button>
    <div
      v-if="showAudit"
      class="audit-dropdown"
      role="region"
      aria-label="Histórico de acessos RBAC"
    >
      <div class="audit-heading">
        <strong>Histórico de alterações</strong>
        <button
          type="button"
          class="btn-edit-user"
          :disabled="auditLoading"
          @click="emit('refresh')"
        >
          Atualizar
        </button>
      </div>
      <p v-if="auditError" role="alert">{{ auditError }}</p>
      <p v-else-if="auditLoading && !auditItems.length">Carregando auditoria...</p>
      <p v-else-if="!auditItems.length">Nenhuma alteração registrada.</p>
      <div v-for="entry in auditItems" :key="entry.id" class="audit-entry">
        <strong>{{ entry.acao.replaceAll('_', ' ') }}</strong>
        <small>
          {{ new Date(entry.createdAt).toLocaleString('pt-BR') }} ·
          {{ entry.usuario?.nomeCompleto || 'Sistema' }}
        </small>
        <details>
          <summary>Ver dados alterados</summary>
          <pre>Antes: {{ JSON.stringify(entry.dadosAnteriores, null, 2) }}
Depois: {{ JSON.stringify(entry.dadosNovos, null, 2) }}</pre>
        </details>
      </div>
      <button
        v-if="auditItems.length < auditTotal"
        type="button"
        class="btn-edit-user"
        :disabled="auditLoading"
        @click="emit('load-more')"
      >
        Carregar mais
      </button>
    </div>
  </div>
</template>

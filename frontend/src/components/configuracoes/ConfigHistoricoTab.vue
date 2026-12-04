<script setup lang="ts">
import { Search } from '@lucide/vue'
import type { ConfiguracaoHistoricoItem } from '../../api/configuracoes-sistema.service'
import {
  apresentarConfiguracao,
  formatarDataAuditoria,
  formatarValorVisual,
} from '../../composables/useConfiguracoesSistema'

defineProps<{
  searchHistorico: string
  historicoFiltrado: ConfiguracaoHistoricoItem[]
}>()

const emit = defineEmits<{
  (e: 'update:searchHistorico', value: string): void
}>()
</script>

<template>
  <section class="tab-pane">
    <div class="pane-header">
      <h2 class="pane-title">Auditoria de Configurações</h2>
    </div>

    <div class="filter-bar">
      <div class="search-box">
        <Search :size="16" />
        <input
          :value="searchHistorico"
          @input="emit('update:searchHistorico', ($event.target as HTMLInputElement).value)"
          type="text"
          placeholder="Buscar por chave de configuração, operador ou justificativa..."
          aria-label="Filtrar histórico de auditoria"
        />
      </div>
      <span class="results-count">{{ historicoFiltrado.length }} alterações auditadas</span>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width: 140px;">Data & Hora</th>
            <th>Configuração</th>
            <th>Valor Anterior</th>
            <th>Novo Valor</th>
            <th>Usuário Responsável</th>
            <th>Justificativa Operacional</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="h in historicoFiltrado" :key="h.id">
            <td class="font-mono text-xs text-slate-600 whitespace-nowrap">
              {{ formatarDataAuditoria(h.createdAt) }}
            </td>
            <td class="font-bold text-slate-800">
              <div v-if="h.configuracao">
                <div>{{ apresentarConfiguracao({
                  chave: h.configuracao.chave,
                  descricao: h.configuracao.descricao,
                  tipo: h.configuracao.tipo as any,
                  valorJson: h.valorNovo,
                }).titulo }}</div>
                <div class="font-mono text-[11px] font-normal text-slate-400">{{ h.configuracao.chave }}</div>
              </div>
              <span v-else>Configuração</span>
            </td>
            <td>
              <span class="pill-diff-old">{{ formatarValorVisual(h.valorAnterior) }}</span>
            </td>
            <td>
              <span class="pill-diff-new">{{ formatarValorVisual(h.valorNovo) }}</span>
            </td>
            <td class="text-slate-700 font-medium">
              {{ h.usuarioNome || 'Administrador' }}
            </td>
            <td class="text-slate-600 text-sm">
              {{ h.justificativa || 'Sem justificativa registrada' }}
            </td>
          </tr>
          <tr v-if="historicoFiltrado.length === 0">
            <td colspan="6" class="empty-cell">Nenhum registro de auditoria encontrado.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.pane-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  gap: 1rem;
}
.pane-title {
  font-size: 1.0625rem;
  font-weight: 700;
  color: #1e293b;
  margin: 0;
}
.filter-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.75rem;
  gap: 1rem;
}
.search-box {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  padding: 0.375rem 0.75rem;
  flex: 1;
  max-width: 28rem;
}
.search-box input {
  border: none;
  outline: none;
  font-size: 0.8125rem;
  width: 100%;
}
.results-count {
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 600;
}
.table-container {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  overflow-x: auto;
}
.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
  text-align: left;
}
.data-table th {
  background: #f8fafc;
  color: #475569;
  font-weight: 700;
  padding: 0.625rem 0.875rem;
  border-bottom: 1px solid #e2e8f0;
  white-space: nowrap;
}
.data-table td {
  padding: 0.625rem 0.875rem;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}
.data-table tr:hover {
  background: #f8fafc;
}
.empty-cell {
  text-align: center;
  color: #94a3b8;
  padding: 2rem !important;
}
.pill-diff-old {
  font-size: 0.75rem;
  font-family: monospace;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #475569;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}
.pill-diff-new {
  font-size: 0.75rem;
  font-family: monospace;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1d4ed8;
  font-weight: 600;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}
</style>

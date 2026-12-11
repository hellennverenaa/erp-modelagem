<script setup lang="ts">
import { computed } from 'vue'

export type StatusVariant =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'purple'
  | 'indigo'
  | 'orange'
  | 'neutral'

const props = withDefaults(
  defineProps<{
    status?: string
    label?: string
    variant?: StatusVariant
    size?: 'xs' | 'sm' | 'md'
    dot?: boolean
  }>(),
  {
    status: '',
    label: undefined,
    variant: undefined,
    size: 'sm',
    dot: true,
  },
)

const STATUS_MAP: Record<string, { label: string; variant: StatusVariant }> = {
  // Ordens de Teste / Produção
  AGUARDANDO_MODELAGEM: { label: 'Aguardando Modelagem', variant: 'orange' },
  AGUARDANDO_MATERIAL: { label: 'Aguardando Material', variant: 'warning' },
  CONFERENCIA_INICIAL: { label: 'Conferência Inicial', variant: 'info' },
  AGUARDANDO_VALIDACAO: { label: 'Aguardando Validação', variant: 'warning' },
  EM_CORTE: { label: 'Em Corte', variant: 'info' },
  INSPECAO_QUALIDADE: { label: 'Inspeção Qualidade', variant: 'purple' },
  EM_RETRABALHO: { label: 'Em Retrabalho', variant: 'orange' },
  SERIGRAFIA: { label: 'Serigrafia', variant: 'info' },
  APOIO: { label: 'Apoio', variant: 'info' },
  BORDADO: { label: 'Bordado', variant: 'info' },
  COSTURA_PROGRAMADA: { label: 'Costura Programada', variant: 'info' },
  COSTURA: { label: 'Costura', variant: 'info' },
  PRE_FABRICADO: { label: 'Pré-fabricado', variant: 'info' },
  MONTAGEM: { label: 'Montagem', variant: 'indigo' },
  VULCANIZADO: { label: 'Vulcanizado', variant: 'indigo' },
  LABORATORIO: { label: 'Laboratório', variant: 'purple' },
  AGUARDANDO_RESULTADO_FINAL: { label: 'Aguardando Avaliação', variant: 'indigo' },
  APROVACAO_CONCESSAO: { label: 'Aprovação/Concessão', variant: 'warning' },
  APROVADO_COM_CONCESSAO: { label: 'Aprovado c/ Concessão', variant: 'warning' },
  APROVADO_CONCESSAO: { label: 'Aprovado c/ Concessão', variant: 'warning' },
  APROVADO: { label: 'Aprovado', variant: 'success' },
  REPROVADO: { label: 'Reprovado', variant: 'danger' },
  LIBERADO_PRODUCAO: { label: 'Liberado Produção', variant: 'success' },

  // Modelos
  CADASTRADO: { label: 'Cadastrado', variant: 'neutral' },
  EM_TESTE: { label: 'Em Teste', variant: 'info' },
  LIBERADO: { label: 'Liberado', variant: 'success' },
  NAO_LIBERADO: { label: 'Não Liberado', variant: 'danger' },

  // Prioridades
  ALTA: { label: 'Alta', variant: 'danger' },
  MEDIA: { label: 'Média', variant: 'warning' },
  BAIXA: { label: 'Baixa', variant: 'neutral' },

  // Estados Genéricos / Infra / Rede / Fluxo / Inspeção / Lotes
  PENDENTE: { label: 'Pendente', variant: 'warning' },
  EM_ANDAMENTO: { label: 'Em Andamento', variant: 'info' },
  CONCLUIDO: { label: 'Concluído', variant: 'success' },
  CONCLUIDA: { label: 'Concluída', variant: 'success' },
  CANCELADO: { label: 'Cancelado', variant: 'danger' },
  CANCELADA: { label: 'Cancelada', variant: 'danger' },
  BLOQUEADO: { label: 'Bloqueado', variant: 'danger' },
  BLOQUEADA: { label: 'Bloqueada', variant: 'danger' },
  CONFORME: { label: 'Conforme', variant: 'success' },
  NAO_CONFORME: { label: 'Não Conforme', variant: 'danger' },
  AGUARDANDO_INSPECAO: { label: 'Aguardando Inspeção', variant: 'warning' },
  EM_INSPECAO: { label: 'Em Inspeção', variant: 'purple' },
  ABERTO: { label: 'Aberto', variant: 'info' },
  ABERTA: { label: 'Aberta', variant: 'info' },
  FECHADO: { label: 'Fechado', variant: 'neutral' },
  FECHADA: { label: 'Fechada', variant: 'neutral' },
  ATIVO: { label: 'Ativo', variant: 'success' },
  ATIVA: { label: 'Ativa', variant: 'success' },
  INATIVO: { label: 'Inativo', variant: 'danger' },
  INATIVA: { label: 'Inativa', variant: 'danger' },
  ONLINE: { label: 'Online', variant: 'success' },
  OFFLINE: { label: 'Offline', variant: 'danger' },
  CONNECTED: { label: 'Live Sync Ativo', variant: 'success' },
  DISCONNECTED: { label: 'Offline', variant: 'neutral' },
  PARCIAL: { label: 'Avanço Parcial (TASK-048)', variant: 'success' },
  TOTAL: { label: 'Fluxo Total (Bloco)', variant: 'neutral' },

  // Categorias de Histórico
  CONFIGURACAO: { label: 'Configuração', variant: 'indigo' },
  MODELAGEM_ROTAS: { label: 'Modelagem e Rotas', variant: 'indigo' },
  ORDEM: { label: 'Ordem', variant: 'info' },
  BIPAGEM: { label: 'Bipagem', variant: 'info' },
  QUALIDADE: { label: 'Qualidade', variant: 'success' },
  OCORRENCIA: { label: 'Ocorrência', variant: 'warning' },
  RETRABALHO: { label: 'Retrabalho', variant: 'orange' },
  CHECKLIST: { label: 'Checklist', variant: 'success' },
  CORTE_APOIO: { label: 'Corte e Apoio', variant: 'purple' },
  RBAC: { label: 'Perfis e Permissões', variant: 'warning' },
}

const VARIANT_CLASSES: Record<StatusVariant, { pill: string; dot: string }> = {
  success: {
    pill: 'bg-status-success-bg text-status-success-text border-status-success-border',
    dot: 'bg-status-success-dot',
  },
  warning: {
    pill: 'bg-status-warning-bg text-status-warning-text border-status-warning-border',
    dot: 'bg-status-warning-dot',
  },
  danger: {
    pill: 'bg-status-danger-bg text-status-danger-text border-status-danger-border',
    dot: 'bg-status-danger-dot',
  },
  info: {
    pill: 'bg-status-info-bg text-status-info-text border-status-info-border',
    dot: 'bg-status-info-dot',
  },
  purple: {
    pill: 'bg-sky-50 text-sky-700 border-sky-200',
    dot: 'bg-sky-600',
  },
  indigo: {
    pill: 'bg-blue-50 text-blue-700 border-blue-200',
    dot: 'bg-blue-600',
  },
  orange: {
    pill: 'bg-slate-50 text-slate-700 border-slate-300',
    dot: 'bg-slate-500',
  },
  neutral: {
    pill: 'bg-status-neutral-bg text-status-neutral-text border-status-neutral-border',
    dot: 'bg-status-neutral-dot',
  },
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'px-2 py-0.5 text-[11px] gap-1',
  sm: 'px-2.5 py-0.5 text-xs gap-1.5',
  md: 'px-3 py-1 text-xs gap-1.5',
}

const resolved = computed(() => {
  const key = (props.status || '').trim().toUpperCase()
  const mapped = STATUS_MAP[key]
  const variant: StatusVariant = props.variant ?? mapped?.variant ?? 'neutral'
  const text = props.label ?? mapped?.label ?? (props.status || '—')
  return {
    variant,
    text,
    classes: VARIANT_CLASSES[variant],
  }
})
</script>

<template>
  <span
    class="inline-flex items-center rounded-md border font-semibold whitespace-nowrap leading-tight tracking-tight"
    :class="[resolved.classes.pill, SIZE_CLASSES[size]]"
  >
    <span
      v-if="dot"
      class="h-1.5 w-1.5 shrink-0 rounded-full"
      :class="resolved.classes.dot"
      aria-hidden="true"
    />
    <slot>{{ resolved.text }}</slot>
  </span>
</template>

<script setup lang="ts">
import type { Component } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight } from '@lucide/vue'
import StatusBadge, { type StatusVariant } from './StatusBadge.vue'

export interface BreadcrumbItem {
  label: string
  to?: string
}

export interface HeaderBadgeItem {
  label: string
  status?: string
  variant?: StatusVariant
  dot?: boolean
}

withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    eyebrow?: string
    breadcrumbs?: BreadcrumbItem[]
    icon?: Component
    badges?: HeaderBadgeItem[]
  }>(),
  {
    subtitle: undefined,
    eyebrow: undefined,
    breadcrumbs: () => [],
    icon: undefined,
    badges: () => [],
  },
)
</script>

<template>
  <header class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 mb-3.5 border-b border-slate-200/80">
    <div class="min-w-0 flex-1">
      <nav
        v-if="breadcrumbs.length > 0"
        class="mb-1 flex flex-wrap items-center gap-1 text-xs font-medium text-slate-400"
        aria-label="Breadcrumb"
      >
        <template v-for="(crumb, index) in breadcrumbs" :key="`${crumb.label}-${index}`">
          <ChevronRight v-if="index > 0" :size="12" class="text-slate-300 shrink-0" aria-hidden="true" />
          <RouterLink
            v-if="crumb.to"
            :to="crumb.to"
            class="transition-colors hover:text-brand-primary"
          >
            {{ crumb.label }}
          </RouterLink>
          <span v-else :class="index === breadcrumbs.length - 1 ? 'text-slate-500' : ''">
            {{ crumb.label }}
          </span>
        </template>
      </nav>

      <div class="flex flex-wrap items-center gap-2.5">
        <h1 class="font-display text-xl font-semibold tracking-tight text-slate-900">
          {{ title }}
        </h1>
        <StatusBadge
          v-for="(badge, idx) in badges"
          :key="`${badge.label}-${idx}`"
          :status="badge.status"
          :label="badge.label"
          :variant="badge.variant"
          :dot="badge.dot"
          size="xs"
        />
        <slot name="badges" />
      </div>

      <p v-if="subtitle" class="mt-1 text-sm text-slate-500">
        {{ subtitle }}
      </p>
    </div>

    <div
      v-if="$slots.actions"
      class="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0"
    >
      <slot name="actions" />
    </div>
  </header>
</template>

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
  <header class="flex flex-col gap-3 border-b border-slate-200/90 pb-4 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex min-w-0 items-start gap-3.5">
      <div
        v-if="icon || $slots.icon"
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-primary-dark text-white shadow-card"
        aria-hidden="true"
      >
        <slot name="icon">
          <component :is="icon" :size="20" />
        </slot>
      </div>

      <div class="min-w-0 flex-1">
        <nav
          v-if="breadcrumbs.length > 0"
          class="mb-1 flex flex-wrap items-center gap-1 text-[11px] font-semibold text-content-muted"
          aria-label="Breadcrumb"
        >
          <template v-for="(crumb, index) in breadcrumbs" :key="`${crumb.label}-${index}`">
            <ChevronRight v-if="index > 0" :size="12" class="text-content-subtle shrink-0" aria-hidden="true" />
            <RouterLink
              v-if="crumb.to"
              :to="crumb.to"
              class="transition-colors hover:text-brand-primary"
            >
              {{ crumb.label }}
            </RouterLink>
            <span v-else :class="index === breadcrumbs.length - 1 ? 'text-content-secondary' : ''">
              {{ crumb.label }}
            </span>
          </template>
        </nav>

        <p
          v-else-if="eyebrow"
          class="mb-0.5 text-[11px] font-bold uppercase tracking-wider text-brand-accent"
        >
          {{ eyebrow }}
        </p>

        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="font-display text-xl font-extrabold tracking-tight text-content-primary sm:text-2xl">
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

        <p v-if="subtitle" class="mt-1 text-xs leading-relaxed text-content-muted sm:text-sm">
          {{ subtitle }}
        </p>
      </div>
    </div>

    <div
      v-if="$slots.actions"
      class="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0"
    >
      <slot name="actions" />
    </div>
  </header>
</template>

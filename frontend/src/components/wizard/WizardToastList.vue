<script setup lang="ts">
import { AlertCircle, CheckCircle } from '@lucide/vue'
import type { Toast } from '../../composables/useWizardCriacaoTeste'

defineProps<{
  toasts: Toast[]
}>()
</script>

<template>
  <div class="wiz-toasts" aria-live="polite">
    <div v-for="item in toasts" :key="item.id" :class="['wiz-toast', `wiz-toast--${item.type}`]">
      <CheckCircle v-if="item.type === 'success'" :size="16" aria-hidden="true" />
      <AlertCircle v-else :size="16" aria-hidden="true" />
      <span class="wiz-toast-text">{{ item.message }}</span>
    </div>
  </div>
</template>

<style scoped>
.wiz-toasts {
  position: fixed;
  top: 1rem;
  right: 1rem;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  gap: .5rem;
  max-width: min(24rem, calc(100vw - 2rem));
}
.wiz-toast {
  display: flex;
  align-items: flex-start;
  gap: .5rem;
  padding: .75rem .9rem;
  border: 1px solid;
  border-radius: .7rem;
  background: #fff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, .12);
  font-size: .78rem;
}
.wiz-toast--success { border-color: #bbf7d0; color: #166534; }
.wiz-toast--error { border-color: #fecaca; color: #b91c1c; }
</style>

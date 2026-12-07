<script setup lang="ts">
import AppShell from './components/ui/AppShell.vue'
import ConfirmModal from './components/common/ConfirmModal.vue'
import { useConfirmModal } from './composables/useConfirmModal'

const { state: confirmState, accept: acceptConfirm, cancel: cancelConfirm } = useConfirmModal()
</script>

<template>
  <AppShell>
    <RouterView />
  </AppShell>
  <ConfirmModal
    :show="confirmState.show"
    :title="confirmState.title"
    :message="confirmState.message"
    :confirm-label="confirmState.confirmLabel"
    :cancel-label="confirmState.cancelLabel"
    :loading="confirmState.loading"
    @confirm="acceptConfirm"
    @cancel="cancelConfirm"
  />
</template>

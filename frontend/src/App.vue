<script setup lang="ts">
import AppShell from './components/ui/AppShell.vue'
import ConfirmModal from './components/common/ConfirmModal.vue'
import { useConfirmModal } from './composables/useConfirmModal'
import { authStore } from './api/auth.store'

const { state: confirmState, accept: acceptConfirm, cancel: cancelConfirm } = useConfirmModal()
</script>

<template>
  <AppShell>
    <RouterView :key="authStore.plantaSwitchVersion.value" />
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

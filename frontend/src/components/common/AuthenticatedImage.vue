<script setup lang="ts">
import { ref, watch } from 'vue'
import api from '../../api/axios'

const props = defineProps<{ src: string; alt?: string }>()
const blobUrl = ref('')

watch(() => props.src, async (src, _previous, onCleanup) => {
  const controller = new AbortController()
  let objectUrl = ''
  blobUrl.value = ''
  onCleanup(() => {
    controller.abort()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  })
  try {
    // Nunca encaminha o token a URLs de terceiros fornecidas nos dados da API.
    const pathname = new URL(src, window.location.origin).pathname
    const match = pathname.match(/(?:^|\/)uploads\/([^/]+)$/)
    if (!match?.[1]) return
    const filename = decodeURIComponent(match[1])
    if (/[\\/]/.test(filename) || filename.includes('\0') || filename === '.' || filename === '..') return
    const { data } = await api.get<Blob>(`uploads/${encodeURIComponent(filename)}`, {
      responseType: 'blob', signal: controller.signal,
    })
    if (controller.signal.aborted) return
    objectUrl = URL.createObjectURL(data)
    blobUrl.value = objectUrl
  } catch {
    if (controller.signal.aborted) return
    // Arquivos indisponíveis ou sem autorização não são exibidos.
    blobUrl.value = ''
  }
}, { immediate: true })
</script>

<template>
  <img v-if="blobUrl" :src="blobUrl" :alt="alt" />
  <span v-else role="img" :aria-label="alt || 'Imagem indisponível'" />
</template>

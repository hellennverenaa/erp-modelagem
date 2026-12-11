<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>
<template>
  <main class="min-h-screen grid place-items-center bg-slate-50 p-6 text-center">
    <section><p class="text-sm font-semibold text-blue-700">Erro 404</p><h1 class="mt-2 text-3xl font-bold text-slate-900">Página não encontrada</h1><p class="mt-3 text-slate-600">Confira o endereço ou volte ao início.</p><RouterLink class="mt-6 inline-block rounded-lg bg-blue-700 px-4 py-2 text-white" to="/">Voltar ao início</RouterLink></section>
  </main>
</template>

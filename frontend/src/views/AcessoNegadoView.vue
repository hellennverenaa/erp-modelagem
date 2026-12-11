<script setup lang="ts">
import { useRouter } from 'vue-router'
import { authStore } from '../api/auth.store'
const router = useRouter()
function sair() { authStore.logout(); void router.push({ name: 'login' }) }
</script>
<template>
  <main class="min-h-screen grid place-items-center bg-slate-50 p-6 text-center">
    <section class="max-w-lg rounded-2xl bg-white p-8 shadow">
      <h1 class="text-2xl font-bold text-slate-900">Acesso negado</h1>
      <p class="mt-3 text-slate-600">Você não tem permissão para acessar esta página.</p>
      <div class="mt-6 flex justify-center gap-3">
        <button class="rounded-lg bg-blue-700 px-4 py-2 text-white" @click="router.push('/')">Voltar ao início</button>
        <button class="rounded-lg border px-4 py-2 text-slate-700" @click="sair">Sair</button>
      </div>
    </section>
  </main>
</template>

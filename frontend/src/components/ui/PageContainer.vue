<script setup lang="ts">
withDefaults(
  defineProps<{
    as?: 'div' | 'section' | 'main'
  }>(),
  {
    as: 'div',
  },
)
</script>

<template>
  <component :is="as" class="page-container">
    <slot />
  </component>
</template>

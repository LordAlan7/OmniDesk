<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="page-header-std">
    <div>
      <h1 class="page-title">{{ title }}</h1>
      <p v-if="description" class="page-desc">{{ description }}</p>
    </div>
    <div class="page-actions"><slot /></div>
  </div>
</template>

<style scoped>
.page-header-std {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 32px;
}
.page-desc {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-muted);
}
.page-actions {
  display: flex;
  gap: 8px;
}
</style>

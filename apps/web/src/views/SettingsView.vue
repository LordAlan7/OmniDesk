<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useTheme } from '@/composables/useTheme'

const { scheme, toggle } = useTheme()
const dark = computed(() => scheme.value === 'dark')
</script>

<template>
  <main>
    <PageHeader title="Configuración" description="Ajustes globales de la aplicación." />

    <section class="app-card settings-card">
      <div class="row">
        <div>
          <p class="label">Modo oscuro</p>
          <p class="hint">{{ dark ? 'Tema oscuro activado' : 'Tema claro activado' }}</p>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          :aria-checked="dark"
          aria-label="Cambiar entre modo claro y oscuro"
          :class="{ on: dark }"
          @click="toggle($event)"
        >
          <span class="thumb"><AppIcon :name="dark ? 'moon' : 'sun'" :size="14" /></span>
        </button>
      </div>
      <p class="note">Tu preferencia se guarda en este navegador.</p>
    </section>
  </main>
</template>

<style scoped>
.settings-card {
  max-width: 560px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.label {
  margin: 0;
  font-weight: 500;
}
.hint,
.note {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-muted);
}
.note {
  margin-top: 16px;
  font-size: 0.75rem;
}
.switch {
  position: relative;
  flex: none;
  width: 54px;
  height: 30px;
  padding: 0;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: var(--surface-2);
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.switch.on {
  background: var(--brand);
  border-color: var(--brand);
}
.thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #fff;
  color: var(--gray-7);
  transition: transform 0.15s;
}
.switch.on .thumb {
  transform: translateX(24px);
  color: var(--brand-7);
}
.switch:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>

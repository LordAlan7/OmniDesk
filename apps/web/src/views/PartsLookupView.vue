<script setup lang="ts">
import { computed, ref } from 'vue'
import PartIntakeForm from '../components/PartIntakeForm.vue'
import PartsLookupPanel from '../components/PartsLookupPanel.vue'
import { INVENTORY_WRITE, type CreatedProduct } from '../services/inventory'
import { hasPermission } from '../services/session'

/** Contrato v2.0: todos los roles menos Employee pueden dar de alta refacciones. */
const canCreate = computed(() => hasPermission(INVENTORY_WRITE))
const showIntake = ref(false)
const lastCreated = ref<CreatedProduct | null>(null)
/** Cambiar la llave vuelve a montar el panel para que la búsqueda incluya la nueva refacción. */
const panelKey = ref(0)

function onCreated(product: CreatedProduct): void {
  lastCreated.value = product
  showIntake.value = false
  panelKey.value++
}

function openIntake(): void {
  lastCreated.value = null
  showIntake.value = true
}
</script>

<template>
  <main class="page">
    <div class="card">
      <RouterLink to="/" class="back-link">← Volver al inicio</RouterLink>
      <div class="title-row">
        <h1>Refacciones y existencias</h1>
        <button
          v-if="canCreate && !showIntake"
          type="button"
          class="btn btn-primary"
          data-testid="open-part-intake"
          @click="openIntake"
        >
          + Nueva refacción
        </button>
      </div>
      <p class="description">
        Busca refacciones por código o nombre, consulta existencias por ubicación y,
        con un VIN, las compatibles de una motocicleta concreta.
      </p>
      <p v-if="lastCreated" class="success" role="status" data-testid="part-created">
        Se dio de alta <strong>{{ lastCreated.name }}</strong>
        (<span class="mono">{{ lastCreated.sku }}</span>) con {{ lastCreated.stockTotal }} pieza(s)
        y {{ lastCreated.compatibleModelIds.length }} modelo(s) compatible(s).
      </p>
      <PartIntakeForm v-if="showIntake" @created="onCreated" @cancel="showIntake = false" />
      <PartsLookupPanel v-else :key="panelKey" />
    </div>
  </main>
</template>

<style scoped>
.page {
  min-height: 100vh;
  padding: 32px 16px;
  background: var(--surface-2);
  color: var(--surface-2);
  font-family: 'Inter', Arial, sans-serif;
}

.card {
  max-width: 900px;
  margin: auto;
  padding: 32px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: 0 4px 6px -1px rgba(15, 23, 42, 0.05);
}

.back-link {
  color: var(--brand-text);
  text-decoration: none;
  font-weight: 600;
  display: inline-block;
  margin-bottom: 16px;
}

.back-link:hover { text-decoration: underline; }

h1 { margin: 0 0 8px; font-size: 24px; }

.title-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.success {
  margin: 0 0 16px;
  padding: 12px 16px;
  background: var(--success-bg);
  border: 1px solid var(--success-border);
  border-radius: 6px;
  color: var(--success-text);
}

.mono { font-family: 'JetBrains Mono', monospace; }

.btn {
  padding: 10px 16px;
  border-radius: 6px;
  font: inherit;
  font-weight: 600;
  border: 1px solid transparent;
  cursor: pointer;
}

.btn:focus-visible { outline: 3px solid var(--brand); outline-offset: 3px; }
.btn-primary { background: var(--brand); color: #fff; }
.btn-primary:hover { background: var(--brand-hover); }

.description { color: var(--text-muted); margin-bottom: 24px; line-height: 1.5; }

@media (max-width: 768px) {
  .card { padding: 20px; }
  .page { padding: 16px; }
}
</style>

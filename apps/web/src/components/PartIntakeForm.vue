<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ApiError } from '@/api/http'
import {
  createProduct,
  createSupplier,
  listLocations,
  listProductCategories,
  listSuppliers,
  listVehicleModels,
  type CreatedProduct,
  type InventoryLocation,
  type ProductCategory,
  type ProductIntakeInput,
  type Supplier,
  type VehicleModel,
} from '../services/inventory'

/**
 * Alta de refacción en Inventario (contrato v2.0, W4 POST /inventory/products).
 * Inventario es la fuente de verdad: aquí solo se captura y se envía.
 * Precio y costo se envían pero nunca vuelven en las lecturas (§4).
 */
const emit = defineEmits<{
  (e: 'created', product: CreatedProduct): void
  (e: 'cancel'): void
}>()

const MONEY = /^\d{1,8}(\.\d{1,2})?$/

const form = reactive({
  name: '',
  sku: '',
  extraCodes: '',
  categoryId: '',
  brand: '',
  partNumber: '',
  supplierId: '',
  modelIds: [] as string[],
  quantity: '0',
  locationId: '',
  price: '',
  cost: '',
  minStock: '',
  warrantyMonths: '',
  description: '',
})

const errors = reactive<Record<string, string>>({})
const submitError = ref('')
const submitting = ref(false)

// --- Catálogos del formulario ---
const categories = ref<ProductCategory[]>([])
const suppliers = ref<Supplier[]>([])
const locations = ref<InventoryLocation[]>([])
const models = ref<VehicleModel[]>([])
const catalogsLoading = ref(true)
const catalogsError = ref('')
const modelFilter = ref('')

const filteredModels = computed(() => {
  const q = modelFilter.value.trim().toLowerCase()
  if (!q) return models.value
  return models.value.filter((m) => `${m.brand} ${m.model}`.toLowerCase().includes(q))
})

function modelLabel(m: VehicleModel): string {
  const years = m.yearFrom ? ` (${m.yearFrom}${m.yearTo && m.yearTo !== m.yearFrom ? `–${m.yearTo}` : ''})` : ''
  return `${m.brand} ${m.model}${years}`
}

async function loadCatalogs(): Promise<void> {
  catalogsLoading.value = true
  catalogsError.value = ''
  try {
    const [c, s, l, m] = await Promise.all([
      listProductCategories(),
      listSuppliers(),
      listLocations(),
      listVehicleModels(),
    ])
    categories.value = c
    suppliers.value = s
    locations.value = l
    models.value = m
    form.locationId = l.find((loc) => loc.code === 'MAIN')?.id ?? l[0]?.id ?? ''
  } catch (cause) {
    catalogsError.value =
      cause instanceof ApiError ? cause.message : 'No se pudieron cargar los catálogos de inventario.'
  } finally {
    catalogsLoading.value = false
  }
}

onMounted(loadCatalogs)

// --- Proveedor nuevo en línea ---
const newSupplierOpen = ref(false)
const newSupplier = reactive({ name: '', contactName: '', phone: '' })
const newSupplierError = ref('')
const savingSupplier = ref(false)
let supplierKey: { fingerprint: string; key: string } | null = null

async function saveSupplier(): Promise<void> {
  newSupplierError.value = ''
  const input = {
    name: newSupplier.name.trim(),
    ...(newSupplier.contactName.trim() ? { contactName: newSupplier.contactName.trim() } : {}),
    ...(newSupplier.phone.trim() ? { phone: newSupplier.phone.trim() } : {}),
  }
  if (input.name.length < 2) {
    newSupplierError.value = 'El nombre del proveedor debe tener al menos 2 caracteres.'
    return
  }
  const fingerprint = JSON.stringify(input)
  if (supplierKey?.fingerprint !== fingerprint) supplierKey = { fingerprint, key: crypto.randomUUID() }

  savingSupplier.value = true
  try {
    const supplier = await createSupplier(input, supplierKey.key)
    suppliers.value = [...suppliers.value, supplier].sort((a, b) => a.name.localeCompare(b.name, 'es'))
    form.supplierId = supplier.id
    newSupplierOpen.value = false
    Object.assign(newSupplier, { name: '', contactName: '', phone: '' })
    supplierKey = null
  } catch (cause) {
    newSupplierError.value = cause instanceof ApiError ? cause.message : 'No se pudo crear el proveedor.'
  } finally {
    savingSupplier.value = false
  }
}

// --- Validación y envío ---
function optionalInt(value: string, field: string, label: string, max: number): number | undefined {
  const text = value.trim()
  if (!text) return undefined
  const n = Number(text)
  if (!Number.isInteger(n) || n < 0 || n > max) {
    errors[field] = `${label} debe ser un número entero entre 0 y ${max}.`
    return undefined
  }
  return n
}

function optionalMoney(value: string, field: string, label: string): number | undefined {
  const text = value.trim().replace(',', '.')
  if (!text) return undefined
  if (!MONEY.test(text)) {
    errors[field] = `${label} debe ser un importe válido (máximo 2 decimales).`
    return undefined
  }
  return Number(text)
}

function buildInput(): ProductIntakeInput | null {
  for (const key of Object.keys(errors)) delete errors[key]

  const name = form.name.trim()
  const sku = form.sku.trim()
  if (name.length < 2) errors.name = 'El nombre debe tener al menos 2 caracteres.'
  if (!sku) errors.sku = 'El código (SKU) es obligatorio.'
  if (!form.categoryId) errors.categoryId = 'Selecciona el tipo de refacción.'

  const quantity = optionalInt(form.quantity, 'quantity', 'La cantidad', 100000) ?? 0
  const minStock = optionalInt(form.minStock, 'minStock', 'El stock mínimo', 100000)
  const warrantyMonths = optionalInt(form.warrantyMonths, 'warrantyMonths', 'La garantía', 120)
  const price = optionalMoney(form.price, 'price', 'El precio')
  const cost = optionalMoney(form.cost, 'cost', 'El costo')

  const extra = form.extraCodes
    .split(/[,\n]/)
    .map((c) => c.trim())
    .filter(Boolean)
  if (extra.length > 9) errors.extraCodes = 'Máximo 9 códigos adicionales.'
  // El SKU va como código principal; los demás se agregan sin repetir.
  const codes = [...new Set([sku, ...extra])].map((value) => ({ value }))

  if (Object.keys(errors).length) return null

  const text = (v: string) => v.trim() || undefined
  return {
    sku,
    name,
    categoryId: form.categoryId,
    brand: text(form.brand),
    partNumber: text(form.partNumber),
    description: text(form.description),
    supplierId: form.supplierId || undefined,
    price,
    cost,
    minStock,
    warrantyMonths,
    codes: extra.length ? codes : undefined,
    modelIds: form.modelIds.length ? [...form.modelIds] : undefined,
    initialStock: { quantity, locationId: form.locationId || undefined },
  }
}

/**
 * §7: la misma llave mientras el contenido no cambie (reintento seguro tras un corte);
 * si el usuario corrige algo, llave nueva (Inventario rechaza llave repetida con otro cuerpo).
 */
let productKey: { fingerprint: string; key: string } | null = null

async function submit(): Promise<void> {
  submitError.value = ''
  const input = buildInput()
  if (!input) return

  const fingerprint = JSON.stringify(input)
  if (productKey?.fingerprint !== fingerprint) productKey = { fingerprint, key: crypto.randomUUID() }

  submitting.value = true
  try {
    const product = await createProduct(input, productKey.key)
    productKey = null
    emit('created', product)
  } catch (cause) {
    if (cause instanceof ApiError) {
      for (const d of cause.details ?? []) {
        const field = d.field?.split('.')[0]
        if (field && field in form) errors[field] = d.message
      }
      submitError.value =
        cause.code === 'INVENTORY_CONFLICT'
          ? cause.message
          : cause.kind === 'client'
            ? cause.message
            : `${cause.message} Puedes volver a intentarlo: no se duplicará la refacción.`
    } else {
      submitError.value = 'No se pudo dar de alta la refacción.'
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <form class="intake" novalidate data-testid="part-intake-form" @submit.prevent="submit">
    <h2>Nueva refacción</h2>

    <p v-if="catalogsLoading" class="muted">Cargando catálogos…</p>
    <div v-else-if="catalogsError" class="error-box" role="alert">
      <p>{{ catalogsError }}</p>
      <button type="button" class="btn btn-secondary btn-sm" @click="loadCatalogs">Reintentar</button>
    </div>

    <template v-else>
      <fieldset>
        <legend>Datos generales</legend>
        <div class="grid">
          <div class="form-group span-2">
            <label for="intake-name">Nombre *</label>
            <input id="intake-name" v-model="form.name" maxlength="120" :aria-invalid="!!errors.name" />
            <span v-if="errors.name" class="error-text">{{ errors.name }}</span>
          </div>
          <div class="form-group">
            <label for="intake-sku">Código (SKU) *</label>
            <input id="intake-sku" v-model="form.sku" class="mono" maxlength="60" :aria-invalid="!!errors.sku" />
            <span v-if="errors.sku" class="error-text">{{ errors.sku }}</span>
          </div>
          <div class="form-group">
            <label for="intake-category">Tipo *</label>
            <select id="intake-category" v-model="form.categoryId" :aria-invalid="!!errors.categoryId">
              <option value="">Selecciona…</option>
              <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
            <span v-if="errors.categoryId" class="error-text">{{ errors.categoryId }}</span>
          </div>
          <div class="form-group">
            <label for="intake-brand">Marca</label>
            <input id="intake-brand" v-model="form.brand" maxlength="80" />
          </div>
          <div class="form-group">
            <label for="intake-part-number">Número de parte</label>
            <input id="intake-part-number" v-model="form.partNumber" maxlength="80" />
          </div>
          <div class="form-group span-2">
            <label for="intake-codes">Códigos adicionales (de barras)</label>
            <input id="intake-codes" v-model="form.extraCodes" class="mono" placeholder="Separados por coma" />
            <span v-if="errors.extraCodes" class="error-text">{{ errors.extraCodes }}</span>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Proveedor</legend>
        <div class="supplier-row">
          <div class="form-group grow">
            <label for="intake-supplier">Proveedor</label>
            <select id="intake-supplier" v-model="form.supplierId">
              <option value="">Sin proveedor</option>
              <option v-for="s in suppliers" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
          </div>
          <button
            v-if="!newSupplierOpen"
            type="button"
            class="btn btn-secondary"
            data-testid="new-supplier"
            @click="newSupplierOpen = true"
          >
            + Nuevo proveedor
          </button>
        </div>
        <div v-if="newSupplierOpen" class="new-supplier">
          <div class="grid">
            <div class="form-group">
              <label for="supplier-name">Nombre del proveedor *</label>
              <input id="supplier-name" v-model="newSupplier.name" maxlength="120" />
            </div>
            <div class="form-group">
              <label for="supplier-contact">Contacto</label>
              <input id="supplier-contact" v-model="newSupplier.contactName" maxlength="120" />
            </div>
            <div class="form-group">
              <label for="supplier-phone">Teléfono</label>
              <input id="supplier-phone" v-model="newSupplier.phone" maxlength="20" inputmode="tel" />
            </div>
          </div>
          <p v-if="newSupplierError" class="error-text" role="alert">{{ newSupplierError }}</p>
          <div class="actions">
            <button type="button" class="btn btn-primary btn-sm" :disabled="savingSupplier" @click="saveSupplier">
              {{ savingSupplier ? 'Guardando…' : 'Guardar proveedor' }}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" @click="newSupplierOpen = false">Cancelar</button>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Compatibilidad</legend>
        <input
          v-model="modelFilter"
          aria-label="Filtrar modelos"
          placeholder="Filtrar modelos por marca o nombre"
          class="model-filter"
        />
        <div class="models" role="group" aria-label="Modelos compatibles">
          <label v-for="m in filteredModels" :key="m.id" class="check">
            <input v-model="form.modelIds" type="checkbox" :value="m.id" />
            {{ modelLabel(m) }}
          </label>
          <p v-if="!filteredModels.length" class="muted">Sin modelos que coincidan.</p>
        </div>
        <p class="muted">{{ form.modelIds.length }} modelo(s) seleccionado(s).</p>
      </fieldset>

      <fieldset>
        <legend>Existencia, precio y costo</legend>
        <div class="grid">
          <div class="form-group">
            <label for="intake-quantity">Cantidad inicial</label>
            <input id="intake-quantity" v-model="form.quantity" inputmode="numeric" :aria-invalid="!!errors.quantity" />
            <span v-if="errors.quantity" class="error-text">{{ errors.quantity }}</span>
          </div>
          <div class="form-group">
            <label for="intake-location">Ubicación</label>
            <select id="intake-location" v-model="form.locationId">
              <option v-for="l in locations" :key="l.id" :value="l.id">{{ l.name }}</option>
            </select>
          </div>
          <div class="form-group">
            <label for="intake-price">Precio de venta</label>
            <input id="intake-price" v-model="form.price" inputmode="decimal" placeholder="0.00" :aria-invalid="!!errors.price" />
            <span v-if="errors.price" class="error-text">{{ errors.price }}</span>
          </div>
          <div class="form-group">
            <label for="intake-cost">Costo</label>
            <input id="intake-cost" v-model="form.cost" inputmode="decimal" placeholder="0.00" :aria-invalid="!!errors.cost" />
            <span v-if="errors.cost" class="error-text">{{ errors.cost }}</span>
          </div>
          <div class="form-group">
            <label for="intake-min-stock">Stock mínimo</label>
            <input id="intake-min-stock" v-model="form.minStock" inputmode="numeric" :aria-invalid="!!errors.minStock" />
            <span v-if="errors.minStock" class="error-text">{{ errors.minStock }}</span>
          </div>
          <div class="form-group">
            <label for="intake-warranty">Garantía (meses)</label>
            <input id="intake-warranty" v-model="form.warrantyMonths" inputmode="numeric" :aria-invalid="!!errors.warrantyMonths" />
            <span v-if="errors.warrantyMonths" class="error-text">{{ errors.warrantyMonths }}</span>
          </div>
          <div class="form-group span-2">
            <label for="intake-description">Descripción</label>
            <textarea id="intake-description" v-model="form.description" rows="3" maxlength="1000" />
          </div>
        </div>
      </fieldset>

      <div v-if="submitError" class="error-box" role="alert"><p>{{ submitError }}</p></div>

      <div class="actions">
        <button type="submit" class="btn btn-primary" :disabled="submitting">
          {{ submitting ? 'Guardando…' : 'Dar de alta' }}
        </button>
        <button type="button" class="btn btn-secondary" :disabled="submitting" @click="emit('cancel')">
          Cancelar
        </button>
      </div>
    </template>
  </form>
</template>

<style scoped>
.intake { display: flex; flex-direction: column; gap: 16px; }
h2 { margin: 0; font-size: 18px; }

fieldset {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px;
  margin: 0;
  min-width: 0;
}

legend { font-weight: 700; font-size: 14px; padding: 0 6px; }

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
}

.span-2 { grid-column: span 2; }

.form-group { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
label { font-weight: 600; font-size: 14px; }

input,
select,
textarea {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font: inherit;
  background: var(--surface);
  color: var(--text);
}

input:focus-visible,
select:focus-visible,
textarea:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
  border-color: var(--brand);
}

input[aria-invalid='true'],
select[aria-invalid='true'] { border-color: var(--danger-border); }

.mono { font-family: 'JetBrains Mono', monospace; }

.supplier-row { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
.grow { flex: 1 1 240px; }

.new-supplier {
  margin-top: 12px;
  padding: 12px;
  background: var(--surface-2);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.new-supplier .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }

.model-filter { width: 100%; box-sizing: border-box; margin-bottom: 8px; }

.models {
  max-height: 200px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 6px 12px;
  padding: 4px;
}

.check { display: flex; align-items: center; gap: 8px; font-weight: 400; cursor: pointer; }
.check input { padding: 0; }

.muted { color: var(--text-muted); font-size: 13px; margin: 6px 0 0; }
.error-text { color: var(--danger-text); font-size: 12px; line-height: 1.4; }

.error-box {
  background: var(--danger-bg);
  color: var(--danger-text);
  padding: 12px 16px;
  border-radius: 6px;
  border: 1px solid var(--danger-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.error-box p { margin: 0; }

.actions { display: flex; gap: 12px; flex-wrap: wrap; }

.btn {
  padding: 10px 16px;
  border-radius: 6px;
  font-weight: 600;
  border: 1px solid transparent;
  cursor: pointer;
  font: inherit;
}

.btn:focus-visible { outline: 3px solid var(--brand); outline-offset: 3px; }
.btn-primary { background: var(--brand); color: #fff; }
.btn-primary:hover { background: var(--brand-hover); }
.btn-primary:disabled { background: var(--brand-border); cursor: not-allowed; }
.btn-secondary { background: var(--surface); color: var(--text); border-color: var(--border); }
.btn-secondary:hover { background: var(--surface-2); }
.btn-secondary:disabled { opacity: 0.6; cursor: not-allowed; }
.btn-sm { padding: 6px 10px; font-size: 13px; }

@media (max-width: 768px) {
  .grid,
  .new-supplier .grid { grid-template-columns: 1fr; }
  .span-2 { grid-column: auto; }
}
</style>

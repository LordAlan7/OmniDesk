import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PartIntakeForm from '../PartIntakeForm.vue'
import { ApiError } from '@/api/http'

vi.mock('../../services/inventory', () => ({
  listProductCategories: vi.fn(),
  listSuppliers: vi.fn(),
  listLocations: vi.fn(),
  listVehicleModels: vi.fn(),
  createProduct: vi.fn(),
  createSupplier: vi.fn(),
}))

import {
  createProduct,
  createSupplier,
  listLocations,
  listProductCategories,
  listSuppliers,
  listVehicleModels,
} from '../../services/inventory'

const CATEGORY = '33333333-3333-4333-8333-333333333333'
const MAIN = '11111111-1111-4111-8111-111111111111'
const MODEL = 'b8fe35fc-65fa-41ac-a987-4da05383b074'

const created = {
  id: '7a046a5a-d160-4938-aa29-b06f84ab1dec',
  sku: 'BAL-001',
  name: 'Balatas delanteras',
  brand: null,
  category: { id: CATEGORY, name: 'Frenos' },
  status: 'ACTIVE',
  codes: [{ value: 'BAL-001' }],
  supplier: null,
  stockTotal: 8,
  compatibleModelIds: [MODEL],
}

async function mountForm() {
  const wrapper = mount(PartIntakeForm)
  await flushPromises()
  return wrapper
}

async function fillRequired(wrapper: Awaited<ReturnType<typeof mountForm>>) {
  await wrapper.get('#intake-name').setValue('Balatas delanteras')
  await wrapper.get('#intake-sku').setValue('BAL-001')
  await wrapper.get('#intake-category').setValue(CATEGORY)
}

describe('PartIntakeForm (alta de refacción, contrato v2.0)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listProductCategories).mockResolvedValue([{ id: CATEGORY, name: 'Frenos' }])
    vi.mocked(listSuppliers).mockResolvedValue([])
    vi.mocked(listLocations).mockResolvedValue([{ id: MAIN, name: 'Almacén Principal', code: 'MAIN' }])
    vi.mocked(listVehicleModels).mockResolvedValue([
      { id: MODEL, brand: 'Marca Demo', model: 'Modelo 150', yearFrom: 2020, yearTo: 2026, engineCc: 150, status: 'ACTIVE' },
    ])
  })

  it('valida los obligatorios sin llamar a la API', async () => {
    const wrapper = await mountForm()
    await wrapper.get('form').trigger('submit')

    expect(wrapper.text()).toContain('El nombre debe tener al menos 2 caracteres.')
    expect(wrapper.text()).toContain('El código (SKU) es obligatorio.')
    expect(wrapper.text()).toContain('Selecciona el tipo de refacción.')
    expect(createProduct).not.toHaveBeenCalled()
  })

  it('rechaza un precio con más de dos decimales', async () => {
    const wrapper = await mountForm()
    await fillRequired(wrapper)
    await wrapper.get('#intake-price').setValue('10.555')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.text()).toContain('El precio debe ser un importe válido')
    expect(createProduct).not.toHaveBeenCalled()
  })

  it('envía precio, costo, existencia y compatibilidad, y emite created', async () => {
    vi.mocked(createProduct).mockResolvedValue(created)
    const wrapper = await mountForm()
    await fillRequired(wrapper)
    await wrapper.get('#intake-quantity').setValue('8')
    await wrapper.get('#intake-price').setValue('350')
    await wrapper.get('#intake-cost').setValue('199,99')
    await wrapper.get(`input[value="${MODEL}"]`).setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        sku: 'BAL-001',
        categoryId: CATEGORY,
        price: 350,
        cost: 199.99,
        modelIds: [MODEL],
        initialStock: { quantity: 8, locationId: MAIN },
      }),
      expect.any(String),
    )
    expect(wrapper.emitted('created')?.[0]).toEqual([created])
  })

  it('reintentar el mismo envío reutiliza la Idempotency-Key; si cambia el contenido, usa otra', async () => {
    vi.mocked(createProduct).mockRejectedValue(
      new ApiError(503, 'INVENTORY_UNAVAILABLE', 'El servicio de inventario no está disponible.', 'server'),
    )
    const wrapper = await mountForm()
    await fillRequired(wrapper)

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('#intake-name').setValue('Balatas traseras')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const keys = vi.mocked(createProduct).mock.calls.map((call) => call[1])
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
    expect(wrapper.text()).toContain('no se duplicará')
  })

  it('muestra el conflicto de SKU que devuelve Inventario', async () => {
    vi.mocked(createProduct).mockRejectedValue(
      new ApiError(409, 'INVENTORY_CONFLICT', 'Ya existe una refacción con el SKU BAL-001.', 'client'),
    )
    const wrapper = await mountForm()
    await fillRequired(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Ya existe una refacción con el SKU BAL-001.')
  })

  it('crea un proveedor en línea y lo deja seleccionado', async () => {
    const supplier = { id: '66666666-6666-4666-8666-666666666666', name: 'Refacciones Norte', contactName: null, phone: null, email: null, status: 'ACTIVE' }
    vi.mocked(createSupplier).mockResolvedValue(supplier)
    const wrapper = await mountForm()

    await wrapper.get('[data-testid="new-supplier"]').trigger('click')
    await wrapper.get('#supplier-name').setValue('Refacciones Norte')
    await wrapper.findAll('button').find((b) => b.text() === 'Guardar proveedor')!.trigger('click')
    await flushPromises()

    expect(createSupplier).toHaveBeenCalledWith({ name: 'Refacciones Norte' }, expect.any(String))
    expect((wrapper.get('#intake-supplier').element as HTMLSelectElement).value).toBe(supplier.id)
  })
})

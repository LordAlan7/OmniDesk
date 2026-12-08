import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { env } from '../../config/env';
import { app, bearer, loginAs } from '../../test-helpers';
import { memoryAuditRepository } from '../audit/audit.repository';

// Igual que en inventory.routes.test: con el proveedor real se saltan.
const describeInventory = env.inventoryProvider === 'http' ? describe.skip : describe;

const MODEL_150 = 'b8fe35fc-65fa-41ac-a987-4da05383b074';

describeInventory('Integración Inventario · altas (contrato v2.0)', () => {
  let technicianToken: string;
  let employeeToken: string;
  let categoryId: string;

  beforeAll(async () => {
    technicianToken = await loginAs('technician@company.com');
    employeeToken = await loginAs('employee@company.com');
    const categories = await request(app)
      .get('/api/v1/inventory/product-categories')
      .set(bearer(technicianToken));
    categoryId = categories.body.data[0].id;
  });

  const intake = (overrides: Record<string, unknown> = {}) => ({
    sku: `TEST-${randomUUID().slice(0, 8)}`,
    name: 'Balatas delanteras',
    categoryId,
    price: 350,
    cost: 199.99,
    modelIds: [MODEL_150],
    initialStock: { quantity: 8 },
    ...overrides,
  });

  it('lista tipos de refacción, ubicaciones y proveedores para el formulario', async () => {
    for (const path of ['product-categories', 'locations', 'suppliers']) {
      const res = await request(app).get(`/api/v1/inventory/${path}`).set(bearer(technicianToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0]).toHaveProperty('id');
    }
  });

  it('Employee no puede dar de alta refacciones (403)', async () => {
    const res = await request(app)
      .post('/api/v1/inventory/products')
      .set(bearer(employeeToken))
      .send(intake());
    expect(res.status).toBe(403);
  });

  it('Technician da de alta una refacción con existencia y compatibilidad (201), sin devolver precio', async () => {
    const body = intake();
    const res = await request(app)
      .post('/api/v1/inventory/products')
      .set(bearer(technicianToken))
      .send(body);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      sku: body.sku,
      name: 'Balatas delanteras',
      stockTotal: 8,
      compatibleModelIds: [MODEL_150],
    });
    expect(res.body.data).not.toHaveProperty('price');
    expect(res.body.data).not.toHaveProperty('cost');

    // Aparece en las búsquedas y en la bitácora, sin precio.
    const search = await request(app)
      .get(`/api/v1/inventory/products?search=${body.sku}`)
      .set(bearer(technicianToken));
    expect(search.body.data.map((p: { sku: string }) => p.sku)).toContain(body.sku);

    const audit = memoryAuditRepository
      .list({ action: 'inventory.product_created' }, 1, 50)
      .items.find((r) => r.metadata.sku === body.sku);
    expect(audit?.metadata).toMatchObject({ inventoryId: res.body.data.id, initialQuantity: 8 });
    expect(audit?.metadata).not.toHaveProperty('price');
    expect(audit?.metadata).not.toHaveProperty('cost');
  });

  it('reenviar con la misma Idempotency-Key no duplica la refacción', async () => {
    const body = intake();
    const key = randomUUID();
    const first = await request(app)
      .post('/api/v1/inventory/products')
      .set({ ...bearer(technicianToken), 'Idempotency-Key': key })
      .send(body);
    const second = await request(app)
      .post('/api/v1/inventory/products')
      .set({ ...bearer(technicianToken), 'Idempotency-Key': key })
      .send(body);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);
  });

  it('rechaza una Idempotency-Key que no es UUID (400)', async () => {
    const res = await request(app)
      .post('/api/v1/inventory/products')
      .set({ ...bearer(technicianToken), 'Idempotency-Key': 'abc' })
      .send(intake());
    expect(res.status).toBe(400);
  });

  it('un SKU repetido responde 409 INVENTORY_CONFLICT', async () => {
    const res = await request(app)
      .post('/api/v1/inventory/products')
      .set(bearer(technicianToken))
      .send(intake({ sku: 'FIL-ACE-150' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVENTORY_CONFLICT');
  });

  it('valida los campos antes de llamar a Inventario (400)', async () => {
    const res = await request(app)
      .post('/api/v1/inventory/products')
      .set(bearer(technicianToken))
      .send(intake({ name: '', price: -1, extra: true }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('da de alta un proveedor y aparece en la lista (201)', async () => {
    const name = `Proveedor ${randomUUID().slice(0, 6)}`;
    const res = await request(app)
      .post('/api/v1/inventory/suppliers')
      .set(bearer(technicianToken))
      .send({ name, phone: '3312345678' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name, status: 'ACTIVE' });

    const list = await request(app)
      .get(`/api/v1/inventory/suppliers?q=${encodeURIComponent(name)}`)
      .set(bearer(technicianToken));
    expect(list.body.data.map((s: { id: string }) => s.id)).toContain(res.body.data.id);
  });

  it('Employee no puede dar de alta proveedores (403)', async () => {
    const res = await request(app)
      .post('/api/v1/inventory/suppliers')
      .set(bearer(employeeToken))
      .send({ name: 'Proveedor X' });
    expect(res.status).toBe(403);
  });
});

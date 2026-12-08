import request from 'supertest';
import { app, bearer, loginAs } from '../../test-helpers';

// Catálogo en memoria (igual que la migración 020):
// 1 Problema en tienda, 2 Activado, 3 Armado, 4 Garantía, 5 Servicio, 6 Otro (exige sistema), 7 Red (inactiva).
const OTRO = 6;
const INACTIVE = 7;

const base = {
  title: 'Falla reportada',
  description: 'El cliente reporta una falla en la motocicleta',
  storeLocation: 'Sucursal Norte',
  motorcycleModel: 'Italika Vort-X 250',
};

describe('FR-005 - Ticket Classification', () => {
  let advisorToken: string;
  let employeeToken: string;
  let ticketId: number;

  beforeAll(async () => {
    advisorToken = await loginAs('advisor@company.com');
    employeeToken = await loginAs('employee@company.com');
  });

  const create = (body: Record<string, unknown>) =>
    request(app).post('/api/v1/tickets').set(bearer(employeeToken)).send({ ...base, ...body });

  const getTicket = async (id: number) =>
    (await request(app).get(`/api/v1/tickets/${id}`).set(bearer(advisorToken))).body.data;

  const reclassify = (id: number, body: Record<string, unknown>) =>
    request(app).patch(`/api/v1/tickets/${id}/category`).set(bearer(advisorToken)).send(body);

  it('lists the catalog with active and requiresProblemArea flags', async () => {
    const res = await request(app)
      .get('/api/v1/ticket-categories')
      .set(bearer(employeeToken));

    expect(res.status).toBe(200);
    const active = res.body.data.filter((c: { active: boolean }) => c.active);
    expect(active.map((c: { name: string }) => c.name)).toEqual([
      'Problema en tienda', 'Activado', 'Armado', 'Garantía', 'Servicio', 'Otro',
    ]);
    expect(res.body.data.find((c: { id: number }) => c.id === OTRO).requiresProblemArea).toBe(true);
    // Las inactivas se devuelven para poder mostrar el nombre en tickets viejos.
    expect(res.body.data.find((c: { id: number }) => c.id === INACTIVE).active).toBe(false);
  });

  it('lists the problem areas', async () => {
    const res = await request(app)
      .get('/api/v1/ticket-problem-areas')
      .set(bearer(employeeToken));

    expect(res.status).toBe(200);
    expect(res.body.data.map((a: { name: string }) => a.name)).toContain('Frenos');
    expect(res.body.data.at(-1).name).toBe('Otro');
  });

  it('creates a ticket with a category', async () => {
    const res = await create({ categoryId: 4 });

    expect(res.status).toBe(201);
    expect(res.body.data.categoryId).toBe(4);
    expect(res.body.data.problemArea).toBeNull();
    ticketId = res.body.data.id;
  });

  it('discards problemArea when the category does not require it', async () => {
    const res = await create({ categoryId: 5, problemArea: 'Frenos' });

    expect(res.status).toBe(201);
    expect(res.body.data.problemArea).toBeNull();
  });

  it('requires problemArea when the category is Otro', async () => {
    const res = await create({ categoryId: OTRO });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'problemArea' })]),
    );
  });

  it('creates an Otro ticket with a problem area', async () => {
    const res = await create({ categoryId: OTRO, problemArea: 'Frenos', problemAreaDetail: 'ignorado' });

    expect(res.status).toBe(201);
    expect(res.body.data.problemArea).toBe('Frenos');
    // El detalle solo se guarda cuando el sistema es "Otro".
    expect(res.body.data.problemAreaDetail).toBeNull();
  });

  it('requires a detail when the problem area is Otro', async () => {
    const missing = await create({ categoryId: OTRO, problemArea: 'Otro' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'problemAreaDetail' })]),
    );

    const ok = await create({ categoryId: OTRO, problemArea: 'Otro', problemAreaDetail: 'Ruido en el tablero' });
    expect(ok.status).toBe(201);
    expect(ok.body.data.problemAreaDetail).toBe('Ruido en el tablero');
  });

  it('rejects a problem area outside the catalog', async () => {
    const res = await create({ categoryId: OTRO, problemArea: 'Hardware' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an inactive category', async () => {
    const res = await create({ categoryId: INACTIVE });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'categoryId' })]),
    );
  });

  it('rejects an invalid category id at the schema level', async () => {
    const res = await create({ categoryId: -1 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('advisor can reclassify a ticket', async () => {
    const res = await reclassify(ticketId, { categoryId: 2 });

    expect(res.status).toBe(200);
    expect(res.body.data.categoryId).toBe(2);
  });

  it('reclassifying to Otro requires the problem area', async () => {
    const missing = await reclassify(ticketId, { categoryId: OTRO });
    expect(missing.status).toBe(400);

    const res = await reclassify(ticketId, { categoryId: OTRO, problemArea: 'Sistema eléctrico' });
    expect(res.status).toBe(200);
    expect(res.body.data.categoryId).toBe(OTRO);
    expect(res.body.data.problemArea).toBe('Sistema eléctrico');
  });

  it('reclassifying away from Otro clears the problem area', async () => {
    const res = await reclassify(ticketId, { categoryId: 1 });

    expect(res.status).toBe(200);
    expect(res.body.data.problemArea).toBeNull();
    expect((await getTicket(ticketId)).problemArea).toBeNull();
  });

  it('employee cannot reclassify a ticket', async () => {
    const res = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/category`)
      .set(bearer(employeeToken))
      .send({ categoryId: 3 });

    expect(res.status).toBe(403);
  });
});

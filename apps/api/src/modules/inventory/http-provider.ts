import { env } from '../../config/env';
import { currentCorrelationId } from '../../shared/context/requestContext';
import { AppError, Errors } from '../../shared/errors';
import type { ZodType } from 'zod';
import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';
import { InventoryErrors, mapInventoryStatus } from './inventory-errors';
import {
  compatibleListSchema,
  createdProductSchema,
  eventListSchema,
  locationListSchema,
  productCategoryListSchema,
  supplierListSchema,
  supplierSchema,
  productFiltersSchema,
  productListSchema,
  productSchema,
  stockResponseSchema,
  uuidSchema,
  vehicleModelListSchema,
  vehicleModelSchema,
  vehicleSchema,
  vinSchema,
  warrantySchema,
} from './inventory.schemas';
import {
  computeStockLevel,
  type InventoryCompatibleProduct,
  type InventoryCreatedProduct,
  type InventoryListMeta,
  type InventoryLocation,
  type InventoryProductCategory,
  type InventoryProductIntakeInput,
  type InventorySupplier,
  type InventorySupplierInput,
  type InventoryProduct,
  type InventoryProductFilters,
  type InventoryProvider,
  type InventoryStock,
  type InventoryVehicle,
  type InventoryVehicleEvent,
  type InventoryVehicleModel,
  type InventoryWarranty,
} from './inventory.types';

type CacheKind = 'models' | 'compat' | 'entity';

/**
 * Paso 13: log de cada intento saliente. Solo ruta etiquetada, estado, latencia y requestId:
 * nunca la URL real (lleva el VIN), la credencial ni el cuerpo.
 */
function logCall(
  method: string,
  route: string,
  attempt: number,
  outcome: number | 'network',
  ms: number,
  errorName?: string,
): void {
  if (!env.inventoryLogCalls) return;
  const fields = {
    route,
    attempt,
    outcome,
    ms,
    requestId: currentCorrelationId() ?? 'req-no-context',
    ...(errorName ? { error: errorName } : {}),
  };
  if (typeof outcome === 'number' && outcome < 400) console.info(`[inventory] ${method}`, fields);
  else console.warn(`[inventory] ${method}`, fields);
}

/** Paso 13: ruta sin VIN, códigos, IDs ni query, segura para mensajes de error y logs. */
function routeLabel(path: string): string {
  return path
    .split('?')[0]
    .replace(/\/by-vin\/[^/]+/, '/by-vin/:vin')
    .replace(/\/by-code\/[^/]+/, '/by-code/:value')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id');
}

function extractMessage(body: unknown): string | undefined {
  if (body && typeof body === 'object' && 'message' in body) {
    const message = (body as { message?: unknown }).message;
    if (typeof message === 'string') return message;
    // ValidationPipe de Nest devuelve una lista de mensajes.
    if (Array.isArray(message)) {
      const text = message.filter((m) => typeof m === 'string').join('; ');
      return text ? text.slice(0, 300) : undefined;
    }
  }
  return undefined;
}

/**
 * Adaptador HTTP de la API de Inventario (contrato v2.0).
 * §9: timeout por petición, 1 reintento en GET ante red/5xx (el 429 no se reintenta),
 * circuit breaker y caché TTL por tipo de dato (el stock nunca se cachea).
 */
export class HttpInventoryProvider implements InventoryProvider {
  private readonly breaker = new CircuitBreaker(
    env.inventoryCircuitThreshold,
    env.inventoryCircuitResetMs,
  );
  private readonly cache = new Map<string, { value: unknown; expiresAt: number }>();

  // ── Infraestructura interna ────────────────────────────────────────────

  private cacheGet<T>(kind: CacheKind, key: string): T | undefined {
    const entry = this.cache.get(`${kind}:${key}`);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(`${kind}:${key}`);
      return undefined;
    }
    return entry.value as T;
  }

  private cacheSet(kind: CacheKind, key: string, value: unknown, ttlS: number): void {
    if (ttlS <= 0) return;
    this.cache.set(`${kind}:${key}`, { value, expiresAt: Date.now() + ttlS * 1000 });
  }

  /** GET con headers §7, timeout, reintento (red/5xx, nunca 429) y circuit breaker. */
  private getJson(path: string): Promise<unknown> {
    return this.request('GET', path);
  }

  /**
   * v2.0: POST de alta. Nunca se reintenta (un timeout puede haber guardado el dato);
   * la Idempotency-Key permite que el usuario reenvíe sin duplicar.
   */
  private postJson(path: string, body: unknown, idempotencyKey: string): Promise<unknown> {
    return this.request('POST', path, { body, idempotencyKey });
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    write?: { body: unknown; idempotencyKey: string },
  ): Promise<unknown> {
    try {
      this.breaker.ensureAvailable();
    } catch (error) {
      if (error instanceof CircuitOpenError) throw InventoryErrors.unavailable();
      throw error;
    }

    const url = `${env.inventoryApiUrl}${path}`;
    const maxAttempts = method === 'GET' ? 1 + Math.max(0, env.inventoryMaxRetries) : 1;
    let lastError: AppError = InventoryErrors.unavailable();

    const label = routeLabel(path);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const startedAt = Date.now();
      try {
        const headers: Record<string, string> = {
          // §2: la credencial vive solo aquí, en el backend (nunca en el navegador).
          Authorization: `Device ${env.inventoryApiCredential}`,
          Accept: 'application/json',
          'X-Request-Id': currentCorrelationId() ?? 'req-no-context',
          'X-Caller': 'support-backend',
        };
        if (write) {
          headers['Content-Type'] = 'application/json';
          headers['Idempotency-Key'] = write.idempotencyKey;
        }
        const response = await fetch(url, {
          method,
          headers,
          ...(write ? { body: JSON.stringify(write.body) } : {}),
          signal: AbortSignal.timeout(env.inventoryTimeoutMs),
          // Paso 13: inventario no debe redirigir; si lo hace, algo está mal y no se sigue.
          redirect: 'error',
        });

        logCall(method, label, attempt, response.status, Date.now() - startedAt);
        if (response.status === 429) throw mapInventoryStatus(429); // §9: no se reintenta
        if (response.status >= 500) {
          lastError = mapInventoryStatus(response.status);
          continue; // reintentable (§9)
        }

        let body: unknown;
        try {
          body = await response.json();
        } catch {
          throw InventoryErrors.contractMismatch(`respuesta no-JSON en ${routeLabel(path)}`);
        }

        if (!response.ok) {
          throw mapInventoryStatus(response.status, extractMessage(body));
        }

        this.breaker.recordSuccess();
        return body;
      } catch (error) {
        if (error instanceof AppError) throw error; // ya mapeado (4xx / mismatch)
        logCall(
          method,
          label,
          attempt,
          'network',
          Date.now() - startedAt,
          error instanceof Error ? error.name : 'unknown',
        );
        lastError = InventoryErrors.unavailable(); // red, DNS, timeout...
      }
    }

    this.breaker.recordFailure();
    throw lastError;
  }

  /** Valida un parámetro de entrada y lo devuelve normalizado (§10). */
  private assertValid<T>(schema: ZodType<T>, value: unknown, field: string): T {
    const result = schema.safeParse(value);
    if (!result.success) {
      throw Errors.validation([
        { field, message: result.error.issues[0]?.message ?? 'Valor inválido.' },
      ]);
    }
    return result.data;
  }

  /** Valida la respuesta contra el contrato; si no calza → CONTRACT_MISMATCH (§8). */
  private parse<T>(schema: ZodType<T>, body: unknown, what: string): T {
    const result = schema.safeParse(body);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw InventoryErrors.contractMismatch(
        `${what} (${issue?.path.join('.') ?? 'raíz'}: ${issue?.message ?? 'formato inesperado'})`,
      );
    }
    return result.data;
  }

  // ── API pública (InventoryProvider) ────────────────────────────────────

  async getVehicleByVin(vin: string): Promise<InventoryVehicle> {
    const normalized = this.assertValid(vinSchema, vin, 'vin');
    const key = `vin:${normalized}`;
    const cached = this.cacheGet<InventoryVehicle>('entity', key);
    if (cached) return cached;
    const vehicle = this.parse(
      vehicleSchema,
      await this.getJson(`/vehicles/by-vin/${encodeURIComponent(normalized)}`),
      'vehicles/by-vin/:vin',
    );
    this.cacheSet('entity', key, vehicle, env.inventoryCacheEntityTtlS);
    return vehicle;
  }

  async getVehicleById(id: string): Promise<InventoryVehicle> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    const key = `vehicle:${uuid}`;
    const cached = this.cacheGet<InventoryVehicle>('entity', key);
    if (cached) return cached;
    const vehicle = this.parse(
      vehicleSchema,
      await this.getJson(`/vehicles/${uuid}`),
      'vehicles/:id',
    );
    this.cacheSet('entity', key, vehicle, env.inventoryCacheEntityTtlS);
    return vehicle;
  }

  async getVehicleEvents(id: string): Promise<InventoryVehicleEvent[]> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    return this.parse(
      eventListSchema,
      await this.getJson(`/vehicles/${uuid}/events`),
      'vehicles/:id/events',
    );
  }

  async getVehicleWarranty(id: string): Promise<InventoryWarranty> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    return this.parse(
      warrantySchema,
      await this.getJson(`/vehicles/${uuid}/warranty`),
      'vehicles/:id/warranty',
    );
  }

  async getCompatibleProducts(id: string): Promise<InventoryCompatibleProduct[]> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    const key = `compat:${uuid}`;
    const cached = this.cacheGet<InventoryCompatibleProduct[]>('compat', key);
    if (cached) return cached;
    const body = this.parse(
      compatibleListSchema,
      await this.getJson(`/vehicles/${uuid}/compatible-products`),
      'vehicles/:id/compatible-products',
    );
    const products: InventoryCompatibleProduct[] = body.data.map((row) => {
      const stockTotal = row.stock.reduce((sum, s) => sum + s.quantity, 0);
      const { stock, ...product } = row;
      return {
        ...product,
        stockTotal,
        stockLevel: computeStockLevel(stockTotal, env.inventoryLowStockThreshold),
      };
    });
    this.cacheSet('compat', key, products, env.inventoryCacheCompatTtlS);
    return products;
  }

  async listProducts(
    filters: InventoryProductFilters = {},
  ): Promise<{ data: InventoryProduct[]; meta: InventoryListMeta }> {
    const query = this.assertValid(productFiltersSchema, filters, 'filters');
    const params = new URLSearchParams();
    // La API real usa `q` como búsqueda libre (contrato §3: `search`).
    if (query.search) params.set('q', query.search);
    if (query.categoryId) params.set('categoryId', query.categoryId);
    // Nota: hoy la API ignora page/limit (devuelve 100); se pasan para cuando los soporte.
    if (query.page) params.set('page', String(query.page));
    if (query.limit) params.set('limit', String(query.limit));
    const suffix = params.size > 0 ? `?${params.toString()}` : '';
    return this.parse(productListSchema, await this.getJson(`/products${suffix}`), 'products');
  }

  async getProductByCode(value: string): Promise<InventoryProduct> {
    const code = value.trim();
    if (!code) {
      throw Errors.validation([{ field: 'code', message: 'El código es obligatorio.' }]);
    }
    const key = `product-code:${code}`;
    const cached = this.cacheGet<InventoryProduct>('entity', key);
    if (cached) return cached;
    const product = this.parse(
      productSchema,
      await this.getJson(`/products/by-code/${encodeURIComponent(code)}`),
      'products/by-code/:value',
    );
    this.cacheSet('entity', key, product, env.inventoryCacheEntityTtlS);
    return product;
  }

  async getProductById(id: string): Promise<InventoryProduct> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    const key = `product:${uuid}`;
    const cached = this.cacheGet<InventoryProduct>('entity', key);
    if (cached) return cached;
    const product = this.parse(
      productSchema,
      await this.getJson(`/products/${uuid}`),
      'products/:id',
    );
    this.cacheSet('entity', key, product, env.inventoryCacheEntityTtlS);
    return product;
  }

  async getProductStock(id: string): Promise<InventoryStock> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    // §9: el stock nunca se cachea.
    const body = this.parse(
      stockResponseSchema,
      await this.getJson(`/products/${uuid}/stock`),
      'products/:id/stock',
    );
    return {
      productId: body.productId,
      total: body.total,
      locations: body.locations.map((row) => ({
        location: row.location,
        quantity: row.quantity,
        level: computeStockLevel(row.quantity, env.inventoryLowStockThreshold),
      })),
    };
  }

  async listVehicleModels(): Promise<InventoryVehicleModel[]> {
    const cached = this.cacheGet<InventoryVehicleModel[]>('models', 'all');
    if (cached) return cached;
    const models = this.parse(
      vehicleModelListSchema,
      await this.getJson('/vehicle-models'),
      'vehicle-models',
    );
    this.cacheSet('models', 'all', models, env.inventoryCacheModelsTtlS);
    return models;
  }

  async getVehicleModelById(id: string): Promise<InventoryVehicleModel> {
    const uuid = this.assertValid(uuidSchema, id, 'id');
    const key = `model:${uuid}`;
    const cached = this.cacheGet<InventoryVehicleModel>('models', key);
    if (cached) return cached;
    const model = this.parse(
      vehicleModelSchema,
      await this.getJson(`/vehicle-models/${uuid}`),
      'vehicle-models/:id',
    );
    this.cacheSet('models', key, model, env.inventoryCacheModelsTtlS);
    return model;
  }

  // ── Contrato v2.0: catálogos para formularios y altas ──────────────────

  async listSuppliers(search?: string): Promise<InventorySupplier[]> {
    const q = search?.trim();
    const key = `suppliers:${q ?? ''}`;
    const cached = this.cacheGet<InventorySupplier[]>('entity', key);
    if (cached) return cached;
    const suffix = q ? `?q=${encodeURIComponent(q)}` : '';
    const suppliers = this.parse(supplierListSchema, await this.getJson(`/suppliers${suffix}`), 'suppliers');
    this.cacheSet('entity', key, suppliers, env.inventoryCacheEntityTtlS);
    return suppliers;
  }

  async createSupplier(input: InventorySupplierInput, idempotencyKey: string): Promise<InventorySupplier> {
    const supplier = this.parse(
      supplierSchema,
      await this.postJson('/suppliers', input, idempotencyKey),
      'POST suppliers',
    );
    this.invalidate('entity', 'suppliers:');
    return supplier;
  }

  async listProductCategories(): Promise<InventoryProductCategory[]> {
    const cached = this.cacheGet<InventoryProductCategory[]>('models', 'categories');
    if (cached) return cached;
    const rows = this.parse(productCategoryListSchema, await this.getJson('/categories'), 'categories');
    const categories = rows
      .filter((c) => !c.status || c.status === 'ACTIVE')
      .map(({ id, name }) => ({ id, name }));
    this.cacheSet('models', 'categories', categories, env.inventoryCacheModelsTtlS);
    return categories;
  }

  async listLocations(): Promise<InventoryLocation[]> {
    const cached = this.cacheGet<InventoryLocation[]>('models', 'locations');
    if (cached) return cached;
    const rows = this.parse(locationListSchema, await this.getJson('/locations'), 'locations');
    const locations = rows
      .filter((l) => !l.status || l.status === 'ACTIVE')
      .map(({ id, name, code, type }) => ({ id, name, code, type }));
    this.cacheSet('models', 'locations', locations, env.inventoryCacheModelsTtlS);
    return locations;
  }

  async createProduct(
    input: InventoryProductIntakeInput,
    idempotencyKey: string,
  ): Promise<InventoryCreatedProduct> {
    const body = this.parse(
      createdProductSchema,
      await this.postJson('/products/intake', input, idempotencyKey),
      'POST products/intake',
    );
    // La refacción nueva puede aparecer en las listas de compatibles ya cacheadas.
    this.invalidate('compat', '');
    const { stock, compatibleModels, ...product } = body;
    return {
      ...product,
      stockTotal: stock.reduce((sum, s) => sum + s.quantity, 0),
      compatibleModelIds: compatibleModels.map((m) => m.modelId),
    };
  }

  private invalidate(kind: CacheKind, prefix: string): void {
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${kind}:${prefix}`)) this.cache.delete(key);
    }
  }
}

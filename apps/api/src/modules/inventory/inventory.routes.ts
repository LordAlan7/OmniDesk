import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { recordAudit } from '../audit';
import { PERMISSIONS, requirePermission } from '../../shared/authorization';
import { Errors } from '../../shared/errors';
import { ok } from '../../shared/http';
import { authenticate, currentUser } from '../../shared/security/guards';
import { getInventoryProvider } from './index';
import { productIntakeInputSchema, supplierInputSchema } from './inventory.schemas';

/**
 * Rutas del inventario (contrato v2.0): lecturas §3 y altas §3.2.
 * Autenticación por sesión + permiso INVENTORY_READ. La credencial de
 * dispositivo nunca sale del backend: la usa el proveedor, no estas rutas.
 */
export const inventoryRouter = Router();

/** Instancia única: conserva circuit breaker y caché entre peticiones (§9). */
const inventory = getInventoryProvider();

/** §10: filtros de query de GET /inventory/products (strings → coerce). */
const productQuerySchema = z.object({
  search: z.string().trim().min(2).max(80).optional(),
  categoryId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

/**
 * Express 5 tipa los path params como string | string[] (params repetibles);
 * en estas rutas siempre es un string simple. Se estrecha y valida aquí.
 */
function pathParam(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw Errors.validation([{ field, message: `El parámetro "${field}" es inválido.` }]);
  }
  return value;
}

inventoryRouter.get(
  '/inventory/vehicles/by-vin/:vin',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getVehicleByVin(pathParam(req.params.vin, 'vin')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/vehicles/:id',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getVehicleById(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/vehicles/:id/events',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getVehicleEvents(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/vehicles/:id/warranty',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getVehicleWarranty(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/vehicles/:id/compatible-products',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getCompatibleProducts(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/products',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      const check = productQuerySchema.safeParse(req.query);
      if (!check.success) {
        throw Errors.validation(
          check.error.issues.map((issue) => ({
            field: issue.path.join('.') || 'query',
            message: issue.message,
          })),
        );
      }
      const result = await inventory.listProducts(check.data);
      res.json({ data: result.data, meta: result.meta });
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/products/by-code/:value',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getProductByCode(pathParam(req.params.value, 'value')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/products/:id',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getProductById(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/products/:id/stock',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getProductStock(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/vehicle-models',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (_req, res, next) => {
    try {
      ok(res, await inventory.listVehicleModels());
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/vehicle-models/:id',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      ok(res, await inventory.getVehicleModelById(pathParam(req.params.id, 'id')));
    } catch (error) {
      next(error);
    }
  },
);
// ── Contrato v2.0: catálogos para los formularios de alta ─────────────────

const supplierQuerySchema = z.object({ q: z.string().trim().max(80).optional() });

inventoryRouter.get(
  '/inventory/suppliers',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (req, res, next) => {
    try {
      const { q } = supplierQuerySchema.parse(req.query);
      ok(res, await inventory.listSuppliers(q));
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/product-categories',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (_req, res, next) => {
    try {
      ok(res, await inventory.listProductCategories());
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.get(
  '/inventory/locations',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_READ),
  async (_req, res, next) => {
    try {
      ok(res, await inventory.listLocations());
    } catch (error) {
      next(error);
    }
  },
);

// ── Contrato v2.0: altas (§3.2, §7) ───────────────────────────────────────

/**
 * §7: cada alta lleva Idempotency-Key. El navegador manda la suya (UUID) para que un
 * reintento tras un corte no duplique; si no la manda, se genera una. Se antepone el
 * usuario para que dos personas nunca compartan llave.
 */
function idempotencyKey(req: Request, userId: number): string {
  const header = req.get('Idempotency-Key');
  if (header !== undefined && !z.uuid().safeParse(header).success) {
    throw Errors.validation([{ field: 'Idempotency-Key', message: 'La llave de idempotencia debe ser un UUID.' }]);
  }
  return `omnidesk-${userId}-${header ?? randomUUID()}`;
}

inventoryRouter.post(
  '/inventory/suppliers',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_WRITE),
  async (req, res, next) => {
    try {
      const user = currentUser(req);
      const input = supplierInputSchema.parse(req.body);
      const supplier = await inventory.createSupplier(input, idempotencyKey(req, user.id));
      recordAudit({
        action: 'inventory.supplier_created',
        entity: 'inventory_supplier',
        actorId: user.id,
        metadata: { inventoryId: supplier.id, name: supplier.name },
      });
      ok(res, supplier, 201);
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.post(
  '/inventory/products',
  authenticate,
  requirePermission(PERMISSIONS.INVENTORY_WRITE),
  async (req, res, next) => {
    try {
      const user = currentUser(req);
      const input = productIntakeInputSchema.parse(req.body);
      const product = await inventory.createProduct(input, idempotencyKey(req, user.id));
      // Precio y costo no van a la bitácora (dato comercial).
      recordAudit({
        action: 'inventory.product_created',
        entity: 'inventory_product',
        actorId: user.id,
        metadata: {
          inventoryId: product.id,
          sku: product.sku,
          name: product.name,
          initialQuantity: input.initialStock?.quantity ?? 0,
          supplierId: input.supplierId ?? null,
          compatibleModels: product.compatibleModelIds.length,
        },
      });
      ok(res, product, 201);
    } catch (error) {
      next(error);
    }
  },
);

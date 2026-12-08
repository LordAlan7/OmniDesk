# Contrato de integración: Soporte Técnico ↔ API de Inventario
 
**Versión:** 2.0
**Consumidor:** backend de Soporte Técnico (`support-backend`)
**Proveedor:** API de Inventario (NestJS + Prisma)
**Acceso:** lectura (GET) y, desde v2.0, altas de motos, dueños, refacciones y proveedores (§3.2)
 
## 1. Propiedad de datos
 
| Dato | Dueño | Soporte puede |
|---|---|---|
| Motocicletas (VIN, estado, ubicación) | Inventario | Consultar y dar de alta |
| Venta y dueño de la moto | Inventario | Registrar la venta y cambiar el dueño |
| Refacciones y existencias | Inventario | Consultar y dar de alta (con existencia inicial) |
| Proveedores | Inventario | Consultar y crear |
| Modelos y compatibilidad | Inventario | Consultar; asignar compatibilidad al dar de alta una refacción |
| Garantías y reclamos | Inventario | Consultar |
| Datos de clientes (nombre, teléfono, correo, dirección) | Inventario | Consultar y registrar (`CUSTOMER_DATA_READ`); nunca entran al contexto de la IA |
| Tickets, IA, conocimiento | Soporte | Todo |
 
Soporte solo guarda una copia mínima del VIN, marca, modelo y año en el ticket (paso 6 del plan).
 
## 2. Autenticación
 
- Esquema: `Authorization: Device <INVENTORY_API_CREDENTIAL>`
- Dispositivo: `support-backend`
- Scopes de lectura: `VEHICLE_READ`, `PRODUCT_READ`, `WARRANTY_READ`, `VEHICLE_MODEL_READ`
- Scopes de escritura (v2.0): `VEHICLE_CREATE`, `VEHICLE_SALE`, `PRODUCT_CREATE`
- Datos de cliente (v2.0): `CUSTOMER_DATA_READ`. Es el único scope que habilita los datos del dueño. Desde v2.0 `support-backend` lo tiene por decisión de negocio (2026-12-07); Soporte decide qué roles los ven (§5).
- Expiración: 90 días, rotación manual
- La credencial vive solo en variables de entorno del backend. Nunca llega al navegador ni a los logs.
## 3. Endpoints
 
| # | Inventario | Soporte (`/inventory/...`) | Scope en inventario |
|---|---|---|---|
| 1 | `GET /vehicles/by-vin/:vin` | `/vehicles/by-vin/:vin` | `VEHICLE_READ` |
| 2 | `GET /vehicles/:id` | `/vehicles/:id` | `VEHICLE_READ` |
| 3 | `GET /vehicles/:id/events` | `/vehicles/:id/events` | `VEHICLE_READ` |
| 4 | `GET /vehicles/:id/warranty` | `/vehicles/:id/warranty` | `WARRANTY_READ` |
| 5 | `GET /vehicles/:id/compatible-products` | `/vehicles/:id/compatible-products` | `VEHICLE_READ`, `PRODUCT_READ` |
| 6 | `GET /products` | `/products` | `PRODUCT_READ` |
| 7 | `GET /products/by-code/:value` | `/products/by-code/:value` | `PRODUCT_READ` |
| 8 | `GET /products/:id` | `/products/:id` | `PRODUCT_READ` |
| 9 | `GET /products/:id/stock` | `/products/:id/stock` | `PRODUCT_READ` |
| 10 | `GET /vehicle-models` | `/vehicle-models` | `VEHICLE_MODEL_READ` |
| 11 | `GET /vehicle-models/:id` | `/vehicle-models/:id` | `VEHICLE_MODEL_READ` |
| 12 | `GET /health` | interno (healthcheck) | Público |
 
| 13 | `GET /vehicles/:id/owners` | `/vehicles/:id/owners` | `CUSTOMER_DATA_READ` |
| 14 | `GET /suppliers` | `/suppliers` | `PRODUCT_READ` |
| 15 | `GET /categories` | `/product-categories` | `PRODUCT_READ` |
| 16 | `GET /locations` | `/locations` | `PRODUCT_READ` |

### 3.2 Escrituras (v2.0)

| # | Inventario | Scope en inventario | Uso |
|---|---|---|---|
| W1 | `POST /vehicles` | `VEHICLE_CREATE` (+ `VEHICLE_SALE` si trae `sale`) | Alta de moto por VIN; con `sale`, queda vendida y con dueño en la misma transacción |
| W2 | `POST /vehicles/:id/sale` | `VEHICLE_SALE` | Venta de una moto en existencia, con su dueño |
| W3 | `POST /vehicles/:id/owner` | `VEHICLE_SALE` | Cambio de dueño de una moto vendida (cierra al dueño anterior en el historial) |
| W4 | `POST /products/intake` | `PRODUCT_CREATE` | Alta de refacción en un paso: producto, códigos, proveedor, precio, costo, compatibilidad y existencia inicial (todo o nada) |
| W5 | `POST /suppliers` | `PRODUCT_CREATE` | Alta de proveedor |

El dueño se indica con `customerId` (cliente existente) o `customer` (cliente nuevo: `name`, `phone`, `email`, `address`, `city`, `state`, `postalCode`), nunca ambos.

Fuera de alcance: movimientos y ajustes manuales de stock, traspasos, devoluciones, importaciones, dispositivos, auditoría, reglas de escaneo, escaneos, usuarios, dashboard, edición o baja de productos y proveedores, y escrituras de ubicaciones y modelos.
 
Filtros de `GET /products`: `search`, `brand`, `categoryId`, `page`, `limit`.
 
## 4. Campos
 
### Vehicle
Expuestos: `id`, `vin`, `brand`, `model`, `modelId`, `year`, `status` (IN_STOCK | RESERVED | SOLD | RETURNED), `location {id, name}`
Ocultos: `price`, notas internas, `createdBy`
Solo con `CUSTOMER_DATA_READ`: `customerName`, `customerPhone` y `customer {id, name, phone, email, address, city, state, postalCode}` (dueño actual)
 
### VehicleEvent
Expuestos: `id`, `type` (ENTRY | SALE | RETURN | TRANSFER | WARRANTY_CLAIM), `createdAt`, `location {id, name}`
Ocultos: `userId`, `deviceId`, `metadata`, montos
 
### Warranty
Expuestos: `status`, `startsAt`, `endsAt`, `claims[] {id, status, createdAt, resolvedAt}`
Ocultos: notas de resolución, `resolvedBy`, montos
Solo con `CUSTOMER_DATA_READ`: `customer {customerName, customerPhone}`
 
### Product
Expuestos: `id`, `sku`, `name`, `brand`, `category {id, name}`, `status`, `codes[]`
Ocultos: `price`, códigos internos de escaneo, `createdAt`, `updatedAt`
 
### CompatibleProduct
Expuestos: campos de Product + `stockTotal`, `stockLevel`
Ocultos: `price`
 
### Stock
Expuestos: `location {id, name, type}`, `quantity`, `level` (AVAILABLE | LOW | OUT), `total`
Ocultos: umbrales de alerta, movimientos
 
### VehicleOwner (v2.0)
Expuestos: `id`, `source` (SALE | OWNER_CHANGE | MIGRATION), `startedAt`, `endedAt`, `current`, `customer {id, name, phone, email, address, city, state, postalCode}`

### Supplier (v2.0)
Expuestos: `id`, `name`, `contactName`, `phone`, `email`, `status`

### VehicleModel
Expuestos: `id`, `brand`, `model`, `status`
Ocultos: `createdAt`, `updatedAt`
 
### Reglas
- `price` está oculto en las lecturas. Desde v2.0 Soporte **envía** `price` y `cost` al dar de alta una refacción (W4); ninguno de los dos entra al contexto de la IA.
- Los datos de cliente solo viajan con `CUSTOMER_DATA_READ`. En Soporte, el adaptador los descarta salvo para usuarios con `INVENTORY_CUSTOMER_READ`, y nunca entran al contexto de la IA ni a los logs.
- `level` lo calcula el adaptador de soporte: `OUT` si `quantity = 0`, `LOW` si `quantity < INVENTORY_LOW_STOCK_THRESHOLD`, `AVAILABLE` en otro caso.
- Los esquemas de events y warranty se confirman contra la respuesta real al implementar el adaptador (paso 3).
## 5. Permisos en Soporte
 
| Permiso | Da acceso a |
|---|---|
| `INVENTORY_READ` | Rutas `/inventory/*` |
| `INVENTORY_PRICES` | Campo `price` |
| `AI_CONTEXT_INVENTORY` | Uso de inventario como contexto de la IA |
| `INVENTORY_WRITE` (v2.0) | Altas de motos, ventas, cambio de dueño, refacciones y proveedores (§3.2) |
| `INVENTORY_CUSTOMER_READ` (v2.0) | Ver los datos del dueño y su historial |

`INVENTORY_WRITE` e `INVENTORY_CUSTOMER_READ` los tienen todos los roles salvo Employee (decisión de negocio, 2026-12-07).
 
| Rol | `INVENTORY_READ` | `AI_CONTEXT_INVENTORY` |
|---|---|---|
| Technician | Sí | Sí |
| Service Advisor | Sí | Sí |
| Manager | Sí | Sí |
| Employee | No | No |
| Admin | Sí | No |

`INVENTORY_PRICES` no está implementado: el adaptador descarta `price` en todas las respuestas (§4), por lo que ningún rol lo recibe.
 
Poder consultar la IA no implica `AI_CONTEXT_INVENTORY`.
 
## 6. Formato de respuesta
 
| Caso | Inventario devuelve |
|---|---|
| Éxito | `{ "success": true, "data": ... }` |
| Lista | `{ "data": [...], "meta": { page, limit, total, totalPages } }` |
| Error | `{ statusCode, code, message, details, requestId }` |
 
Soporte responde a su frontend con `{ data }` o `{ data, meta }`.
 
## 7. Transporte y headers salientes
 
- **HTTPS obligatorio en producción.** Soporte no arranca con `NODE_ENV=production` si `INVENTORY_API_URL` no empieza con `https://`. En desarrollo se permite `http://`.
- **Escrituras (v2.0):** nunca se reintentan y llevan `Idempotency-Key` (UUID) para que un reenvío no duplique la moto, la venta o la refacción.
- **Sin redirecciones.** Soporte no sigue redirecciones de Inventario: cualquier 3xx es un fallo de red (`INVENTORY_UNAVAILABLE`).
| Header | Valor |
|---|---|
| `Authorization` | `Device <INVENTORY_API_CREDENTIAL>` |
| `Accept` | `application/json` |
| `X-Request-Id` | `requestId` de la petición entrante de soporte |
| `X-Caller` | `support-backend` |
 
## 8. Mapeo de errores
 
| Inventario | Soporte | Código |
|---|---|---|
| 400 | 400 | `INVENTORY_BAD_REQUEST` |
| 401 / 403 | 502 | `INVENTORY_AUTH_FAILED` |
| 404 | 404 | `INVENTORY_NOT_FOUND` |
| 429 | 503 | `INVENTORY_RATE_LIMITED` |
| 5xx, timeout, red, redirección | 503 | `INVENTORY_UNAVAILABLE` |
| Respuesta fuera de contrato | 502 | `INVENTORY_CONTRACT_MISMATCH` |
 
Un 401/403 de la credencial de servicio nunca debe cerrar la sesión del usuario en el frontend.
 
Los mensajes de error de Soporte no incluyen el VIN, códigos ni IDs reales de la ruta: se usan etiquetas como `/vehicles/by-vin/:vin`.
 
## 9. Resiliencia, caché y registro
 
| Parámetro | Valor | Variable |
|---|---|---|
| Timeout | 5000 ms | `INVENTORY_TIMEOUT_MS` |
| Reintentos (GET; solo red o 5xx, **nunca 429**) | 1 | `INVENTORY_MAX_RETRIES` |
| Circuito abierto tras | 5 fallos seguidos | `INVENTORY_CIRCUIT_THRESHOLD` |
| Circuito semiabierto tras | 30 s | `INVENTORY_CIRCUIT_RESET_MS` |
| Caché de modelos | 600 s | `INVENTORY_CACHE_MODELS_TTL_S` |
| Caché de compatibilidad | 300 s | `INVENTORY_CACHE_COMPAT_TTL_S` |
| Caché de moto y refacción | 60 s | `INVENTORY_CACHE_ENTITY_TTL_S` |
| Caché de stock | Sin caché | n/a |
| Umbral de stock bajo | 5 | `INVENTORY_LOW_STOCK_THRESHOLD` |
| Log de llamadas salientes | Activo (apagado en pruebas) | `INVENTORY_LOG_CALLS` |
 
**Log de llamadas salientes:** un renglón por intento con ruta etiquetada (sin VIN ni query), estado o `network`, latencia en ms, número de intento y `requestId`. Nunca registra la URL real, la credencial ni el cuerpo.
 
**Límite de peticiones en Inventario:** los dispositivos de servicio se cuentan por dispositivo (default 600 por minuto y por ruta); los usuarios web y las rutas públicas, por IP (default 100 por minuto).
 
## 10. Validación de entrada
 
| Dato | Regla |
|---|---|
| VIN | 17 caracteres alfanuméricos, sin I, O, Q; se normaliza a mayúsculas |
| `limit` | Máximo 50, por defecto 20 |
| `search` | 2 a 80 caracteres |
| IDs | UUID |
 
## 11. Variables de entorno
 
### Soporte
```
INVENTORY_PROVIDER=http            # http | mock
INVENTORY_API_URL=                 # https:// obligatorio en producción
INVENTORY_API_CREDENTIAL=
INVENTORY_TIMEOUT_MS=5000
INVENTORY_MAX_RETRIES=1
INVENTORY_CIRCUIT_THRESHOLD=5
INVENTORY_CIRCUIT_RESET_MS=30000
INVENTORY_CACHE_MODELS_TTL_S=600
INVENTORY_CACHE_COMPAT_TTL_S=300
INVENTORY_CACHE_ENTITY_TTL_S=60
INVENTORY_LOW_STOCK_THRESHOLD=5
INVENTORY_LOG_CALLS=true           # opcional; por defecto activo salvo NODE_ENV=test
```
 
### Inventario
```
CORS_ORIGINS=                      # obligatorio; orígenes exactos separados por coma
THROTTLE_TTL_MS=60000              # ventana del límite
THROTTLE_LIMIT=100                 # por IP (usuarios web y rutas públicas)
THROTTLE_DEVICE_LIMIT=600          # por dispositivo de servicio
```
 
`CORS_ORIGINS` rechaza `*`, comodines dentro de un origen, rutas y `/` final. Cada valor debe ser un origen exacto (`https://host` o `http://host:puerto`).
 
## 12. Cambios requeridos en la API de Inventario
 
### Hechos en el paso 13 (v1.1)
- `CORS_ORIGINS` es obligatoria y se valida: no se acepta `*` ni orígenes que no sean exactos.
- Límite de peticiones por dispositivo (`THROTTLE_*`).
- Nuevo scope `CUSTOMER_DATA_READ`: es el único que habilita `customerName` y `customerPhone` en vehículos y garantías. `WARRANTY_READ` ya no los da.
- `VEHICLE_MODEL_READ` y `CUSTOMER_DATA_READ` se pueden otorgar al aprobar un dispositivo (API y pantalla de dispositivos).
- Migración de datos: los dispositivos que ya veían datos de cliente reciben `CUSTOMER_DATA_READ`, excepto `support-backend`.
### Hechos en v2.0
- Tablas `customers`, `vehicle_ownerships` y `suppliers`; `products.supplierId` y `vehicle_units.customerId`. Los dueños existentes (`customerName`) se migran a `customers` con origen `MIGRATION`.
- Scopes `VEHICLE_CREATE`, `VEHICLE_SALE` y `PRODUCT_CREATE`, asignables al aprobar un dispositivo. La migración y la semilla se los dan a `support-backend`, junto con `CUSTOMER_DATA_READ`.
- `@RequireScopes` en `POST /vehicles`, `POST /vehicles/:id/sale`, `POST /products` y `PUT /products/:id/compatibility`, y en `GET /categories` y `GET /locations`.
- Rutas nuevas: `POST /products/intake`, `GET|POST /suppliers`, `GET /vehicles/:id/owners` y `POST /vehicles/:id/owner`.
### Pendientes de v1.0 (verificar su estado)
- Crear los scopes `WARRANTY_READ` y `VEHICLE_MODEL_READ`.
- Añadir `@RequireScopes` a `GET /products/:id/stock`, `GET /vehicle-models`, `GET /vehicle-models/:id` y `GET /vehicles/:id/warranty`.
- Verificar `@RequireScopes` en `GET /vehicles/by-vin/:vin`, `GET /vehicles/:id/events` y `GET /products`.
- Aceptar `X-Request-Id` y devolverlo como `requestId`.
## 13. Versionado
 
Todo cambio de campos, rutas o errores requiere subir la versión de este documento y avisar al otro equipo.
 
| Versión | Cambios |
|---|---|
| 1.0 | Versión inicial. |
| 1.1 | Scope `CUSTOMER_DATA_READ` y datos de cliente ocultos para Soporte; HTTPS obligatorio en producción y sin redirecciones; el 429 no se reintenta; log de llamadas salientes; límite de peticiones por dispositivo; validación estricta de `CORS_ORIGINS`; mensajes de error sin VIN. |
| 1.2 | §5 alineado con la matriz de permisos implementada (`rolePermissions.ts`): se añade Manager y Admin no usa inventario como contexto de IA; `INVENTORY_PRICES` pendiente (el precio se descarta). |
| 2.0 | Soporte da de alta motos (con venta y dueño), refacciones (con precio, costo, proveedor, compatibilidad y existencia inicial) y proveedores; `support-backend` recibe `CUSTOMER_DATA_READ`; clientes con dirección e historial de dueños. |
# Arquitectura (resumen operativo)

Derivada del documento *A5 Software Solution Architecture and Design* y actualizada con lo implementado hasta la integración con Inventario (pasos 3 a 13 del plan).

**Estilo:** Monolito modular + capas + cliente-servidor/API REST. El backend de Soporte es **una unidad de despliegue** con fronteras internas estrictas (NFR-007) y **consume por red un servicio independiente**: la API de Inventario. El sistema completo tiene, por tanto, más de un servicio (ver "Servicios del sistema").

## Servicios del sistema

| Servicio | Tecnología | Datos que posee | Cómo se comunica |
|---|---|---|---|
| Web (`apps/web`) | Vue 3 + Vite + Pinia | Ninguno (estado de sesión en el navegador) | HTTPS/REST **solo** con la API de Soporte (`VITE_API_URL`) |
| API de Soporte (`apps/api`, `support-backend`) | Node.js + Express + TypeScript | PostgreSQL propia: usuarios, tickets, auditoría, notificaciones, conocimiento, IA, adjuntos | REST `/api/v1` hacia la web; HTTP GET hacia Inventario; HTTPS hacia el proveedor de IA |
| API de Inventario (otro repositorio y equipo) | NestJS + Prisma | Base propia: motocicletas, refacciones, existencias, modelos, garantías y clientes | REST, autenticación `Authorization: Device <credencial>` con scopes |
| Proveedor de IA | Externo (OpenAI o compatible) | Ninguno | HTTPS desde `modules/ai/providers/` |

La API de Soporte es el **único punto de entrada del frontend**: la web nunca llama a Inventario ni conoce su credencial. Las rutas `/inventory/*` de Soporte son una fachada de solo lectura con autenticación y permiso `inventory:read`.

## Grafo de dependencias entre módulos

```
auth ───────► users, audit
users ──────► audit
tickets ────► users, audit, notifications, knowledge, inventory
notifications ► tickets
files ──────► tickets, audit, users
knowledge ──► files, audit
ai ─────────► audit   (tickets, knowledge e inventory SOLO por puertos inyectados desde app.ts)
reports ────► tickets
audit, inventory: sin dependencias de otros módulos
```

Todo módulo también puede usar `shared/` (errores, seguridad, helpers HTTP, BD).

**Ciclos conocidos:** el grafo declarado contiene `tickets ⇄ notifications` y `tickets → knowledge → files → tickets`. Se rompen en tiempo de ejecución con inyección de dependencias desde `app.ts` (`configureArticleReferenceChecker`, `configureAccessibleTicketIdsChecker`, `configurePendingTicketsChecker`). La prueba de ciclos de `architecture.test.ts` está hoy desactivada (`it.skip`) por estas excepciones; eliminarlas es un pendiente.

## Capas (backend `apps/api/src`)

| Capa | Dónde vive | Responsabilidad | No debe |
|---|---|---|---|
| Entrada de API | `modules/<m>/<m>.routes.ts`, `<m>.schemas.ts` | Rutas, validación del contrato (zod), permisos HTTP, llamar al servicio | Contener reglas de negocio, importar repositorios ni `pg` |
| Aplicación y negocio | `modules/<m>/<m>.service.ts` (+ `.lifecycle.ts`) | Casos de uso, reglas de operación, auditoría, notificaciones | Conocer Express ni SQL |
| Acceso a datos | `modules/<m>/<m>.repository.ts`, `*.postgres.repository.ts`, `shared/db/` | Consultas, persistencia, transacciones | Aplicar reglas de negocio |
| Adaptadores externos | `modules/ai/providers/`, `modules/files/storage/`, `modules/inventory/` | Hablar con IA, almacenamiento e Inventario detrás de una interfaz | Exponer credenciales o usarse sin pasar por su factoría |
| Compartido | `shared/`, `config/env.ts` | Errores, seguridad/JWT, autorización (RBAC), helpers HTTP, conexión BD, configuración | Importar un módulo de negocio |

Presentación: `apps/web/src` (ver más abajo). El frontend solo habla con la API REST de Soporte; nunca con PostgreSQL ni con Inventario.

## Módulos: qué administra cada uno

| Módulo | Datos y operaciones que posee | Persistencia | Estado |
|---|---|---|---|
| `auth` | Login, perfil de sesión (`/auth/me`), logout, emisión de JWT | Usa `users` | Implementado |
| `users` | Cuentas, roles, activación; reglas de ciclo de vida del técnico | PostgreSQL | Implementado |
| `tickets` | Tickets, estados, prioridad, asignación, historial, categorías, vínculo con la motocicleta (VIN y copia mínima) | PostgreSQL | Implementado |
| `audit` | Registro de trazabilidad (solo `INSERT`/`SELECT`) | PostgreSQL | Implementado |
| `notifications` | Bandeja interna por usuario | PostgreSQL | Implementado (sin canal externo) |
| `files` | Adjuntos de tickets (FR-004) y documentos PDF (FR-012); interfaz `StorageProvider` | Metadatos en PostgreSQL; **binarios en memoria** | Implementado; almacenamiento persistente pendiente |
| `knowledge` | Artículos y documentos de la base de conocimiento, categorías, aprobación | PostgreSQL | Implementado |
| `ai` | Asistente (`/ai/ask`), interacciones, revisión y aplicación humana, fuentes autorizadas, cotizaciones; interfaz `AIProvider` | PostgreSQL | Implementado (puertos para ser separable) |
| `reports` | Indicadores, tickets filtrados, carga por técnico y actividad (solo lectura sobre datos de tickets) | Consultas SQL de lectura | Implementado |
| `inventory` | Adaptador de la API de Inventario (motos, refacciones, existencias, modelos, garantías) | No tiene BD: los datos son de Inventario | Implementado |

En pruebas (`NODE_ENV=test`) varios repositorios usan su versión en memoria; en desarrollo y producción se usa PostgreSQL.

Reglas de propiedad de datos:

- Un módulo **solo modifica sus propios datos**. Para actuar sobre datos ajenos llama a la **API pública** (`index.ts`) del módulo dueño, nunca a su repositorio.
- Los datos de Inventario **son de Inventario**: Soporte solo los consulta (GET). En el ticket guarda una copia mínima (`vehicle_vin`, `vehicle_model_id`, `vehicle_brand`, `vehicle_model`, `vehicle_year`; migración `019_ticket_vehicle.sql`). Los datos de clientes (nombre, teléfono) nunca llegan a Soporte.
- La **autorización** vive en `shared/authorization` (permisos y política) y la **trazabilidad** en `audit` (`recordAudit`). Los demás módulos las usan; no las reimplementan.
- **Transacciones**: las controla el servicio del módulo que inicia la operación; el repositorio solo ejecuta dentro de la transacción recibida. Una operación que afecta a varios módulos se coordina desde el servicio del módulo que la origina, que llama a los demás por su `index.ts`.
- **Inversión para romper ciclos**: `users` necesita saber si un técnico tiene tickets abiertos, pero no puede importar `tickets`. `app.ts` (raíz de composición) inyecta la comprobación con `configurePendingTicketsChecker`. Igual para `configureArticleReferenceChecker` y `configureAccessibleTicketIdsChecker`.
- **Servicio de IA separable (paso 8)**: el módulo `ai` consume `tickets`, `knowledge` e `inventory` solo por los puertos de `modules/ai/ai.ports.ts`, que `app.ts` inyecta con `configureAiPorts`. Su única dependencia de módulo es `audit`. Para extraerlo como servicio independiente basta sustituir los adaptadores por clientes HTTP. Contrato completo y pasos de extracción: `modules/ai/README.md`.

Estas reglas se **verifican automáticamente**: `apps/api/src/architecture.test.ts` comprueba que todo módulo está declarado en el mapa de dependencias permitidas, que expone `index.ts`, que los imports entre módulos son solo por `index.ts` y entre dependencias permitidas, que las rutas no tocan repositorios ni `pg`, que `pg` solo se usa en repositorios, `shared/db` y `scripts`, que `process.env` solo se lee en `config/env.ts` y que `shared/` no depende de módulos. `ai.boundary.test.ts` blinda la frontera de puertos del módulo de IA.

## Integración con la API de Inventario

Contrato completo y versionado: [`INVENTORY-CONTRACT.md`](INVENTORY-CONTRACT.md). Resumen de lo implementado en `modules/inventory/`:

| Aspecto | Implementación |
|---|---|
| Alcance | Solo lectura (GET): 11 endpoints de motocicletas, refacciones, existencias, modelos y garantías |
| Cliente | `HttpInventoryProvider` (`http-provider.ts`), seleccionado por `createInventoryProvider()` según `INVENTORY_PROVIDER` (`http` o `mock`) |
| Autenticación | `Authorization: Device <INVENTORY_API_CREDENTIAL>` con scopes mínimos; el scope `CUSTOMER_DATA_READ` está prohibido para Soporte |
| Transporte | HTTPS obligatorio en producción (la API no arranca si `INVENTORY_API_URL` no es `https://`); `redirect: 'error'` |
| Trazabilidad | Cabeceras `X-Request-Id` (id de la petición entrante) y `X-Caller: support-backend` |
| Resiliencia | Timeout (`INVENTORY_TIMEOUT_MS`, 5000 ms), 1 reintento solo en red/5xx (nunca en 429) y circuit breaker (`circuit-breaker.ts`: abre tras 5 fallos y pasa a semiabierto a los 30 s) |
| Caché | TTL por tipo de dato (modelos 600 s, compatibilidad 300 s, entidad 60 s); el stock nunca se cachea |
| Validación | Entrada (VIN, UUID, filtros) y respuesta con zod en `inventory.schemas.ts`; los campos fuera del contrato se descartan (precio, costo, datos de cliente) y una respuesta que no calza produce `INVENTORY_CONTRACT_MISMATCH` |
| Errores | `INVENTORY_BAD_REQUEST`, `_AUTH_FAILED`, `_NOT_FOUND`, `_RATE_LIMITED`, `_UNAVAILABLE`, `_CONTRACT_MISMATCH`; los mensajes no incluyen VIN ni IDs reales |
| Logs | Un renglón por intento con ruta etiquetada, estado, latencia y `requestId`; nunca URL real, credencial ni cuerpo (`INVENTORY_LOG_CALLS`) |
| Permisos en Soporte | `inventory:read` para las rutas `/inventory/*` y `ai:context:inventory` para usar inventario como contexto de la IA (ver `AUTHORIZATION.md`) |
| IA | El módulo `ai` consulta inventario por `InventoryPort`, con lista blanca de campos y sin precios |
| Pruebas | `inventory.{resilience,hardening,logging,routes,schemas}.test.ts`, `env.inventory.test.ts`, `ai.inventory-context.test.ts`, `redact.inventory.test.ts` y pruebas del frontend (`inventory.spec.ts`, `inventory-vehicle.cy.ts`) |

Con `INVENTORY_PROVIDER=mock` (valor por defecto) Soporte funciona sin Inventario; es lo que usan las pruebas.

## Adaptadores externos

| Adaptador | Interfaz | Implementaciones actuales | Selección por entorno |
|---|---|---|---|
| IA | `AIProvider` | `MockAIProvider`, `OpenAIProvider` (compatible con OpenAI; `AI_OPENAI_BASE_URL`, `AI_OPENAI_MODEL`) | `AI_PROVIDER` (`createAIProvider`) |
| Almacenamiento | `StorageProvider` | `InMemoryStorageProvider` (los binarios se pierden al reiniciar) | `STORAGE_PROVIDER` (`createStorageProvider`) |
| Inventario | `InventoryProvider` | `HttpInventoryProvider`, `MockInventoryProvider` | `INVENTORY_PROVIDER` (`createInventoryProvider`) |
| Notificaciones externas | Ninguna todavía | Solo bandeja interna; el canal externo depende de OI-002 | n/a |

Para añadir un proveedor real: implementar la interfaz, registrarlo en la factoría y leer sus credenciales en `config/env.ts`. Las pruebas usan siempre el mock (`adapters.test.ts`). Las credenciales (`OPENAI_API_KEY`, `INVENTORY_API_CREDENTIAL`, etc.) solo existen en el servidor; el frontend nunca las recibe.

## Frontend (`apps/web/src`)

| Carpeta | Responsabilidad |
|---|---|
| `api/http.ts` | **Cliente HTTP de referencia**: token Bearer, formato `{data, meta}`, `ApiError` (clasifica `network`/`server`/`client`) y manejo global de 401. `api()` devuelve `data`; `apiPage()` devuelve `data` + `meta` |
| `services/` | Funciones por área sobre el cliente (`session`, `users`, `tickets`, `tracking`, `documents`, `notifications`, `audit`, `reports`, `aiAssistant`, `aiSources`, `quotations`, `inventory`); sin `fetch` propio |
| `stores/` | Estado global (Pinia): sesión y permisos (solo para UI; el servidor decide), notificaciones e inventario |
| `views/`, `composables/` | Pantallas (tickets, usuarios, documentos, auditoría, asistente de IA, fuentes de IA, notificaciones, búsqueda de refacciones, consulta de motocicleta por VIN) y lógica reutilizable de acceso/formularios |
| `router/` | Rutas y guardas |

Reglas: ninguna vista llama a `fetch` ni conoce PostgreSQL ni Inventario; todo error de API es el mismo `ApiError`. Los precios de inventario nunca llegan al frontend.

## Cómo ejecutar, probar y migrar

```bash
npm install
cp apps/api/.env.example apps/api/.env      # configuración por entorno (nunca subir .env)
npm run dev:api                              # API en http://localhost:3000
npm run typecheck                            # tipos del API
npm run test:api                             # pruebas del API (incluye architecture.test.ts y adapters.test.ts)
npm run dev -w apps/web                      # frontend en http://localhost:5173
npm exec -w apps/web -- vitest run           # pruebas del frontend
npm exec -w apps/web -- vue-tsc --build      # tipos del frontend
```

Fuera de las pruebas, los módulos con repositorio PostgreSQL requieren `DATABASE_URL`. Las migraciones SQL están en `apps/api/db/migrations/` y se aplican en orden con `psql` (o con `migrar-produccion.ps1` en una base nueva); el procedimiento completo y las pruebas de integración (`TEST_DATABASE_URL`) están en `docs/FR-002-README.md`. Para probar contra la API real de Inventario: `INVENTORY_PROVIDER=http`, `INVENTORY_API_URL` e `INVENTORY_API_CREDENTIAL` (ver `INVENTORY-CONTRACT.md` §11).

## ¿Dónde implemento un cambio?

| Quiero… | Toco |
|---|---|
| Un endpoint nuevo | `routes` + `schemas` del módulo y un caso de uso en su `service` |
| Una regla de negocio | El `service` del módulo (nunca la ruta) |
| Una consulta o columna | `repository` del módulo + migración nueva con el siguiente número libre `0NN_*.sql` |
| Usar otro módulo | Importar de su `index.ts`; si no está permitido, primero acordar el cambio en `ALLOWED` y registrarlo aquí |
| Cambiar de proveedor de IA/almacenamiento/inventario | Implementar la interfaz y registrarla en su factoría |
| Consumir un dato nuevo de Inventario | Esquema en `inventory.schemas.ts`, método en `http-provider.ts`, ruta en `inventory.routes.ts` y **subir la versión de `INVENTORY-CONTRACT.md`** avisando al equipo de Inventario |
| Que la IA use otro dato de otro módulo | Ampliar el puerto en `ai.ports.ts` y su adaptador en `app.ts` (el módulo `ai` no importa otros módulos) |
| Una pantalla | `views/` + función en `services/`; el cliente HTTP no se toca |

**Cambio representativo verificado:** el filtrado del listado de usuarios (búsqueda/rol/estado) estaba en `users.routes.ts`; ahora es `searchUsers` en `users.service.ts`. Impacto: solo el módulo `users` (ruta y servicio), sin cambio del contrato HTTP ni de otros módulos; cubierto por `users.test.ts`.

## Decisiones tomadas

| Tema | Decisión | Motivo |
|---|---|---|
| `authenticate` / `requireRole` | Viven en `shared/security`, no en `auth/` | Evita el ciclo `auth ⇄ users`. |
| `files` ⇄ `tickets` | `files` depende de `tickets`; `tickets` **no** importa `files` | Se rompe el ciclo en una dirección. |
| `ai` + AI Validation | Un solo módulo `ai` | La validación humana (FR-015) es parte del flujo de IA; separar luego si crece. |
| Proveedor de IA | Interfaz `AIProvider` con `MockAIProvider` y `OpenAIProvider` | Permite cambiar de proveedor sin tocar el resto. |
| Persistencia | Repositorios con interfaz estable: PostgreSQL en desarrollo y producción, memoria en pruebas | Los servicios no cambian al migrar de módulo. |
| Inventario | Servicio externo consumido en solo lectura por HTTP, con contrato versionado | Cada servicio es dueño de sus datos; Soporte no accede a la base de Inventario. |
| Datos de cliente | Soporte nunca los recibe (scope `CUSTOMER_DATA_READ` prohibido) | Minimización de datos personales. |
| IA ↔ otros módulos | Solo por puertos inyectados | Permite extraer la IA como servicio sin reescribir el módulo. |
| Ticket ajeno | Responde `404`, no `403` | No revelar la existencia de tickets de otros. |
| Login fallido | Mensaje genérico | No revelar si el correo existe. |
| Auditoría | Solo `INSERT`/`SELECT`, sin rutas de modificación | NFR-009. |

## Pendientes

- Categorías, niveles de prioridad y criterios (P1, P2): `PRIORITIES` y los estados son **provisionales** en `tickets.types.ts`.
- Canal de notificaciones externo (P6 / OI-002): hoy solo notificaciones internas.
- ¿Quién crea tickets? (P11): hoy pueden crear `Employee`, `Technician` y `Service Advisor`.
- Almacenamiento persistente de archivos (S3, Vercel Blob o MinIO): hoy `STORAGE_PROVIDER=memory`.
- Empaquetado: no hay `Dockerfile` ni `docker-compose` (ni siquiera para PostgreSQL).
- Despliegue en Vercel con Express: requiere adaptar a funciones serverless o elegir otro host para el API.
- Prueba de ciclos de `architecture.test.ts` desactivada (ver "Ciclos conocidos").
- Migraciones con prefijo numérico repetido (003, 004, 005, 009, 010, 012, 013, 014, 016): renumerar o documentar el orden de aplicación.

## Registro de decisiones (NFR-007)

| Fecha / paso | Decisión | Motivo |
|---|---|---|
| 2026-10-18 | Un solo cliente HTTP en el frontend (`api/http.ts`) | Había dos clientes con dos `ApiError` y dos almacenes de token: un 401 podía dejar la sesión en memoria viva o fallar `instanceof`. |
| 2026-10-18 | Listado de usuarios, perfil (`/auth/me`) y auditoría de logout pasan de rutas a servicios | Las rutas no deben concentrar reglas de negocio. |
| 2026-10-18 | Factorías de adaptadores (`createAIProvider`, `createStorageProvider`) | Integraciones detrás de interfaces, configuradas por entorno y probables sin proveedor real. |
| 2026-10-18 | `architecture.test.ts` verifica dependencias, rutas sin acceso a datos, uso de `pg` y de `process.env` | Hacer cumplir automáticamente los límites del monolito. |
| Pasos 3 a 6 | Módulo `inventory` con adaptador HTTP, contrato v1.0 y vínculo ticket ↔ motocicleta (migración 019) | Integrar Soporte con el servicio de Inventario sin acceder a su base de datos. |
| Paso 7 | Permisos `inventory:read` y `ai:context:inventory` | Poder consultar la IA no implica poder ver inventario. |
| Paso 8 | Módulo `ai` aislado por puertos (`ai.ports.ts`, `configureAiPorts`, `ai.boundary.test.ts`) | Dejarlo listo para extraerse como servicio independiente. |
| Paso 13 | Endurecimiento: HTTPS obligatorio en producción, `redirect: 'error'`, 429 sin reintento, `X-Request-Id`/`X-Caller`, logs y errores sin VIN, scope `CUSTOMER_DATA_READ` prohibido (contrato v1.1) | Seguridad entre servicios y minimización de datos. |

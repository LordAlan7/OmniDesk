# OmniDesk

Plataforma centralizada de gestión de servicios de TI y conocimiento (tickets + base de conocimiento + asistente de IA).

**Arquitectura:** Monolito modular · Arquitectura por capas · Cliente-Servidor (API REST `/api/v1`), que consume por HTTP la **API de Inventario** (servicio independiente, contrato en [`docs/INVENTORY-CONTRACT.md`](docs/INVENTORY-CONTRACT.md)).
Detalle en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estructura

```
omnidesk/
├── apps/
│   ├── api/                 # Backend Node.js + Express + TypeScript
│   │   ├── src/
│   │   │   ├── modules/     # Un directorio por módulo (ver tabla abajo)
│   │   │   ├── shared/      # Errores, seguridad (JWT/RBAC), middlewares, BD
│   │   │   ├── config/      # Variables de entorno
│   │   │   ├── app.ts       # Monta los routers de cada módulo
│   │   │   └── server.ts
│   │   └── db/migrations/   # Migraciones SQL numeradas (PostgreSQL)
│   └── web/                 # Frontend Vue 3 + Vite + Pinia (Cypress y Vitest)
├── packages/shared/         # Tipos compartidos front/back (opcional, futuro)
├── docs/                    # Documentación de arquitectura
└── .github/                 # CI, CODEOWNERS, plantilla de PR
```

## Módulos del backend

| Módulo | Requisitos | Estado |
|---|---|---|
| `auth` | FR-001, NFR-001/002 | ✅ login / me / logout con JWT |
| `users` | FR-002 | ✅ CRUD + roles (PostgreSQL) |
| `tickets` | FR-003, 005–010, 018 | ✅ flujo completo (PostgreSQL), con vínculo a la motocicleta |
| `audit` | NFR-009 | ✅ solo agregar y leer (PostgreSQL) |
| `notifications` | FR-020 | ✅ internas (PostgreSQL); canal externo pendiente |
| `files` | FR-004, FR-012 | ✅ adjuntos y documentos; los binarios se guardan en memoria (almacenamiento persistente pendiente) |
| `knowledge` | FR-011, 012, 019 | ✅ artículos y documentos (PostgreSQL) |
| `ai` | FR-013, 014, 015, 021, AIR-* | ✅ asistente, revisión humana, fuentes y cotizaciones; proveedores `mock` y `openai` |
| `reports` | FR-016, FR-017 | ✅ indicadores, tickets, carga por técnico y actividad |
| `inventory` | Integración con Inventario | ✅ adaptador HTTP de solo lectura con circuit breaker y caché |

Los repositorios usan **PostgreSQL** en desarrollo y producción (`DATABASE_URL`); en pruebas usan versiones en memoria.
El esquema se aplica con las migraciones de `apps/api/db/migrations/` (ver `docs/FR-002-README.md`).

Los repositorios son **en memoria** para que todo corra sin base de datos. Cada responsable
migra el suyo a PostgreSQL manteniendo la misma interfaz (`apps/api/db/migrations/001_init.sql`).

## Arranque rápido

Requisitos: Node.js 20+.

```bash
git clone <URL-DEL-REPO>
cd omnidesk
npm install
cp apps/api/.env.example apps/api/.env   # edita JWT_SECRET y DATABASE_URL
npm run dev:api                          # http://localhost:3000/api/v1/health
```

Otros comandos:

```bash
npm run test:api     # Jest + Supertest (incluye pruebas de arquitectura)
npm run typecheck
npm run build:api
```

### Usuarios de demostración (solo desarrollo)

Contraseña de todos: `ChangeMe123!`

| Correo | Rol |
|---|---|
| employee@company.com | Employee |
| technician@company.com | Technician |
| advisor@company.com | Service Advisor |
| manager@company.com | Manager |
| admin@company.com | Administrator |

### Probar el flujo de un ticket

```bash
# 1. Login
curl -s -X POST localhost:3000/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"employee@company.com","password":"ChangeMe123!"}'

# 2. Crear ticket (usa el accessToken devuelto)
curl -s -X POST localhost:3000/api/v1/tickets -H "Authorization: Bearer <TOKEN>" \
  -H 'Content-Type: application/json' \
  -d '{"title":"No puedo entrar al sistema","description":"Error de autenticación","categoryId":2}'
```

Ciclo del ticket: `Open → Assigned → In Progress → Resolved → Closed`
(`PATCH /tickets/:id/assignment` → `PATCH …/status` → `POST …/resolution` → `POST …/close`).

## Cómo trabajamos en equipo

1. Ramas protegidas: `main` y `develop` (PR obligatorio + 1 aprobación + CI verde).
2. Cada quien trabaja en `feature/<modulo>-<descripcion>` y abre PR hacia `develop`.
3. Commits tipo `feat(tickets): ...`, `fix(auth): ...`, `docs: ...`.
4. `.github/CODEOWNERS` asigna responsable por módulo: **reemplaza `@usuarioN` por los usuarios reales**.

## Reglas de la arquitectura modular (se validan en CI)

1. Un módulo **solo** importa de otro a través de su `index.ts` (nunca `../tickets/tickets.service`).
2. Solo se permiten las dependencias declaradas en `apps/api/src/architecture.test.ts`. Los ciclos conocidos se rompen con inyección desde `app.ts` (ver `docs/ARCHITECTURE.md`).
3. `shared/` nunca importa de ningún módulo.
4. Dentro de un módulo: `routes → service → repository` (nada de SQL fuera del repository).
5. Las acciones importantes llaman a `recordAudit(...)`; los cambios visibles al usuario a `notify(...)`.
6. Las respuestas siempre usan `{ data }` o `{ error: { code, message, details, requestId } }`.
7. El módulo `ai` no importa `tickets`, `knowledge` ni `inventory`: los consume por los puertos de `ai.ports.ts` (verificado por `ai.boundary.test.ts`).

## Cómo implementar un módulo

Usa `tickets/` como plantilla:

```
modulo/
├── modulo.routes.ts       # Endpoints + authenticate/requireRole
├── modulo.schemas.ts      # Validación con zod
├── modulo.service.ts      # Reglas de negocio y permisos
├── modulo.repository.ts   # Acceso a datos
├── modulo.types.ts
├── modulo.test.ts         # Jest + Supertest
└── index.ts               # API pública del módulo
```

Pasos: (1) schema, (2) repository, (3) service con sus reglas, (4) rutas, (5) pruebas,
(6) exporta solo lo necesario en `index.ts`, (7) abre el PR.

## Seguridad

Parámetros, políticas y procedimientos de seguridad (NFR-002) en [docs/SECURITY.md](docs/SECURITY.md).

Trazabilidad y auditoría (NFR-009): [docs/AUDIT.md](docs/AUDIT.md).

Fuentes de conocimiento autorizadas para IA (AIR-002): [docs/AIR-002.md](docs/AIR-002.md).

Control de acceso al asistente y al conocimiento (AIR-008): [docs/AIR-008.md](docs/AIR-008.md).

Integración con Inventario (contrato, scopes, HTTPS y datos que nunca llegan a Soporte): [docs/INVENTORY-CONTRACT.md](docs/INVENTORY-CONTRACT.md).

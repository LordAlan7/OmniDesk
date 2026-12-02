# Guion de la demostración

Demostración en vivo de OmniDesk (Soporte) + API de Inventario con `docker compose`.
Cada sección corresponde a un punto de la rúbrica: qué mostrar, comandos, resultado esperado y qué explicar si algo falla.

Todos los comandos son de **PowerShell**, desde la raíz del repo (`C:\Users\...\OnmiDesk`).
Se usa `curl.exe` (no el alias `curl` de PowerShell) para ver el código HTTP de cada respuesta.

---

## 0. Antes de la demo

| Requisito | Cómo comprobarlo |
|---|---|
| Docker Desktop abierto | `docker version` responde con `Server:` |
| Repo de Inventario clonado **junto a** OmniDesk | Existe `..\Control-de-Inventario\apps\api\Dockerfile` |
| Puertos libres: 3000, 3001, 8080 | Detén cualquier `npm run dev` de OmniDesk o Inventario |

Ensayo recomendado: hacer el punto 1 completo al menos una vez antes, para que las imágenes queden en caché (la primera construcción tarda varios minutos; las siguientes, segundos).

### Datos de la demo (solo locales, creados al arrancar)

| Qué | Valor |
|---|---|
| Web OmniDesk | http://localhost:8080 |
| API OmniDesk / contrato | http://localhost:3000/api/v1 · http://localhost:3000/api/v1/docs |
| API Inventario / contrato | http://localhost:3001 · http://localhost:3001/docs |
| Técnico (crea tickets, consulta inventario) | `tecnico@omnidesk.local` / `Demo-Tecnico-2026!` |
| Administrador (gestiona cuentas; **no** crea tickets) | `admin@omnidesk.local` / `Demo-Admin-2026!` |
| Superadmin de Inventario | `superadmin@example.com` / `Demo-Inventario-2026!` |
| VIN de la semilla de Inventario | `3MZRF00A9N0000001` · `MH1KC0000PK000002` · `LZSPCKLA8N8000003` · `MD2A1AAX5RWA00004` |

Variables para los comandos siguientes (pegar una vez en la ventana de PowerShell):

```powershell
$B = "http://localhost:3000/api/v1"
$INV = "http://localhost:3001"
```

---

## 1. Arranque desde cero (20 pts)

**Qué mostrar:** un solo comando levanta 2 bases, 2 APIs, la web y los datos iniciales, sin pasos manuales.

```powershell
docker compose down -v          # borra contenedores Y volúmenes: base de datos vacía
docker compose up -d --build
docker compose ps -a
```

**Resultado esperado** (en 1–2 min si las imágenes están en caché):

| Servicio | Estado |
|---|---|
| `omnidesk-db`, `inventory-db` | `running (healthy)` |
| `omnidesk-migrate` | `exited (0)`: job de una sola vez |
| `omnidesk-api`, `inventory-api` | `running (healthy)` |
| `omnidesk-web` | `running` |

Mostrar que todo se inicializó solo:

```powershell
docker compose logs omnidesk-migrate | Select-String "Aplicadas|Cuenta creada"
docker compose logs inventory-api | Select-String "SeedService"
```

Se ve: `Aplicadas: 27`, las dos cuentas creadas (administrador y técnico) y la semilla de Inventario (superadmin, productos, motos, modelos y el dispositivo `support-backend`).

**Cómo funciona el orden:** cada servicio declara `depends_on` con `service_healthy` / `service_completed_successfully`: las APIs esperan a su base, y la API de OmniDesk espera a que terminen sus migraciones. OmniDesk **no** depende de Inventario a propósito (ver punto 4).

**Si falla:**
- `inventory-api` no construye → falta el repo `..\Control-de-Inventario` o no está actualizado (`git pull`).
- `port is already allocated` → hay otro proceso en 3000/3001/8080.
- `omnidesk-migrate` sale con código ≠ 0 → `docker compose logs omnidesk-migrate` muestra la migración que falló.

---

## 2. Servicios y contratos (10 pts)

**Qué mostrar:** los servicios en ejecución y el contrato publicado de cada uno.

```powershell
docker compose ps
curl.exe -s "$B/health"
curl.exe -s "$INV/health"
```

Abrir en el navegador:
- **OmniDesk:** http://localhost:3000/api/v1/docs (Swagger UI; fuente: `apps/api/openapi.yaml`, también en `$B/openapi.yaml`).
- **Inventario:** http://localhost:3001/docs (Swagger generado por NestJS).
- **Contrato entre ambos:** `docs/INVENTORY-CONTRACT.md` (endpoints, scopes, campos ocultos, errores y versionado).

Puntos a señalar en el contrato de OmniDesk: autenticación Bearer, formato de error `{ error: { code, message, requestId } }`, la sección **Inventario** (fachada de solo lectura) y los códigos `INVENTORY_*`.

---

## 3. Flujo entre servicios (30 pts)

**Caso de negocio:** un técnico registra un ticket por una falla de una motocicleta indicando su **VIN**. OmniDesk consulta la moto en Inventario y guarda en el ticket marca, modelo y año.

Iniciar sesión como técnico y crear el ticket:

```powershell
$T = (curl.exe -s -X POST "$B/auth/login" -H "Content-Type: application/json" --data-binary "@docs/demo/login.json" | ConvertFrom-Json).data.accessToken
curl.exe -s -w " [%{http_code}]`n" -X POST "$B/tickets" -H "Authorization: Bearer $T" -H "Content-Type: application/json" --data-binary "@docs/demo/ticket.json"
```

**Resultado esperado:** `201` con el ticket. Los campos `vehicleBrand`, `vehicleModel`, `vehicleYear` y `motorcycleModel` **no se enviaron**: vienen de Inventario.

Ver la misma llamada en los registros de **ambos** servicios:

```powershell
docker compose logs --since 2m omnidesk-api | Select-String "route|outcome|requestId"
docker compose logs --since 2m inventory-api | Select-String "\[HTTP\]" | Select-String -NotMatch "health"
```

Se ve el **mismo `requestId`** en los dos:

```
omnidesk-api   [inventory] GET { route: '/vehicles/by-vin/:vin', outcome: 200, requestId: 'req-…' }
inventory-api  [HTTP] GET /vehicles/by-vin/:vin 200 135ms requestId=req-… caller=support-backend
```

Cómo se logra: OmniDesk envía `X-Request-Id` y `X-Caller` en cada llamada a Inventario, y ambos lo registran. El VIN no aparece en los registros (`:vin`), como exige el contrato.

También desde la web: http://localhost:8080 → iniciar sesión como técnico → crear ticket con el VIN `LZSPCKLA8N8000003`.

**Si falla:**
- `403` → se inició sesión como administrador: ese rol no hace trabajo de negocio por diseño (usar el técnico).
- `404 INVENTORY_NOT_FOUND` → el VIN no está en la semilla (usar uno de la tabla del punto 0).

---

## 4. Tolerancia a fallos (20 pts)

**Qué mostrar:** se detiene Inventario, OmniDesk responde con un error controlado y sigue funcionando; al levantarlo, se recupera solo.

```powershell
docker compose stop inventory-api

# 1) Error controlado (no un 500 ni una conexión colgada)
curl.exe -s -w " [%{http_code}]`n" -H "Authorization: Bearer $T" "$B/inventory/vehicles/by-vin/MD2A1AAX5RWA00004"
curl.exe -s -w " [%{http_code}]`n" -X POST "$B/tickets" -H "Authorization: Bearer $T" -H "Content-Type: application/json" --data-binary "@docs/demo/ticket-inventario-caido.json"

# 2) El resto de OmniDesk sigue funcionando
curl.exe -s "$B/health"
curl.exe -s -o NUL -w "tickets: [%{http_code}]`n" -H "Authorization: Bearer $T" "$B/tickets"
```

**Resultado esperado:** `503` con `{"error":{"code":"INVENTORY_UNAVAILABLE", "message":"El servicio de inventario no está disponible.", ...}}`; `/health` responde `ok` y la lista de tickets `200`.

Recuperación:

```powershell
docker compose start inventory-api
docker compose ps inventory-api        # esperar a "healthy" (~10-20 s)
curl.exe -s -w " [%{http_code}]`n" -H "Authorization: Bearer $T" "$B/inventory/vehicles/by-vin/MD2A1AAX5RWA00004"
```

**Resultado esperado:** `200`, sin reiniciar OmniDesk.

Qué hay detrás (`apps/api/src/modules/inventory/`): timeout de 5 s, un reintento, **circuit breaker** (se abre tras 5 fallos y se vuelve a probar a los 5 s en la demo, `INVENTORY_CIRCUIT_RESET_MS`) y traducción de errores a códigos `INVENTORY_*`. El ticket **no** se crea a medias cuando Inventario no responde.

**Importante: usar un VIN que no se haya consultado en el último minuto.** OmniDesk guarda en caché cada vehículo 60 s; si se pide un VIN recién consultado, responde `200` desde caché aunque Inventario esté caído. Si ocurre, explicarlo como **degradación elegante** (la caché absorbe la caída) y repetir con otro VIN.

---

## 5. Aislamiento de datos (10 pts)

**Qué mostrar:** cada servicio tiene su propia base y usuario, y las credenciales de uno no leen las tablas del otro.

Cada base contiene solo las tablas de su servicio:

```powershell
docker compose exec omnidesk-db psql -U omnidesk_app -d omnidesk -c "\dt" | Select-Object -First 12
docker compose exec inventory-db psql -U inventory_app -d inventory -c "\dt" | Select-Object -First 12
```

Las credenciales de OmniDesk **no** sirven en la base de Inventario, y al revés:

```powershell
docker compose exec -e PGPASSWORD=omnidesk_local_pw inventory-db psql -h localhost -U omnidesk_app -d inventory -c "select count(*) from devices"
docker compose exec -e PGPASSWORD=inventory_local_pw omnidesk-db psql -h localhost -U inventory_app -d omnidesk -c "select count(*) from users"
```

**Resultado esperado:** `FATAL: role "omnidesk_app" does not exist` y `FATAL: role "inventory_app" does not exist`.

Además, las bases **no publican puertos** fuera de Docker (`docker compose ps` muestra `5432/tcp` sin `0.0.0.0:`): solo su API llega a ellas. OmniDesk nunca lee la base de Inventario: le pide los datos por HTTP y guarda solo una copia mínima en el ticket (VIN, marca, modelo y año).

---

## 6. Acceso protegido (10 pts)

**Qué mostrar:** una llamada directa a un servicio interno sin credenciales es rechazada.

```powershell
# Inventario sin credencial
curl.exe -s -w " [%{http_code}]`n" "$INV/vehicles/by-vin/LZSPCKLA8N8000003"
# Inventario con una credencial falsa
curl.exe -s -w " [%{http_code}]`n" -H "Authorization: Device credencial-falsa" "$INV/vehicles/by-vin/LZSPCKLA8N8000003"
# OmniDesk sin token
curl.exe -s -w " [%{http_code}]`n" "$B/tickets"
```

**Resultado esperado:** `401` en los tres. Los rechazos también quedan registrados en Inventario:

```powershell
docker compose logs --since 2m inventory-api | Select-String " 401 "
```

Explicación: Inventario exige `Authorization: Device <credencial>`; la credencial de OmniDesk (`support-backend`) se guarda cifrada con argon2, tiene solo los scopes del contrato (sin `CUSTOMER_DATA_READ`) y nunca llega al navegador: la web solo habla con OmniDesk.

---

## Al terminar

```powershell
docker compose down        # detiene todo y conserva los datos
docker compose down -v     # detiene todo y BORRA las bases (siguiente arranque, desde cero)
```

## Limitaciones conocidas (por si preguntan)

- **Sin broker de mensajes:** la integración es por HTTP síncrono con circuit breaker; no hay eventos asíncronos en esta versión.
- **Modo de la API en compose:** `NODE_ENV=development`, porque en `production` exige HTTPS y un Inventario `https://`, que no aplica en una red local. Usa PostgreSQL real igual que en producción.
- **Credenciales:** todas son valores de demostración locales, definidos en `docker-compose.yml` y sobrescribibles con variables de entorno.
- **Adjuntos de tickets:** se guardan en memoria (`STORAGE_PROVIDER=memory`) y se pierden al reiniciar la API.

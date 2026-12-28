# Backoffice de Brasaland

Panel interno para consultar existencias por local, revisar movimientos y registrar entradas, salidas y mermas. Sigue los criterios `INV-001` a `INV-006` de `../../specs/inventory-manager/spec.md`. No permite editar el stock directamente.

## Comunicación con la API

El navegador llama rutas same-origin bajo `/api/inventory`. `next.config.mjs` las reescribe al servicio indicado por `INVENTORY_API_URL`, evitando exponer el nombre DNS de Docker al navegador:

- En local: `http://localhost:8000/api/v1/inventory` (valor por defecto).
- En Docker Compose: `http://services:8000/api/v1/inventory`.

Se esperan `GET /products`, `GET /locations`, `GET /stock?product_id=…&location_id=…`, `GET /movements?product_id=…&location_id=…` y `POST /movements`.

## Autenticación

Si todavía no existe, copia `.env.example` a `.env.local` en este directorio y
configura `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
con los valores públicos del proyecto Supabase. Usa la clave *publishable*,
nunca la contraseña de la base de datos ni una clave secreta o `service_role`.
El archivo `.env.local` está excluido de Git. Crea un usuario de prueba en
Supabase Auth e inicia sesión con sus credenciales en el backoffice.

El inicio de sesión controla la interfaz, pero **no protege la API de
inventario**: el backend aún no verifica la sesión ni aplica autorización.
Supabase Auth tampoco sustituye ni migra la base de datos de inventario.

## Captura de telemetría

La función pública `track()` se usa desde componentes del navegador. Por ejemplo,
desde `app/page.tsx`, para una visualización real de la pantalla de existencias:

```typescript
import { track } from "../lib/telemetry";

await track("navigation_page_viewed", { screen: "inventory_stock" });
```

`track()` genera el envelope y valida el evento completo contra el
[contrato aprobado](../../docs/telemetry/event-schemas.json). Rechaza los eventos
inválidos mediante una promesa rechazada; quien la invoque debe gestionar el
error. Los eventos todavía no están conectados a los flujos de la interfaz.
Next.js incorpora el contrato desde ese archivo al iniciar o construir la
aplicación: si cambia, reinicia desarrollo o reconstruye la imagen de producción.

- `eventId` y, si no se proporciona, `requestId` son UUID generados. Para
  correlacionar una petición existente se puede pasar `{ requestId }` como
  tercer argumento.
- `sessionId` es un UUID guardado en `sessionStorage` durante la sesión de la
  pestaña. `userId` es el UUID de Supabase Auth de la sesión autenticada, o
  `null` si no hay sesión. Es un identificador seudónimo vinculable, no una
  anonimización.
- Para abrir y abandonar un formulario, pasa `{ interactionId }` con el mismo
  UUID en ambos eventos. El contrato lo exige para esos dos eventos.
- Usa exclusivamente las propiedades y los valores permitidos para cada evento.
  Los identificadores de dominio deben proceder de catálogos; no incluyas
  nombres, correos, credenciales ni datos de clientes en `properties`. La
  validación estructural por sí sola no identifica toda la información personal.
  Conserva `CO`/`COP` y `US`/`USD`, sin conversión de moneda.

Los eventos válidos se encolan en memoria y se envían cada 10 segundos o al
alcanzar 20 eventos. La promesa de `track()` confirma que el evento se encoló,
no que se entregó. Para errores de red, tiempo de espera, HTTP 408, 429 o 5xx,
se realizan hasta tres reintentos, esperando 1, 2 y 4 segundos. Tras agotarlos,
o ante otros errores HTTP, el lote se descarta y se informa en la consola.

Al ocultar o cerrar la página se intenta enviar la cola con `sendBeacon`.
Que el navegador acepte el envío no garantiza la entrega; la cola no persiste
entre recargas ni cierres. El navegador envía a `/api/telemetry/events` y el
proxy reenvía a `/telemetry/events` del backend. `TELEMETRY_BACKEND_URL`
configura el destino del proxy: `http://localhost:8000` por defecto y
`http://services:8000` en Docker Compose. El receptor es temporal y no
almacena los eventos.

## Desarrollo

```bash
npm install
npm run dev
```

Abre `http://localhost:3001`. Para levantar con el resto del stack, ejecuta desde la raíz `docker compose up --build backoffice services`.

## Producción y auditoría

Desde la raíz del monorepo, con Docker Compose 2.24.4 o posterior y los valores
públicos de Supabase configurados en `uis/backoffice/.env.local`:

```powershell
docker compose --env-file uis\backoffice\.env.local -f docker-compose.yml -f docker-compose.production.yml up -d --build
```

El frontend se compila en una imagen multi-stage y arranca con el servidor
standalone (`node server.js`), sin montajes de desarrollo. Sigue disponible en
`http://localhost:3001`.

La redirección `/api/inventory` se genera durante `next build`: el argumento de
construcción `INVENTORY_API_URL` apunta a `http://services:8000/api/v1/inventory`.
Si cambia el destino, actualiza el argumento y reconstruye la imagen; cambiar
solo la variable del contenedor no regenera las redirecciones.

La URL y la clave publicable de Supabase también se incorporan durante el
build de Next.js. Si cambian, reconstruye la imagen con los valores nuevos.
El proxy de telemetría utiliza `TELEMETRY_BACKEND_URL` en tiempo de ejecución.

Para volver a desarrollo, ejecuta `docker compose up -d --build`.

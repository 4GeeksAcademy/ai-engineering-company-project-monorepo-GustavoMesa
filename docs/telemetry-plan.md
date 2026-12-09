# Plan de telemetría — Brasaland Digital

## Propósito y alcance

Este documento define qué hechos del dominio de inventario conviene observar y cómo recorre el sistema un movimiento. Es un diseño de telemetría; no añade instrumentación ni cambia el comportamiento de la API.

Brasaland opera 14 restaurantes en Colombia y Florida. El alcance de esta primera fase se limita al flujo de inventario implementado en la API. Ventas POS, compras/proveedores, fidelización y actividad de clientes son fuentes futuras: el repositorio no contiene actualmente sus integraciones ni sus contratos de datos.

## Cómo empezar el proyecto

1. Usar `CONTEXT.md` como fuente de contexto de Brasaland y `specs/inventory-manager/spec.md` como contrato del flujo de inventario implementado.
2. Mantener el trabajo en la rama única `feature/telemetry-plan`, creada desde `main` actualizado; usar commits separados por fase, como define `AGENTS.md`.
3. Guardar la documentación transversal en `docs/` y el contrato JSON compartido en `shared/`, de acuerdo con el README raíz.

## Qué necesitas hacer

| Fase | Objetivo | Artefacto/evidencia |
|---|---|---|
| 1. Catálogo y flujo | Identificar entidades, relaciones, fuente de verdad y recorrido del inventario | Catálogo, cardinalidades y flujo de movimientos en este plan |
| 2. Eventos y esquema | Definir taxonomía, propiedades, tipos, versionado y privacidad | Eventos `inventory.movement_recorded` y `inventory.low_stock_detected`; `shared/event-schema.json` |
| 3. Entrega y evaluación | Elegir stream/batch, definir métricas, trade-offs y pasos de entrega | Estrategia, fórmulas, criterios de aceptación y checklist de entrega en este plan |

## Catálogo de entidades

El catálogo parte de `specs/inventory-manager/spec.md`. Las entidades describen el estado y los registros persistidos; no todos sus campos deben copiarse a eventos.

| Entidad | Identificador y atributos de dominio | Papel en telemetría |
|---|---|---|
| `Product` | `id`, `name`, `sku`, `category`, `stock_minimo`, `unit`, `created_at` | Dimensión del inventario. En eventos usar el ID y solo las dimensiones necesarias; no duplicar el catálogo completo. |
| `Location` | `id`, `name`, `country`, `city` | Dimensión organizativa para segmentar actividad por local y mercado. Preferir `location_id`; añadir país/ciudad cuando el análisis lo requiera. |
| `InventoryMovement` | `id`, `product_id`, `location_id`, `movement_type`, `quantity`, `unit_price?`, `reference?`, `notes?`, `created_at` | Registro inmutable y fuente de verdad del cambio de inventario. Tipos: `ENTRADA`, `SALIDA`, `MERMA`. |
| `Stock` | `product_id`, `location_id`, `current_stock`, `alert` | Vista derivada, no tabla ni evento de mutación independiente. Se calcula como entradas menos salidas y mermas; la alerta compara el resultado con `stock_minimo`. |

### Relaciones e identificadores

| Relación | Cardinalidad | Claves y regla |
|---|---|---|
| `Product` → `InventoryMovement` | Un producto puede tener cero o muchos movimientos; cada movimiento referencia exactamente un producto | `Product.id` → `InventoryMovement.product_id` |
| `Location` → `InventoryMovement` | Un local puede tener cero o muchos movimientos; cada movimiento referencia exactamente un local | `Location.id` → `InventoryMovement.location_id` |
| `Product` × `Location` → `Stock` | Hay como máximo una proyección de stock por par producto/local; el par puede no tener movimientos todavía | Clave compuesta lógica `(product_id, location_id)`; ambos valores refieren a sus entidades. `Stock` se calcula y no se persiste como entidad mutable. |
| `Product` → umbral de stock | Cada producto define el umbral mínimo usado por la proyección en cada local | `Product.stock_minimo`; `Stock.alert = current_stock < stock_minimo` |

Los identificadores `id`, `product_id` y `location_id` son UUID según la especificación. El evento lleva `movement_id`, `product_id` y `location_id` para conservar trazabilidad y permitir unirlo con el movimiento y las dimensiones de producto/local, sin incluir sus nombres ni copiar sus registros.

### Minimización de datos

- Los eventos deben llevar IDs y atributos estructurados mínimos, no copias completas de las entidades.
- `reference` y `notes` son texto libre operacional: se excluyen del esquema de telemetría para evitar enviar información accidentalmente sensible.
- `unit_price` no es necesario para contar movimientos o detectar alertas de stock. Se excluye de esta primera propuesta; cualquier uso financiero requiere una decisión de acceso y propósito explícita.
- No se identifican usuarios, empleados ni clientes en este flujo actual. Si se incorporan, no se incluirán nombres, correos, tokens ni datos de sesión en eventos o claves de partición.

## Flujo de inventario observado

1. Un operador solicita registrar una entrada, salida o merma para un producto y un local mediante `POST /api/v1/inventory/movements`.
2. La API valida tipo y cantidad, existencia del producto y del local. Para una salida o merma comprueba que haya stock suficiente; si no, rechaza la operación.
3. La capa de servicio persiste el movimiento. Solo después de que la escritura se confirma se considera ocurrido el hecho de negocio **movimiento registrado**.
4. El stock se deriva del historial de movimientos. Si el resultado queda por debajo de `stock_minimo`, la consulta de stock devuelve `alert: true`.
5. El backoffice consulta productos, locales, stock e historial. En el diseño futuro, consumidores operativos podrán usar los hechos para actualizar indicadores o evaluar alertas.

La taxonomía de negocio v1 incluye estos eventos:

| Evento | Cuándo ocurre | Regla para no duplicar o distorsionar el hecho |
|---|---|---|
| `inventory.movement_recorded` | Después de persistir un movimiento válido e inmutable | Una petición fallida no lo produce. `event_id` se conserva en reintentos de publicación. |
| `inventory.low_stock_detected` | Después de persistir un movimiento que cambia el estado de un producto/local de `current_stock >= stock_minimo` a `current_stock < stock_minimo` | Se emite una vez por cruce hacia estado bajo, no en cada consulta. Si el stock se recupera y vuelve a cruzar el umbral, es una nueva transición. |

La política de dominio prohíbe corregir o borrar movimientos ya registrados; una corrección se representa mediante otro movimiento compensatorio. Las peticiones rechazadas no son eventos de negocio; sus razones se observan mediante métricas técnicas sin guardar texto libre.

## Contrato del evento — versión 1

El contrato está en [`shared/event-schema.json`](../shared/event-schema.json) y usa JSON Schema Draft 2020-12. Su `oneOf` discrimina por `event_name` y obliga a que cada tipo lleve únicamente sus propiedades válidas. El sobre común exige `event_id` estable para deduplicar reintentos, nombre y versión explícitos, timestamp de ocurrencia y productor.

Para `inventory.movement_recorded`, las propiedades son IDs de movimiento, producto y local, tipo y cantidad positiva. Para `inventory.low_stock_detected`, son el movimiento que causó el cruce, producto/local, stock resultante, umbral y unidad. `occurred_at` representa el instante del hecho, no la hora de recepción. El contrato rechaza propiedades no declaradas en ambos niveles para reducir filtraciones de `unit_price`, `reference`, `notes` u otros campos.

Ejemplos ilustrativos del contrato; la aplicación todavía no publica estos eventos:

```json
{
	"event_id": "550e8400-e29b-41d4-a716-446655440000",
	"event_name": "inventory.movement_recorded",
	"event_version": 1,
	"occurred_at": "2026-12-09T15:30:00Z",
	"producer": "inventory-api",
	"properties": {
		"movement_id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
		"product_id": "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
		"location_id": "6ba7b812-9dad-11d1-80b4-00c04fd430c8",
		"movement_type": "ENTRADA",
		"quantity": 5.5
	}
}
```

```json
{
	"event_id": "550e8400-e29b-41d4-a716-446655440001",
	"event_name": "inventory.low_stock_detected",
	"event_version": 1,
	"occurred_at": "2026-12-09T15:31:00Z",
	"producer": "inventory-api",
	"properties": {
		"trigger_movement_id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
		"product_id": "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
		"location_id": "6ba7b812-9dad-11d1-80b4-00c04fd430c8",
		"current_stock": 4.5,
		"stock_minimo": 5,
		"unit": "kg"
	}
}
```

## Evento de negocio frente a log técnico

| Señal | Ejemplo | Pregunta que responde |
|---|---|---|
| Evento de negocio | `inventory.movement_recorded` o transición `inventory.low_stock_detected` después de confirmar la escritura | ¿Qué cambio ocurrió o qué umbral operativo se cruzó? |
| Log o métrica técnica | `POST /api/v1/inventory/movements`, código HTTP, duración y trace ID | ¿La API respondió, cuánto tardó y dónde investigar un fallo? |

No se debe inferir el evento de negocio únicamente de un log HTTP: un `POST` puede ser rechazado y una respuesta exitosa debe corresponder a una escritura confirmada. La latencia registrada por `PerformanceMiddleware` es telemetría técnica, no una venta ni un movimiento de inventario.

## Estado y pendientes

- La taxonomía y el contrato v1 cubren el movimiento persistido y la transición a stock bajo; todavía no están instrumentados ni publicados por la API.
- Las métricas de ventas por local/moneda y las alertas por local abierto sin ventas requieren eventos POS y horario de apertura; no se pueden derivar del inventario disponible en este repo.
- El README raíz es una guía general de estructura y no enumera esta rúbrica. Este plan se contrasta con los ocho criterios compartidos para el ejercicio; las cifras de latencia y volumen que siguen son objetivos/procedimientos propuestos, no mediciones existentes.

## Estrategia de entrega — stream y batch

La propuesta usa ambos patrones porque responden a necesidades distintas. Es una arquitectura objetivo: el repositorio todavía no tiene broker, outbox ni pipeline de telemetría implementados.

### Stream para operación

Después de confirmar la transacción, un publicador futuro enviaría `inventory.movement_recorded` a un stream para actualizar la proyección de stock, y `inventory.low_stock_detected` para activar consumidores de alertas. Este último solo se publica en la transición a estado bajo mínimo; si el stock se recupera y vuelve a cruzar el umbral, se genera otro evento. Esto reduce la demora entre una operación y la visibilidad para supervisores sin emitir una alerta en cada consulta.

Para no perder el evento si la base de datos confirma la escritura pero falla la publicación, se recomienda un **transactional outbox**: guardar el movimiento y el registro pendiente de publicación dentro de la misma transacción; un worker publica y reintenta. La entrega puede ser al menos una vez, por lo que el consumidor debe deduplicar usando el `event_id` estable. No se debe afirmar “exactly once” extremo a extremo.

### Batch para análisis

Un proceso programado puede agregar movimientos por día, producto, categoría y local para tendencias de consumo y reportes periódicos. Las cantidades deben agruparse por `product_id` y `unit`: no se suman, por ejemplo, kilogramos con litros o unidades.

El informe ejecutivo de ventas los lunes a las 7:00 es una necesidad del contexto empresarial, pero requiere eventos de ventas del POS, zonas horarias de los locales y reglas de conversión COP/USD. El flujo de inventario actual no aporta esos datos; esa métrica queda fuera del alcance implementado.

### Volumen y coste

No hay conteos de movimientos por local ni tamaños de payload medidos, por lo que no se presenta un coste monetario ficticio. Durante un baseline de 14 días se propone medir movimientos únicos/local/día, pico de eventos/minuto y bytes serializados por tipo. El almacenamiento retenido se estima con `eventos únicos/día × tamaño medio del evento × días de retención × factor de réplica`.

Para 14 locales y un volumen aún desconocido, la propuesta inicial es un outbox con un worker y una cola/broker gestionado compartido; no un tópico por local ni Kafka dedicado antes de medir. Revisar la tecnología si el pico, la latencia o el backlog incumplen los objetivos acordados. La latencia p95 ≤ 60 s del stream es un objetivo inicial por validar con Operaciones, no una medición.

### Trade-off explícito

| Patrón | Frescura y fiabilidad | Volumen/coste y límite |
|---|---|---|
| Stream | Meta inicial p95 ≤ 60 s para proyectar stock y activar alertas; outbox, reintentos y deduplicación por `event_id` protegen la publicación | Coste operacional mayor; empezar con cola/broker compartido y medir throughput/backlog antes de escalar |
| Batch | Frescura por ejecución; adecuado para tendencias semanales y reportes reproducibles, con ventanas re-procesables | Menor coste y complejidad, pero no sirve por sí solo para alertas inmediatas |

Se elige stream para movimientos y cruces a stock bajo que requieren visibilidad operativa; batch para agregados históricos y el resumen semanal. La meta de 60 s es provisional y el volumen/coste se recalcularán tras el baseline de 14 días. Para informes por día de negocio se necesita mapear cada `location_id` a una zona IANA; el modelo actual solo guarda país y ciudad.

### Métricas propuestas

| Métrica | Tipo | Fórmula, ventana y dimensiones | Fuente / interpretación |
|---|---|---|---|
| Movimientos registrados | Negocio | `COUNT(DISTINCT event_id)` por ventana de 15 min y día, `movement_type`, `location_id` | `inventory.movement_recorded`; deduplicar reintentos por `event_id` |
| Variación neta de cantidad | Negocio | `SUM(ENTRADA quantity) - SUM(SALIDA quantity) - SUM(MERMA quantity)` por producto/local/unidad y día de negocio | Evento y catálogo; agrupar por `product_id`, `location_id`, `unit`; usar zona IANA del local |
| Transiciones a stock bajo | Negocio/operativa | `COUNT(DISTINCT event_id)` por producto/local/día y semana | `inventory.low_stock_detected`; cuenta cruces, no consultas ni duración del estado |
| Pares actualmente bajo mínimo | Negocio/operativa | `COUNT(DISTINCT (product_id, location_id))` donde `current_stock < stock_minimo` en una instantánea | Proyección y catálogo sincronizados; no equivale al conteo de eventos de transición |
| Tasa de rechazo por stock insuficiente | Técnica/operativa | `POST /movements` con `reason_code=stock_insuficiente / todos los POST /movements × 100` por ventana de 15 min/local; si denominador=0, N/A | Requiere contador estructurado de API; intentos rechazados no son eventos de negocio |
| Tasa de fallos de publicación | Técnica | `intentos de publicación fallidos / intentos totales × 100` por evento y ventana de 5 min; si denominador=0, N/A | Outbox/productor; registrar código de error, nunca texto libre |
| Latencia de procesamiento | Técnica | p50/p95 de `first_processed_at - occurred_at` por tipo de evento en ventanas de 15 min | Consumidor; una muestra por `event_id`, timestamps UTC |
| Entregas duplicadas | Técnica | `entregas con event_id ya procesado / entregas totales × 100` por consumidor y ventana de 15 min | Dedupe del consumidor; una repetición no debe duplicar efectos de negocio |
| Volumen y bytes | Técnica/coste | Eventos únicos por local/día, pico de eventos/minuto y bytes serializados/día | Baseline de 14 días; alimenta el modelo de coste de volumen anterior |

La retención de eventos y logs no se fija sin una política aprobada por el negocio y requisitos legales. Debe definirse por separado para eventos operativos y logs técnicos, con acceso mínimo y borrado verificable.

## Qué vamos a evaluar

| Criterio | Evidencia de aceptación |
|---|---|
| 1. Entidades, IDs y relaciones | Catálogo, UUIDs, cardinalidades, relaciones y clave compuesta lógica del stock |
| 2. Flujo de inventario | Validación, persistencia, inmutabilidad, stock derivado y rechazo de stock insuficiente |
| 3. Métricas | Fórmulas, unidades, ventanas, dimensiones, denominadores y fuente definidos; supuestos no medidos etiquetados |
| 4. Taxonomía | Dos eventos con nombre, momento de emisión, propiedades y regla de transición claros |
| 5. JSON Schema | Draft 2020-12; ambos ejemplos válidos; campos extra y payloads cruzados rechazados |
| 6. Plan por fases | Fases 1–3 y entregables enumerados al inicio del plan |
| 7. Stream vs. batch | Frescura, fiabilidad, volumen/coste y trade-off justificados; meta de 60 s explícitamente provisional |
| 8. Coherencia y entrega | Rutas correctas, relación plan-esquema y pasos Git descritos abajo |

## Cómo entregar

- Entregar `docs/telemetry-plan.md` y `shared/event-schema.json`.
- Trabajar en la única rama `feature/telemetry-plan`; mantener un commit en español con prefijo convencional por fase.
- Validar el esquema con Draft 2020-12 usando ejemplos válidos de ambos eventos y casos inválidos de campo extra/evento cruzado; ejecutar `git diff --check`.
- Subir la rama a `origin` y abrir una PR hacia `main` si GitHub muestra commits comparables. No hacer push directo a `main`. Si `main` ya contiene la rama, no crear una PR vacía; confirmar con el instructor cómo registrar la entrega.

## Aprendizajes clave

- Un evento de negocio cuenta algo que ocurrió en el dominio; un log técnico describe cómo se comportó el software.
- El movimiento persistido es la fuente de verdad; el stock es una proyección derivada y se puede reconstruir desde el historial.
- Stream y batch no son excluyentes: se eligen según frescura requerida, coste operativo y uso posterior.
- El esquema estricto reduce filtraciones y cambios accidentales; versionar el evento permite evolucionar consumidores de forma controlada.
- El volumen no se adivina: se mide y se usa para decidir cuándo una solución gestionada ligera deja de ser suficiente.
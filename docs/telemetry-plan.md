# Plan de telemetría — Brasaland Digital

## Propósito y alcance

Este documento define qué hechos del dominio de inventario conviene observar y cómo recorre el sistema un movimiento. Es un diseño de telemetría; no añade instrumentación ni cambia el comportamiento de la API.

Brasaland opera 14 restaurantes en Colombia y Florida. El alcance de esta primera fase se limita al flujo de inventario implementado en la API. Ventas POS, compras/proveedores, fidelización y actividad de clientes son fuentes futuras: el repositorio no contiene actualmente sus integraciones ni sus contratos de datos.

## Catálogo de entidades

El catálogo parte de `specs/inventory-manager/spec.md`. Las entidades describen el estado y los registros persistidos; no todos sus campos deben copiarse a eventos.

| Entidad | Identificador y atributos de dominio | Papel en telemetría |
|---|---|---|
| `Product` | `id`, `name`, `sku`, `category`, `stock_minimo`, `unit`, `created_at` | Dimensión del inventario. En eventos usar el ID y solo las dimensiones necesarias; no duplicar el catálogo completo. |
| `Location` | `id`, `name`, `country`, `city` | Dimensión organizativa para segmentar actividad por local y mercado. Preferir `location_id`; añadir país/ciudad cuando el análisis lo requiera. |
| `InventoryMovement` | `id`, `product_id`, `location_id`, `movement_type`, `quantity`, `unit_price?`, `reference?`, `notes?`, `created_at` | Registro inmutable y fuente de verdad del cambio de inventario. Tipos: `ENTRADA`, `SALIDA`, `MERMA`. |
| `Stock` | `product_id`, `location_id`, `current_stock`, `alert` | Vista derivada, no tabla ni evento de mutación independiente. Se calcula como entradas menos salidas y mermas; la alerta compara el resultado con `stock_minimo`. |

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

El hecho de negocio candidato es `inventory.movement_recorded`: significa que un movimiento válido fue persistido. Una petición fallida no produce este evento. La política de dominio prohíbe corregir o borrar movimientos ya registrados; una corrección se representa mediante otro movimiento compensatorio.

## Contrato del evento — versión 1

El contrato está en [`shared/event-schema.json`](../shared/event-schema.json) y usa JSON Schema Draft 2020-12. El sobre exige un `event_id` estable para deduplicar reintentos, nombre y versión explícitos, timestamp de ocurrencia y productor. `properties` contiene solo los identificadores del movimiento, producto y local, el tipo de movimiento y la cantidad positiva.

`occurred_at` representa `InventoryMovement.created_at`, es decir, cuándo ocurrió el hecho de negocio; no cuándo un consumidor lo recibió. `event_id` identifica la entrega lógica del evento y `movement_id` permite correlacionarlo con el registro inmutable. El contrato rechaza propiedades no declaradas en ambos niveles para reducir la posibilidad de filtrar `unit_price`, `reference`, `notes` u otros campos accidentalmente.

Ejemplo ilustrativo del contrato; la aplicación todavía no publica este evento:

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

## Evento de negocio frente a log técnico

| Señal | Ejemplo | Pregunta que responde |
|---|---|---|
| Evento de negocio | `inventory.movement_recorded` después de confirmar la escritura | ¿Qué cambio de inventario ocurrió, para qué producto/local y en qué cantidad? |
| Log o métrica técnica | `POST /api/v1/inventory/movements`, código HTTP, duración y trace ID | ¿La API respondió, cuánto tardó y dónde investigar un fallo? |

No se debe inferir el evento de negocio únicamente de un log HTTP: un `POST` puede ser rechazado y una respuesta exitosa debe corresponder a una escritura confirmada. La latencia registrada por `PerformanceMiddleware` es telemetría técnica, no una venta ni un movimiento de inventario.

## Estado y pendientes

- Fase 2 está definida en el contrato v1; todavía no está instrumentada ni publicada por la API.
- Las métricas de ventas por local/moneda y las alertas por local abierto sin ventas requieren eventos POS y horario de apertura; no se pueden derivar del inventario disponible en este repo.
- La captura compartida resume el ejercicio, pero no contiene una rúbrica legible completa. Los nombres de métricas obligatorias deben contrastarse con el enunciado íntegro antes de cerrar las fases siguientes.

## Estrategia de entrega — stream y batch

La propuesta usa ambos patrones porque responden a necesidades distintas. Es una arquitectura objetivo: el repositorio todavía no tiene broker, outbox ni pipeline de telemetría implementados.

### Stream para operación

Después de confirmar la transacción del movimiento, un publicador futuro enviaría `inventory.movement_recorded` a un stream. Un consumidor actualizaría una proyección de stock por producto/local y evaluaría alertas de mínimo. Esto reduce la demora entre una operación y la visibilidad para supervisores.

Para no perder el evento si la base de datos confirma la escritura pero falla la publicación, se recomienda un **transactional outbox**: guardar el movimiento y el registro pendiente de publicación dentro de la misma transacción; un worker publica y reintenta. La entrega puede ser al menos una vez, por lo que el consumidor debe deduplicar usando el `event_id` estable. No se debe afirmar “exactly once” extremo a extremo.

### Batch para análisis

Un proceso programado puede agregar movimientos por día, producto, categoría y local para tendencias de consumo y reportes periódicos. Las cantidades deben agruparse por `product_id` y `unit`: no se suman, por ejemplo, kilogramos con litros o unidades.

El informe ejecutivo de ventas los lunes a las 7:00 es una necesidad del contexto empresarial, pero requiere eventos de ventas del POS, zonas horarias de los locales y reglas de conversión COP/USD. El flujo de inventario actual no aporta esos datos; esa métrica queda fuera del alcance implementado.

### Trade-off explícito

| Patrón | Beneficio | Coste / límite |
|---|---|---|
| Stream | Baja latencia para proyecciones y alertas operativas | Más componentes, reintentos, monitoreo, orden parcial y deduplicación; requiere tratar eventos tardíos |
| Batch | Simplicidad para agregados, auditoría y reportes históricos | Los datos solo se actualizan en cada ejecución; no sirve por sí solo para alertas inmediatas |

Se elige stream para cambios de stock que requieren visibilidad operativa y batch para análisis histórico. La frecuencia y el objetivo de latencia exactos se fijarán con la rúbrica completa y los consumidores reales, no se inventan en esta propuesta.

### Métricas propuestas

| Métrica | Tipo | Cálculo / uso | Fuente o límite |
|---|---|---|---|
| Movimientos registrados por tipo/local | Negocio | Conteo de `ENTRADA`, `SALIDA` y `MERMA` por ventana y local | `inventory.movement_recorded`; agrupar por periodo y `location_id` |
| Variación neta de cantidad por producto/local | Negocio | Entradas positivas; salidas y mermas negativas | Evento más catálogo de productos; agrupar por unidad de medida |
| Stock bajo mínimo | Negocio/operativa | Stock proyectado comparado con `stock_minimo` | Requiere mantener proyección desde eventos y sincronizar el catálogo; un evento aislado no basta |
| Tasa de rechazo de movimientos | Técnica/operativa | Rechazos por stock insuficiente / intentos de `POST` | Métrica de API separada; los intentos rechazados no son eventos de negocio |
| Fallos de validación/publicación | Técnica | Conteo por causa, sin incluir texto libre ni datos personales | API, outbox y productor; identificar fallos sin registrar `notes` o `reference` |
| Latencia de procesamiento del evento | Técnica | `consumed_at - occurred_at`, seguir p50/p95 y retraso máximo | Productor/consumidor; medir timestamps UTC y vigilar eventos tardíos |
| Duplicados y reintentos | Técnica | Eventos repetidos por `event_id` y cantidad de reintentos | Consumidor/outbox; una entrega repetida no debe duplicar el efecto de negocio |

La retención de eventos y logs no se fija sin una política aprobada por el negocio y requisitos legales. Debe definirse por separado para eventos operativos y logs técnicos, con acceso mínimo y borrado verificable.

## Aprendizajes clave

- Un evento de negocio cuenta algo que ocurrió en el dominio; un log técnico describe cómo se comportó el software.
- El movimiento persistido es la fuente de verdad; el stock es una proyección derivada y se puede reconstruir desde el historial.
- Stream y batch no son excluyentes: se eligen según frescura requerida, coste operativo y uso posterior.
- El esquema estricto reduce filtraciones y cambios accidentales; versionar el evento permite evolucionar consumidores de forma controlada.
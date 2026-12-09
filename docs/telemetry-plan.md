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
- Fase 3 elegirá stream o batch según latencia requerida y consumidores, y documentará retención y métricas de evaluación.
- Las métricas de ventas por local/moneda y las alertas por local abierto sin ventas requieren eventos POS y horario de apertura; no se pueden derivar del inventario disponible en este repo.
- La captura compartida resume el ejercicio, pero no contiene una rúbrica legible completa. Los nombres de métricas obligatorias deben contrastarse con el enunciado íntegro antes de cerrar las fases siguientes.
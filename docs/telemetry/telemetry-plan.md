# Plan de telemetría — Brasaland Digital

## Fase 1 — Catálogo y estrategia

### Objetivo y estado

Este catálogo responde al briefing de telemetría proporcionado para Brasaland: 14 locales en Colombia y Florida, necesidades de inventario por local y proveedor, y análisis futuro por país y semana. La especificación actual del repositorio es [`specs/inventory-manager/spec.md`](../../specs/inventory-manager/spec.md). El briefing describe órdenes y proveedores; la especificación actual modela movimientos, no esas órdenes como entidades independientes. Este plan distingue las oportunidades propuestas de la instrumentación disponible: **los eventos de esta sección aún no están implementados ni se afirma que sus datos estén disponibles**.

El objetivo es observar compras recibidas, consumo, mermas, mínimos de stock, intentos de edición directa y cambios de precio, además de problemas de acceso y uso del sistema. El catálogo no instrumenta ventas POS ni permite calcular ventas o ticket medio a partir del inventario.

### Entidades y fuentes

| Entidad | Significado y relaciones | Estado y uso propuesto |
|---|---|---|
| `Product` | Ingrediente o insumo con ID, categoría y unidad de medida. Un producto puede aparecer en muchas líneas de órdenes y movimientos. | Existe en la especificación; usar `product_id`, `product_category` y `unit` normalizados. La correspondencia entre categorías del briefing y del catálogo actual requiere validación. |
| `InboundOrder` | Recepción de mercancía para un local, asociada a un proveedor y una o varias líneas de producto. | Entidad del briefing; el modelo actual registra movimientos `ENTRADA`. Se necesita una relación verificable entre orden, línea y movimiento antes de afirmar que existe una orden instrumentada. |
| `OutboundOrder` | Consumo o merma de uno o varios productos en un local. | Entidad del briefing; el modelo actual registra movimientos `SALIDA` o `MERMA`. Una línea de consumo y una línea de merma se observan por separado. |
| `location` | Uno de los 14 locales; tiene ID, país y ciudad. Se relaciona con órdenes y movimientos. | Existe como `Location`; usar `location_id` y `country` del catálogo del local, no del idioma de la interfaz. |
| `supplier` | Proveedor que suministra productos en un mercado; puede participar en varias entradas. | Entidad del briefing; requiere catálogo y relación con cada entrada. Usar `supplier_id`, no nombre ni datos de contacto. |
| `InventoryMovement` y `Stock` | El movimiento registra entrada, salida o merma de un producto en un local; el stock es una proyección por producto/local. | Según la especificación, `stock = entradas - salidas - mermas`; los movimientos son inmutables y no se permite stock negativo ni edición directa. |

Para evitar multiplicar cantidades en órdenes con varias líneas, las seis señales de inventario se diseñan **por producto y local**: una recepción o salida con varias líneas produce una señal por línea. Conservar el identificador de línea o movimiento y, cuando exista, el identificador de orden permite contar líneas y órdenes distintas sin confundirlas. Las señales de alerta o rechazo no se suman como movimientos adicionales.

### Flujo y puntos de instrumentación

El briefing supone una persona autenticada; la autenticación y las órdenes son dependencias que deben verificarse o incorporarse en la implementación. El backoffice consultado muestra selección de local y producto, filtro por categoría, historial y un formulario de movimientos. La API expone el registro de movimientos y consultas de stock; este catálogo propone las señales, no afirma que ya se publiquen.

1. **Acceso:** al autenticar o rechazar el acceso, observar `auth_login_succeeded` o `auth_login_failed`; una sesión vencida produce `auth_session_expired`. No capturar credenciales.
2. **Inventario:** al abrir la pantalla, registrar `navigation_page_viewed` y `performance_page_rendered`; observar consultas y fallos con `performance_api_completed`, `error_api_occurred` y `error_stock_load_failed`.
3. **Selección:** al filtrar categoría o consultar el historial de un producto, registrar `navigation_category_filter_applied` o `navigation_product_history_viewed`, usando únicamente dimensiones validadas.
4. **Formulario:** al abrir o abandonar el registro, observar `navigation_movement_form_opened` y `navigation_movement_form_abandoned`. El abandono no representa una orden creada.
5. **Validación y protección:** ante una solicitud de movimiento rechazada, registrar `error_movement_validation_failed` con código controlado; ante una edición directa rechazada, usar `direct_stock_edit_rejected` si se conocen los campos obligatorios. Ningún rechazo modifica stock.
6. **Registro confirmado:** tras persistir una entrada, salida de consumo o merma, emitir respectivamente `inbound_order_created`, `outbound_order_created` o `stock_waste_registered` por línea de producto.
7. **Reglas posteriores:** evaluar `stock_threshold_triggered` ante el cruce al estado bajo y `ingredient_price_variance_detected` cuando exista una referencia comparable y se supere el umbral acordado.

Las señales de negocio requieren las fuentes y garantías descritas en este documento. No se debe deducir una escritura confirmada solo porque se pulsó un botón.

### Reglas comunes del catálogo

- Toda señal de inventario requiere en `properties` `location_id`, `country`, `product_id`, `product_category`, `quantity`, `unit` y `currency`. `country` es `CO` o `US`; la moneda del local es respectivamente `COP` o `USD`. No se convierten monedas en telemetría.
- `quantity` y `unit` describen la magnitud indicada en cada fila; no sumar cantidades de productos o unidades incompatibles. Las cifras monetarias se agregan por moneda, sin mezclar COP con USD.
- Para mermas, `reason` es uno de `expired`, `kitchen_error` o `theft_suspected`. Una salida de consumo no debe inventar una razón de merma. `stock_waste_registered` representa la merma; no se cuenta también como consumo en `outbound_order_created`.
- Los valores obligatorios deben proceder de datos validados del local, producto y operación. Si falta alguno, no fabricar valores ni emitir un evento incompleto: registrar un fallo técnico sin PII y resolver la carencia de datos antes de habilitar la señal.
- Toda entrada, salida de consumo o merma debe asociarse a un usuario autenticado mediante un `userId` seudónimo no nulo en el envelope. Antes de autorizar una escritura, el productor debe comprobar esa asociación; sin usuario trazable se rechaza la operación y no se emite un hecho de movimiento exitoso.
- `properties` solo admite valores estructurados necesarios: nunca nombres de empleados, correos, datos de clientes, credenciales, texto libre ni URL con parámetros. La correlación de sesión, usuario y petición se diseñará en el envelope de la Fase 2, con identificadores seudónimos y controles de acceso.
- Las señales de escritura se generan tras confirmar el hecho; los rechazos se registran cuando se rechaza la solicitud, sin afirmar que hubo movimiento. Los reintentos no deben duplicar hechos.
- Las hipótesis siguientes son propuestas a validar, no resultados medidos. Las dimensiones de local y país permiten agregación semanal; la zona horaria del local debe definirse para determinar la semana de negocio.

### Seis señales obligatorias de inventario

Cada fila incluye los campos comunes anteriores. Los campos adicionales son necesidades de información para el futuro contrato, no una afirmación de que ya existan en la aplicación.

| Evento y disparador | `quantity` y datos adicionales propuestos | Hipótesis explícita | Métrica y decisión |
|---|---|---|---|
| `inbound_order_created`: línea recibida y confirmada de una entrada. | Cantidad recibida de la línea; `supplier_id`, ID de orden/línea y precio unitario en la moneda original. | **Hipótesis:** conocer las compras por producto, proveedor y local permitirá detectar oportunidades de consolidación. | Cantidad y gasto por proveedor/local/producto/semana y moneda; negociar compras y precios. |
| `outbound_order_created`: línea confirmada de consumo para preparación, sin incluir mermas. | Cantidad consumida; ID de orden/línea o movimiento. | **Hipótesis:** conocer el ritmo de consumo por producto y local mejorará las sugerencias de reabastecimiento. | Cantidad consumida por producto/local/unidad/semana; ajustar pedidos. |
| `stock_waste_registered`: línea de merma confirmada. | Cantidad perdida; `reason` de la lista permitida e ID de orden/línea o movimiento. | **Hipótesis:** identificar cantidad y motivo de merma por local permitirá priorizar acciones de reducción de pérdidas. | Merma por producto/local/motivo/unidad/semana; priorizar auditorías y formación. |
| `stock_threshold_triggered`: el stock cruza de igual o superior a inferior al mínimo aplicable tras un movimiento confirmado. | Stock resultante como `quantity`; umbral, unidad e ID del movimiento causante. | **Hipótesis:** medir los cruces a stock bajo revelará productos y locales con reabastecimiento insuficiente. | Cruces únicos por producto/local/semana; revisar mínimos y frecuencia de reposición. |
| `direct_stock_edit_rejected`: intento identificado de edición directa de stock rechazado por la política. | Cantidad solicitada; código de rechazo estructurado. Emitir solo si producto, local, unidad y cantidad solicitada pueden validarse; si no, contabilizar aparte el rechazo técnico sin fabricar dimensiones. | **Hipótesis:** los intentos rechazados identificarán necesidades de formación o revisión de permisos por local. | Rechazos por local/producto/semana; orientar capacitación y controles. |
| `ingredient_price_variance_detected`: variación absoluta del precio unitario confirmado de entrada superior al umbral respecto a la referencia histórica comparable. | Cantidad recibida; `supplier_id`, IDs de movimientos actual y de referencia, ID de línea si existe, precio actual, precio de referencia, variación porcentual y umbral. | **Hipótesis:** detectar variaciones anómalas por producto y proveedor permitirá renegociar antes de que aumente el gasto. | Alertas y variación por producto/proveedor/local/semana y moneda; revisar precios y proveedores. |

El mínimo existente se define por producto; un mínimo específico por local, como plantea el briefing, requiere extensión y validación de dominio. Hasta entonces se utilizaría el mínimo existente como referencia, sin presentarlo como configuración por local ya disponible. El cruce se produce una sola vez al pasar a estado bajo; una recuperación seguida de otro cruce origina una nueva alerta.

Para la variación de precio, la referencia es la **última entrada confirmada anterior** del mismo producto, proveedor, local, unidad y moneda disponible al evaluar; no se establece una ventana temporal. Ordenar por fecha de confirmación UTC ascendente y, en caso de empate, por `movement_id` lexicográfico ascendente; elegir la entrada inmediatamente anterior a la actual, que queda excluida.

Si la entrada anterior no existe o su precio falta, es negativo o es cero, no emitir la alerta ni sustituirla por un precio inventado: incrementar un contador técnico de referencia no disponible, sin PII. Un precio actual válido puede ser cero; un precio actual ausente o negativo impide evaluar la variación.

Calcular `variance_percent = (unit_price - reference_unit_price) / reference_unit_price × 100` con precisión decimal, sin redondear antes de comparar. Emitir `ingredient_price_variance_detected` cuando `abs(variance_percent) > 10`; se observan tanto subidas como bajadas. Exactamente un 10 % no dispara la alerta. Ejemplos con referencia 100 en la misma moneda y unidad: 110 no alerta; 110,01 y 89,99 sí alertan. Incluir `reference_movement_id` y el precio de referencia utilizados para permitir su auditoría; las entradas posteriores con fechas anteriores no modifican eventos ya emitidos. No convertir monedas. La comprobación matemática y la búsqueda de referencia corresponden al productor, no a JSON Schema.

### Ocho señales adicionales

Las señales siguientes son oportunidades de observación; las dimensiones de local solo se usarán cuando estén verificadas y sean pertinentes. No incorporar datos personales ni texto libre a `properties`.

| Evento y disparador | Propiedades propuestas sin PII | Hipótesis explícita | Métrica y decisión |
|---|---|---|---|
| `auth_login_succeeded`: autenticación completada. | Método de autenticación y resultado controlados. | **Hipótesis:** medir accesos exitosos permitirá conocer la adopción del sistema. | Accesos por periodo y método; orientar soporte de adopción. |
| `auth_login_failed`: intento de autenticación rechazado. | Método y código de causa controlado, sin identificador introducido. | **Hipótesis:** concentraciones de fallos de acceso revelarán obstáculos de autenticación. | Fallos por periodo y causa; investigar fricción o incidentes. |
| `auth_session_expired`: una sesión caduca y se requiere autenticación. | Causa controlada de expiración. | **Hipótesis:** expiraciones frecuentes durante el trabajo indicarán fricción en la duración de sesión. | Expiraciones por periodo; revisar tiempos de sesión con seguridad. |
| `performance_page_rendered`: una pantalla termina de cargar. | Pantalla de catálogo y duración en milisegundos. | **Hipótesis:** identificar pantallas lentas permitirá priorizar mejoras de rendimiento. | p95 de duración por pantalla; optimizar las más lentas. |
| `performance_api_completed`: termina una llamada a una operación de API. | Operación de catálogo, duración en milisegundos y clase de estado HTTP. | **Hipótesis:** las operaciones con mayor latencia contribuyen a retrasos operativos. | p95 por operación y periodo; priorizar investigación. |
| `error_api_occurred`: una operación de API falla. | Operación de catálogo, clase de estado HTTP y código de error controlado. | **Hipótesis:** agrupar errores por operación permitirá detectar las funciones menos fiables. | Tasa de error por operación y periodo; priorizar correcciones. |
| `error_ui_occurred`: un fallo recuperable de interfaz impide completar una acción. | Pantalla y código de error controlados. | **Hipótesis:** los errores de interfaz concentrados en una pantalla impiden completar tareas de inventario. | Errores por pantalla y periodo; corregir el flujo afectado. |
| `navigation_page_viewed`: se abre una pantalla del sistema. | Identificador de pantalla predefinido, no URL libre. | **Hipótesis:** observar las pantallas visitadas permitirá identificar áreas poco utilizadas o difíciles de encontrar. | Visitas por pantalla y periodo; revisar navegación y formación. |

### Oportunidades adicionales del flujo observado

Estas seis oportunidades amplían el mínimo de ocho. Sus propiedades son propuestas para la Fase 2; no incluyen valores introducidos por la persona ni texto libre.

| Evento y disparador | Propiedades propuestas sin PII | Hipótesis explícita | Métrica y decisión |
|---|---|---|---|
| `navigation_movement_form_opened`: se abre el formulario de movimientos. | Tipo de movimiento seleccionado si ya es válido; `interactionId` aleatorio en el envelope. | **Hipótesis:** medir el inicio del formulario permitirá detectar fricción al registrar movimientos. | Formularios iniciados por tipo y periodo; comparar con los completados. |
| `navigation_movement_form_abandoned`: se cierra un formulario iniciado sin confirmación exitosa. | Tipo de movimiento si es válido, causa controlada si se conoce y `interactionId` en el envelope. | **Hipótesis:** identificar abandonos revelará pasos de registro difíciles de completar. | Abandonos entre formularios iniciados; mejorar el flujo. |
| `error_movement_validation_failed`: se rechaza una solicitud de movimiento por una validación. | Código de causa permitido y `product_id` solo si fue validado; no incluir cantidad introducida ni mensajes libres. | **Hipótesis:** agrupar rechazos por causa y producto conocido permitirá localizar errores recurrentes. | Rechazos por causa y producto conocido; mejorar validaciones y formación. |
| `navigation_category_filter_applied`: se aplica un filtro de categoría permitido. | Categoría normalizada; sin texto libre. | **Hipótesis:** conocer los filtros utilizados permitirá adaptar el acceso al catálogo de productos. | Uso por categoría y periodo; priorizar mejoras de navegación. |
| `navigation_product_history_viewed`: se consulta el historial de un producto válido en un local. | `product_id` y `location_id` validados. | **Hipótesis:** conocer el uso del historial mostrará si los operadores encuentran la trazabilidad disponible. | Consultas por local y periodo; mejorar acceso a la trazabilidad. |
| `error_stock_load_failed`: falla la carga de existencias mostradas por el backoffice. | Operación y código de error controlados; `location_id` solo si es válido. | **Hipótesis:** detectar fallos de carga de stock permitirá reducir interrupciones operativas. | Fallos de carga por periodo y operación; investigar disponibilidad. |

Las tasas requieren un denominador compatible y se presentan como no disponibles cuando sea cero. Los nombres de pantalla, operaciones, métodos y códigos deben proceder de listas controladas. El idioma de UI, si se incorpora después, será una dimensión independiente y nunca determinará `country`.

### Frase de negocio por evento

1. Capturamos `inbound_order_created` porque necesitamos saber qué se recibe por producto, proveedor y local, lo que nos permite consolidar compras y negociar.
2. Capturamos `outbound_order_created` porque necesitamos saber el ritmo de consumo por producto y local, lo que nos permite ajustar los pedidos.
3. Capturamos `stock_waste_registered` porque necesitamos saber qué se pierde y por qué motivo, lo que nos permite priorizar acciones contra la merma.
4. Capturamos `stock_threshold_triggered` porque necesitamos saber cuándo se cruza el mínimo, lo que nos permite ajustar la reposición.
5. Capturamos `direct_stock_edit_rejected` porque necesitamos saber cuándo se intenta saltar la trazabilidad, lo que nos permite orientar formación y permisos.
6. Capturamos `ingredient_price_variance_detected` porque necesitamos saber cuándo varía anormalmente un precio comparable, lo que nos permite revisar proveedores y renegociar.
7. Capturamos `auth_login_succeeded` porque necesitamos saber cuándo se accede correctamente, lo que nos permite evaluar adopción.
8. Capturamos `auth_login_failed` porque necesitamos saber qué fallos de acceso ocurren, lo que nos permite investigar fricción e incidentes.
9. Capturamos `auth_session_expired` porque necesitamos saber cuándo caducan sesiones, lo que nos permite revisar su duración con seguridad.
10. Capturamos `performance_page_rendered` porque necesitamos saber qué pantallas tardan en cargar, lo que nos permite priorizar mejoras.
11. Capturamos `performance_api_completed` porque necesitamos saber qué operaciones de API son lentas, lo que nos permite investigarlas.
12. Capturamos `error_api_occurred` porque necesitamos saber qué operaciones fallan, lo que nos permite priorizar correcciones.
13. Capturamos `error_ui_occurred` porque necesitamos saber qué pantallas presentan errores, lo que nos permite corregir el flujo afectado.
14. Capturamos `navigation_page_viewed` porque necesitamos saber qué pantallas se visitan, lo que nos permite mejorar navegación y formación.
15. Capturamos `navigation_movement_form_opened` porque necesitamos saber cuántos registros se inician, lo que nos permite medir el uso del formulario.
16. Capturamos `navigation_movement_form_abandoned` porque necesitamos saber cuántos registros se abandonan, lo que nos permite reducir fricción.
17. Capturamos `error_movement_validation_failed` porque necesitamos saber qué validaciones fallan y para qué producto conocido, lo que nos permite corregir errores recurrentes.
18. Capturamos `navigation_category_filter_applied` porque necesitamos saber qué categorías se filtran, lo que nos permite mejorar el acceso al catálogo.
19. Capturamos `navigation_product_history_viewed` porque necesitamos saber cuándo se consulta el historial, lo que nos permite mejorar el acceso a la trazabilidad.
20. Capturamos `error_stock_load_failed` porque necesitamos saber cuándo falla la carga de existencias, lo que nos permite investigar interrupciones.

El catálogo contiene **6 eventos obligatorios y 14 oportunidades adicionales**. El esquema de la Fase 2 contempla los 20 eventos y los identificadores semilla del catálogo que no tienen formato UUID.

### Estado de la corrección

Las Fases 1 y 2 corregidas están integradas. La Fase 3 está en revisión.

## Fase 2 — Envelope y esquemas

El contrato propuesto está en [`event-schemas.json`](event-schemas.json), junto a este plan. Es JSON Schema Draft 2020-12, valida un evento por documento y contiene los 20 tipos del catálogo, seleccionados por `event_type`. Rechaza claves no declaradas en el envelope y en `properties`. Es diseño: no instrumenta ni publica eventos.

| Campo del envelope | Significado |
|---|---|
| `eventId` | UUID estable del hecho para deduplicar reintentos. |
| `event_type` | Nombre de uno de los 20 eventos de la Fase 1. |
| `timestamp` | Fecha y hora del hecho en RFC 3339 UTC, compatible con ISO 8601. |
| `producer` | Productor de una lista controlada. |
| `sessionId` | UUID seudónimo de sesión; `null` si no existe sesión. |
| `userId` | UUID seudónimo; obligatorio y no nulo para entradas, salidas y mermas. En otros eventos admite `null` si no hay usuario autenticado. Nunca usar nombres, correos ni identificadores directamente identificables. |
| `requestId` | UUID de correlación de la petición o generado para un proceso sin petición. |
| `interactionId` | UUID aleatorio de una interacción de formulario; obligatorio para apertura y abandono, opcional en otros eventos. |
| `schemaVersion` | Versión del contrato: `2.0.0`. |
| `properties` | Datos permitidos para el evento concreto, sin PII. |

Todos los campos del envelope son obligatorios salvo `interactionId`, que es obligatorio para los dos eventos de formulario. `sessionId` admite `null` si no existe sesión. `userId` admite `null` solo en eventos distintos de `inbound_order_created`, `outbound_order_created` y `stock_waste_registered`, cuando no hay usuario autenticado. Los IDs seudónimos requieren controles de acceso y no son anónimos por definición. El validador debe activar la comprobación de formatos UUID y fecha/hora; no todos los validadores JSON Schema la aplican por defecto.

La versión `2.0.0` sustituye al diseño `1.0.0` porque restringe `userId` y exige la referencia del movimiento y el umbral del 10 % en la variación de precio. El esquema actual solo valida `2.0.0`; antes de instrumentar, productores y consumidores deben actualizarse de manera coordinada. La versión anterior queda disponible en el historial Git.

El contrato exige los campos comunes de inventario y la correspondencia `CO`/`COP` y `US`/`USD`, sin conversión. `reason` solo se admite en la merma. Los IDs de producto y local aceptan identificadores de catálogo como `p1` y `loc-mia-01`, además de UUID; los movimientos usan UUID. El productor debe validar cada ID contra su catálogo: la expresión sintáctica no demuestra que exista ni que esté libre de datos personales. Los IDs de orden y línea son opcionales hasta que exista su modelo. La entrada y la variación de precio necesitan proveedor y precio, que aún deben integrarse.

La fuente actual usa `Colombia` y `USA` para país, y `unidades` para una unidad; el productor debe mapearlos explícitamente a `CO`, `US` y `unidad`. No debe inferir el país desde el idioma ni inventar un valor para datos desconocidos. Las demás categorías, unidades y códigos técnicos se limitan a las listas del esquema y requieren acuerdo con sus fuentes antes de instrumentar.

### Diccionario de propiedades

En las siguientes tablas, **O** significa obligatoria y **P** opcional. Los códigos de enumeración permitidos figuran en el esquema; ninguna propiedad admite nombres de empleados, correos, credenciales, datos de clientes ni texto libre.

| Propiedad | Tipo | Descripción |
|---|---|---|
| `location_id`, `product_id`, `supplier_id` | cadena de ID de catálogo | Identificador validado de local, producto o proveedor. |
| `movement_id`, `trigger_movement_id`, `reference_movement_id` | UUID | Movimiento confirmado, causante del cruce o entrada anterior usada como referencia. |
| `order_id`, `line_id` | cadena de ID de catálogo | Orden y línea cuando existan. |
| `country`, `currency` | enumeración | País del local y su moneda original; solo `CO`/`COP` o `US`/`USD`. |
| `product_category`, `category` | enumeración | Categoría normalizada; el filtro también admite `TODAS`. |
| `quantity` | número | Cantidad del hecho en `unit`; en la alerta es stock resultante y en el rechazo es cantidad solicitada. |
| `unit` | enumeración | Unidad normalizada de la cantidad. |
| `reason` | enumeración | Motivo de merma permitido. |
| `unit_price`, `reference_unit_price` | número | Precio unitario actual y referencia histórica en la misma moneda. |
| `variance_percent`, `threshold_percent` | número | Variación porcentual con signo y umbral positivo aprobado. |
| `threshold` | número | Mínimo de stock aplicable, en la unidad del producto. |
| `rejection_code`, `validation_code` | enumeración | Causa controlada del rechazo de edición o validación. |
| `auth_method`, `failure_code`, `expiration_code` | enumeración | Método de acceso, causa de fallo o motivo de expiración. |
| `screen`, `operation` | enumeración | Pantalla u operación del catálogo autorizado. |
| `duration_ms` | número no negativo | Duración en milisegundos. |
| `status_class`, `error_code` | enumeración | Clase de respuesta HTTP o categoría controlada de error. |
| `movement_type`, `abandonment_reason` | enumeración | Tipo de movimiento o motivo conocido de abandono. |

El grupo común de inventario **I** contiene `location_id`, `country`, `product_id`, `product_category`, `quantity`, `unit` y `currency`, todos obligatorios. Las columnas siguientes enumeran únicamente las propiedades adicionales de cada evento.

| Evento | Propiedades obligatorias | Propiedades opcionales |
|---|---|---|
| `inbound_order_created` | I, `movement_id`, `supplier_id`, `unit_price` | `order_id`, `line_id` |
| `outbound_order_created` | I, `movement_id` | `order_id`, `line_id` |
| `stock_waste_registered` | I, `movement_id`, `reason` | `order_id`, `line_id` |
| `stock_threshold_triggered` | I, `trigger_movement_id`, `threshold` | — |
| `direct_stock_edit_rejected` | I, `rejection_code` | — |
| `ingredient_price_variance_detected` | I, `movement_id`, `reference_movement_id`, `supplier_id`, `unit_price`, `reference_unit_price`, `variance_percent`, `threshold_percent` | `order_id`, `line_id` |
| `auth_login_succeeded` | `auth_method` | — |
| `auth_login_failed` | `auth_method`, `failure_code` | — |
| `auth_session_expired` | `expiration_code` | — |
| `performance_page_rendered` | `screen`, `duration_ms` | — |
| `performance_api_completed` | `operation`, `duration_ms`, `status_class` | — |
| `error_api_occurred` | `operation`, `status_class`, `error_code` | — |
| `error_ui_occurred` | `screen`, `error_code` | — |
| `navigation_page_viewed` | `screen` | — |
| `navigation_movement_form_opened` | — | `movement_type` |
| `navigation_movement_form_abandoned` | — | `movement_type`, `abandonment_reason` |
| `error_movement_validation_failed` | `validation_code` | `product_id` solo si fue validado |
| `navigation_category_filter_applied` | `category` | — |
| `navigation_product_history_viewed` | `product_id`, `location_id` | — |
| `error_stock_load_failed` | `operation`, `error_code` | `location_id` solo si fue validado |

Los dos eventos de formulario requieren `interactionId` en el envelope, no en `properties`. El UUID se genera aleatoriamente por apertura y se reutiliza en su abandono o en los eventos de movimiento confirmados originados por ese formulario; no debe codificar la identidad de una persona.

JSON Schema comprueba estructura y restricciones locales, pero no verifica la existencia de entidades, la correspondencia entre producto y unidad, la confirmación de transacciones, el cruce efectivo de umbral, la aritmética de la variación de precio ni la ausencia semántica de PII en un UUID. Estas comprobaciones corresponden al productor y a la validación de datos. El contrato tampoco garantiza deduplicación, entrega o autorización.

## Fase 3 — Riesgos, exclusiones y entrega

Esta fase define el modo de entrega de cada evento, los controles de frecuencia y el alcance de la entrega de diseño. Ningún componente de captura, cola o almacenamiento se presenta como implementado.

### Decisión de entrega por evento

**Stream** significa procesar hechos conforme llegan para una decisión operativa cercana en el tiempo; **batch** significa procesarlos en lotes periódicos para análisis. La selección depende de la urgencia de uso, no del tamaño del evento. El lote inicial propuesto es cada 15 minutos; la meta de stream es p95 de procesamiento de 60 segundos. Son objetivos iniciales por validar, no mediciones ni compromisos aprobados. Ambos caminos conservarán eventos válidos para análisis semanal.

| Evento | Modo | Justificación por necesidad |
|---|---|---|
| `inbound_order_created` | Stream | Una recepción cambia la disponibilidad; Operaciones necesita verla pronto. |
| `outbound_order_created` | Stream | El consumo afecta el stock y la decisión de reabastecer. |
| `stock_waste_registered` | Stream | La merma reduce el stock y puede requerir intervención operativa. |
| `stock_threshold_triggered` | Stream | El cruce del mínimo requiere una alerta de reposición oportuna. |
| `direct_stock_edit_rejected` | Stream | Intentos reiterados de omitir controles requieren revisión operativa y de seguridad. |
| `ingredient_price_variance_detected` | Stream | Una variación validada puede requerir revisión temprana de compras. |
| `auth_login_succeeded` | Batch | La adopción se analiza por periodos; no exige actuar por cada acceso. |
| `auth_login_failed` | Stream | Un aumento de fallos puede indicar una incidencia de acceso que necesita atención rápida. |
| `auth_session_expired` | Batch | Revisar la frecuencia de expiración permite ajustar el flujo sin una alerta por sesión. |
| `performance_page_rendered` | Batch | Los percentiles de carga se analizan por ventana, no por una carga aislada. |
| `performance_api_completed` | Batch | La latencia por operación se evalúa en agregados para priorizar optimizaciones. |
| `error_api_occurred` | Stream | Un aumento de fallos de API puede interrumpir operaciones y requiere detección rápida. |
| `error_ui_occurred` | Batch | La priorización de errores de interfaz se hace por tendencia; la falla de carga crítica se observa por separado. |
| `navigation_page_viewed` | Batch | La navegación se analiza por periodos para mejorar formación y diseño. |
| `navigation_movement_form_opened` | Batch | El inicio del formulario alimenta el análisis de uso, no una alerta inmediata. |
| `navigation_movement_form_abandoned` | Batch | La tasa de abandono se revisa por periodos para mejorar el flujo. |
| `error_movement_validation_failed` | Stream | Un aumento de rechazos puede bloquear el registro de movimientos durante el turno. |
| `navigation_category_filter_applied` | Batch | El uso de filtros orienta mejoras de navegación sin urgencia por acción. |
| `navigation_product_history_viewed` | Batch | El uso del historial se revisa como tendencia de trazabilidad. |
| `error_stock_load_failed` | Stream | La falta de existencias visibles puede impedir una decisión operativa inmediata. |

### Frecuencia, throttle y debounce

- **Hechos de negocio y seguridad:** no aplicar muestreo, throttle ni debounce a las seis señales obligatorias, fallos de acceso, errores de API, rechazos de validación o fallos de carga. Conservar cada hecho válido; los reintentos de entrega reutilizan `eventId` y el consumidor los deduplica.
- **Notificaciones, no eventos:** para alertas repetidas, enviar como máximo una notificación por combinación de tipo y dimensiones disponibles en cinco minutos, incluyendo el conteo de hechos de la ventana. Para stock usar local/producto; para precio usar local/producto/proveedor/moneda; para errores usar productor y códigos permitidos. No agrupar por usuario, correo o IP. Esta limitación no descarta eventos ni cambia los totales; un nuevo cruce de stock sigue siendo un hecho distinto.
- **Filtro de categoría:** aplicar debounce de 300 ms a cambios rápidos del selector y emitir solo la selección estable que realmente se aplica. No registrar selecciones intermedias; la métrica cuenta filtros aplicados, no pulsaciones.
- **Pantallas, historial y rendimiento:** emitir una vez por visita o medición terminada, no por cada renderizado interno. Evitar duplicados de la misma acción usando su identidad estable; no fusionar visitas o mediciones distintas. No se propone muestreo inicial.
- **Formulario:** emitir una apertura por `interactionId` y un abandono solo si esa interacción termina sin confirmación. El frontend debe enviar el ID técnico al backend por un campo o cabecera validada; el backend lo conserva en el envelope de los eventos resultantes, sin copiarlo a `properties`. Cuando una confirmación produce varias líneas, conservar el mismo ID en todas; contar formularios por interacción, no por líneas.
- **Capacidad y pérdida:** si la cola o el lote falla, almacenar y reintentar mediante una implementación de outbox o mecanismo equivalente con límites y alertas explícitas; medir retraso, fallos y descartes. Los intervalos son propuestas que deben ajustarse tras medir volumen y acordar objetivos.

### Riesgos y controles

| Riesgo | Consecuencia | Control propuesto |
|---|---|---|
| Datos de personas o texto libre en eventos | Exposición de datos personales o credenciales. | Listas permitidas por tipo, rechazo de campos extra y revisión del productor. Los UUID de `userId` y `sessionId` son seudónimos, no anónimos; restringir el acceso, la vinculación y el tiempo de conservación conforme a una política aprobada. Nunca enviar nombres, correos ni datos de clientes en `properties`. |
| Datos obligatorios inexistentes o incompletos | Eventos inventados o cobertura sesgada. | Identificar las fuentes de proveedor, precio, motivo, usuario y orden antes de instrumentar. No publicar eventos incompletos ni fabricar valores; registrar el fallo técnico sin PII y medir su frecuencia. |
| COP y USD o unidades mezcladas | Agregados financieros o cantidades incorrectas. | Validar `CO`/`COP` y `US`/`USD`; agrupar por moneda y por producto/unidad. No convertir moneda en telemetría ni inferir país a partir del idioma. |
| Duplicados o pérdida entre escritura y publicación | Totales incorrectos o hechos ausentes. | Diseñar un outbox transaccional, reintentos y deduplicación por `eventId` estable; conciliar periódicamente eventos frente a movimientos. Son controles propuestos, no infraestructura ya implementada. |
| Alertas engañosas de stock o precio | Reposición o renegociación innecesarias. | Verificar el cruce real del mínimo y aplicar la referencia anterior y el umbral del 10 % definidos en la Fase 1, por producto/proveedor/local/unidad/moneda. |
| Fechas o cobertura incompletas | Semanas y comparaciones por local incorrectas. | Registrar el instante en UTC y mantener una zona horaria IANA validada por local para calcular la semana de negocio. Medir cobertura y retraso antes de presentar reportes como completos. |
| Contrato válido pero semánticamente incorrecto | Un productor cumple el esquema pero informa un hecho falso. | Validar contra las fuentes y reglas de negocio, incluidos existencia de entidades, confirmación de escritura, coherencia de cantidades y cálculo de la variación. JSON Schema por sí solo no garantiza estas condiciones. |
| Cambio incompatible de contrato | Consumidores dejan de procesar eventos. | Acordar compatibilidad y responsables antes de cambiar campos; versionar el esquema y validar productor y consumidores antes de desplegar. |

### Tratamiento de datos sensibles

- `userId` debe ser un UUID aleatorio seudónimo asignado por el sistema de identidad; nunca utilizar nombres, correos ni IDs de cliente. La tabla que lo vincule a una persona queda fuera de telemetría, con acceso restringido y retención aprobada. En entradas, salidas y mermas no se admite `null`; en otros eventos se permite si no hay usuario autenticado.
- `sessionId` e `interactionId` son UUID aleatorios de sesión e interacción, no derivados de datos personales. `requestId` identifica la petición o correlación técnica. Estos IDs van solo en el envelope y su acceso y conservación deben limitarse.
- Los IDs de producto, local y proveedor deben verificarse contra catálogos autorizados y ser identificadores técnicos, no nombres ni datos de personas. El patrón del esquema no garantiza por sí solo esta propiedad.
- Para errores y rechazos se publica exclusivamente un código permitido; no se copian mensajes, URL con parámetros, credenciales, notas, referencias ni entradas del usuario. Si no puede sanitizarse, no se emite el evento y se registra un fallo técnico sin PII.
- Antes de producción deben aprobarse responsables, plazos de conservación, borrado y permisos. Los datos seudonimizados pueden seguir siendo personales; no se describen como anónimos.

### Exclusiones y dependencias

- **Fuera de esta entrega:** instrumentación, captura, broker, almacenamiento, despliegue, dashboards, alertas operativas y datos semilla. El briefing los sitúa en proyectos posteriores; este trabajo entrega diseño y contrato, no una integración de punta a punta.
- **Ventas POS, ticket medio y local abierto sin ventas:** requieren integraciones de ventas, horarios y reglas propias. No se pueden calcular a partir de movimientos de inventario.
- **Conversión COP/USD:** queda fuera de telemetría. Si un reporte ejecutivo futuro necesita una moneda común, deberá definir su propia fuente y fecha de tipo de cambio.
- **CRM, fidelización, RR. HH. y datos de clientes:** no son necesarios para estas señales; quedan fuera para reducir alcance y exposición de datos.
- **Órdenes, proveedores y precios históricos:** el briefing los requiere, pero el modelo de inventario actual no los garantiza. Su diseño e integración son dependencias previas a publicar las señales correspondientes.
- **Semillas sugeridas por el briefing:** los 8–10 productos, tres locales y proveedores, órdenes y casos de alerta son objetivos de proyectos posteriores de captura y almacenamiento; aquí no se afirma que existan ni que se hayan ejecutado.
- **Retención, costes y umbrales de servicio:** requieren aprobación del negocio, requisitos legales y mediciones. No se presentan cifras propuestas como si fueran compromisos o resultados medidos.

Eventos considerados y descartados:

| Candidato descartado | Motivo |
|---|---|
| `auth_password_entered` | Capturaría credenciales; para observar acceso basta el resultado controlado de autenticación. |
| `inventory_notes_recorded` | Las notas son texto libre y pueden contener información sensible; no son necesarias para las métricas obligatorias. |
| `customer_profile_viewed` | Involucra datos de clientes y está fuera del alcance de inventario. |
| `navigation_scroll_changed` | Alto volumen y ninguna decisión de negocio identificada que justifique su coste. |
| `location_inferred_from_language` | El idioma de UI no identifica el país del local y produciría datos incorrectos. |

### Estrategia de entrega y validación

1. Entregar [`telemetry-plan.md`](telemetry-plan.md) y [`event-schemas.json`](event-schemas.json) dentro de `docs/telemetry/`. El esquema singular anterior es histórico y no forma parte de esta entrega.
2. En la futura captura, validar el evento con Draft 2020-12 y comprobación de formatos, verificar reglas semánticas y publicar solo después de confirmar el hecho. Para rechazos, registrar el rechazo sin afirmar que hubo escritura.
3. Para señales operativas, evaluar un flujo de eventos con outbox y procesamiento idempotente; para informes históricos, agregar por lote por local, país, semana, producto, unidad y moneda. No dar por implementados estos componentes.
4. Antes de pasar a producción, ejecutar casos válidos para cada tipo y casos inválidos: campos obligatorios ausentes, PII o propiedades extra, país/moneda incompatible, razón de merma inválida, UUID/fecha inválidos y propiedades de otro tipo de evento.
5. Validar además contra datos reales autorizados o semillas sintéticas que el evento corresponda al hecho fuente, que los reintentos no dupliquen resultados y que el stock y las variaciones coincidan con el dominio. No usar datos de clientes o empleados como semillas.
6. La revisión de la PR debe confirmar fuentes y responsabilidades, autorización de acceso, política de retención, zonas horarias, umbrales y planes de observabilidad antes de cualquier implementación.

Para dimensionar la solución futura, medir durante 14 días eventos por tipo y local cuando aplique, pico por minuto y bytes serializados. Con esas mediciones se estima el almacenamiento como `eventos/día × bytes/evento × días de retención × factor de réplica`; no se presenta un coste sin volumen y retención aprobados.

Comprobaciones reproducibles desde la raíz del repositorio, con Python y `jsonschema` instalados:

```powershell
python -m json.tool docs\telemetry\event-schemas.json > $null
python -c "import json; from jsonschema import Draft202012Validator; s=json.load(open(r'docs\telemetry\event-schemas.json', encoding='utf-8')); Draft202012Validator.check_schema(s); print('JSON Schema valido')"
git diff --check
```

La comprobación del esquema anterior no sustituye los casos válidos e inválidos ni las validaciones semánticas. Al validar eventos, usar `Draft202012Validator(schema, format_checker=FormatChecker())` para comprobar los formatos.

### Checklist de evaluación para la PR

- [x] Seis señales obligatorias de inventario y catorce adicionales, con hipótesis y decisión por evento.
- [x] Entidades del briefing, relaciones y distinción entre requisitos futuros y modelo actual.
- [x] Campos mínimos de inventario, motivos de merma y correspondencia país/moneda en el contrato.
- [x] Envelope con `eventId`, `timestamp`, `sessionId`, `userId`, `requestId`, `schemaVersion`, `event_type` y `properties`.
- [x] Riesgos, exclusiones, dependencias y separación entre diseño e implementación.
- [x] Esquema Draft 2020-12 comprobado con ejemplos de los 20 tipos y casos inválidos representativos durante la Fase 2.
- [x] Decisión stream/batch por evento y controles de frecuencia documentados.
- [ ] Revalidar los dos archivos finales y revisar la PR antes de integrarla.
- [ ] Acordar fuentes, privacidad, retención, umbrales y responsables antes de instrumentar.

Para la PR final, usar el título exacto `docs: telemetry design plan`. La descripción debe indicar: **20 eventos: 6 obligatorios y 14 oportunidades**, categorías de inventario, autenticación, rendimiento, errores y navegación, y la decisión de usar stream para alertas urgentes y batch para análisis sin perder hechos de negocio.

---

## Material histórico anterior al briefing de telemetría

El contenido siguiente se conserva como referencia del trabajo previo. Su taxonomía de dos eventos, contrato, rutas de entrega, estrategia de rama y demás decisiones **no son el catálogo vigente ni constituyen la entrega aprobada de las Fases 2 o 3**. Se revisarán en sus fases correspondientes; ante cualquier contradicción prevalece el catálogo de Fase 1 anterior.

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

El contrato está en [`shared/event-schema.json`](../../shared/event-schema.json) y usa JSON Schema Draft 2020-12. Su `oneOf` discrimina por `event_name` y obliga a que cada tipo lleve únicamente sus propiedades válidas. El sobre común exige `event_id` estable para deduplicar reintentos, nombre y versión explícitos, timestamp de ocurrencia y productor.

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
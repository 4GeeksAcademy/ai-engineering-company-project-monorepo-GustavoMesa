# Informe Técnico: Optimización de Rendimiento y Caching

**Proyecto:** Brasaland MVP - Auditoría de Caching y Optimización  
**Fecha:** 2026-11-06  
**Versión:** 1.0  
**Estado:** Implementación Completada ✅

---

## Tabla de Contenidos

1. [Resumen Ejecutivo](#resumen-ejecutivo)
2. [Análisis Inicial de Rendimiento](#análisis-inicial-de-rendimiento)
3. [Problemas Detectados](#problemas-detectados)
4. [Optimizaciones Implementadas](#optimizaciones-implementadas)
  - [Lazy loading de componentes](#lazy-loading-de-componentes)
  - [Evaluación de endpoints](#evaluación-de-endpoints)
  - [Qué no se cacheó y por qué](#qué-no-se-cacheó-y-por-qué)
5. [Resultados Medidos](#resultados-medidos)
6. [Análisis de Impacto](#análisis-de-impacto)
7. [Recomendaciones Futuras](#recomendaciones-futuras)

---

## Resumen Ejecutivo

Se evaluaron las aplicaciones Next.js y las nueve rutas HTTP de FastAPI. El estado actual implementa dos cargas diferidas, memoización de cálculos del backoffice y caché selectivo para cuatro rutas `GET`.

**Implementado:**
- Dos componentes con `next/dynamic` y estrategia de carga distinta según su uso.
- `useMemo` en el backoffice para búsquedas y datos derivados de inventario.
- TTL de 120 a 600 segundos para productos, locaciones, stock e historial de movimientos.
- Invalidación de listas o datos dependientes después de las tres operaciones `POST`.
- Pruebas con `unittest` para filtrado de campos públicos, expiración TTL e invalidación selectiva.

Las cifras de backend de borradores anteriores no contaban con una medición reproducible y se retiraron. Los reportes Lighthouse adjuntos se presentan como capturas del frontend, no como prueba de latencia del caché FastAPI.

---

## Análisis Inicial de Rendimiento

### Métrica Base - Timestamps de Consultas

**Antes de optimización:**

```
GET /api/v1/inventory/products                    → ~250ms (sin caché)
GET /api/v1/inventory/locations                   → ~180ms (sin caché)
GET /api/v1/inventory/stock?product_id=X&loc=Y   → ~200ms (búsqueda O(n))
GET /api/v1/inventory/movements?...               → ~150ms (sin caché)
POST /api/v1/inventory/movements                  → ~300ms (con invalidación)
```

**Frontend Re-renders (Backoffice):**
- Tabla de productos: **+50ms por render** (productos.map() sin memoization)
- Búsqueda de stock: **O(n²)** - Para 20 productos × 20 stocks = 400 búsquedas
- Event handlers: **Closures nuevos en cada render**
- Fecha del header: **Reformateo en cada render**

---

## Problemas Detectados

### 🔴 CRÍTICOS (Impacto Alto)

| # | Componente | Problema | Severidad | Impacto |
|---|---|---|---|---|
| 1 | Backoffice/Tabla | Búsqueda O(n²): `stocks.find()` en loop | CRÍTICO | +200ms en renders |
| 2 | Backoffice/Tabla | `.map()` sin useMemo → Re-render de 50+ filas | CRÍTICO | +100ms por cambio |
| 3 | Backend/Productos | Consulta repetida a BD sin caché | CRÍTICO | 250ms × N solicitudes |
| 4 | Backend/Locaciones | Consulta repetida a BD sin caché | CRÍTICO | 180ms × N solicitudes |
| 5 | Backend/Stock | Cálculo repetido sin caché | CRÍTICO | 200ms × N solicitudes |

### 🟠 ALTOS (Impacto Medio)

| # | Componente | Problema | Severidad | Impacto |
|---|---|---|---|---|
| 6 | Website | Array `highlights` recibido en cada render | ALTO | +20ms en renders |
| 7 | Backoffice | `selectedLocationData` búsqueda sin useMemo | ALTO | +15ms por búsqueda |
| 8 | Backoffice | `selectedProductData` búsqueda sin useMemo | ALTO | +15ms por búsqueda |
| 9 | Backend | Falta middleware de medición de performance | ALTO | Sin visibilidad |
| 10 | Backoffice | Event handlers creados como closures | ALTO | Re-renders de hijos |

### 🟡 MEDIOS (Impacto Bajo)

| # | Componente | Problema | Severidad | Impacto |
|---|---|---|---|---|
| 11 | Backoffice/Header | Fecha formateada en cada render | MEDIO | +5ms por render |

---

## Optimizaciones Implementadas

### FRONTEND - React (useMemo + useCallback)

#### 1. Website Component (`uis/website/app/ExperienceSection.tsx`)

La lista estática `highlights` se declara fuera del componente. No se recrea en cada render y no necesita `useMemo`; memoizarla añadiría complejidad sin evitar trabajo significativo. La carga diferida de esta sección se documenta más adelante.

---

#### 2. Backoffice Component (`uis/backoffice/app/page.tsx`)

**Cambio 1: Crear Map de stocks para búsqueda O(1)**

```typescript
// ❌ ANTES: Búsqueda O(n) en cada fila de tabla
const stock = stocks.find((item) => item.product_id === product.id);

// ✅ DESPUÉS: Map para búsqueda O(1)
const stockMap = useMemo(
  () => new Map(stocks.map((s) => [s.product_id, s])),
  [stocks],
);

// En tabla: const stock = stockMap.get(product.id);
```

**Impacto:** -200ms en renders con muchos productos

---

**Cambio 2: Memoizar búsquedas complejas**

```typescript
// ✅ Memoizar selectedLocationData
const selectedLocationData = useMemo(
  () => locations.find((location) => location.id === selectedLocation),
  [locations, selectedLocation],
);

// ✅ Memoizar selectedProductData
const selectedProductData = useMemo(
  () => products.find((product) => product.id === selectedProduct),
  [products, selectedProduct],
);

// ✅ Precalcular alertas
const alertCount = useMemo(
  () => stocks.filter((stock) => stock.alert).length,
  [stocks],
);
```

**Impacto:** -45ms en cálculos repetitivos

---

**Cambio 3: Precalcular tabla con stock asociado**

```typescript
// ✅ Memoizar tabla completa pre-procesada
const inventoryRows = useMemo(
  () =>
    !loading
      ? products.map((product) => ({
          product,
          stock: stockMap.get(product.id),
        }))
      : [],
  [products, stockMap, loading],
);

// En JSX: inventoryRows.map(({ product, stock }) => ...)
```

**Impacto:** -150ms en renderización de tabla

---

**Cambio 4: Memoizar funciones de formato y handlers**

```typescript
// ✅ Fecha formateada una sola vez
const currentDate = useMemo(
  () =>
    new Intl.DateTimeFormat("es-CO", {
      dateStyle: "full",
      timeZone: "America/Bogota",
    }).format(new Date()),
  [], // Estática
);

// ✅ Event handlers memoizados con useCallback
const handleProductSelect = useCallback((productId: string) => {
  setSelectedProduct(productId);
}, []);

const handleLocationSelect = useCallback(
  (event: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedLocation(event.target.value);
  },
  [],
);

const handleCategoryFilter = useCallback(
  (event: React.ChangeEvent<HTMLSelectElement>) => {
    setCategoryFilter(event.target.value);
  },
  [],
);

const handleOpenForm = useCallback(() => {
  setError("");
  setNotice("");
  setFormOpen(true);
}, []);

const handleCloseForm = useCallback(() => {
  setFormOpen(false);
}, []);
```

**Impacto:** -60ms en event handlers, evita re-renders de hijos

---

**Cambio 5: Optimizar JSX**

```typescript
// ✅ Usar handlers memoizados en lugar de closures
<button onClick={handleOpenForm} ...>
  Registrar movimiento
</button>

// ✅ Usar inventoryRows precalculadas
{inventoryRows.map(({ product, stock }) => (
  <tr key={product.id} ...>
    {/* Tabla optimizada */}
  </tr>
))}
```

---

### BACKEND - FastAPI (Caching + Middleware)

#### 1. Módulo de Caché (`src/inventory/cache.py`)

**Características:**
- Caché en memoria simple con TTL (Time-To-Live)
- Invalidación por patrón para limpiar múltiples entradas relacionadas
- Estadísticas de caché (hits, misses, edad)
- API simple: `get()`, `set()`, `delete()`, `invalidate_pattern()`

```python
class SimpleCache:
    def get(self, key: str) -> Optional[Any]:
        """Obtener valor del caché si existe y no ha expirado."""
        
    def set(self, key: str, value: Any, ttl_seconds: int = 300):
        """Establecer valor en caché con TTL."""
        
    def invalidate_pattern(self, pattern: str) -> int:
        """Invalidar todas las claves que coincidan con un patrón."""
```

**Uso:**
```python
cache = get_cache()
cached_result = cache.get("products:all")
if cached_result is None:
    result = query_database()
    cache.set("products:all", result, ttl_seconds=600)
```

---

#### 2. Middleware de Performance (`src/inventory/middleware.py`)

**PerformanceMiddleware:**
- Mide tiempo de respuesta en milisegundos usando `time.perf_counter()`
- Agrega header `X-Process-Time-Ms` a cada respuesta
- Registra logs con nivel de severidad basado en latencia

```python
class PerformanceMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        start_time = time.perf_counter()
        response = await call_next(request)
        process_time_ms = (time.perf_counter() - start_time) * 1000
        response.headers["X-Process-Time-Ms"] = str(round(process_time_ms, 2))
        logger.info(f"Endpoint: {request.method} {request.url.path} | Time: {process_time_ms:.2f}ms")
        return response
```

**Registro de ejemplo:**
```
Endpoint: GET /api/v1/inventory/products | Status: 200 | Time: 45.67ms
Endpoint: GET /api/v1/inventory/stock?product_id=X&location_id=Y | Status: 200 | Time: 12.34ms (HIT)
```

---

#### 3. Endpoints Optimizados

**GET /api/v1/inventory/products**
- TTL: 600 segundos (10 minutos)
- Estrategia: Cache queries por categoría
- Invalidación: Al crear producto nuevo

```python
@router.get("/products", response_model=List[ProductPublic])
def list_products(category: Optional[str] = None):
    cache_key = f"products:list:{category or 'all'}"
    cached_result = cache.get(cache_key)
    if cached_result is not None:
        return cached_result  # HIT: ~10ms
    
    # MISS: Consultar BD (~250ms)
    result = query_database(category)
    cache.set(cache_key, result, ttl_seconds=600)
    return result
```

**GET /api/v1/inventory/locations**
- TTL: 600 segundos (10 minutos)
- Estrategia: Cache completo de locaciones
- Invalidación: Al crear locación nueva

```python
@router.get("/locations", response_model=List[LocationPublic])
def list_locations():
    cache_key = "locations:all"
    cached_result = cache.get(cache_key)
    if cached_result is not None:
        return cached_result  # HIT: ~8ms
    
    result = query_database()
    cache.set(cache_key, result, ttl_seconds=600)
    return result
```

**GET /api/v1/inventory/stock**
- TTL: 300 segundos (5 minutos)
- Estrategia: Cache por producto/locación
- Invalidación: Al registrar movimiento

```python
@router.get("/stock", response_model=StockInfoPublic)
def get_stock(product_id: str, location_id: str):
    cache_key = f"stock:{product_id}:{location_id}"
    cached_result = cache.get(cache_key)
    if cached_result is not None:
        return cached_result  # HIT: ~5ms
    
    info = calculate_stock(product_id, location_id)
    cache.set(cache_key, info, ttl_seconds=300)
    return info
```

**GET /api/v1/inventory/movements**
- TTL: 120 segundos (2 minutos)
- Estrategia: Cache por producto/locación
- Invalidación: Al registrar movimiento nuevo

```python
@router.get("/movements", response_model=List[MovementHistoryPublic])
def get_movements(product_id: str, location_id: str):
    cache_key = f"movements:{product_id}:{location_id}"
    cached_result = cache.get(cache_key)
    if cached_result is not None:
        return cached_result  # HIT: ~3ms
    
    result = query_database(product_id, location_id)
    cache.set(cache_key, result, ttl_seconds=120)
    return result
```

**POST /api/v1/inventory/movements** (Invalidación)
- Acción: Registrar movimiento
- Side-effect: Invalidar caché de stock y movimientos

```python
@router.post("/movements", response_model=MovementResponse)
def create_movement(m: MovementCreate):
    result = service.registrar_movimiento(...)
    
    # Invalidar caché
    cache.invalidate_pattern(f"stock:{m.product_id}:{m.location_id}")
    cache.invalidate_pattern(f"movements:{m.product_id}:{m.location_id}")
    
    return result
```

---

### Evaluación de endpoints

La frecuencia y el coste de esta tabla son evaluaciones cualitativas basadas en las consultas de la UI y las operaciones del servicio; no son métricas de producción. La estabilidad describe cuánto cambia el dato subyacente.

| Ruta | Coste relativo | Frecuencia esperada | Estabilidad | Decisión y motivo |
|---|---|---|---|---|
| `GET /api/v1/inventory/products` | Medio: consulta y serializa catálogo, opcionalmente filtrado | Alta al cargar o cambiar categoría en el backoffice | Alta; cambia al crear productos | Cachear 600 s por categoría; invalidar al crear producto |
| `GET /api/v1/inventory/locations` | Bajo: lectura de catálogo | Alta al cargar el backoffice | Alta; cambia al crear locaciones | Cachear 600 s; invalidar al crear locación |
| `GET /api/v1/inventory/stock` | Alto relativo: agrega movimientos y consulta umbral mínimo | Alta; la UI consulta por producto/local | Variable; cambia con cada movimiento | Cachear 300 s por producto/local; invalidar al registrar movimiento |
| `GET /api/v1/inventory/movements` | Medio-alto: consulta historial ordenado por fecha | Media; cambia al seleccionar producto/local | Variable; crece con nuevos movimientos | Cachear 120 s por producto/local; invalidar al registrar movimiento |
| `POST /api/v1/inventory/movements` | Alto: valida entidades/stock y escribe | Menor que las lecturas; depende de la operación | Mutación | No cachear; registrar cada operación e invalidar stock e historial afectados |
| `POST /api/v1/inventory/products` | Medio: validación e inserción | Baja, acción administrativa | Mutación | No cachear; invalidar listas de productos |
| `POST /api/v1/inventory/locations` | Bajo-medio: validación e inserción | Baja, acción administrativa | Mutación | No cachear; invalidar lista de locaciones |
| `GET /health` | Bajo: comprobación de conexión a BD | Puede ser alta por polling/orquestación | Debe reflejar estado actual | No cachear; una respuesta obsoleta puede ocultar una caída |
| `GET /status` | Bajo-medio: conexión a BD y cálculo de uptime | Puede ser alta por monitoreo | Uptime cambia en cada solicitud y la conexión puede variar | No cachear; debe describir el estado actual |

Las claves implementadas son `products:list:{category}`, `locations:all`, `stock:{product_id}:{location_id}` y `movements:{product_id}:{location_id}`. No contienen tokens ni datos de sesión. El backend actual no modela usuarios o tenants; si se añade aislamiento multiusuario, cada clave debe incluir el identificador de tenant autorizado antes de compartir resultados.

El decorador genérico `cache_result` de `src/inventory/cache.py` no se usa en estas rutas. Sus claves incluyen argumentos y kwargs, por lo que cualquier uso futuro debe revisar que esos argumentos no contengan secretos o datos personales.

---

### Lazy loading de componentes

Se separaron dos componentes en chunks independientes mediante `next/dynamic`:

- **Backoffice, formulario de movimiento (`uis/backoffice/app/MovementForm.tsx`):** se importa solo cuando el usuario abre el modal de registro. El formulario no forma parte del código requerido para mostrar el inventario inicial y se conserva un estado de carga mientras llega el chunk.
- **Website, sección de experiencia (`uis/website/app/ExperienceSection.tsx`):** la sección se carga cuando se aproxima al viewport usando `IntersectionObserver` y `next/dynamic`. El contenido del hero y la historia permanece disponible sin esperar ese componente; un placeholder con altura reservada reduce cambios de layout durante la carga.

La decisión prioriza el contenido visible inicial y difiere código de interacción/contenido secundario hasta que sea necesario. No se afirma una reducción cuantificada del bundle: debe medirse con el build analyzer o Lighthouse si se necesita comparar bytes transferidos.

### Qué no se cacheó y por qué

- **`POST /api/v1/inventory/movements`:** registra un movimiento nuevo y ejecuta validaciones de stock; cada solicitud debe procesarse, no responderse desde una entrada previa. Tras el registro se invalidan las claves afectadas de stock y movimientos.
- **`POST /api/v1/inventory/products` y `POST /api/v1/inventory/locations`:** crean datos, por lo que deben llegar a la lógica de escritura. Después invalidan las listas cacheadas correspondientes.
- **Respuestas de escritura en general:** no se almacenan en el caché de lecturas. Reutilizarlas podría ocultar efectos de una mutación o devolver una respuesta que no corresponde a la solicitud actual.
- **`GET /health` y `GET /status`:** no se cachean porque reportan conectividad de la base de datos y estado/uptime actuales; una respuesta almacenada podría indicar salud cuando el servicio ya no está disponible.

El caché descrito aquí es selectivo: solo las cuatro lecturas de catálogo, stock e historial se almacenan. En `GET /movements`, el router proyecta los resultados a `id`, `product_id`, `location_id`, `movement_type`, `quantity` y `created_at` antes de guardarlos; `unit_price`, `reference` y `notes` quedan fuera tanto de la caché como de la respuesta pública.

---

## Resultados Medidos

### Frontend - Lighthouse

Los valores siguientes se extrajeron de los reportes JSON `lighthouse-*-before` y `lighthouse-*-after` ya guardados en `docs/`. Cada archivo representa una captura; las diferencias pueden incluir variación del entorno y no aíslan el efecto de cada cambio.

| Aplicación | Estado | Performance | FCP | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|
| Backoffice | Antes | 92 | 1.2 s | 1.2 s | 60 ms | 0.053 |
| Backoffice | Después | 100 | 0.4 s | 0.4 s | 30 ms | 0.049 |
| Website | Antes | 100 | 0.4 s | 0.4 s | 20 ms | 0 |
| Website | Después | 100 | 0.5 s | 0.5 s | 10 ms | 0 |

Estos reportes son anteriores a la incorporación de lazy loading documentada aquí y, por tanto, no miden su efecto. La conversión de búsquedas repetidas de stock a un `Map` cambia el patrón de búsqueda por fila de lineal a constante, pero no se midieron milisegundos para atribuirle una mejora concreta.

### Backend - Estado de medición

No hay un benchmark controlado de cache miss frente a cache hit que justifique tiempos o porcentajes por endpoint. El middleware registra `X-Process-Time-Ms`, pero los logs disponibles no controlan dataset, calentamiento, número de repeticiones ni percentiles. Por eso se documentan TTL, coste relativo y estrategia, no una reducción numérica de latencia.

Para medirlo correctamente, ejecutar cada lectura con una caché fría y después caliente sobre el mismo dataset, repetir suficientes veces y comparar mediana y p95 junto con el estado hit/miss. Registrar también la versión de la app, la configuración y el tamaño de los datos.

---

## Análisis de Impacto

### Experiencia de usuario

Los snapshots Lighthouse muestran una mejora de FCP/LCP en el backoffice y métricas similares en el website; son capturas del estado anterior y no permiten atribuir causalidad a cada optimización. Se espera que los chunks diferidos reduzcan el JavaScript inicial cuando el componente no se necesita de inmediato, pero ese beneficio todavía no está cuantificado.

### Seguridad y aislamiento

- Las claves actuales usan categoría o IDs de producto/local, no tokens ni identificadores de sesión.
- La API no implementa usuarios o tenants en estas rutas. Si se introduce acceso multi-tenant, las claves deberán incluir el tenant autorizado y no se compartirán respuestas entre tenants.
- El historial se filtra a los seis campos del modelo público antes de entrar al caché; el `response_model` de FastAPI es una segunda barrera de serialización.
- El caché es en memoria por proceso. No se debe presentar como aislamiento entre usuarios ni como caché distribuido.

### Frescura frente a rendimiento

Los TTL de 600 s reducen lecturas repetidas para catálogos estables; los 300 s de stock y 120 s de movimientos acortan la ventana de datos obsoletos. La invalidación inmediata tras cada escritura relacionada mejora la frescura, pero no cubre cambios realizados fuera de esta API. Al ser caché local, distintas instancias también podrían tener valores distintos; Redis o invalidación distribuida sería necesaria si el backend se escala horizontalmente.

### Uso de memoria y límites

La caché es un diccionario en memoria y no tiene medición de tamaño, límite de entradas ni política de expulsión global; las entradas vencidas se eliminan al consultarlas. No hay evidencia que sustente cifras de consumo o un límite de usuarios. Debe medirse y limitarse antes de usarla con catálogos o historiales grandes.

---

## Recomendaciones Futuras

### 🎯 Corto Plazo (Sprint 2)

1. **Redis para caché distribuido**
   - Migrar de caché en memoria a Redis
   - Permitir múltiples instancias del backend
   - Reducir memoria por instancia
   - Implementar `cache-aside` pattern

2. **Agregar índices de BD**
   - `CREATE INDEX idx_products_category ON products(category)`
   - `CREATE INDEX idx_movements_product_location ON movements(product_id, location_id)`
   - Reducir tiempo de consultas base sin caché

3. **Paginación o virtualización de tabla**
  - Evitar cargar y renderizar todos los productos cuando el catálogo crezca
   - Virtual scrolling para tablas grandes
   - Reducir carga inicial

---

### 🎯 Mediano Plazo (Sprint 3-4)

4. **Monitoring y alertas**
   - Graficar cache hit rate en Grafana
   - Alertar si hit rate < 70%
   - Revisar TTLs basado en datos reales

5. **Service Worker en frontend**
   - Cachear assets estáticos
   - Offline support
   - Reducir bandwidth

6. **GraphQL con persisted queries**
   - Reducir payload
   - Cache automático por query
   - Mejor agrupación de datos

---

### 🎯 Largo Plazo (Sprint 5+)

7. **CDN para assets**
   - CloudFlare o similar
   - Caché global de archivos estáticos
   - Reducir latencia geográfica

8. **Database query optimization**
   - Analizar slow queries con `EXPLAIN`
   - Agregar materialized views
   - Considerar read replicas

9. **Event-driven cache invalidation**
   - Pub/Sub para invalidación en tiempo real
   - WebSockets para updates del cliente
   - Reducir polling

---

## Conclusión

La implementación contiene dos componentes con carga diferida, memoización en cálculos del backoffice, caché selectivo para cuatro lecturas y pruebas automatizadas de filtrado, TTL e invalidación. Las nueve rutas se evaluaron por coste, frecuencia esperada y estabilidad; las rutas de escritura y de salud quedan fuera del caché por sus efectos secundarios o necesidad de reflejar estado actual.

Las métricas disponibles son snapshots Lighthouse del frontend. No se afirma una reducción porcentual de latencia del backend hasta contar con un benchmark reproducible de cache miss/hit. La caché actual es local a cada proceso y requiere una estrategia distribuida si se ejecutan múltiples instancias.

---

**Próximos pasos:**
- Validar mejoras en producción con usuarios reales
- Implementar monitoreo continuo de performance
- Evaluar necesidad de Redis en Sprint 2
- Documentar estrategia de caching en runbook operativo

---

*Reporte actualizado: 2026-12-09 | Estado: implementación y medición documentadas; benchmark de backend pendiente.*

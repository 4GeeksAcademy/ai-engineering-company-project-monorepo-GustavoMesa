# Carpeta `services`

Esta carpeta contiene **todos los servicios backend** (APIs y workers en segundo plano) relacionados con la compañía para el proyecto transversal de AI Engineering.

Cada subcarpeta dentro de `services/` debe corresponder a **un servicio concreto** (por ejemplo `admin-api`, `data-processor-worker`) e incluir su propia documentación técnica y funcional.

- **Propósito principal**: centralizar toda la lógica backend, APIs y consumidores de colas que dan soporte a los casos de uso de la compañía.
- **Recomendación**: documenta en este archivo (o en sub-READMEs) los servicios que vayas añadiendo, su objetivo, tecnología usada y cómo ejecutarlos.

## API de inventario

`main.py` monta el router de dominio que vive en `../src/inventory/` bajo `/api/v1/inventory/`.
Desde la raíz del monorepo puede iniciarse con `docker compose up --build services`; la API queda disponible en `http://localhost:8000` y el healthcheck en `/health`.

## Receptor temporal de telemetría

`POST /telemetry/events` recibe un objeto con una lista `events` y responde `{"received": N}`. Valida el envelope del contrato y registra solo la cantidad y los tipos de evento. No guarda eventos ni valida todavía las propiedades específicas de cada tipo; no enviar datos personales ni credenciales. La validación completa y la persistencia corresponden al proyecto posterior.

El backend lee `TELEMETRY_ENDPOINT` del entorno para establecer la configuración, pero este receptor temporal no la usa para redirigir tráfico. La imagen incluye el esquema aprobado, que proporciona los tipos de evento, productores y versión admitidos.

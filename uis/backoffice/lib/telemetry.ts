import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { supabase } from "./supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const schemaText = process.env.NEXT_PUBLIC_TELEMETRY_SCHEMA;
if (!schemaText) {
  throw new Error("Falta el contrato de telemetría aprobado.");
}
const eventSchema: unknown = JSON.parse(schemaText);
if (!isRecord(eventSchema) || !isRecord(eventSchema.properties) ||
    !isRecord(eventSchema.properties.schemaVersion) ||
    typeof eventSchema.properties.schemaVersion.const !== "string") {
  throw new Error("El contrato de telemetría no tiene una versión válida.");
}
const schemaVersion = eventSchema.properties.schemaVersion.const;

type TelemetryEvent = {
  eventId: string;
  timestamp: string;
  sessionId: string;
  userId: string | null;
  event_type: string;
  producer: "backoffice";
  schemaVersion: string;
  requestId: string;
  interactionId?: string;
  properties: Record<string, unknown>;
};

type TrackOptions = {
  requestId?: string;
  interactionId?: string;
};

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(eventSchema);
const endpoint = "/api/telemetry/events";
const batchSize = 20;
const intervalMs = 10_000;
const maxPayloadBytes = 60 * 1024;
const sessionKey = "brasaland.telemetry.sessionId";
const queue: TelemetryEvent[] = [];

let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let flushDue = false;
let listenersRegistered = false;

function payloadFor(events: TelemetryEvent[]) {
  return JSON.stringify({ events });
}

function nextBatch() {
  let count = Math.min(queue.length, batchSize);
  while (count > 1 && new Blob([payloadFor(queue.slice(0, count))]).size > maxPayloadBytes) {
    count--;
  }
  const events = queue.slice(0, count);
  return { events, payload: payloadFor(events) };
}

function schedule() {
  if (queue.length && timer === undefined) {
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, intervalMs);
  }
}

async function sendWithRetry(payload: string, count: number) {
  for (let attempt = 0; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), intervalMs);
    let retryable = true;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
        signal: controller.signal,
      });
      if (response.ok) return;
      retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      console.error(`El receptor de telemetría respondió con HTTP ${response.status}.`);
    } catch (error) {
      console.error("No se pudo enviar el lote de telemetría.", error);
    } finally {
      clearTimeout(timeout);
    }

    if (!retryable || attempt === 3) {
      console.error(`Se descartaron ${count} eventos de telemetría tras un error de envío.`);
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}

async function flush() {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (sending) {
    flushDue = true;
    return;
  }
  if (!queue.length) return;

  const { events, payload } = nextBatch();
  queue.splice(0, events.length);
  sending = true;
  try {
    await sendWithRetry(payload, events.length);
  } finally {
    sending = false;
    if (queue.length >= batchSize || (flushDue && queue.length > 0)) {
      flushDue = false;
      void flush();
    } else {
      flushDue = false;
      schedule();
    }
  }
}

function flushWithBeacon() {
  while (queue.length) {
    const { events, payload } = nextBatch();
    try {
      if (!navigator.sendBeacon(endpoint, new Blob([payload], { type: "application/json" }))) {
        console.error("El navegador no pudo encolar el lote de telemetría para el cierre.");
        schedule();
        return;
      }
      queue.splice(0, events.length);
    } catch (error) {
      console.error("No se pudo preparar el lote de telemetría para el cierre.", error);
      schedule();
      return;
    }
  }
}

function registerListeners() {
  if (listenersRegistered) return;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushWithBeacon();
  });
  window.addEventListener("pagehide", flushWithBeacon);
  listenersRegistered = true;
}

export async function track(
  eventType: string,
  properties: Record<string, unknown>,
  options: TrackOptions = {},
): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("La captura de telemetría solo está disponible en el navegador.");
  }
  if (!supabase) {
    throw new Error("Configura Supabase antes de capturar eventos.");
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`No se pudo obtener la sesión: ${error.message}`);

  let sessionId = sessionStorage.getItem(sessionKey);
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    sessionStorage.setItem(sessionKey, sessionId);
  }

  const event: TelemetryEvent = {
    eventId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    sessionId,
    userId: data.session?.user.id ?? null,
    event_type: eventType,
    producer: "backoffice",
    schemaVersion,
    requestId: options.requestId ?? crypto.randomUUID(),
    ...(options.interactionId !== undefined && { interactionId: options.interactionId }),
    properties: JSON.parse(JSON.stringify(properties)),
  };

  if (!validate(event)) {
    throw new Error("Evento rechazado: no cumple el contrato de telemetría aprobado.");
  }
  if (new Blob([payloadFor([event])]).size > maxPayloadBytes) {
    throw new Error("Evento rechazado: supera el tamaño máximo del lote.");
  }

  registerListeners();
  queue.push(event);
  if (queue.length >= batchSize) {
    void flush();
  } else {
    schedule();
  }
}

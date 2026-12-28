const backendUrl = process.env.TELEMETRY_BACKEND_URL ?? "http://localhost:8000";

export async function POST(request: Request) {
  try {
    const response = await fetch(new URL("/telemetry/events", backendUrl), {
      method: "POST",
      headers: { "Content-Type": request.headers.get("content-type") ?? "application/json" },
      body: await request.text(),
      cache: "no-store",
    });

    return new Response(response.body, {
      status: response.status,
      headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
    });
  } catch (error) {
    console.error("No se pudo conectar con el receptor de telemetría.", error);
    return Response.json({ error: "Receptor de telemetría no disponible." }, { status: 502 });
  }
}

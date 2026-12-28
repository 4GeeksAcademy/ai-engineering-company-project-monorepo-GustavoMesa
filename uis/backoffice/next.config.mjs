import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const inventoryApiUrl =
  process.env.INVENTORY_API_URL ?? "http://localhost:8000/api/v1/inventory";
const telemetrySchema = JSON.parse(
  readFileSync(resolve(process.cwd(), "..", "..", "docs", "telemetry", "event-schemas.json"), "utf8"),
);

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  output: "standalone",
  env: {
    BACKEND_URL: process.env.BACKEND_URL || "http://services:8000",
    NEXT_PUBLIC_TELEMETRY_SCHEMA: JSON.stringify(telemetrySchema),
  },
  allowedDevOrigins: ["161.35.78.162", "localhost", "127.0.0.1"],
  turbopack: {
    root: process.cwd(),
  },
  async rewrites() {
    return [
      {
        source: "/api/inventory/:path*",
        destination: `${inventoryApiUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
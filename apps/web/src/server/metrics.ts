import "server-only";
import { createServer, type Server } from "node:http";
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";
import { logger } from "@/server/logger";

// Labels have few possible values: route templates, operations, statuses and projection names.
// Never ids, tokens, search text or anything an account wrote.
function createMetrics() {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  return {
    registry,
    httpRequests: new Histogram({
      name: "feito_http_request_duration_seconds",
      help: "Duração das requisições da API por rota.",
      labelNames: ["route", "operation", "status"] as const,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
      registers: [registry],
    }),
    projectionReads: new Counter({
      name: "feito_product_projection_reads_total",
      help: "Leituras de projeções do produto pelo resultado no cache interno.",
      labelNames: ["projection", "cache"] as const,
      registers: [registry],
    }),
    cacheEntries: new Gauge({ name: "feito_product_cache_entries", help: "Entradas no cache interno de projeções.", registers: [registry] }),
    cacheBytes: new Gauge({ name: "feito_product_cache_bytes", help: "Bytes estimados no cache interno de projeções.", registers: [registry] }),
  };
}

// One registry per Node process: Next.js loads this module once per route bundle.
const processState = globalThis as typeof globalThis & { feitoMetrics?: ReturnType<typeof createMetrics> };
export const metrics = processState.feitoMetrics ??= createMetrics();

export function observeRequest(route: string, operation: string, status: number, seconds: number) {
  metrics.httpRequests.observe({ route, operation, status: String(status) }, seconds);
}

export function countProjectionRead(projection: string, cache: string) {
  metrics.projectionReads.inc({ projection, cache });
}

export function setProductCacheSize(entries: number, bytes: number) {
  metrics.cacheEntries.set(entries);
  metrics.cacheBytes.set(bytes);
}

// Serves GET /metrics on its own port, reachable only inside the Compose network: it never passes
// through Caddy. FEITO_METRICS_PORT unset (development, tests) keeps it off.
export function startMetricsServer(port = process.env.FEITO_METRICS_PORT): Server | undefined {
  if (!port) return undefined;
  const server = createServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/metrics") {
      response.writeHead(404).end();
      return;
    }
    metrics.registry.metrics().then((body) => {
      response.writeHead(200, { "Content-Type": metrics.registry.contentType }).end(body);
    }, (error: unknown) => {
      logger.error({ operation: "metrics", error: error instanceof Error ? error.message : String(error) });
      response.writeHead(500).end();
    });
  });
  server.listen(Number(port), "0.0.0.0");
  return server;
}

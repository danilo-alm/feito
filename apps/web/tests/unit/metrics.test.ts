import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { countProjectionRead, observeRequest, setProductCacheSize, startMetricsServer } from "@/server/metrics";

describe("métricas", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  async function serve() {
    const server = startMetricsServer("0");
    if (!server) throw new Error("O servidor de métricas não subiu.");
    close = () => new Promise((resolve) => server.close(() => resolve()));
    if (!server.listening) await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  it("fica desligado sem FEITO_METRICS_PORT", () => {
    expect(startMetricsServer(undefined)).toBeUndefined();
  });

  it("publica requisições por rota, leituras de projeção e o cache, sem outros caminhos", async () => {
    observeRequest("/api/v1/tasks/{id}", "task_update", 200, 0.02);
    observeRequest("/api/v1/tasks/{id}", "task_update", 404, 0.01);
    countProjectionRead("navigation", "hit");
    setProductCacheSize(3, 2048);
    const base = await serve();

    const response = await fetch(`${base}/metrics`);
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(body).toMatch(/feito_http_request_duration_seconds_count\{route="\/api\/v1\/tasks\/\{id\}",operation="task_update",status="200"\} 1/);
    expect(body).toMatch(/feito_http_request_duration_seconds_count\{route="\/api\/v1\/tasks\/\{id\}",operation="task_update",status="404"\} 1/);
    expect(body).toMatch(/feito_product_projection_reads_total\{projection="navigation",cache="hit"\} 1/);
    expect(body).toMatch(/feito_product_cache_entries 3/);
    expect(body).toMatch(/feito_product_cache_bytes 2048/);
    expect(body).toMatch(/process_resident_memory_bytes/);

    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/metrics`, { method: "POST" })).status).toBe(404);
  });
});

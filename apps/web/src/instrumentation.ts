import "server-only";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getRuntime } = await import("@/server/runtime");
    getRuntime();
    const { startMetricsServer } = await import("@/server/metrics");
    startMetricsServer();
  }
}

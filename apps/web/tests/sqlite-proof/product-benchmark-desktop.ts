import assert from "node:assert/strict";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { createDesktop, type Bridge } from "../../../desktop/src/data/desktop";
import { benchmarkReplica, benchmarkScenarios, benchmarkWorkspace, modes, percentiles, repetitions, volumes, type Mode } from "./product-scenarios";

async function main() {
  const size = Number(process.argv[2]) as typeof volumes[number];
  const mode = process.argv[3] as Mode;
  assert(volumes.includes(size) && modes.includes(mode));
  const workspace = benchmarkWorkspace(size);
  const value: Awaited<ReturnType<Bridge["write"]>>["value"] = mode === "local"
    ? { version: 1, active: "local", local: workspace }
    : { version: 1, active: "server", server: { ...benchmarkReplica(workspace), origin: "https://benchmark.example.test", syncPaused: true } };
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();

  type Ipc = { command: string; ms: number; requestBytes: number; replyBytes: number; limit: boolean };

  async function send<T>(command: string, body: unknown): Promise<[Ipc, T]> {
    if (!process.stdout.write(JSON.stringify({ command, body }) + "\n")) await once(process.stdout, "drain");
    const { value, done } = await lines.next();
    assert(!done, "Rust IPC benchmark closed its input");
    return JSON.parse(value);
  }

  const scenarios = benchmarkScenarios(workspace);
  async function measure(cases: readonly typeof scenarios[number][]) {
    const [, seed] = await send<{ generation: number; oversized: boolean }>("seed", { value });
    assert.equal(seed.generation, 1);
    let ipc: Ipc | undefined;
    const bridge: Bridge = {
      async read() { return { generation: seed.generation, value }; },
      async write(generation, value) {
        const [measurement, reply] = await send<Awaited<ReturnType<Bridge["write"]>>>("write_workspace", { generation, value });
        ipc = measurement;
        if (ipc.limit) throw new Error("IPC rejected the whole profile");
        return reply;
      },
      async writeTitle(edit) {
        const [measurement, revision] = await send<number>("write_workspace_title", { edit });
        ipc = measurement;
        return revision;
      },
      async request() { throw new Error("Unexpected network request for the synthetic account"); },
    };
    const client = createDesktop(bridge, () => {});
    await client.initialize();

    let accepted = 0;
    let created = 0;
    let deleted = 0;
    for (const { name, status, sample } of cases) {
      const samples: Ipc[] = [];
      const shouldReject = seed.oversized && name !== "title";
      for (let i = 0; i < repetitions; i++) {
        ipc = undefined;
        const request = sample(i);
        const reply = await client.fetch("/api/v1" + request.path, {
          method: request.method,
          body: JSON.stringify(request.body),
          headers: { "X-Feito-Task-Changes": "1" },
        });
        const measured = ipc as Ipc | undefined;
        assert(measured, `${mode} ${name} #${i + 1}: no IPC completed (HTTP ${reply.status})`);
        assert.equal(measured.command, name === "title" ? "write_workspace_title" : "write_workspace");
        assert.equal(measured.limit, shouldReject);
        assert.equal(reply.status, shouldReject ? 503 : status);
        if (!measured.limit) {
          accepted++;
          if (name === "create") created++;
          if (name === "delete-tree") deleted += 3;
        }
        assert.equal(client.getStatus().server?.pending ?? 0, mode === "queued" ? accepted : 0);
        samples.push(measured);
      }
      const latencies = percentiles(samples.map(({ ms }) => ms));
      console.error(JSON.stringify({
        engine: "SQLCipher", tasks: size, space: mode, name, repetitions,
        committed: shouldReject ? 0 : repetitions, rejected: shouldReject ? repetitions : 0,
        ...(shouldReject ? { rejectionMs: latencies } : { ms: latencies }),
        ipcRequestBytes: percentiles(samples.map(({ requestBytes }) => requestBytes)),
        ipcReplyBytes: percentiles(samples.map(({ replyBytes }) => replyBytes)),
      }));
    }
    await send("verify", { accepted, deleted, created });
  }

  if (mode === "local") await measure(scenarios);
  else for (const scenario of scenarios) await measure([scenario]);
  input.close();
}

void main();

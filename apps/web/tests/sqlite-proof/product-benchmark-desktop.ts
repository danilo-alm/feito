import assert from "node:assert/strict";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { createDesktop, type Bridge, type SpaceMeta } from "../../../desktop/src/data/desktop";
import { benchmarkReplica, benchmarkScenarios, benchmarkWorkspace, modes, percentiles, repetitions, volumes, type Mode } from "./product-scenarios";

async function main() {
  const size = Number(process.argv[2]) as typeof volumes[number];
  const mode = process.argv[3] as Mode;
  assert(volumes.includes(size) && modes.includes(mode));
  const workspace = benchmarkWorkspace(size);
  const replica = benchmarkReplica(workspace);
  const spaceId = mode === "local" ? workspace.projects[0].id : `https://benchmark.example.test:${replica.user.id}`;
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
    const [, seed] = await send<{ generation: number; oversized: boolean }>("seed", {
      workspace, spaceId,
      ...(mode === "queued" && { origin: "https://benchmark.example.test", userId: replica.user.id, email: replica.user.email }),
    });
    assert.equal(seed.generation, 1);
    let ipc: Ipc | undefined;
    const bridge: Bridge = {
      async readMeta() {
        const [, reply] = await send<SpaceMeta | null>("read_meta", {});
        return reply;
      },
      async writeSpace(expected, update) {
        const [measurement, reply] = await send<SpaceMeta>("write_space", { expected, update });
        ipc = measurement;
        return reply;
      },
      async readLayer(selection, layer = "working") {
        const [, reply] = await send<typeof workspace | null>("read_layer", { selection, layer });
        return reply;
      },
      // The benchmark opens no local space beside the one it measures.
      async readLocalLayer() { return null; },
      async readScope(request) {
        const [, reply] = await send<unknown>("read_scope", { request });
        return reply;
      },
      async commitChanges(commit) {
        const [measurement, generation] = await send<number>("commit_changes", { commit });
        ipc = measurement;
        return generation;
      },
      async reconcileReplica(request) {
        const [, generation] = await send<number>("reconcile_replica", { request });
        return generation;
      },
      async applyReplay(request) {
        const [, generation] = await send<number>("apply_replay", { request });
        return generation;
      },
      async markSent(selection, id) {
        const [, generation] = await send<number>("mark_operation_sent", { selection, id });
        return generation;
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
        assert.equal(measured.command, "commit_changes");
        assert.equal(reply.status, status);
        accepted++;
        if (name === "create") created++;
        if (name === "delete-tree") deleted += 3;
        assert.equal(client.getStatus().server?.pending ?? 0, mode === "queued" ? accepted : 0);
        samples.push(measured);
      }
      const latencies = percentiles(samples.map(({ ms }) => ms));
      console.error(JSON.stringify({
        engine: "SQLCipher", tasks: size, space: mode, name, repetitions,
        committed: repetitions, rejected: 0, ms: latencies,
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

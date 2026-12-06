import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Journal = { entries: { idx: number; when: number; tag: string }[] };

const journal: Journal = JSON.parse(
  readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8"),
);

// Drizzle applies every migration newer than the last one recorded in the database. The baseline
// must keep the timestamp of the last migration shipped in v0.8.0-beta (0014_initial_timezone),
// or an installation on that release would try to create the whole schema again.
const lastReleasedMigration = 1796412625606;

describe("histórico de migrações", () => {
  it("mantém o baseline no estado da v0.8.0-beta", () => {
    const [baseline, ...rest] = journal.entries;
    expect(baseline).toMatchObject({ idx: 0, tag: "0000_baseline", when: lastReleasedMigration });
    expect(rest.every(({ when }) => when > lastReleasedMigration)).toBe(true);
  });

  it("aplica as migrações em ordem", () => {
    journal.entries.forEach((entry, index) => {
      expect(entry.idx).toBe(index);
      expect(entry.tag.startsWith(String(index).padStart(4, "0"))).toBe(true);
      if (index > 0) expect(entry.when).toBeGreaterThan(journal.entries[index - 1].when);
    });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCache } from "@feito/ui/client/store";
import {
  configureDrafts, discardDraft, DRAFT_DELAY, flushDrafts, readDraft, scheduleDraft, type DraftStore,
} from "@feito/ui/client/task-drafts";
import type { StoredDraft } from "@feito/core/types";

function memoryStore() {
  const saved = new Map<string, StoredDraft>();
  const calls: string[] = [];
  const store: DraftStore = {
    read: async (context) => saved.get(context) ?? null,
    write: async (context, draft) => {
      calls.push(`write:${context}`);
      // Uma gravação lenta não deixa a remoção seguinte passar à frente.
      await new Promise((resolve) => setTimeout(resolve, 5));
      saved.set(context, draft);
    },
    remove: async (context) => {
      calls.push(`remove:${context}`);
      saved.delete(context);
    },
  };
  return { store, saved, calls };
}

describe("rascunhos de tarefa", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    configureDrafts(null);
    vi.useRealTimers();
  });

  it("grava só depois de uma pausa na digitação, com o último texto", async () => {
    const { store, saved, calls } = memoryStore();
    configureDrafts(store);
    scheduleDraft("create:inbox", { title: "Com" });
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY - 100);
    scheduleDraft("create:inbox", { title: "Comprar pão", description: "integral" });
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY - 1);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toEqual(["write:create:inbox"]);
    expect(saved.get("create:inbox")).toMatchObject({ title: "Comprar pão", description: "integral" });
    await expect(readDraft("create:inbox")).resolves.toMatchObject({ title: "Comprar pão" });
  });

  it("texto em branco apaga o rascunho guardado", async () => {
    const { store, saved } = memoryStore();
    configureDrafts(store);
    scheduleDraft("edit:task", { title: "Novo título" });
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY + 10);
    scheduleDraft("edit:task", { title: "  " });
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY + 10);
    expect(saved.has("edit:task")).toBe(false);
  });

  it("descartar cancela a gravação agendada e remove depois de uma gravação em andamento", async () => {
    const { store, saved, calls } = memoryStore();
    configureDrafts(store);
    scheduleDraft("edit:task", { title: "Primeiro" });
    const flushing = flushDrafts();
    scheduleDraft("edit:task", { title: "Segundo" });
    const discarded = discardDraft("edit:task");
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY + 10);
    await Promise.all([flushing, discarded]);
    expect(calls).toEqual(["write:edit:task", "remove:edit:task"]);
    expect(saved.has("edit:task")).toBe(false);
  });

  it("trocar de conta descarta o que estava agendado para a anterior", async () => {
    const { store, calls } = memoryStore();
    configureDrafts(store);
    scheduleDraft("create:inbox", { title: "Da conta anterior" });
    clearCache();
    await vi.advanceTimersByTimeAsync(DRAFT_DELAY + 10);
    expect(calls).toEqual([]);
  });
});

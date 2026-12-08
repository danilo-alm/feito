import { afterEach, describe, expect, it } from "vitest";
import {
  clearParkedEditors, closeEditor, currentEditor, keepDraft, leaveScreen, openEditor, takeParkedEditor,
} from "@feito/ui/client/editor-store";

const create = { kind: "create" as const, key: "add:inbox", defaults: { projectId: "inbox" } };
const draft = { title: "Comprar pão", description: "", dueDate: "2026-12-10" };

afterEach(() => {
  closeEditor();
  clearParkedEditors();
});

describe("criação guardada ao trocar de tela", () => {
  it("guarda o rascunho quando o editor desmonta antes da troca de tela", () => {
    openEditor(create);
    keepDraft("/inbox", create.key, draft);
    leaveScreen("/inbox");
    expect(currentEditor()).toBeNull();
    expect(takeParkedEditor("/inbox")).toEqual({ ...create, text: draft });
    expect(takeParkedEditor("/inbox")).toBeNull();
  });

  it("guarda o rascunho quando o editor desmonta depois da troca de tela", () => {
    openEditor(create);
    leaveScreen("/inbox");
    keepDraft("/inbox", create.key, draft);
    expect(takeParkedEditor("/inbox")).toEqual({ ...create, text: draft });
  });

  it("esquece a criação vazia", () => {
    openEditor(create);
    leaveScreen("/inbox");
    keepDraft("/inbox", create.key, { title: "  ", description: "" });
    expect(takeParkedEditor("/inbox")).toBeNull();
  });

  it("não guarda um editor que já fechou ou mudou de lugar", () => {
    openEditor(create);
    openEditor({ ...create, key: "insert:below:t1" });
    keepDraft("/inbox", create.key, draft);
    closeEditor();
    keepDraft("/inbox", "insert:below:t1", draft);
    expect(takeParkedEditor("/inbox")).toBeNull();
  });

  it("não guarda a edição de uma tarefa", () => {
    openEditor({ kind: "edit", key: "edit:t1:", taskId: "t1" });
    leaveScreen("/inbox");
    expect(currentEditor()).toBeNull();
    expect(takeParkedEditor("/inbox")).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetRoute, isRememberable, markRestored, readRoute, rememberRoute, routeExists, takeRestored,
} from "@feito/ui/client/last-route";

const project = "5c0a7c6e-1a3f-4a3a-9d51-0c2f6b0f4e11";
const label = "9b7d2f10-6a54-4f6e-8a3b-2d1c0e9f7a22";
const nav = { projects: [{ id: project }], labels: [{ id: label }] } as Parameters<typeof routeExists>[1];

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
  };
}

describe("última página aberta", () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lembra páginas e telas de projeto e etiqueta, e nunca as passageiras", () => {
    for (const path of ["/today", "/inbox", "/upcoming", "/completed", "/focus", `/projects/${project}`, `/labels/${label}`]) {
      expect(isRememberable(path)).toBe(true);
    }
    for (const path of ["/", "/search", "/settings", "/spaces", "/account", "/sign-in", "/local", "/change-password", "/projects/x/share", "/projects/", "//evil.test"]) {
      expect(isRememberable(path)).toBe(false);
      rememberRoute("local", path);
    }
    expect(readRoute("local")).toBeNull();
    expect(storage.items.size).toBe(0);
  });

  it("guarda só o caminho, separado por conta", () => {
    rememberRoute("account:a", `/projects/${project}`);
    rememberRoute("account:b", "/inbox");
    expect(readRoute("account:a")).toBe(`/projects/${project}`);
    expect(readRoute("account:b")).toBe("/inbox");
    expect(readRoute("account:c")).toBeNull();
    forgetRoute("account:a");
    expect(readRoute("account:a")).toBeNull();
    expect(readRoute("account:b")).toBe("/inbox");
  });

  it("ignora um valor guardado que não é mais uma página válida", () => {
    storage.setItem("feito:last-route:local", "/settings?q=segredo");
    expect(readRoute("local")).toBeNull();
    storage.setItem("feito:last-route:local", "https://evil.test/today");
    expect(readRoute("local")).toBeNull();
  });

  it("segue funcionando sem armazenamento", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new DOMException("Bloqueado", "SecurityError"); },
      setItem: () => { throw new DOMException("Bloqueado", "SecurityError"); },
      removeItem: () => { throw new DOMException("Bloqueado", "SecurityError"); },
    });
    expect(() => rememberRoute("local", "/today")).not.toThrow();
    expect(readRoute("local")).toBeNull();
    expect(() => forgetRoute("local")).not.toThrow();
  });

  it("confere se projeto e etiqueta ainda existem; projeto arquivado ou apagado some da navegação", () => {
    expect(routeExists("/today", nav)).toBe(true);
    expect(routeExists(`/projects/${project}`, nav)).toBe(true);
    expect(routeExists(`/projects/${project.toUpperCase()}`, nav)).toBe(true);
    expect(routeExists(`/labels/${label}`, nav)).toBe(true);
    expect(routeExists("/projects/00000000-0000-4000-8000-000000000000", nav)).toBe(false);
    expect(routeExists(`/labels/${project}`, nav)).toBe(false);
    expect(routeExists(`/projects/${project}`, { projects: [], labels: nav.labels })).toBe(false);
  });

  it("entrega a página reaberta para conferência uma única vez e só ao espaço dela", () => {
    markRestored("account:a", `/projects/${project}`);
    expect(takeRestored("account:b")).toBeNull();
    expect(takeRestored("account:a")).toBe(`/projects/${project}`);
    expect(takeRestored("account:a")).toBeNull();
  });
});

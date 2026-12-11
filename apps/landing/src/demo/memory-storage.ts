// Primeiro módulo da demo: troca o localStorage e o sessionStorage por versões em memória antes de o app ler qualquer chave.
// O quadro tem a mesma origem da página, então sem isso o app gravaria tema, rascunhos e afins no navegador de quem visita.
class MemoryStorage implements Storage {
  #items = new Map<string, string>();
  get length() { return this.#items.size; }
  clear() { this.#items.clear(); }
  getItem(key: string) { return this.#items.get(String(key)) ?? null; }
  key(index: number) { return [...this.#items.keys()][index] ?? null; }
  removeItem(key: string) { this.#items.delete(String(key)); }
  setItem(key: string, value: string) { this.#items.set(String(key), String(value)); }
}

for (const name of ["localStorage", "sessionStorage"] as const) {
  Object.defineProperty(window, name, { configurable: true, value: new MemoryStorage() });
}

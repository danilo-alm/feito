// Onde ficam as escolhas que pertencem ao aparelho (o ambiente, por exemplo). No navegador e no desktop é o
// localStorage; o app nativo troca por um armazenamento seu com `configureDeviceStorage` antes de ler qualquer escolha.
export type DeviceStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  /** Avisa quando outra aba ou janela muda a chave. Sem isso, só as mudanças deste processo são vistas. */
  subscribe?: (key: string, onChange: () => void) => () => void;
};

const browserStorage: DeviceStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  subscribe: (key, onChange) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) onChange();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  },
};

let storage = browserStorage;

export function configureDeviceStorage(next: DeviceStorage) {
  storage = next;
}

export const deviceStorage = () => storage;

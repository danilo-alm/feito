import { BrowserApp } from "@/components/browser-app";

// Abre direto o espaço sem conta deste navegador, sem passar pelo login. Quem já tem um espaço aberto segue para ele.
export const dynamic = "error";

export default function LocalPage() {
  return <BrowserApp />;
}

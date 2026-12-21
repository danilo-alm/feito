/**
 * O contrato de sincronização entre os apps e o servidor, com um número próprio: a versão de cada app
 * e a do servidor avançam separadas, e só este número diz se os dois se entendem.
 *
 * - `current` sobe quando o contrato ganha algo que o outro lado pode não conhecer: um campo, um comando
 *   ou uma tabela nova na sincronização.
 * - `oldest` é o protocolo mais antigo que este código ainda entende. Só sobe quando essa compatibilidade
 *   sai do código, e deixa de sincronizar quem ficou para trás.
 *
 * Este arquivo não importa nada: o script do manifesto de atualização o carrega direto no Node.
 */
export type ProtocolRange = { oldest: number; current: number };

export const syncProtocol: ProtocolRange = { oldest: 1, current: 1 };

/**
 * - `server-behind`: sincroniza, mas o app pode usar algo que o servidor ainda não oferece.
 * - `incompatible`: não sincroniza até atualizar o lado indicado.
 */
export type ServerCompatibility =
  | { status: "compatible" }
  | { status: "server-behind" }
  | { status: "incompatible"; update: "app" | "server" };

/** Um servidor visto por um app. `server` é a versão do produto, só para mostrar; nula quando ele não informa. */
export type ServerVersion = {
  app: string;
  server: string | null;
  protocol: ProtocolRange | null;
  compatibility: ServerCompatibility;
};

const isProtocol = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

function reportedProtocol(protocol: unknown, version: string | null): ProtocolRange | null {
  // A 1.0 saiu antes de o servidor informar o protocolo, e fala o primeiro.
  if (protocol === undefined && version !== null && /^1\.0\.\d+$/.test(version)) return { oldest: 1, current: 1 };
  const { oldest, current } = (protocol ?? {}) as Partial<ProtocolRange>;
  return isProtocol(oldest) && isProtocol(current) && oldest <= current ? { oldest, current } : null;
}

export function protocolCompatibility(server: ProtocolRange | null, app = syncProtocol): ServerCompatibility {
  if (!server || server.current < app.oldest) return { status: "incompatible", update: "server" };
  if (app.current < server.oldest) return { status: "incompatible", update: "app" };
  return server.current < app.current ? { status: "server-behind" } : { status: "compatible" };
}

/** Lê a resposta de `GET /api/health/live`. */
export function readServerVersion(app: string, health: unknown): ServerVersion {
  const { version, protocol: reported } = (health ?? {}) as { version?: unknown; protocol?: unknown };
  const server = typeof version === "string" ? version : null;
  const protocol = reportedProtocol(reported, server);
  return { app, server, protocol, compatibility: protocolCompatibility(protocol) };
}

/** Motivo para não sincronizar com este servidor, se houver. */
export function incompatibleServer({ app, server, compatibility }: ServerVersion) {
  if (compatibility.status !== "incompatible") return undefined;
  const updateServer = compatibility.update === "server";
  if (server === null) {
    return updateServer
      ? "O servidor usa uma versão do Feito incompatível com este app. Atualize o Feito no servidor para sincronizar."
      : "O servidor usa uma versão do Feito incompatível com este app. Atualize este app para sincronizar.";
  }
  return updateServer
    ? `O servidor usa o Feito ${server}, incompatível com a versão ${app} deste app. Atualize o Feito no servidor para sincronizar.`
    : `O servidor usa o Feito ${server}, incompatível com a versão ${app} deste app. Atualize este app para sincronizar.`;
}

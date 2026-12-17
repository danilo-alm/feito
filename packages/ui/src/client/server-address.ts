import { translate as t } from "./locale";

/**
 * The origin of a Feito installation typed or pasted by the person: without a scheme it is `https://`, and a
 * final slash is accepted. `http://` is refused, since the apps and the server's cookies only work over HTTPS;
 * so are a path, parameters or a user name, with a message the screens show under the field.
 */
export function serverAddress(input: string): string {
  const typed = input.trim();
  const message = t("Informe o endereço HTTPS da instalação, sem caminho nem parâmetros.");
  if (!typed) throw new Error(message);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new Error(message);
  }
  if (url.protocol === "http:") throw new Error(t("O Feito só conecta por HTTPS. Use um endereço https://."));
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password
    || (!url.hostname.includes(".") && url.hostname !== "localhost")) {
    throw new Error(message);
  }
  return url.origin;
}

/** The address as the screens name a server: without `https://`. */
export const serverHost = (origin: string) => origin.replace(/^https:\/\//, "");

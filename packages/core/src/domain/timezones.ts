export type Zone = {
  id: string;
  city: string;
  region: string;
  name: string;
  offset: number;
  offsetLabel: string;
  haystack: string;
};

const REGIONS: Record<string, string> = {
  Africa: "África", America: "América", Antarctica: "Antártida", Arctic: "Ártico", Asia: "Ásia",
  Atlantic: "Atlântico", Australia: "Austrália", Europe: "Europa", Indian: "Índico", Pacific: "Pacífico",
  Etc: "Genérico",
};

export const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const zoneKey = (id: string) => id === "Asia/Calcutta" ? "Asia/Kolkata" : id;
const byOffsetAndCity = (locale: string) => (a: Zone, b: Zone) => a.offset - b.offset || a.city.localeCompare(b.city, locale);

function offsetMinutes(id: string, now: Date) {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: id, timeZoneName: "longOffset" })
      .formatToParts(now).find((item) => item.type === "timeZoneName")?.value ?? "GMT";
    const match = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(part);
    if (!match) return 0;
    return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0));
  } catch {
    return 0;
  }
}

function genericName(id: string, now: Date, locale: string) {
  for (const style of ["longGeneric", "long"] as const) {
    try {
      const value = new Intl.DateTimeFormat(locale, { timeZone: id, timeZoneName: style })
        .formatToParts(now).find((item) => item.type === "timeZoneName")?.value;
      if (value && !/^GMT/.test(value)) return value;
    } catch {
      // estilo não suportado neste ambiente
    }
  }
  return "";
}

function formatOffset(minutes: number) {
  if (minutes === 0) return "UTC";
  const sign = minutes < 0 ? "−" : "+";
  const abs = Math.abs(minutes);
  const rest = abs % 60;
  return `UTC${sign}${Math.floor(abs / 60)}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

/** Variações que alguém digita para um deslocamento: "-3", "gmt-3", "utc-03:00", "+5:30"… */
function offsetTerms(minutes: number) {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = String(abs % 60).padStart(2, "0");
  const short = abs % 60 ? `${hours}:${rest}` : `${hours}`;
  const long = `${String(hours).padStart(2, "0")}:${rest}`;
  const bases = [`${sign}${short}`, `${sign}${long}`, `${sign}${long.replace(":", "")}`];
  return [...bases, ...bases.flatMap((base) => [`gmt${base}`, `utc${base}`])].join(" ");
}

/** `regionName` traduz o nome da região, escrito em português. */
export function describeZone(id: string, now: Date, locale: string, regionName: (region: string) => string = (region) => region): Zone {
  const key = zoneKey(id);
  const parts = key.split("/");
  const city = parts[parts.length - 1].replace(/_/g, " ");
  const region = parts.length > 1 ? [regionName(REGIONS[parts[0]] ?? parts[0]), ...parts.slice(1, -1).map((p) => p.replace(/_/g, " "))].join(" · ") : "";
  const name = genericName(id, now, locale);
  const offset = offsetMinutes(id, now);
  return {
    id, city, region, name, offset,
    offsetLabel: formatOffset(offset),
    haystack: fold([
      id, id.replace(/[_/]/g, " "), city, region, name, offsetTerms(offset), offset === 0 ? "utc gmt" : "",
      key === "Asia/Kolkata" ? "Asia/Kolkata Asia/Calcutta Calcutta" : "",
    ].join(" ")),
  };
}

/** Fusos conhecidos pelo ambiente, do deslocamento menor para o maior. `extra` entra mesmo fora da lista. */
export function listZones(locale: string, regionName?: (region: string) => string, extra?: string): Zone[] {
  let ids: string[];
  try {
    ids = Intl.supportedValuesOf("timeZone");
  } catch {
    ids = [];
  }
  const now = new Date();
  const distinct = new Map([...ids, "UTC"].map((id) => [zoneKey(id), id]));
  if (extra && !distinct.has(zoneKey(extra))) distinct.set(zoneKey(extra), extra);
  return [...distinct.values()].map((id) => describeZone(id, now, locale, regionName)).sort(byOffsetAndCity(locale));
}

/** Aceita cidade, região, nome do fuso ou deslocamento, sem diferenciar acentos. */
export function searchTerms(query: string) {
  return fold(query).split(/\s+/).filter(Boolean);
}

/** Fuso configurado no aparelho, quando ele é conhecido. */
export function deviceTimezone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && zone !== "Etc/Unknown" ? zone : undefined;
  } catch {
    return undefined;
  }
}

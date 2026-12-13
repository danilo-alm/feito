import zones from "./time-zones.json";

type SupportedValuesOf = typeof Intl.supportedValuesOf;

let available: string[] | undefined;

function supportedTimeZones() {
  // Keep only the zones the device's own time zone data can format.
  return available ??= zones.filter((timeZone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * Hermes does not implement Intl.supportedValuesOf, which the time zone picker in @feito/core lists from.
 * Only the "timeZone" key is provided; the others throw as for an unknown key.
 */
if (typeof Intl.supportedValuesOf !== "function") {
  Object.defineProperty(Intl, "supportedValuesOf", {
    configurable: true,
    writable: true,
    value: ((key: string) => {
      if (key === "timeZone") return [...supportedTimeZones()];
      throw new RangeError(`Unsupported key for Intl.supportedValuesOf: ${key}`);
    }) as SupportedValuesOf,
  });
}

// Regenerates the IANA time zone list used where Hermes lacks Intl.supportedValuesOf.
import { writeFile } from "node:fs/promises";

const zones = Intl.supportedValuesOf("timeZone");
await writeFile(new URL("../src/platform/time-zones.json", import.meta.url), JSON.stringify(zones) + "\n");
console.log(`${zones.length} time zones`);

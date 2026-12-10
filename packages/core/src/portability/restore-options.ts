import { z } from "zod";
import { ApiError } from "../product/errors";
import type { RestoreOptions } from "../types";

const headers = z.object({
  mode: z.enum(["merge", "replace"]),
  preferences: z.enum(["current", "backup"]),
});

/** The choice sent with a backup confirmation, in `X-Restore-Mode` and `X-Restore-Preferences`. */
export function restoreOptions(request: Headers): RestoreOptions {
  const parsed = headers.safeParse({
    mode: request.get("X-Restore-Mode"), preferences: request.get("X-Restore-Preferences"),
  });
  if (parsed.success) return parsed.data;
  throw new ApiError(422, "IMPORT_INVALID", "O arquivo ou a solicitação de importação é inválida.", {
    errors: [{ path: "X-Restore-Mode", message: "Escolha juntar ou substituir, e quais preferências manter." }],
  });
}

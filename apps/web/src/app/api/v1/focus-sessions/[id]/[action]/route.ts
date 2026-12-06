import "server-only";
import { z } from "zod";
import { authorized, readProductJson } from "@/server/http/product-route";
import { json, route } from "@/server/http/route";
import { notFound } from "@/server/errors";
import { commandFocus } from "@/server/services/focus";
import { focusCommandInput, nextFocusInput } from "@feito/core/validation/focus";
import { entityId } from "@feito/core/validation/product";

export const runtime = "nodejs";

const params = z.strictObject({ id: entityId, action: z.enum(["pause", "resume", "next", "end"]) });

/** Timer commands: `pause`, `resume` and `next` name the phase the person saw; `end` ends the session. */
export const POST = route("/api/v1/focus-sessions/{id}/{action}", "focus_command",
  (request, context: { params: Promise<{ id: string; action: string }> }) => authorized(request, async (access) => {
    const parsed = params.safeParse(await context.params);
    if (!parsed.success) throw notFound();
    const { id, action } = parsed.data;
    if (action === "end") return json(await commandFocus(access, id, "end"));
    if (action === "next") {
      const { segment, startPaused } = await readProductJson(request, nextFocusInput);
      return json(await commandFocus(access, id, action, segment, startPaused));
    }
    return json(await commandFocus(access, id, action, (await readProductJson(request, focusCommandInput)).segment));
  }));

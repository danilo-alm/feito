import { z } from "zod";
import { ADMIN_EVENT_FILTERS } from "@feito/core/admin";
import { entityId } from "@feito/core/validation/product";
import { email } from "./account";

const password = z.string().min(1).max(256);
const bytes = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable();
const limits = {
  attachments: z.boolean(), storageBytes: bytes, fileBytes: bytes, mcp: z.boolean(), publicLinks: z.boolean(),
};
const groupName = z.string().trim().min(1).max(60);

export const unlockInput = z.strictObject({ password });
export const accountPatch = z.strictObject({
  groupId: entityId, admin: z.boolean(), enabled: z.boolean(),
  /** The whole set: a limit left out goes back to the group. */
  overrides: z.strictObject(limits).partial(),
}).partial().refine((value) => Object.keys(value).length === 1);
export const createGroupInput = z.strictObject({ name: groupName, ...limits });
export const groupPatch = z.strictObject({ name: groupName, ...limits, isDefault: z.literal(true) }).partial()
  .refine((value) => Object.keys(value).length > 0);
export const createInviteInput = z.strictObject({
  email: email.nullable(), groupId: entityId, days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
});
export const eventPageQuery = z.strictObject({ page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number) });
export const eventSearch = z.strictObject({
  account: z.string().trim().toLowerCase().min(1).max(254), filter: z.enum(ADMIN_EVENT_FILTERS), cursor: z.string().max(40),
}).partial();

const token = z.string().trim().min(16).max(64);
export const readLinkInput = z.strictObject({ token });
export const acceptLinkInput = z.strictObject({ token, email: email.optional(), password: z.string() });

import { z } from "zod";
import { ATTACHMENT_RETENTION_DAYS } from "@feito/core/types";

const days = z.union(ATTACHMENT_RETENTION_DAYS.map((value) => z.literal(value)) as
  [z.ZodLiteral<30>, z.ZodLiteral<90>, z.ZodLiteral<180>, z.ZodLiteral<365>]);

export const attachmentRetentionInput = z.strictObject({ days: days.nullable() });
export const attachmentRemovalInput = z.strictObject({ olderThanDays: days });
export const attachmentRemovalQuery = z.strictObject({ olderThanDays: z.coerce.number().pipe(days) });

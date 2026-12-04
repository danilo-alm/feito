import { z } from "zod";
import { attachmentDuration, attachmentName, attachmentThumbnail, instant } from "@feito/core/validation/product";

/** Encrypted metadata. `key` is the key of this file's object, in base64. */
export const attachmentPayload = z.strictObject({
  name: attachmentName,
  contentType: z.string(),
  size: z.number().int().nonnegative(),
  durationMs: attachmentDuration.nullable(),
  thumbnail: attachmentThumbnail.nullable().default(null),
  createdAt: instant,
  key: z.base64().length(44),
});

export type Attachment = {
  id: string; taskId: string; objectKey: string; revision: number; data: z.infer<typeof attachmentPayload>;
};

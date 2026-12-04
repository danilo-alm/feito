import type { AttachmentKind } from "../types";

export const maxAttachmentsPerTask = 50;

// Types the browser may render or play from this origin. Everything else is downloaded:
// SVG, HTML and PDF can carry scripts or navigate.
const inlineTypes: Record<string, Exclude<AttachmentKind, "file">> = {
  "image/jpeg": "image", "image/png": "image", "image/gif": "image", "image/webp": "image", "image/avif": "image",
  "audio/mpeg": "audio", "audio/mp4": "audio", "audio/aac": "audio", "audio/ogg": "audio", "audio/webm": "audio",
  "audio/wav": "audio", "audio/flac": "audio",
  "video/mp4": "video", "video/webm": "video", "video/ogg": "video", "video/quicktime": "video",
};

const aliases: Record<string, string> = {
  "image/jpg": "image/jpeg", "audio/mp3": "audio/mpeg", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4",
  "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav", "audio/x-flac": "audio/flac",
  "audio/x-aac": "audio/aac", "audio/opus": "audio/ogg",
};

// Some systems send no type for these files.
const extensions: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg",
  wav: "audio/wav", flac: "audio/flac", mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime",
};

const unknownType = "application/octet-stream";

/** Keeps only the media type, without parameters such as the recorder's codecs. */
export function normalizeContentType(header: string | null, name: string) {
  const declared = header?.split(";")[0].trim().toLowerCase() ?? "";
  const type = declared.length <= 127 && /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(declared)
    ? aliases[declared] ?? declared : unknownType;
  if (type !== unknownType) return type;
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  return Object.hasOwn(extensions, extension) ? extensions[extension] : unknownType;
}

export function attachmentKind(contentType: string): AttachmentKind {
  return Object.hasOwn(inlineTypes, contentType) ? inlineTypes[contentType] : "file";
}

/** Fields of an upload sent in headers, before validation. The name travels percent-encoded. */
export function attachmentUploadFields(headers: Headers) {
  let name: string | undefined;
  try {
    name = decodeURIComponent(headers.get("x-file-name") ?? "");
  } catch {
    // Reported as an invalid name.
  }
  const duration = headers.get("x-attachment-duration-ms");
  return {
    id: headers.get("x-attachment-id"), name,
    durationMs: duration === null ? null : /^\d+$/.test(duration) ? Number(duration) : duration,
  };
}

import "server-only";
import { createHash, createHmac } from "node:crypto";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { pipeline } from "node:stream/promises";
import type { AttachmentConfig } from "@/server/crypto/config";

const RESPONSE_TIMEOUT_MS = 15_000;
// A paused player stops reading. Its browser asks for the rest with Range when it resumes.
const IDLE_TIMEOUT_MS = 120_000;

/** The message never carries what the storage answered. */
export class StorageError extends Error {
  readonly name = "StorageError";
  constructor(readonly status?: number, cause?: unknown) {
    super("Armazenamento de anexos indisponível.", { cause });
  }
}

/**
 * The runtime is shared by the whole process, but Next.js bundles this module again in each route,
 * so an error from the shared store is not an `instanceof` the class a route sees.
 */
export function isStorageError(error: unknown): error is StorageError {
  return error instanceof Error && error.name === "StorageError";
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const hmac = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest();

/**
 * Signs with AWS Signature Version 4. Object paths only have characters that need no escaping.
 * The body is not signed: each block is already authenticated by its own AES-GCM tag.
 */
export function signRequest(
  config: Pick<AttachmentConfig, "accessKey" | "secretKey" | "region">, method: string, url: URL, now = new Date(),
) {
  const date = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = date.slice(0, 8);
  const headers = { host: url.host, "x-amz-content-sha256": "UNSIGNED-PAYLOAD", "x-amz-date": date };
  const names = Object.keys(headers).join(";");
  const canonical = [
    method, url.pathname, "", ...Object.entries(headers).map(([name, value]) => `${name}:${value}`), "", names, "UNSIGNED-PAYLOAD",
  ].join("\n");
  const scope = `${day}/${config.region}/s3/aws4_request`;
  const key = [config.region, "s3", "aws4_request"].reduce<Buffer>(hmac, hmac(`AWS4${config.secretKey}`, day));
  const signature = hmac(key, ["AWS4-HMAC-SHA256", date, scope, sha256(canonical)].join("\n")).toString("hex");
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${names}, Signature=${signature}`,
  };
}

/** The S3 operations attachments need: whole-object PUT, ranged GET, HEAD for the size and DELETE. */
export function createObjectStore(config: AttachmentConfig) {
  const client = config.storageUrl.startsWith("https:") ? https : http;

  function send(method: string, key: string, headers: Record<string, string> = {}) {
    const url = new URL(`${config.storageUrl}/${key}`);
    // One connection per operation: a reused one may be closed by the storage halfway through an upload.
    const request = client.request(url, { method, agent: false, headers: { ...headers, ...signRequest(config, method, url) } });
    const response = new Promise<IncomingMessage>((resolve, reject) => {
      request.once("response", resolve);
      request.on("error", (error) => reject(new StorageError(undefined, error)));
      request.once("close", () => reject(new StorageError()));
    });
    response.catch(() => {}); // The caller may fail first, while still sending the body.
    const destroy = () => { request.destroy(new StorageError()); };
    request.setTimeout(RESPONSE_TIMEOUT_MS, destroy);
    return { request, response };
  }

  async function expectStatus(response: IncomingMessage, ...statuses: number[]) {
    if (statuses.includes(response.statusCode!)) return;
    response.destroy();
    throw new StorageError(response.statusCode);
  }

  return {
    /** A failure of `body` reaches the caller as it is. Any other is a storage failure. */
    async put(key: string, size: number, body: AsyncIterable<Uint8Array>) {
      const { request, response } = send("PUT", key, {
        "content-length": String(size), "content-type": "application/octet-stream",
      });
      // The client sets the pace while sending and has its own deadlines.
      request.setTimeout(IDLE_TIMEOUT_MS);
      let failure: { error: unknown } | undefined;
      async function* source() {
        try {
          yield* body;
        } catch (error) {
          failure = { error };
          throw error;
        }
      }
      try {
        await pipeline(source, request);
        const answer = await response;
        await expectStatus(answer, 200);
        answer.resume();
      } catch (error) {
        request.destroy();
        if (failure) throw failure.error;
        throw isStorageError(error) ? error : new StorageError(undefined, error);
      }
    },

    async get(key: string, { start, end }: { start: number; end: number }) {
      const { request, response } = send("GET", key, { range: `bytes=${start}-${end}` });
      request.end();
      const answer = await response;
      await expectStatus(answer, 206, 200);
      request.setTimeout(IDLE_TIMEOUT_MS);
      return answer;
    },

    /** Size of a stored object, or `undefined` when it does not exist. */
    async size(key: string) {
      const { request, response } = send("HEAD", key);
      request.end();
      const answer = await response;
      answer.resume();
      if (answer.statusCode === 404) return undefined;
      await expectStatus(answer, 200);
      const length = Number(answer.headers["content-length"]);
      if (!Number.isSafeInteger(length) || length < 0) throw new StorageError(answer.statusCode);
      return length;
    },

    /** Removing an object that does not exist also answers 204. A 404 means the bucket is missing. */
    async remove(key: string) {
      const { request, response } = send("DELETE", key);
      request.end();
      const answer = await response;
      await expectStatus(answer, 204, 200);
      answer.resume();
    },
  };
}

export type ObjectStore = ReturnType<typeof createObjectStore>;

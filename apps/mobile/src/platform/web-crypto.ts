import { CryptoDigestAlgorithm, digest, getRandomValues, randomUUID } from "expo-crypto";

const digestAlgorithms: Record<string, CryptoDigestAlgorithm> = {
  "SHA-1": CryptoDigestAlgorithm.SHA1,
  "SHA-256": CryptoDigestAlgorithm.SHA256,
  "SHA-384": CryptoDigestAlgorithm.SHA384,
  "SHA-512": CryptoDigestAlgorithm.SHA512,
};

const subtle = {
  digest(algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> {
    const name = (typeof algorithm === "string" ? algorithm : algorithm.name).toUpperCase();
    const mapped = digestAlgorithms[name];
    if (!mapped) return Promise.reject(new DOMException(`Unsupported digest algorithm ${name}`, "NotSupportedError"));
    return digest(mapped, data);
  },
};

/**
 * Hermes has no Web Crypto. @feito/core generates IDs with crypto.randomUUID and hashes imports with
 * crypto.subtle.digest, so the app provides both from expo-crypto before any shared code runs.
 */
const target = (globalThis.crypto ?? {}) as Partial<Crypto>;
target.randomUUID ??= randomUUID as Crypto["randomUUID"];
target.getRandomValues ??= getRandomValues as Crypto["getRandomValues"];
if (!target.subtle) Object.defineProperty(target, "subtle", { value: subtle, configurable: true });
if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: target, configurable: true });

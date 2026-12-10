import "server-only";
import { imageReductionSteps, type ImageLimits, type ReducedImage } from "@feito/core/mcp/tools";
import sharp from "sharp";

/** Reduz imagens grandes para o MCP, já na orientação da câmera. */
export async function reduceImage(bytes: Uint8Array, { maxEdge, maxBytes }: ImageLimits): Promise<ReducedImage | null> {
  try {
    const { autoOrient: { width: sourceWidth, height: sourceHeight } } = await sharp(bytes).metadata();
    for (const { scale, quality } of imageReductionSteps) {
      const edge = Math.round(maxEdge * scale);
      const { data, info } = await sharp(bytes, { autoOrient: true })
        .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: Math.round(quality * 100), mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      if (data.byteLength <= maxBytes) {
        return { data: new Uint8Array(data), width: info.width, height: info.height, sourceWidth, sourceHeight };
      }
    }
    return null;
  } catch {
    return null;
  }
}

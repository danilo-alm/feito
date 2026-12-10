import { imageReductionSteps, type ImageLimits, type ReducedImage } from "@feito/core/mcp/tools";

function encode(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** Reduz imagens grandes para o MCP no webview, já na orientação da câmera. */
export async function reduceImage(bytes: Uint8Array, { maxEdge, maxBytes }: ImageLimits): Promise<ReducedImage | null> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]), { imageOrientation: "from-image" });
    const { width: sourceWidth, height: sourceHeight } = bitmap;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context || !sourceWidth || !sourceHeight) return null;
    for (const { scale, quality } of imageReductionSteps) {
      const ratio = Math.min(1, (maxEdge * scale) / Math.max(sourceWidth, sourceHeight));
      canvas.width = Math.max(1, Math.round(sourceWidth * ratio));
      canvas.height = Math.max(1, Math.round(sourceHeight * ratio));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, quality);
      if (blob?.type !== "image/jpeg") return null;
      if (blob.size <= maxBytes) {
        return { data: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height, sourceWidth, sourceHeight };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

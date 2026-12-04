// A proporção das fotos na lista, com pontos suficientes para telas densas.
const WIDTH = 320;
const HEIGHT = 240;
const MAX_LENGTH = 32_768;

/** JPEG pequeno da foto em base64, cortado como na lista. `null` quando o navegador não consegue abrir a imagem. */
export async function createThumbnail(image: Blob): Promise<string | null> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") return null;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(image);
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const scale = Math.max(WIDTH / bitmap.width, HEIGHT / bitmap.height);
    const [width, height] = [bitmap.width * scale, bitmap.height * scale];
    // JPEG não tem transparência.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
    for (const quality of [0.7, 0.4]) {
      // A WebView do macOS não grava WebP.
      const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (data.length <= MAX_LENGTH) return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

const MAX_LENGTH = 32_768;
const JPEG_PREFIX = "data:image/jpeg;base64,";

/** JPEG pequeno da foto em base64, cortado como na lista. `null` quando o navegador não consegue abrir a imagem. */
export async function createThumbnail(image: Blob): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(image);
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    const { naturalWidth, naturalHeight } = source;
    if (!naturalWidth || !naturalHeight) return null;

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return null;

    // Capturas detalhadas podem ultrapassar o limite mesmo com a qualidade reduzida.
    for (const width of [320, 160]) {
      const height = (width * 3) / 4;
      canvas.width = width;
      canvas.height = height;
      const scale = Math.max(width / naturalWidth, height / naturalHeight);
      const drawnWidth = naturalWidth * scale;
      const drawnHeight = naturalHeight * scale;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.imageSmoothingQuality = "high";
      context.drawImage(source, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);

      for (const quality of [0.7, 0.4]) {
        const data = canvas.toDataURL("image/jpeg", quality);
        if (!data.startsWith(JPEG_PREFIX)) return null;
        if (data.length - JPEG_PREFIX.length <= MAX_LENGTH) return data.slice(JPEG_PREFIX.length);
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

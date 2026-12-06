# /// script
# dependencies = ["pillow", "numpy"]
# ///
"""Recorta uma ilustração de tela vazia gerada sobre fundo magenta e salva em WebP.

    uv run scripts/empty-art.py ilustra.jpg today

Saída: packages/ui/src/assets/empty/<nome>.webp, 480×480 com transparência.
O enquadramento usa uma fração fixa do quadro original, centrada no objeto, para que todas
as ilustrações fiquem na mesma escala. Veja docs/05-brand.md, seção Ilustrações.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "packages/ui/src/assets/empty"
FRAME = 0.608  # lado do recorte em relação ao lado da imagem original (1245 de 2048)
SIZE = 480


def magenta(pixels: np.ndarray) -> np.ndarray:
    return np.minimum(pixels[..., 0], pixels[..., 2]) - pixels[..., 1]


def cut(source: Path) -> Image.Image:
    rgb = np.asarray(Image.open(source).convert("RGB")).astype(np.float32)
    border = np.concatenate([rgb[:40].reshape(-1, 3), rgb[-40:].reshape(-1, 3), rgb[:, :40].reshape(-1, 3), rgb[:, -40:].reshape(-1, 3)])
    background = np.median(border, axis=0)
    # Pixel = alfa·frente + (1 − alfa)·fundo; o quanto ele é magenta mede a parte de fundo.
    alpha = 1 - np.clip(magenta(rgb) / (float(magenta(background)) * 0.92), 0, 1)
    alpha[alpha < 0.04] = 0
    front = np.clip((rgb - (1 - alpha[..., None]) * background) / np.maximum(alpha, 1e-3)[..., None], 0, 255)
    # Sobra de magenta: o verde não fica abaixo do menor entre vermelho e azul.
    front[..., 1] = np.maximum(front[..., 1], np.minimum(front[..., 0], front[..., 2]))
    # Rosa e salmão não existem na paleta: viram neutros claros (vapor, brilhos).
    pink = (front[..., 0] > front[..., 1] + 10) & (front[..., 2] >= front[..., 1] - 8)
    front[pink] = front[pink].max(axis=1, keepdims=True) * np.array([1.0, 0.99, 0.96])

    ys, xs = np.nonzero(alpha > 0.1)
    cx, cy = (xs.min() + xs.max()) // 2, (ys.min() + ys.max()) // 2
    side = round(rgb.shape[1] * FRAME)
    image = Image.fromarray(np.dstack([front, alpha * 255]).astype(np.uint8), "RGBA")
    box = (cx - side // 2, cy - side // 2, cx - side // 2 + side, cy - side // 2 + side)
    return image.crop(box).resize((SIZE, SIZE), Image.LANCZOS)


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    OUT.mkdir(parents=True, exist_ok=True)
    cut(Path(sys.argv[1])).save(OUT / f"{sys.argv[2]}.webp", "WEBP", quality=82, method=6)


if __name__ == "__main__":
    main()

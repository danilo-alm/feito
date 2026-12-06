# /// script
# dependencies = ["pillow", "numpy"]
# ///
"""Gera os ícones do app a partir do traço desenhado do Visto-F.

    uv run scripts/brand-icons.py                     # recompõe a partir de docs/brand/png/app-icon-mark.png
    uv run scripts/brand-icons.py --source ilustra.jpg  # extrai o traço creme de uma imagem nova antes

A placa verde é gerada aqui, com grão de semente fixa, para cada formato sair com a mesma textura.
Os ícones do Tauri saem depois com `pnpm --filter @feito/desktop tauri icon docs/brand/png/app-icon-1024.png`.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "docs/brand/png"
MARK = BRAND / "app-icon-mark.png"
GREEN = np.array([0x1E, 0x5B, 0x45], np.float32)
PAPER = (0xF6, 0xF4, 0xEF)
MASTER = 2048
# Largura do traço em relação à placa. No maskable, o traço cabe no círculo seguro de 80%.
MARK_WIDTH = 0.68
MASKABLE_WIDTH = 0.56
RADIUS = 0.21875  # 112 em 512, o mesmo raio dos ícones anteriores


def extract(source: Path) -> None:
    """Traço creme sobre a placa verde: o brilho vira opacidade e a cor fica sempre a do papel."""
    rgb = np.asarray(Image.open(source).convert("RGB")).astype(np.float32)
    light = rgb.mean(axis=2)
    alpha = np.clip((light - 110) / (235 - 110), 0, 1)
    ys, xs = np.nonzero(alpha > 0.02)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    layer = np.zeros((*alpha.shape, 4), np.uint8)
    layer[..., :3] = PAPER
    layer[..., 3] = (alpha * 255).round()
    BRAND.mkdir(parents=True, exist_ok=True)
    Image.fromarray(layer, "RGBA").crop(box).save(MARK, optimize=True)


def plate(rounded: bool) -> Image.Image:
    rng = np.random.default_rng(7)
    # Manchas largas e suaves, mais o grão fino do papel.
    blotch = Image.fromarray((rng.random((64, 64)) * 255).astype(np.uint8)).resize((MASTER, MASTER), Image.BICUBIC)
    blotch = np.asarray(blotch.filter(ImageFilter.GaussianBlur(40)), np.float32) / 255 - 0.5
    grain = rng.normal(0, 1, (MASTER, MASTER)).astype(np.float32)
    yy, xx = np.mgrid[0:MASTER, 0:MASTER].astype(np.float32) / MASTER
    light = 0.035 * (0.5 - (xx + yy) / 2)  # um pouco mais claro no alto, à esquerda
    shade = 1 + blotch * 0.10 + grain * 0.025 + light
    rgb = np.clip(GREEN[None, None, :] * shade[..., None], 0, 255).astype(np.uint8)
    image = Image.fromarray(rgb, "RGB").convert("RGBA")
    if rounded:
        scale = 4
        size = MASTER * scale
        mask = Image.new("L", (size, size), 0)
        from PIL import ImageDraw
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=round(size * RADIUS), fill=255)
        image.putalpha(mask.resize((MASTER, MASTER), Image.LANCZOS))
    return image


def compose(rounded: bool, width: float) -> Image.Image:
    image = plate(rounded)
    mark = Image.open(MARK)
    target = round(MASTER * width)
    mark = mark.resize((target, round(mark.height * target / mark.width)), Image.LANCZOS)
    layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
    layer.paste(mark, ((MASTER - mark.width) // 2, (MASTER - mark.height) // 2))
    if rounded:
        # O traço não passa da placa arredondada.
        layer.putalpha(Image.fromarray(np.minimum(np.asarray(layer.getchannel("A")), np.asarray(image.getchannel("A")))))
    image.alpha_composite(layer)
    return image


def save(image: Image.Image, path: Path, size: int, opaque: bool = False) -> None:
    out = image.resize((size, size), Image.LANCZOS)
    if opaque:
        out = out.convert("RGB")
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    if args.source:
        extract(args.source)
    rounded = compose(rounded=True, width=MARK_WIDTH)
    full = compose(rounded=False, width=MARK_WIDTH)
    maskable = compose(rounded=False, width=MASKABLE_WIDTH)
    save(rounded, BRAND / "app-icon-1024.png", 1024)
    save(maskable, BRAND / "app-icon-1024-maskable.png", 1024, opaque=True)
    public = ROOT / "apps/web/public/pwa"
    save(rounded, public / "icon-192.png", 192)
    save(rounded, public / "icon-512.png", 512)
    save(maskable, public / "maskable-512.png", 512, opaque=True)
    # O iOS arredonda os cantos sozinho, então a placa ocupa a imagem inteira.
    save(full, public.parent / "apple-icon.png", 180, opaque=True)


if __name__ == "__main__":
    main()

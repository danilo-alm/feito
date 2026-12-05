import { describe, expect, it } from "vitest";
import {
  actualScale, clampView, FIT_VIEW, fitSize, maxScale, stepScale, wheelFactor, zoomAround, type ZoomBox,
} from "@feito/ui/components/photo-zoom";

// Área de 800x600 com uma foto de 4000x2000: inteira, ocupa 800x400.
const box: ZoomBox = { width: 800, height: 600, naturalWidth: 4000, naturalHeight: 2000 };

describe("photo zoom", () => {
  it("fits the photo like object-fit: contain", () => {
    expect(fitSize(box)).toEqual({ width: 800, height: 400 });
    expect(fitSize({ ...box, naturalWidth: 1000, naturalHeight: 2000 })).toEqual({ width: 300, height: 600 });
  });

  it("allows at least 4x and twice the actual size", () => {
    expect(actualScale(box)).toBe(5);
    expect(maxScale(box)).toBe(10);
    expect(maxScale({ ...box, naturalWidth: 400, naturalHeight: 200 })).toBe(4);
  });

  it("keeps the point under the cursor still", () => {
    const point = { x: 200, y: -100 };
    const next = zoomAround(FIT_VIEW, 2, point, box);
    expect(next.scale).toBe(2);
    // Antes: o ponto estava a (200, -100) do centro da foto. Depois: a (400, -200), deslocado de volta.
    expect(next.x).toBe(-200);
    expect(next.y).toBe(100);
  });

  it("never lets the photo leave the area or zoom below the fit", () => {
    expect(clampView({ scale: 2, x: 5000, y: -5000 }, box)).toEqual({ scale: 2, x: 400, y: -100 });
    expect(clampView({ scale: 0.3, x: 50, y: 50 }, box)).toEqual(FIT_VIEW);
    expect(zoomAround({ scale: 3, x: 100, y: 0 }, 50, { x: 0, y: 0 }, box).scale).toBe(10);
  });

  it("steps back to the fit near it and keeps mouse wheels from jumping", () => {
    expect(stepScale(1, 1)).toBe(1.5);
    expect(stepScale(1.5, -1)).toBe(1);
    expect(stepScale(1.55, -1)).toBe(1);
    expect(wheelFactor(100, 0)).toBeCloseTo(wheelFactor(50, 0));
    expect(wheelFactor(-4, 0)).toBeGreaterThan(1);
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(48, 0));
  });
});

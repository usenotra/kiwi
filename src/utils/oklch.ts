import type { PaperColor } from "../types/paper-scene.js";
import type { RGBA } from "../types/scene.js";

function linear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function rgbaToPaperColor(rgba: RGBA): PaperColor {
  const [r, g, b] = [linear(rgba[0]), linear(rgba[1]), linear(rgba[2])];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.hypot(a, bb);
  let hue = (Math.atan2(bb, a) * 180) / Math.PI;
  if (hue < 0) {
    hue += 360;
  }
  const value: PaperColor["value"] = {
    mode: "oklch",
    l: Math.round(lightness * 1e5) / 1e5,
    c: chroma < 1e-4 ? 0 : Math.round(chroma * 1e5) / 1e5,
    h: chroma < 1e-4 ? 0 : Math.round(hue * 1e3) / 1e3,
  };
  if (rgba[3] < 1) {
    value.alpha = Math.round(rgba[3] * 1e4) / 1e4;
  }
  return { value, mode: "hex" };
}

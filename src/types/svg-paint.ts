import type { GradientSpec, ImageLayer } from "./css-paint.js";

export interface SvgPaint {
  color: string | null;
  gradient?: GradientSpec;
  image?: ImageLayer;
}

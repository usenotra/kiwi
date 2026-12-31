import type { ClipBounds } from "./svg-clip.js";

export interface SvgPaintRaster {
  paintEl: Element;
  shape: SVGGraphicsElement;
  bounds: ClipBounds;
}

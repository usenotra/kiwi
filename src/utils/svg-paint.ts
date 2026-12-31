import type { Affine, ClipBounds } from "../types/svg-clip.js";
import type { SvgPaint } from "../types/svg-paint.js";
import {
  flatGradientColor,
  needsRasterGradient,
  svgGradientSpec,
  svgPaintFallback,
  svgPaintRef,
} from "./svg-gradient.js";
import { svgPaintImage, svgPatternColor } from "./svg-pattern.js";

export function resolveSvgPaint(
  value: string,
  shape: SVGGraphicsElement,
  ctm: Affine,
  bounds?: ClipBounds | null
): SvgPaint {
  const paint = value.trim();
  if (!paint || paint === "none") {
    return { color: null };
  }
  if (!paint.startsWith("url(")) {
    return { color: paint };
  }
  const fallback = svgPaintFallback(paint);
  const ref = svgPaintRef(paint, shape);
  if (!ref) {
    return { color: fallback };
  }
  if (ref.tagName.toLowerCase() === "pattern") {
    return {
      color: fallback ?? svgPatternColor(ref),
      image: bounds
        ? (svgPaintImage({ paintEl: ref, shape, bounds }, ctm) ?? undefined)
        : undefined,
    };
  }
  const gradient = svgGradientSpec(ref, shape, ctm);
  if (!gradient) {
    return { color: fallback };
  }
  const flat = flatGradientColor(gradient);
  if (flat) {
    const [r, g, b, a] = flat;
    return { color: `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a})` };
  }
  return {
    color: null,
    gradient,
    image:
      bounds && needsRasterGradient(ref)
        ? (svgPaintImage({ paintEl: ref, shape, bounds }, ctm) ?? undefined)
        : undefined,
  };
}

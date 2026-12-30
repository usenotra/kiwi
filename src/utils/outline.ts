import type { ElementOutline } from "../types/dom-to-scene.js";
import { parseColor } from "./css-color.js";

export function outlineOf(style: CSSStyleDeclaration): ElementOutline | undefined {
  const width = Number.parseFloat(style.outlineWidth) || 0;
  const color = parseColor(style.outlineColor);
  if (width <= 0 || style.outlineStyle === "none" || !color || color[3] <= 0) {
    return undefined;
  }
  return {
    width,
    color: style.outlineColor,
    kind: style.outlineStyle === "auto" ? "solid" : style.outlineStyle,
    offset: Number.parseFloat(style.outlineOffset) || 0,
  };
}

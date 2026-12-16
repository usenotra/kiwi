import type { Font } from "opentype.js";

import {
  CSS_GENERIC_FONTS,
  FONT_PROBE_BASES,
  FONT_PROBE_SIZE,
  FONT_PROBE_TEXT,
  METRIC_COMPATIBLE_FONTS,
} from "../constants/font-family.js";
import type { FontFaces } from "../types/font-family.js";

const availability = new Map<string, boolean>();
let probe: CanvasRenderingContext2D | null = null;

function splitFamilies(fontFamily: string): string[] {
  return fontFamily
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function cssFamily(family: string): string {
  return CSS_GENERIC_FONTS.has(family.toLowerCase()) ? family : `"${family}"`;
}

function probeWidth(ctx: CanvasRenderingContext2D, stack: string): number {
  ctx.font = `${FONT_PROBE_SIZE}px ${stack}`;
  return ctx.measureText(FONT_PROBE_TEXT).width;
}

export function isFontAvailable(family: string): boolean {
  const key = family.toLowerCase();
  const cached = availability.get(key);
  if (cached !== undefined) {
    return cached;
  }
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) {
    return true;
  }
  const ctx = probe;
  const name = cssFamily(family);
  const available = FONT_PROBE_BASES.some(
    (base) => probeWidth(ctx, `${name}, ${base}`) !== probeWidth(ctx, base)
  );
  if (document.fonts.status === "loaded") {
    availability.set(key, available);
  }
  return available;
}

export function renderedFontStack(fontFamily: string): string {
  const families = splitFamilies(fontFamily);
  const index = families.findIndex(isFontAvailable);
  if (index < 0) {
    return "serif";
  }
  return families.slice(index).map(cssFamily).join(", ");
}

export function pickAvailableFont(fontFamily: string): string {
  for (const family of splitFamilies(fontFamily)) {
    if (CSS_GENERIC_FONTS.has(family.toLowerCase())) {
      continue;
    }
    if (isFontAvailable(family)) {
      return METRIC_COMPATIBLE_FONTS[family.toLowerCase()] ?? family;
    }
  }
  return "Inter";
}

function faceWeight(font: Font): number {
  return font.tables.os2?.usWeightClass ?? 400;
}

function faceItalic(font: Font): boolean {
  const selection = font.tables.os2?.fsSelection ?? 0;
  return (selection & 1) === 1;
}

export function pickFontFace(
  faces: FontFaces,
  families: string[],
  fontWeight: number,
  italic: boolean
): Font | null {
  for (const family of families) {
    const list = faces.get(family.trim().replace(/^["']|["']$/g, "").toLowerCase());
    if (!list) {
      continue;
    }
    const ranked = [...list].sort(
      (a, b) =>
        Number(faceItalic(a) !== italic) - Number(faceItalic(b) !== italic) ||
        Math.abs(faceWeight(a) - fontWeight) - Math.abs(faceWeight(b) - fontWeight)
    );
    return ranked[0] ?? null;
  }
  return null;
}

export function isItalicFace(font: Font): boolean {
  return faceItalic(font);
}

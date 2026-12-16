import { dropShadowEffect } from "../builders/scene-builder.js";
import {
  ANGLE_RE,
  DEG_PER_UNIT,
  RADIAL_SIZE_KEYWORDS,
  SIDE_ANGLES,
} from "../constants/css-paint.js";
import type {
  GradientColorStop,
  GradientSpec,
  ImageAsset,
  PaintBox,
  PaintLayer,
} from "../types/css-paint.js";
import type {
  FigmaEffect,
  GradientPaint,
  ImagePaint,
  Paint,
  RGBA,
} from "../types/scene.js";
import type { Affine } from "../types/svg-clip.js";
import type { PathPoint } from "../types/svg-path.js";
import { invertAffine, multiplyAffine } from "./affine.js";
import { parseColor } from "./css-color.js";

export function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
    }
    const isSeparator =
      depth === 0 &&
      (separator === " " ? /\s/.test(char) : char === separator);
    if (isSeparator) {
      if (current.trim()) {
        parts.push(current.trim());
      }
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

function functionArgs(value: string, name: string): string | null {
  const trimmed = value.trim();
  const prefix = `${name}(`;
  if (!(trimmed.toLowerCase().startsWith(prefix) && trimmed.endsWith(")"))) {
    return null;
  }
  return trimmed.slice(prefix.length, -1);
}

function parseAngle(token: string): number | null {
  const match = ANGLE_RE.exec(token.trim());
  if (!(match?.[1] && match[2])) {
    return null;
  }
  return Number.parseFloat(match[1]) * (DEG_PER_UNIT[match[2].toLowerCase()] ?? 1);
}

function parseLengthOrPercent(token: string, basis: number): number | null {
  const trimmed = token.trim();
  const value = Number.parseFloat(trimmed);
  if (!Number.isFinite(value)) {
    return null;
  }
  if (trimmed.endsWith("%")) {
    return (value / 100) * basis;
  }
  if (trimmed.endsWith("px") || /^-?[\d.]+$/.test(trimmed)) {
    return value;
  }
  return null;
}

function parseStops(
  parts: string[],
  lineLength: number
): GradientColorStop[] | null {
  const raw: Array<{ color: RGBA; position: number | null }> = [];
  for (const part of parts) {
    const tokens = splitTopLevel(part, " ");
    const positions: number[] = [];
    while (tokens.length > 1) {
      const last = tokens.at(-1) ?? "";
      const pos = parseLengthOrPercent(last, lineLength);
      if (pos === null) {
        break;
      }
      positions.unshift(lineLength > 0 ? pos / lineLength : 0);
      tokens.pop();
    }
    const color = parseColor(tokens.join(" "));
    if (!color) {
      if (tokens.length === 1 && positions.length === 0) {
        continue;
      }
      return null;
    }
    if (positions.length === 0) {
      raw.push({ color, position: null });
    } else {
      for (const position of positions) {
        raw.push({ color, position });
      }
    }
  }
  if (raw.length === 0) {
    return null;
  }
  const first = raw[0];
  const last = raw.at(-1);
  if (first && first.position === null) {
    first.position = 0;
  }
  if (last && last.position === null) {
    last.position = 1;
  }
  let maxSoFar = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const stop = raw[i];
    if (!stop || stop.position === null) {
      continue;
    }
    stop.position = Math.max(stop.position, maxSoFar);
    maxSoFar = stop.position;
  }
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i]?.position !== null) {
      continue;
    }
    let j = i;
    while (j < raw.length && raw[j]?.position === null) {
      j += 1;
    }
    const before = raw[i - 1]?.position ?? 0;
    const after = raw[j]?.position ?? 1;
    const gaps = j - i + 1;
    for (let k = i; k < j; k += 1) {
      const stop = raw[k];
      if (stop) {
        stop.position = before + ((after - before) * (k - i + 1)) / gaps;
      }
    }
  }
  return raw.map((stop) => ({
    color: stop.color,
    position: Math.max(0, Math.min(1, stop.position ?? 0)),
  }));
}

function translateAffine(x: number, y: number): Affine {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function linearDirection(
  first: string,
  width: number,
  height: number
): { dir: PathPoint; consumed: boolean } {
  const angle = parseAngle(first);
  if (angle !== null) {
    const rad = (angle * Math.PI) / 180;
    return { dir: { x: Math.sin(rad), y: -Math.cos(rad) }, consumed: true };
  }
  const words = first.trim().toLowerCase().split(/\s+/);
  if (words[0] !== "to") {
    return { dir: { x: 0, y: 1 }, consumed: false };
  }
  const sides = words.slice(1);
  if (sides.length === 1) {
    const side = SIDE_ANGLES[sides[0] ?? "bottom"] ?? 180;
    const rad = (side * Math.PI) / 180;
    return { dir: { x: Math.sin(rad), y: -Math.cos(rad) }, consumed: true };
  }
  const sx = sides.includes("right") ? 1 : -1;
  const sy = sides.includes("bottom") ? 1 : -1;
  const len = Math.hypot(width, height) || 1;
  return { dir: { x: (sx * height) / len, y: (sy * width) / len }, consumed: true };
}

function parseLinearGradient(
  args: string,
  box: PaintBox
): GradientSpec | null {
  const parts = splitTopLevel(args, ",");
  const first = parts[0];
  if (!first) {
    return null;
  }
  const { dir, consumed } = linearDirection(first, box.width, box.height);
  const length =
    Math.abs(box.width * dir.x) + Math.abs(box.height * dir.y) || 1;
  const cx = box.width / 2;
  const cy = box.height / 2;
  const stops = parseStops(consumed ? parts.slice(1) : parts, length);
  if (!stops) {
    return null;
  }
  return {
    geometry: {
      kind: "linear",
      start: { x: cx - (dir.x * length) / 2, y: cy - (dir.y * length) / 2 },
      end: { x: cx + (dir.x * length) / 2, y: cy + (dir.y * length) / 2 },
    },
    toScreen: translateAffine(box.x, box.y),
    stops,
  };
}

function parsePosition(
  tokens: string[],
  width: number,
  height: number
): PathPoint {
  const keyword = (t: string, size: number): number | null => {
    switch (t) {
      case "left":
      case "top":
        return 0;
      case "center":
        return size / 2;
      case "right":
      case "bottom":
        return size;
      default:
        return null;
    }
  };
  let x = width / 2;
  let y = height / 2;
  const [a, b] = tokens;
  if (a) {
    if (a === "top" || a === "bottom") {
      y = keyword(a, height) ?? y;
      if (b) {
        x = keyword(b, width) ?? parseLengthOrPercent(b, width) ?? x;
      }
      return { x, y };
    }
    x = keyword(a, width) ?? parseLengthOrPercent(a, width) ?? x;
  }
  if (b) {
    y = keyword(b, height) ?? parseLengthOrPercent(b, height) ?? y;
  }
  return { x, y };
}

function radialRadii(
  shape: "circle" | "ellipse",
  size: string,
  explicit: number[],
  center: PathPoint,
  width: number,
  height: number
): { rx: number; ry: number } {
  if (explicit.length > 0) {
    const rx = explicit[0] ?? 0;
    return { rx, ry: shape === "circle" ? rx : (explicit[1] ?? rx) };
  }
  const dx = [center.x, width - center.x].map(Math.abs);
  const dy = [center.y, height - center.y].map(Math.abs);
  const closestX = Math.min(...dx);
  const closestY = Math.min(...dy);
  const farthestX = Math.max(...dx);
  const farthestY = Math.max(...dy);
  switch (size) {
    case "closest-side":
      return shape === "circle"
        ? { rx: Math.min(closestX, closestY), ry: Math.min(closestX, closestY) }
        : { rx: closestX, ry: closestY };
    case "farthest-side":
      return shape === "circle"
        ? {
            rx: Math.max(farthestX, farthestY),
            ry: Math.max(farthestX, farthestY),
          }
        : { rx: farthestX, ry: farthestY };
    case "closest-corner": {
      if (shape === "circle") {
        const r = Math.hypot(closestX, closestY);
        return { rx: r, ry: r };
      }
      return { rx: closestX * Math.SQRT2, ry: closestY * Math.SQRT2 };
    }
    default: {
      if (shape === "circle") {
        const r = Math.hypot(farthestX, farthestY);
        return { rx: r, ry: r };
      }
      return { rx: farthestX * Math.SQRT2, ry: farthestY * Math.SQRT2 };
    }
  }
}

function parseRadialGradient(
  args: string,
  box: PaintBox
): GradientSpec | null {
  const parts = splitTopLevel(args, ",");
  const first = parts[0];
  if (!first) {
    return null;
  }
  const firstIsStop = parseColor(splitTopLevel(first, " ")[0] ?? "") !== null;
  let shape: "circle" | "ellipse" = "ellipse";
  let size = "farthest-corner";
  const explicit: number[] = [];
  let center: PathPoint = { x: box.width / 2, y: box.height / 2 };
  if (!firstIsStop) {
    const tokens = splitTopLevel(first.toLowerCase(), " ");
    const atIndex = tokens.indexOf("at");
    const shapeTokens = atIndex >= 0 ? tokens.slice(0, atIndex) : tokens;
    const positionTokens = atIndex >= 0 ? tokens.slice(atIndex + 1) : [];
    for (const token of shapeTokens) {
      if (token === "circle" || token === "ellipse") {
        shape = token;
      } else if (RADIAL_SIZE_KEYWORDS.has(token)) {
        size = token;
      } else {
        const basis = explicit.length === 0 ? box.width : box.height;
        const length = parseLengthOrPercent(token, basis);
        if (length !== null) {
          explicit.push(length);
        }
      }
    }
    if (explicit.length === 1 && !shapeTokens.includes("ellipse")) {
      shape = "circle";
    }
    center = parsePosition(positionTokens, box.width, box.height);
  }
  const { rx, ry } = radialRadii(
    shape,
    size,
    explicit,
    center,
    box.width,
    box.height
  );
  const stops = parseStops(firstIsStop ? parts : parts.slice(1), rx || 1);
  if (!stops || rx <= 0 || ry <= 0) {
    return null;
  }
  return {
    geometry: { kind: "radial", center, rx, ry },
    toScreen: translateAffine(box.x, box.y),
    stops,
  };
}

export function parseCssGradient(
  value: string,
  box: PaintBox
): GradientSpec | null {
  for (const name of ["linear-gradient", "repeating-linear-gradient"]) {
    const args = functionArgs(value, name);
    if (args !== null) {
      return parseLinearGradient(args, box);
    }
  }
  for (const name of ["radial-gradient", "repeating-radial-gradient"]) {
    const args = functionArgs(value, name);
    if (args !== null) {
      return parseRadialGradient(args, box);
    }
  }
  return null;
}

export function parseCssUrl(value: string): string | null {
  const args = functionArgs(value, "url");
  if (args === null) {
    return null;
  }
  return args.trim().replace(/^["']|["']$/g, "");
}

function backgroundScaleMode(size: string): string {
  const normalized = size.trim().toLowerCase();
  if (normalized === "cover") {
    return "FILL";
  }
  if (normalized === "contain") {
    return "FIT";
  }
  if (normalized === "100% 100%") {
    return "STRETCH";
  }
  return "FILL";
}

export function cssBackgroundLayers(
  style: CSSStyleDeclaration,
  box: PaintBox
): PaintLayer[] {
  const layers: PaintLayer[] = [];
  const color = parseColor(style.backgroundColor);
  if (color && color[3] > 0) {
    layers.push({ kind: "solid", color });
  }
  const images = splitTopLevel(style.backgroundImage, ",");
  const sizes = splitTopLevel(style.backgroundSize, ",");
  const top: PaintLayer[] = [];
  images.forEach((image, index) => {
    if (image === "none") {
      return;
    }
    const gradient = parseCssGradient(image, {
      x: 0,
      y: 0,
      width: box.width,
      height: box.height,
    });
    if (gradient) {
      gradient.toScreen = translateAffine(box.x, box.y);
      top.push({ kind: "gradient", spec: gradient });
      return;
    }
    const url = parseCssUrl(image);
    if (url) {
      top.push({
        kind: "image",
        image: {
          url,
          scaleMode: backgroundScaleMode(
            sizes[index] ?? sizes[0] ?? "auto"
          ),
        },
      });
    }
  });
  return [...layers, ...top.reverse()];
}

function toFigmaTransform(m: Affine) {
  return { m00: m.a, m01: m.c, m02: m.e, m10: m.b, m11: m.d, m12: m.f };
}

export function gradientPaint(
  spec: GradientSpec,
  box: PaintBox,
  opacity = 1
): GradientPaint | null {
  const toGradient = invertAffine(spec.toScreen);
  if (!toGradient || box.width <= 0 || box.height <= 0) {
    return null;
  }
  const nodeToScreen: Affine = {
    a: box.width,
    b: 0,
    c: 0,
    d: box.height,
    e: box.x,
    f: box.y,
  };
  const nodeToGradient = multiplyAffine(toGradient, nodeToScreen);
  let param: Affine;
  const g = spec.geometry;
  if (g.kind === "linear") {
    const dx = g.end.x - g.start.x;
    const dy = g.end.y - g.start.y;
    const len2 = dx * dx + dy * dy;
    if (len2 <= 1e-12) {
      return null;
    }
    param = {
      a: dx / len2,
      c: dy / len2,
      e: -(g.start.x * dx + g.start.y * dy) / len2,
      b: -dy / len2,
      d: dx / len2,
      f: 0.5 - (g.start.x * -dy + g.start.y * dx) / len2,
    };
  } else {
    if (g.rx <= 0 || g.ry <= 0) {
      return null;
    }
    param = {
      a: 1 / (2 * g.rx),
      c: 0,
      e: 0.5 - g.center.x / (2 * g.rx),
      b: 0,
      d: 1 / (2 * g.ry),
      f: 0.5 - g.center.y / (2 * g.ry),
    };
  }
  return {
    type: g.kind === "linear" ? "GRADIENT_LINEAR" : "GRADIENT_RADIAL",
    stops: spec.stops.map((stop) => ({
      color: {
        r: stop.color[0],
        g: stop.color[1],
        b: stop.color[2],
        a: stop.color[3],
      },
      position: stop.position,
    })),
    transform: toFigmaTransform(multiplyAffine(param, nodeToGradient)),
    opacity: Math.max(0, Math.min(1, opacity)),
    visible: true,
    blendMode: "NORMAL",
  };
}

export function imagePaint(
  asset: ImageAsset,
  scaleMode: string,
  opacity = 1
): ImagePaint {
  const ref = { hash: asset.hash, name: "" };
  return {
    type: "IMAGE",
    image: ref,
    imageThumbnail: ref,
    imageScaleMode: scaleMode,
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    originalImageWidth: asset.width,
    originalImageHeight: asset.height,
    opacity: Math.max(0, Math.min(1, opacity)),
    visible: true,
    blendMode: "NORMAL",
  };
}

export function layerPaint(
  layer: PaintLayer,
  box: PaintBox,
  images: Map<string, ImageAsset>
): Paint | null {
  if (layer.kind === "solid") {
    const [r, g, b, a] = layer.color;
    return {
      type: "SOLID",
      color: { r, g, b, a: 1 },
      opacity: a,
      visible: true,
      blendMode: "NORMAL",
    };
  }
  if (layer.kind === "gradient") {
    return gradientPaint(layer.spec, box);
  }
  const asset = images.get(layer.image.url);
  return asset ? imagePaint(asset, layer.image.scaleMode) : null;
}

export function parseBoxShadow(value: string): FigmaEffect[] {
  if (!value || value === "none") {
    return [];
  }
  const effects: FigmaEffect[] = [];
  for (const shadow of splitTopLevel(value, ",")) {
    const tokens = splitTopLevel(shadow, " ");
    let inset = false;
    let color: RGBA | null = null;
    const lengths: number[] = [];
    for (const token of tokens) {
      if (token.toLowerCase() === "inset") {
        inset = true;
        continue;
      }
      const length = parseLengthOrPercent(token, 0);
      if (length !== null && !token.endsWith("%")) {
        lengths.push(length);
        continue;
      }
      color = parseColor(token) ?? color;
    }
    const [dx = 0, dy = 0, blur = 0, spread = 0] = lengths;
    const rgba = color ?? [0, 0, 0, 1];
    if (rgba[3] <= 0) {
      continue;
    }
    const effect = dropShadowEffect({ dx, dy, blur, color: rgba });
    effect.spread = spread;
    if (inset) {
      effect.type = "INNER_SHADOW";
      effect.showShadowBehindNode = true;
    }
    effects.push(effect);
  }
  return effects.reverse();
}

export function backgroundBlurEffect(value: string): FigmaEffect[] {
  const match = /blur\(\s*([\d.]+)px\s*\)/i.exec(value || "");
  const radius = match?.[1] ? Number.parseFloat(match[1]) : 0;
  return radius > 0
    ? [{ type: "BACKGROUND_BLUR", visible: true, radius: radius * 2 }]
    : [];
}

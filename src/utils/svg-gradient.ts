import type { GradientColorStop, GradientSpec } from "../types/css-paint.js";
import type { RGBA } from "../types/scene.js";
import type { Affine } from "../types/svg-clip.js";
import { multiplyAffine, parseSvgTransformAttr } from "./affine.js";
import { parseColor } from "./css-color.js";

const MAX_HREF_DEPTH = 8;

export function svgElementById(id: string, from: Element): Element | null {
  const root = from.getRootNode();
  const scoped = root instanceof DocumentFragment ? root.getElementById(id) : null;
  return scoped ?? from.ownerDocument.getElementById(id);
}

function hrefTarget(el: Element): Element | null {
  const href = el.getAttribute("href") ?? el.getAttribute("xlink:href");
  const id = href?.trim().replace(/^#/, "");
  if (!id) {
    return null;
  }
  return svgElementById(id, el);
}

export function svgPaintChain(el: Element): Element[] {
  const chain: Element[] = [el];
  let current: Element | null = el;
  for (let i = 0; i < MAX_HREF_DEPTH && current; i += 1) {
    current = hrefTarget(current);
    if (current) {
      chain.push(current);
    }
  }
  return chain;
}

function chainAttr(chain: Element[], name: string): string | null {
  for (const el of chain) {
    const value = el.getAttribute(name);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

function coordinate(
  value: string | null,
  fallback: number,
  boundingBox: boolean,
  basis: number
): number {
  if (value === null || value.trim() === "") {
    return boundingBox ? fallback : fallback * basis;
  }
  const trimmed = value.trim();
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed)) {
    return boundingBox ? fallback : fallback * basis;
  }
  if (trimmed.endsWith("%")) {
    return boundingBox ? parsed / 100 : (parsed / 100) * basis;
  }
  return parsed;
}

function gradientStops(chain: Element[]): GradientColorStop[] {
  const owner = chain.find((el) => el.querySelector("stop"));
  if (!owner) {
    return [];
  }
  const stops: GradientColorStop[] = [];
  let last = 0;
  for (const stop of Array.from(owner.children)) {
    if (stop.tagName.toLowerCase() !== "stop") {
      continue;
    }
    const style = getComputedStyle(stop);
    const color = parseColor(style.getPropertyValue("stop-color")) ?? [0, 0, 0, 1];
    const opacity = Number.parseFloat(style.getPropertyValue("stop-opacity"));
    const offsetRaw = stop.getAttribute("offset") ?? "0";
    const offsetValue = Number.parseFloat(offsetRaw);
    const offset = Number.isFinite(offsetValue)
      ? offsetRaw.trim().endsWith("%")
        ? offsetValue / 100
        : offsetValue
      : 0;
    last = Math.max(last, Math.max(0, Math.min(1, offset)));
    stops.push({
      color: [
        color[0],
        color[1],
        color[2],
        color[3] * (Number.isFinite(opacity) ? opacity : 1),
      ],
      position: last,
    });
  }
  return stops;
}

function viewportSize(shape: SVGGraphicsElement): { width: number; height: number } {
  const svg = shape.ownerSVGElement;
  const viewBox = svg?.viewBox?.baseVal;
  if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
    return { width: viewBox.width, height: viewBox.height };
  }
  const rect = svg?.getBoundingClientRect();
  return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
}

export function svgGradientSpec(
  gradientEl: Element,
  shape: SVGGraphicsElement,
  ctm: Affine
): GradientSpec | null {
  const tag = gradientEl.tagName.toLowerCase();
  if (tag !== "lineargradient" && tag !== "radialgradient") {
    return null;
  }
  const chain = svgPaintChain(gradientEl);
  const stops = gradientStops(chain);
  if (stops.length === 0) {
    return null;
  }
  const boundingBox = chainAttr(chain, "gradientUnits") !== "userSpaceOnUse";
  let unitSpace: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  if (boundingBox) {
    const bbox = shape.getBBox();
    if (bbox.width <= 0 || bbox.height <= 0) {
      return null;
    }
    unitSpace = {
      a: bbox.width || 1,
      b: 0,
      c: 0,
      d: bbox.height || 1,
      e: bbox.x,
      f: bbox.y,
    };
  }
  const gradientTransform = parseSvgTransformAttr(
    chainAttr(chain, "gradientTransform")
  );
  const toScreen = multiplyAffine(
    multiplyAffine(ctm, unitSpace),
    gradientTransform
  );
  const viewport = viewportSize(shape);
  const diagonal = Math.hypot(viewport.width, viewport.height) / Math.SQRT2;
  if (tag === "lineargradient") {
    return {
      geometry: {
        kind: "linear",
        start: {
          x: coordinate(chainAttr(chain, "x1"), 0, boundingBox, viewport.width),
          y: coordinate(chainAttr(chain, "y1"), 0, boundingBox, viewport.height),
        },
        end: {
          x: coordinate(chainAttr(chain, "x2"), 1, boundingBox, viewport.width),
          y: coordinate(chainAttr(chain, "y2"), 0, boundingBox, viewport.height),
        },
      },
      toScreen,
      stops,
    };
  }
  const r = coordinate(chainAttr(chain, "r"), 0.5, boundingBox, diagonal);
  return {
    geometry: {
      kind: "radial",
      center: {
        x: coordinate(chainAttr(chain, "cx"), 0.5, boundingBox, viewport.width),
        y: coordinate(chainAttr(chain, "cy"), 0.5, boundingBox, viewport.height),
      },
      rx: r,
      ry: r,
    },
    toScreen,
    stops,
  };
}

export function svgPaintRef(
  value: string,
  shape: SVGGraphicsElement
): Element | null {
  const match = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/i.exec(value);
  const id = match?.[1];
  if (!id) {
    return null;
  }
  return svgElementById(id, shape);
}

export function flatGradientColor(spec: GradientSpec): RGBA | null {
  const { geometry, stops } = spec;
  const last = stops.at(-1);
  const flat =
    stops.length === 1 ||
    (geometry.kind === "linear"
      ? geometry.start.x === geometry.end.x && geometry.start.y === geometry.end.y
      : geometry.rx <= 0);
  return flat && last ? last.color : null;
}

export function needsRasterGradient(gradientEl: Element): boolean {
  const chain = svgPaintChain(gradientEl);
  const spread = chainAttr(chain, "spreadMethod")?.trim();
  if (spread === "reflect" || spread === "repeat") {
    return true;
  }
  return (["x", "y"] as const).some((axis) => {
    const focal = chainAttr(chain, `f${axis}`);
    return focal !== null && focal.trim() !== (chainAttr(chain, `c${axis}`) ?? "50%").trim();
  });
}

export function svgPaintFallback(value: string): string | null {
  const rest = value.replace(/url\([^)]*\)/i, "").trim();
  return rest && rest !== "none" ? rest : null;
}

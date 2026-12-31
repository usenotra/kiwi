import { SVG_NS } from "../constants/dom-to-scene.js";
import { SVG_PAINT_SHAPES } from "../constants/svg-pattern.js";
import type { ImageLayer } from "../types/css-paint.js";
import type { Affine } from "../types/svg-clip.js";
import type { SvgPaintRaster } from "../types/svg-pattern.js";
import { parseColor } from "./css-color.js";
import { svgElementById, svgPaintChain } from "./svg-gradient.js";
import { inlineProps } from "./svg-markup.js";

const URL_REF_RE = /url\(\s*["']?[^"')]*#([^"')]+)["']?\s*\)/g;

function referencedIds(el: Element): string[] {
  const ids: string[] = [];
  for (const node of [el, ...Array.from(el.querySelectorAll("*"))]) {
    for (const attr of Array.from(node.attributes)) {
      if (attr.localName === "href" && attr.value.trim().startsWith("#")) {
        ids.push(attr.value.trim().slice(1));
      }
      for (const [, id] of attr.value.matchAll(URL_REF_RE)) {
        if (id) {
          ids.push(id);
        }
      }
    }
  }
  return ids;
}

function standaloneClone(source: Element): Element | null {
  const clone = source.cloneNode(true);
  if (!(clone instanceof Element)) {
    return null;
  }
  const targets = [clone, ...Array.from(clone.querySelectorAll("*"))];
  [source, ...Array.from(source.querySelectorAll("*"))].forEach((el, i) => {
    const target = targets[i];
    if (!target) {
      return;
    }
    inlineProps(el, target, source);
    if (getComputedStyle(el).display === "none" && el !== source) {
      target.setAttribute("display", "none");
    }
    target.removeAttribute("class");
    target.removeAttribute("style");
  });
  for (const removed of clone.querySelectorAll("script, foreignObject")) {
    removed.remove();
  }
  return clone;
}

function externalImages(root: Element): string[] {
  const urls: string[] = [];
  for (const image of root.querySelectorAll("image, feImage")) {
    const href = image.getAttribute("href") ?? image.getAttribute("xlink:href");
    if (!href || href.startsWith("data:") || href.startsWith("#")) {
      continue;
    }
    try {
      const url = new URL(href, document.baseURI).href;
      image.removeAttribute("xlink:href");
      image.setAttribute("href", url);
      urls.push(url);
    } catch {
      image.remove();
    }
  }
  return [...new Set(urls)];
}

export function svgPaintImage(
  { paintEl, shape, bounds }: SvgPaintRaster,
  ctm: Affine
): ImageLayer | null {
  const box = shape.getBBox();
  if (box.width <= 0 || box.height <= 0 || !paintEl.id) {
    return null;
  }
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const doc = shape.ownerDocument;
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `${bounds.minX} ${bounds.minY} ${width} ${height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  const defs = doc.createElementNS(SVG_NS, "defs");
  const queue = [paintEl.id];
  const seen = new Set<string>();
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const source = svgElementById(id, shape);
    const clone = source ? standaloneClone(source) : null;
    if (clone) {
      defs.append(clone);
      queue.push(...referencedIds(clone));
    }
  }
  const rect = doc.createElementNS(SVG_NS, "rect");
  for (const name of ["x", "y", "width", "height"] as const) {
    rect.setAttribute(name, String(box[name]));
  }
  rect.setAttribute("fill", `url(#${paintEl.id})`);
  rect.setAttribute(
    "transform",
    `matrix(${ctm.a} ${ctm.b} ${ctm.c} ${ctm.d} ${ctm.e} ${ctm.f})`
  );
  svg.append(defs, rect);
  const embeds = externalImages(svg);
  const markup = new XMLSerializer().serializeToString(svg);
  return {
    url: `data:image/svg+xml,${encodeURIComponent(markup)}`,
    scaleMode: "STRETCH",
    markup,
    embeds,
  };
}

export function svgPatternColor(pattern: Element): string | null {
  const owner = svgPaintChain(pattern).find((el) => el.childElementCount > 0);
  let color: string | null = null;
  for (const el of owner?.querySelectorAll(SVG_PAINT_SHAPES) ?? []) {
    const style = getComputedStyle(el);
    for (const value of [style.fill, style.stroke]) {
      const rgba = value === "none" ? null : parseColor(value);
      if (rgba && rgba[3] > 0) {
        color = value;
      }
    }
  }
  return color;
}

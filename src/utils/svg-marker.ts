import {
  SVG_MARKER_DEFAULT_SIZE,
  SVG_MARKER_EPSILON,
  SVG_MARKER_SHAPES,
  SVG_MARKER_STYLE_PROPS,
  SVG_NS,
} from "../constants/dom-to-scene.js";
import type {
  SvgMarkerDirection,
  SvgMarkerSlot,
  SvgMarkerVertex,
} from "../types/svg-marker.js";
import type { PathPoint, PathSubpath } from "../types/svg-path.js";
import { svgPrimitiveAttrs, svgPrimitiveToSubpaths } from "./svg-primitive.js";

function nonZero(dx: number, dy: number): boolean {
  return Math.abs(dx) > SVG_MARKER_EPSILON || Math.abs(dy) > SVG_MARKER_EPSILON;
}

function outgoing(from: PathPoint, to: PathPoint): SvgMarkerDirection {
  for (const handle of [to.c1, to.c2]) {
    if (handle && nonZero(handle.x - from.x, handle.y - from.y)) {
      return { x: handle.x - from.x, y: handle.y - from.y };
    }
  }
  return { x: to.x - from.x, y: to.y - from.y };
}

function incoming(from: PathPoint, to: PathPoint): SvgMarkerDirection {
  for (const handle of [to.c2, to.c1]) {
    if (handle && nonZero(to.x - handle.x, to.y - handle.y)) {
      return { x: to.x - handle.x, y: to.y - handle.y };
    }
  }
  return { x: to.x - from.x, y: to.y - from.y };
}

function angleOf(dir: SvgMarkerDirection): number {
  return Math.atan2(dir.y, dir.x);
}

function bisect(inDir: SvgMarkerDirection, outDir: SvgMarkerDirection): number {
  const a1 = angleOf(inDir);
  let delta = angleOf(outDir) - a1;
  while (delta > Math.PI) {
    delta -= 2 * Math.PI;
  }
  while (delta < -Math.PI) {
    delta += 2 * Math.PI;
  }
  return a1 + delta / 2;
}

function subpathVertices(sub: PathSubpath): SvgMarkerVertex[] {
  const anchors = sub.points.filter((p) => !p.interp);
  const first = anchors[0];
  if (!first) {
    return [];
  }
  let closing: PathPoint | null = null;
  const last = anchors.at(-1);
  if (
    sub.closed &&
    anchors.length > 1 &&
    last &&
    !nonZero(last.x - first.x, last.y - first.y)
  ) {
    closing = anchors.pop() ?? null;
  }
  if (anchors.length === 1) {
    return [{ x: first.x, y: first.y, angle: 0, slot: "mid" }];
  }
  const segs: [PathPoint, PathPoint][] = [];
  for (let i = 0; i + 1 < anchors.length; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (a && b) {
      segs.push([a, b]);
    }
  }
  if (sub.closed) {
    const tail = anchors.at(-1);
    if (tail) {
      segs.push([tail, closing ?? { x: first.x, y: first.y }]);
    }
  }
  const out: SvgMarkerVertex[] = [];
  const firstSeg = segs[0];
  const lastSeg = segs.at(-1);
  if (!firstSeg || !lastSeg) {
    return [];
  }
  const startAngle = sub.closed
    ? bisect(incoming(...lastSeg), outgoing(...firstSeg))
    : angleOf(outgoing(...firstSeg));
  out.push({ x: first.x, y: first.y, angle: startAngle, slot: "mid" });
  for (let i = 1; i < segs.length; i++) {
    const prev = segs[i - 1];
    const next = segs[i];
    if (prev && next) {
      out.push({
        x: next[0].x,
        y: next[0].y,
        angle: bisect(incoming(...prev), outgoing(...next)),
        slot: "mid",
      });
    }
  }
  const endPoint = lastSeg[1];
  out.push({
    x: endPoint.x,
    y: endPoint.y,
    angle: sub.closed ? startAngle : angleOf(incoming(...lastSeg)),
    slot: "mid",
  });
  return out;
}

function markerElement(el: Element, value: string): Element | null {
  const id = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(value)?.[1];
  if (!id) {
    return null;
  }
  const root = el.getRootNode();
  const scoped =
    root instanceof DocumentFragment ? root.getElementById(id) : null;
  const found = scoped ?? el.ownerDocument.getElementById(id);
  return found?.tagName.toLowerCase() === "marker" ? found : null;
}

function numberAttr(el: Element, name: string, fallback: number): number {
  const value = Number.parseFloat(el.getAttribute(name) ?? "");
  return Number.isFinite(value) ? value : fallback;
}

function orientAngle(
  marker: Element,
  vertex: SvgMarkerVertex
): number | null {
  const orient = (marker.getAttribute("orient") ?? "0").trim();
  const degrees = (vertex.angle * 180) / Math.PI;
  if (orient === "auto") {
    return degrees;
  }
  if (orient === "auto-start-reverse") {
    return vertex.slot === "start" ? degrees + 180 : degrees;
  }
  const fixed = Number.parseFloat(orient);
  if (!Number.isFinite(fixed)) {
    return 0;
  }
  if (orient.endsWith("rad")) {
    return (fixed * 180) / Math.PI;
  }
  if (orient.endsWith("turn")) {
    return fixed * 360;
  }
  if (orient.endsWith("grad")) {
    return fixed * 0.9;
  }
  return fixed;
}

function viewBoxScale(marker: Element): [number, number, number, number] {
  const width = numberAttr(marker, "markerWidth", SVG_MARKER_DEFAULT_SIZE);
  const height = numberAttr(marker, "markerHeight", SVG_MARKER_DEFAULT_SIZE);
  const box = (marker.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [minX = 0, minY = 0, vbW = 0, vbH = 0] = box;
  if (box.length !== 4 || !(vbW > 0) || !(vbH > 0)) {
    return [1, 1, 0, 0];
  }
  const sx = width / vbW;
  const sy = height / vbH;
  const ratio = marker.getAttribute("preserveAspectRatio") ?? "";
  if (ratio.trim().startsWith("none")) {
    return [sx, sy, minX, minY];
  }
  const s = ratio.includes("slice") ? Math.max(sx, sy) : Math.min(sx, sy);
  return [s, s, minX, minY];
}

function resolveContext(clone: Element, el: Element): void {
  const style = getComputedStyle(el);
  const nodes = [clone, ...clone.querySelectorAll("*")];
  for (const node of nodes) {
    for (const attr of ["fill", "stroke"]) {
      const value = node.getAttribute(attr);
      if (value === "context-stroke") {
        node.setAttribute(attr, style.stroke);
      } else if (value === "context-fill") {
        node.setAttribute(attr, style.fill);
      }
    }
  }
}

function markerGroup(
  el: Element,
  marker: Element,
  vertex: SvgMarkerVertex,
  strokeWidth: number
): Element | null {
  const angle = orientAngle(marker, vertex);
  if (angle === null) {
    return null;
  }
  const doc = el.ownerDocument;
  const group = doc.createElementNS(SVG_NS, "g");
  const units = marker.getAttribute("markerUnits") ?? "strokeWidth";
  const unitScale = units === "userSpaceOnUse" ? 1 : strokeWidth;
  const [sx, sy] = viewBoxScale(marker);
  const refX = numberAttr(marker, "refX", 0);
  const refY = numberAttr(marker, "refY", 0);
  const own = el.getAttribute("transform") ?? "";
  group.setAttribute(
    "transform",
    `${own} translate(${vertex.x} ${vertex.y}) rotate(${angle}) scale(${unitScale}) scale(${sx} ${sy}) translate(${-refX} ${-refY})`.trim()
  );
  const markerStyle = getComputedStyle(marker);
  for (const prop of SVG_MARKER_STYLE_PROPS) {
    group.style.setProperty(prop, markerStyle.getPropertyValue(prop));
  }
  group.style.setProperty("opacity", "1");
  for (const child of marker.children) {
    group.append(child.cloneNode(true));
  }
  resolveContext(group, el);
  return group;
}

function slotMarker(
  el: Element,
  style: CSSStyleDeclaration,
  slot: SvgMarkerSlot
): Element | null {
  const value =
    slot === "start"
      ? style.markerStart
      : slot === "mid"
        ? style.markerMid
        : style.markerEnd;
  return value && value !== "none" ? markerElement(el, value) : null;
}

function elementVertices(el: Element): SvgMarkerVertex[] {
  const subs = svgPrimitiveToSubpaths(
    el.tagName.toLowerCase(),
    svgPrimitiveAttrs(el)
  );
  const vertices = subs.flatMap(subpathVertices);
  const first = vertices[0];
  const last = vertices.at(-1);
  if (first) {
    first.slot = "start";
  }
  if (last && last !== first) {
    last.slot = "end";
  }
  return vertices;
}

export function inlineSvgMarkers(svg: Element): () => void {
  const added: Element[] = [];
  const styled: [Element, string | null][] = [];
  for (const el of svg.querySelectorAll(SVG_MARKER_SHAPES)) {
    if (el.closest("defs, marker, symbol, clipPath, mask, pattern")) {
      continue;
    }
    if (!(el instanceof SVGElement)) {
      continue;
    }
    const style = getComputedStyle(el);
    const markers = {
      start: slotMarker(el, style, "start"),
      mid: slotMarker(el, style, "mid"),
      end: slotMarker(el, style, "end"),
    };
    if (!(markers.start || markers.mid || markers.end)) {
      continue;
    }
    const strokeWidth = Number.parseFloat(style.strokeWidth) || 1;
    const groups: Element[] = [];
    for (const vertex of elementVertices(el)) {
      const marker = markers[vertex.slot];
      const group = marker
        ? markerGroup(el, marker, vertex, strokeWidth)
        : null;
      if (group) {
        groups.push(group);
      }
    }
    styled.push([el, el.getAttribute("style")]);
    el.style.setProperty("marker", "none");
    el.after(...groups);
    added.push(...groups);
  }
  return () => {
    for (const group of added) {
      group.remove();
    }
    for (const [el, value] of styled) {
      if (value === null) {
        el.removeAttribute("style");
      } else {
        el.setAttribute("style", value);
      }
    }
  };
}

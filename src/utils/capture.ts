import { TRANSFORM_PROPERTIES } from "../constants/capture.js";
import { WHITESPACE_RE } from "../constants/dom-to-scene.js";
import type { CapturedTransform } from "../types/dom-to-scene.js";
import { flatDescendants } from "./flat-tree.js";
import { mountFieldContents } from "./form-fields.js";
import { insertPseudoLayers } from "./pseudo-elements.js";

const capturedTransforms = new Map<Element, CapturedTransform>();

export function capturedTransformFor(el: Element): CapturedTransform | undefined {
  return capturedTransforms.get(el);
}

function parsePxPair(value: string): [number, number] {
  const [a, b] = value.trim().split(WHITESPACE_RE);
  return [Number.parseFloat(a ?? "0") || 0, Number.parseFloat(b ?? "0") || 0];
}

function individualTransform(style: CSSStyleDeclaration): DOMMatrix {
  let matrix = new DOMMatrix();
  const translate = style.getPropertyValue("translate").trim();
  if (translate && translate !== "none") {
    const [tx, ty] = parsePxPair(translate);
    matrix = matrix.translate(tx, ty);
  }
  const rotate = style.getPropertyValue("rotate").trim();
  if (rotate && rotate !== "none") {
    const parts = rotate.split(WHITESPACE_RE);
    const angle = parts.at(-1) ?? "0deg";
    const deg = Number.parseFloat(angle);
    if (Number.isFinite(deg) && (parts.length === 1 || parts[0] === "z")) {
      matrix = matrix.rotate(angle.endsWith("rad") ? (deg * 180) / Math.PI : deg);
    }
  }
  const scale = style.getPropertyValue("scale").trim();
  if (scale && scale !== "none") {
    const [sxRaw, syRaw] = scale.split(WHITESPACE_RE);
    const sx = Number.parseFloat(sxRaw ?? "1");
    const sy = syRaw === undefined ? sx : Number.parseFloat(syRaw);
    matrix = matrix.scale(Number.isFinite(sx) ? sx : 1, Number.isFinite(sy) ? sy : 1);
  }
  if (style.transform && style.transform !== "none") {
    matrix = matrix.multiply(new DOMMatrix(style.transform));
  }
  return matrix;
}

function captureTransforms(elements: Element[]): () => void {
  capturedTransforms.clear();
  const restores: Array<() => void> = [];
  for (const el of elements) {
    if (!(el instanceof HTMLElement || el instanceof SVGSVGElement)) {
      continue;
    }
    if (el instanceof SVGSVGElement && el.ownerSVGElement) {
      continue;
    }
    const style = getComputedStyle(el);
    const has = TRANSFORM_PROPERTIES.some((name) => {
      const value = style.getPropertyValue(name).trim();
      return value !== "" && value !== "none";
    });
    if (!has) {
      continue;
    }
    const matrix = individualTransform(style);
    if (!matrix.is2D || matrix.isIdentity) {
      continue;
    }
    const [originX, originY] = parsePxPair(style.transformOrigin);
    capturedTransforms.set(el, { matrix, originX, originY });
    const unstyled = !el.hasAttribute("style");
    const saved = TRANSFORM_PROPERTIES.map(
      (name) =>
        [
          name,
          el.style.getPropertyValue(name),
          el.style.getPropertyPriority(name),
        ] as const
    );
    for (const name of TRANSFORM_PROPERTIES) {
      el.style.setProperty(name, "none", "important");
    }
    restores.push(() => {
      for (const [name, value, priority] of saved) {
        if (value) {
          el.style.setProperty(name, value, priority);
        } else {
          el.style.removeProperty(name);
        }
      }
      if (unstyled) {
        el.setAttribute("style", "");
        el.removeAttribute("style");
      }
    });
  }
  return () => {
    for (const restore of restores.reverse()) {
      restore();
    }
    capturedTransforms.clear();
  };
}

export function captureElement(root: Element): () => void {
  const removePseudos = insertPseudoLayers([root, ...flatDescendants(root)]);
  const elements = [root, ...flatDescendants(root)];
  const fields = mountFieldContents(elements);
  const restoreTransforms = captureTransforms([
    ...elements,
    ...fields.hosts.flatMap(flatDescendants),
  ]);
  fields.place();
  return () => {
    restoreTransforms();
    fields.restore();
    removePseudos();
  };
}

import {
  SVG_NS,
  SVG_SYMBOL_VIEWPORT_ATTRS,
  SVG_USE_MAX_DEPTH,
  SVG_USE_SKIPPED_ATTRS,
} from "../constants/dom-to-scene.js";

function copyAttrs(from: Element, to: Element, names: string[]): void {
  for (const name of names) {
    const value = from.getAttribute(name);
    if (value !== null) {
      to.setAttribute(name, value);
    }
  }
}

function useTarget(useEl: Element): Element | null {
  const href = useEl.getAttribute("href") ?? useEl.getAttribute("xlink:href");
  const id = href?.trim().replace(/^#/, "");
  if (!id) {
    return null;
  }
  const root = useEl.getRootNode();
  const scoped =
    root instanceof DocumentFragment ? root.getElementById(id) : null;
  return scoped ?? useEl.ownerDocument.getElementById(id);
}

function inlineUse(useEl: Element, depth: number): Element | null {
  const target = useTarget(useEl);
  if (!target || depth > SVG_USE_MAX_DEPTH) {
    return null;
  }
  const doc = useEl.ownerDocument;
  let clone: Element;
  if (target.tagName.toLowerCase() === "symbol") {
    clone = doc.createElementNS(SVG_NS, "svg");
    copyAttrs(target, clone, SVG_SYMBOL_VIEWPORT_ATTRS);
    copyAttrs(useEl, clone, ["width", "height"]);
    for (const child of target.children) {
      clone.append(child.cloneNode(true));
    }
  } else {
    const copy = target.cloneNode(true);
    if (!(copy instanceof Element)) {
      return null;
    }
    clone = copy;
  }
  clone.removeAttribute("id");
  const wrapper = doc.createElementNS(SVG_NS, "g");
  for (const attr of Array.from(useEl.attributes)) {
    if (!SVG_USE_SKIPPED_ATTRS.has(attr.name)) {
      wrapper.setAttribute(attr.name, attr.value);
    }
  }
  const x = useEl.getAttribute("x") ?? "0";
  const y = useEl.getAttribute("y") ?? "0";
  const transform = useEl.getAttribute("transform") ?? "";
  wrapper.setAttribute("transform", `${transform} translate(${x} ${y})`.trim());
  wrapper.append(clone);
  for (const nested of wrapper.querySelectorAll("use")) {
    inlineUse(nested, depth + 1);
  }
  useEl.replaceWith(wrapper);
  return wrapper;
}

export function inlineSvgUses(svg: Element): () => void {
  const swaps: [Element, Element][] = [];
  for (const useEl of svg.querySelectorAll("use")) {
    if (useEl.closest("defs, symbol")) {
      continue;
    }
    const clone = inlineUse(useEl, 0);
    if (clone) {
      swaps.push([useEl, clone]);
    }
  }
  return () => {
    for (const [useEl, clone] of swaps) {
      clone.replaceWith(useEl);
    }
  };
}

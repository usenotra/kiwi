import { SVG_DEFINITIONS } from "../constants/dom-to-scene.js";
import {
  WONDER_SVG_INHERITED,
  WONDER_SVG_OWN,
  WONDER_SVG_REMOVED,
} from "../constants/wonder.js";
import { inlineSvgUses } from "./svg-use.js";

const LOCAL_URL_RE = /url\(\s*["']?[^"')]*#([^"')]+)["']?\s*\)/g;

export function inlineProps(source: Element, target: Element, root: Element): void {
  const style = getComputedStyle(source);
  const parent =
    source !== root && source.parentElement
      ? getComputedStyle(source.parentElement)
      : null;
  for (const [name, initial] of Object.entries(WONDER_SVG_INHERITED)) {
    const value = style.getPropertyValue(name).trim();
    target.removeAttribute(name);
    if (value && value !== (parent?.getPropertyValue(name).trim() ?? initial)) {
      target.setAttribute(name, value);
    }
  }
  for (const [name, initial] of Object.entries(WONDER_SVG_OWN)) {
    const value = style.getPropertyValue(name).trim();
    target.removeAttribute(name);
    if (source !== root && value && value !== initial) {
      target.setAttribute(name, value);
    }
  }
}

function prefixReferences(element: Element, ids: Set<string>, prefix: string): void {
  for (const attr of Array.from(element.attributes)) {
    if (attr.name === "id") {
      element.setAttribute("id", `${prefix}${attr.value}`);
    } else if (attr.name === "href" || attr.name === "xlink:href") {
      const id = attr.value.trim().replace(/^#/, "");
      if (attr.value.trim().startsWith("#") && ids.has(id)) {
        element.setAttribute(attr.name, `#${prefix}${id}`);
      }
    } else if (attr.value.includes("url(")) {
      element.setAttribute(
        attr.name,
        attr.value.replace(LOCAL_URL_RE, (match, id: string) =>
          ids.has(id) ? `url(#${prefix}${id})` : match
        )
      );
    }
  }
}

export function standaloneSvg(svg: SVGSVGElement, prefix: string): SVGSVGElement {
  const restore = inlineSvgUses(svg);
  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    const sources = [svg, ...Array.from(svg.querySelectorAll("*"))];
    const targets = [clone, ...Array.from(clone.querySelectorAll("*"))];
    const ids = new Set(sources.map((el) => el.id).filter(Boolean));
    sources.forEach((source, i) => {
      const target = targets[i] as Element;
      inlineProps(source, target, svg);
      target.removeAttribute("class");
      target.removeAttribute("style");
      prefixReferences(target, ids, prefix);
    });
    sources.forEach((source, i) => {
      if (
        source !== svg &&
        !source.closest(SVG_DEFINITIONS) &&
        getComputedStyle(source).display === "none"
      ) {
        targets[i]?.remove();
      }
    });
    clone.removeAttribute("transform");
    for (const removed of clone.querySelectorAll(WONDER_SVG_REMOVED)) {
      removed.remove();
    }
    return clone;
  } finally {
    restore();
  }
}

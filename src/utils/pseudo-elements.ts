import {
  CSS_ESCAPE_RE,
  PSEUDO_CONTENT_RE,
  PSEUDO_ELEMENTS,
  PSEUDO_HIDDEN_ATTRIBUTES,
  PSEUDO_HIDE_CSS,
  PSEUDO_LAYER_TAGS,
  PSEUDO_SKIPPED_TAGS,
} from "../constants/capture.js";
import type {
  PseudoContent,
  PseudoElementName,
  PseudoInsertion,
} from "../types/capture.js";
import { contentRects, flatChildNodes } from "./flat-tree.js";

const pseudoLayers = new WeakSet<Element>();

export function pinnedStyle(style: CSSStyleDeclaration): string {
  return Array.from(style)
    .filter((name) => name !== "content")
    .map((name) => `${name}:${style.getPropertyValue(name)}!important`)
    .join(";");
}

function unescapeCss(value: string): string {
  return value.replace(CSS_ESCAPE_RE, (_match, hex: string | undefined, char: string) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char
  );
}

function pseudoContent(el: Element, value: string): PseudoContent | null {
  if (!value || value === "none" || value === "normal") {
    return null;
  }
  const out: PseudoContent = { text: "", images: [] };
  for (const match of value.matchAll(PSEUDO_CONTENT_RE)) {
    const [, text, attribute, image, open, close, other] = match;
    if (text !== undefined) {
      out.text += unescapeCss(text);
    } else if (attribute) {
      out.text += el.getAttribute(attribute) ?? "";
    } else if (image !== undefined) {
      out.images.push(image);
    } else if (open) {
      out.text += "\u201C";
    } else if (close) {
      out.text += "\u201D";
    } else if (other === "/") {
      break;
    } else {
      return null;
    }
  }
  return out;
}

export function pseudoLayer(el: Element, pseudo: PseudoElementName): HTMLElement | null {
  const style = getComputedStyle(el, pseudo);
  if (style.display === "none") {
    return null;
  }
  const content = pseudoContent(el, style.content);
  if (!content) {
    return null;
  }
  const layer = el.ownerDocument.createElement(PSEUDO_LAYER_TAGS[pseudo]);
  layer.style.cssText = `${pinnedStyle(style)};animation:none!important;transition:none!important`;
  for (const url of content.images) {
    const image = el.ownerDocument.createElement("img");
    image.style.cssText = "all:initial!important";
    image.src = url;
    layer.append(image);
  }
  if (content.text) {
    layer.append(content.text);
  }
  pseudoLayers.add(layer);
  return layer;
}

export function hasPseudoLayer(el: Element): boolean {
  return PSEUDO_ELEMENTS.some((pseudo) => {
    const style = getComputedStyle(el, pseudo);
    return style.display !== "none" && pseudoContent(el, style.content) !== null;
  });
}

export function isCollapsedPseudo(el: Element, rect: DOMRect): boolean {
  return pseudoLayers.has(el) && (rect.width === 0 || rect.height === 0) && !el.textContent;
}

function styleValues(el: Element): string[] {
  const style = getComputedStyle(el);
  return Array.from(style, (name) => style.getPropertyValue(name));
}

function keepStyles(el: HTMLElement, before: string[]): void {
  const style = getComputedStyle(el);
  const changed = Array.from(style).filter(
    (name, i) => style.getPropertyValue(name) !== before[i]
  );
  const names = Array.from(style);
  for (const name of changed) {
    el.style.setProperty(name, before[names.indexOf(name)] ?? "", "important");
  }
}

function hasInlineSpacing(style: CSSStyleDeclaration): boolean {
  return ["margin-left", "margin-right", "padding-left", "padding-right"].some(
    (name) => Number.parseFloat(style.getPropertyValue(name)) !== 0
  );
}

function isSingleLine(el: Element): boolean {
  const rects = contentRects(el).filter((rect) => rect.width > 0);
  const lowestTop = Math.max(...rects.map((rect) => rect.top));
  return rects.every((rect) => rect.bottom > lowestTop);
}

function separateSpacedLayers(insertions: PseudoInsertion[]): void {
  for (const { owner, pseudo, layer } of insertions) {
    const style = getComputedStyle(layer);
    if (
      style.display === "inline" &&
      hasInlineSpacing(style) &&
      (pseudo === "::after" || isSingleLine(owner))
    ) {
      layer.style.setProperty("display", "inline-block", "important");
    }
  }
}

function isStyleRoot(root: Node): root is Document | ShadowRoot {
  return root instanceof Document || root instanceof ShadowRoot;
}

export function insertPseudoLayers(elements: Element[]): () => void {
  const insertions: PseudoInsertion[] = [];
  for (const owner of elements) {
    if (!(owner instanceof HTMLElement) || PSEUDO_SKIPPED_TAGS.has(owner.localName)) {
      continue;
    }
    for (const pseudo of PSEUDO_ELEMENTS) {
      const layer = pseudoLayer(owner, pseudo);
      if (layer) {
        insertions.push({ owner, pseudo, layer });
      }
    }
  }
  if (insertions.length === 0) {
    return () => undefined;
  }

  const affected = new Map<HTMLElement, { values: string[]; attribute: string | null }>();
  for (const { owner } of insertions) {
    for (const el of [owner, ...flatChildNodes(owner)]) {
      if (el instanceof HTMLElement && !affected.has(el)) {
        affected.set(el, { values: styleValues(el), attribute: el.getAttribute("style") });
      }
    }
  }

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(PSEUDO_HIDE_CSS);
  const roots = new Set(insertions.map(({ owner }) => owner.getRootNode()).filter(isStyleRoot));
  for (const root of roots) {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  }
  for (const { owner, pseudo, layer } of insertions) {
    owner.setAttribute(PSEUDO_HIDDEN_ATTRIBUTES[pseudo], "");
    const parent = owner.shadowRoot ?? owner;
    if (pseudo === "::before") {
      parent.prepend(layer);
    } else {
      parent.append(layer);
    }
  }
  for (const [el, { values }] of affected) {
    keepStyles(el, values);
  }
  separateSpacedLayers(insertions);

  return () => {
    for (const [el, { attribute }] of affected) {
      el.setAttribute("style", attribute ?? "");
      if (attribute === null) {
        el.removeAttribute("style");
      }
    }
    for (const { owner, pseudo, layer } of insertions) {
      layer.remove();
      owner.removeAttribute(PSEUDO_HIDDEN_ATTRIBUTES[pseudo]);
    }
    for (const root of roots) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
    }
  };
}

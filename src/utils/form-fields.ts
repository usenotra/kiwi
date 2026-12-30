import {
  FIELD_ACCENT,
  FIELD_BUTTON_LABELS,
  FIELD_BUTTON_TYPES,
  FIELD_MENU_ARROW,
  FIELD_MENU_INSET,
  FIELD_OUTLINE,
  FIELD_TEXTLESS_TYPES,
  FIELD_TOGGLE_TYPES,
  PSEUDO_ELEMENTS,
} from "../constants/capture.js";
import { SVG_NS } from "../constants/dom-to-scene.js";
import type { FieldText, FormField } from "../types/capture.js";
import { pinnedStyle, pseudoLayer } from "./pseudo-elements.js";

const fieldContents = new Map<Element, HTMLElement>();

export function contentHost(el: Element): Element {
  return fieldContents.get(el) ?? el;
}

function isFormField(el: Element): el is FormField {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLTextAreaElement
  );
}

function isMenu(el: Element): el is HTMLSelectElement {
  return el instanceof HTMLSelectElement && !el.multiple && el.size <= 1;
}

function isToggle(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && FIELD_TOGGLE_TYPES.has(el.type);
}

function fieldText(el: FormField): FieldText | null {
  if (el instanceof HTMLSelectElement) {
    const option = el.selectedOptions[0];
    return isMenu(el) && option ? { text: option.label, placeholder: false } : null;
  }
  if (el instanceof HTMLInputElement) {
    if (FIELD_TEXTLESS_TYPES.has(el.type) || FIELD_TOGGLE_TYPES.has(el.type)) {
      return null;
    }
    if (FIELD_BUTTON_TYPES.has(el.type)) {
      return {
        text: el.hasAttribute("value") ? el.value : (FIELD_BUTTON_LABELS[el.type] ?? ""),
        placeholder: false,
      };
    }
  }
  if (!el.value) {
    return { text: el.placeholder, placeholder: true };
  }
  const masked = el instanceof HTMLInputElement && el.type === "password";
  return { text: masked ? "\u2022".repeat(el.value.length) : el.value, placeholder: false };
}

function svgNode(name: string, attributes: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, value);
  }
  return node;
}

function glyph(name: string, size: number, viewBox: string, shapes: SVGElement[]): SVGElement {
  const svg = svgNode("svg", { viewBox, "aria-label": name });
  svg.style.cssText = `all:initial!important;display:block!important;position:absolute!important;width:${size}px!important;height:${size}px!important`;
  svg.append(...shapes);
  return svg;
}

function toggleGlyph(el: HTMLInputElement, style: CSSStyleDeclaration, size: number): SVGElement {
  const accent = style.accentColor === "auto" ? FIELD_ACCENT : style.accentColor;
  const radio = el.type === "radio";
  const filled = el.checked || (!radio && el.indeterminate);
  const outline = { stroke: filled ? accent : FIELD_OUTLINE, "stroke-width": "1" };
  const shapes = radio
    ? [svgNode("circle", { cx: "6.5", cy: "6.5", r: "6", fill: "white", ...outline })]
    : [
        svgNode("rect", {
          x: "0.5",
          y: "0.5",
          width: "12",
          height: "12",
          rx: "2",
          fill: filled ? accent : "white",
          ...outline,
        }),
      ];
  if (filled && radio) {
    shapes.push(svgNode("circle", { cx: "6.5", cy: "6.5", r: "3.75", fill: accent }));
  } else if (filled) {
    shapes.push(
      svgNode("path", {
        d: el.indeterminate ? "M3 6.5h7" : "M3 6.7 5.4 9 10 3.8",
        fill: "none",
        stroke: "white",
        "stroke-width": "1.8",
      })
    );
  }
  const svg = glyph(radio ? "Radio" : "Checkbox", size, "0 0 13 13", shapes);
  svg.style.setProperty("left", "0", "important");
  svg.style.setProperty("top", "0", "important");
  return svg;
}

function menuArrow(style: CSSStyleDeclaration): SVGElement {
  const arrow = svgNode("path", {
    d: "M1.5 3.5 5 7l3.5-3.5",
    fill: "none",
    stroke: style.color,
    "stroke-width": "1.5",
  });
  const svg = glyph("Arrow", FIELD_MENU_ARROW, "0 0 10 10", [arrow]);
  svg.style.setProperty("right", `${FIELD_MENU_INSET}px`, "important");
  svg.style.setProperty("top", `calc(50% - ${FIELD_MENU_ARROW / 2}px)`, "important");
  return svg;
}

function buildContent(el: FormField): HTMLElement | null {
  const style = getComputedStyle(el);
  if (style.display === "none") {
    return null;
  }
  const native = style.appearance !== "none";
  const host = document.createElement("div");
  host.style.cssText = pinnedStyle(style);
  const pin = (name: string, value: string) => host.style.setProperty(name, value, "important");
  pin("position", "fixed");
  pin("margin", "0");
  pin("transition", "none");
  pin("animation", "none");
  pin("box-sizing", "border-box");
  pin("min-width", "0");
  pin("max-width", "none");
  pin("min-height", "0");
  pin("max-height", "none");
  pin("overflow", "hidden");

  if (isToggle(el)) {
    if (native) {
      host.append(toggleGlyph(el, style, Math.min(el.offsetWidth, el.offsetHeight)));
    } else {
      host.append(...PSEUDO_ELEMENTS.flatMap((pseudo) => pseudoLayer(el, pseudo) ?? []));
    }
    return host.childNodes.length > 0 ? host : null;
  }

  const content = fieldText(el);
  if (!content) {
    return null;
  }
  pin("display", "block");
  if (!(el instanceof HTMLTextAreaElement)) {
    pin("white-space", "pre");
  }
  if (isMenu(el) && native) {
    pin("padding-left", `${(Number.parseFloat(style.paddingLeft) || 0) + FIELD_MENU_INSET}px`);
  }
  const text = document.createElement("span");
  text.style.cssText = "all:unset!important";
  if (content.placeholder) {
    const placeholder = getComputedStyle(el, "::placeholder");
    text.style.setProperty("color", placeholder.color, "important");
  }
  text.textContent = content.text;
  host.append(text);
  if (isMenu(el) && native) {
    host.append(menuArrow(style));
  }
  return host;
}

function placeContent(el: FormField, host: HTMLElement): void {
  const rect = el.getBoundingClientRect();
  for (const [name, value] of Object.entries({
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  })) {
    host.style.setProperty(name, `${value}px`, "important");
  }
  host.style.setProperty("right", "auto", "important");
  host.style.setProperty("bottom", "auto", "important");
  const text = host.querySelector("span");
  if (el instanceof HTMLTextAreaElement) {
    host.scrollTop = el.scrollTop;
  } else if (text) {
    const style = getComputedStyle(host);
    const top = rect.top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop);
    const bottom =
      rect.bottom - Number.parseFloat(style.borderBottomWidth) - Number.parseFloat(style.paddingBottom);
    const line = text.getBoundingClientRect();
    const shift = (top + bottom) / 2 - (line.top + line.bottom) / 2;
    host.style.setProperty("padding-top", `${Number.parseFloat(style.paddingTop) + shift}px`, "important");
  }
}

export function mountFieldContents(elements: Element[]): {
  hosts: HTMLElement[];
  place: () => void;
  restore: () => void;
} {
  fieldContents.clear();
  for (const el of elements) {
    const host = isFormField(el) ? buildContent(el) : null;
    if (host) {
      fieldContents.set(el, host);
    }
  }
  const hosts = [...fieldContents.values()];
  document.documentElement.append(...hosts);
  return {
    hosts,
    place: () => {
      for (const [el, host] of fieldContents) {
        if (isFormField(el)) {
          placeContent(el, host);
        }
      }
    },
    restore: () => {
      for (const host of hosts) {
        host.remove();
      }
      fieldContents.clear();
    },
  };
}

import {
  PAPER_ALIGN_PROPS,
  PAPER_FLEX_CONTAINER_PROPS,
  PAPER_FLEX_ITEM_PROPS,
  PAPER_FLOW_DISPLAYS,
  PAPER_GRID_CONTAINER_PROPS,
  PAPER_PROP_DEFAULTS,
  PAPER_VISUAL_PROPS,
} from "../constants/paper-scene.js";
import type { CapturedTransform } from "../types/dom-to-scene.js";
import { parseColor } from "./css-color.js";
import { outlineOf } from "./outline.js";

const URL_RE = /url\((['"]?)(.*?)\1\)/g;

function px(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function pxValue(n: number): string {
  return `${round(n)}px`;
}

function nonDefault(
  css: Record<string, unknown>,
  style: CSSStyleDeclaration,
  names: readonly string[]
): void {
  for (const name of names) {
    const value = String(style[name as keyof CSSStyleDeclaration] ?? "");
    if (value && value !== PAPER_PROP_DEFAULTS[name]) {
      css[name] = PAPER_ALIGN_PROPS.has(name) ? value.replace("flow-", "flex-") : value;
    }
  }
}

export function isFlowContainer(style: CSSStyleDeclaration): boolean {
  return PAPER_FLOW_DISPLAYS.has(style.display);
}

export function containerCss(style: CSSStyleDeclaration): Record<string, unknown> {
  const css: Record<string, unknown> = {};
  if (style.display.endsWith("flex")) {
    css.display = "flex";
    nonDefault(css, style, PAPER_FLEX_CONTAINER_PROPS);
  } else if (style.display.endsWith("grid")) {
    css.display = "grid";
    nonDefault(css, style, PAPER_GRID_CONTAINER_PROPS);
  }
  return css;
}

export function itemCss(style: CSSStyleDeclaration): Record<string, unknown> {
  const css: Record<string, unknown> = {};
  nonDefault(css, style, PAPER_FLEX_ITEM_PROPS);
  return css;
}

function sideBorder(style: CSSStyleDeclaration, side: string): string | null {
  const width = px(style.getPropertyValue(`border-${side}-width`));
  const kind = style.getPropertyValue(`border-${side}-style`);
  if (width <= 0 || kind === "none" || kind === "hidden") {
    return null;
  }
  return `${pxValue(width)} ${kind} ${style.getPropertyValue(`border-${side}-color`)}`;
}

export function boxCss(
  style: CSSStyleDeclaration,
  images: Map<string, string>
): Record<string, unknown> {
  const css: Record<string, unknown> = {};
  const padding = [
    style.paddingTop,
    style.paddingRight,
    style.paddingBottom,
    style.paddingLeft,
  ];
  const names = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
  if (padding.every((p) => p === padding[0])) {
    if (px(padding[0] ?? "0") > 0) {
      css.padding = padding[0];
    }
  } else {
    padding.forEach((p, i) => {
      if (px(p) > 0) {
        css[names[i] as string] = p;
      }
    });
  }

  const sides = ["top", "right", "bottom", "left"];
  const borders = sides.map((side) => sideBorder(style, side));
  if (borders.every((b) => b !== null && b === borders[0])) {
    css.border = borders[0];
  } else {
    borders.forEach((b, i) => {
      if (b) {
        const side = sides[i] as string;
        css[`border${side[0]?.toUpperCase()}${side.slice(1)}`] = b;
      }
    });
  }

  const radii = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ];
  if (radii.every((r) => r === radii[0])) {
    if (px(radii[0] ?? "0") > 0) {
      css.borderRadius = radii[0];
    }
  } else {
    const radiusNames = [
      "borderTopLeftRadius",
      "borderTopRightRadius",
      "borderBottomRightRadius",
      "borderBottomLeftRadius",
    ];
    radii.forEach((r, i) => {
      if (px(r) > 0) {
        css[radiusNames[i] as string] = r;
      }
    });
  }

  const outline = outlineOf(style);
  if (outline) {
    css.outline = `${pxValue(outline.width)} ${outline.kind} ${outline.color}`;
    if (outline.offset !== 0) {
      css.outlineOffset = pxValue(outline.offset);
    }
  }

  const bg = parseColor(style.backgroundColor);
  if (bg && bg[3] > 0) {
    css.backgroundColor = style.backgroundColor;
  }
  nonDefault(css, style, PAPER_VISUAL_PROPS);
  if (typeof css.backgroundImage === "string") {
    css.backgroundImage = css.backgroundImage.replace(URL_RE, (match, _q, url) => {
      const data = images.get(url);
      return data ? `url("${data}")` : match;
    });
  }
  if (css.overflow === "hidden" || css.overflow === "clip") {
    css.overflow = "clip";
  } else {
    delete css.overflow;
  }
  return css;
}

export function transformCss(
  captured: CapturedTransform | undefined,
  absolute: boolean
): Record<string, unknown> {
  if (!captured) {
    return {};
  }
  const { matrix: m, originX, originY } = captured;
  const linear = [m.a, m.b, m.c, m.d].map((v) => Math.round(v * 1e4) / 1e4);
  if (!absolute) {
    return {
      transform: `matrix(${[...linear, round(m.e), round(m.f)].join(", ")})`,
      transformOrigin: `${pxValue(originX)} ${pxValue(originY)}`,
    };
  }
  const x = m.e + originX - m.a * originX - m.c * originY;
  const y = m.f + originY - m.b * originX - m.d * originY;
  return {
    transform: `matrix(${[...linear, round(x), round(y)].join(", ")})`,
    transformOrigin: "0px 0px",
  };
}

export function cssUrls(style: CSSStyleDeclaration): string[] {
  const out: string[] = [];
  for (const match of style.backgroundImage.matchAll(URL_RE)) {
    if (match[2]) {
      out.push(match[2]);
    }
  }
  return out;
}

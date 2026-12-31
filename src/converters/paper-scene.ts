import {
  CROCKFORD,
  PAPER_COMPILER_VERSION,
  PAPER_FILE_ID,
  PAPER_COLOR_RE,
  PAPER_PLACEMENT_KEYS,
  PAPER_STRETCH_ALIGNS,
  PAPER_SVG_NON_RENDERED,
  PAPER_SVG_PAINT_ATTRS,
  PAPER_SVG_PRESENTATION,
  PAPER_SVG_PRESENTATION_DEFAULTS,
  PAPER_SVG_SHAPES,
  PAPER_SVG_SKIPPED_TAGS,
  PAPER_SVG_TEXT_PRESENTATION,
  PAPER_SVG_TEXT_TAGS,
  PAPER_TAG_LABELS,
  PAPER_TEXT_ALIGN,
  PAPER_TEXT_TRANSFORM,
  PAPER_UNITLESS,
} from "../constants/paper-scene.js";
import { COMPONENT_ATTRIBUTE } from "../constants/components.js";
import { IGNORED_TAGS, SVG_NS } from "../constants/dom-to-scene.js";
import type { ElementInfo } from "../types/dom-to-scene.js";
import type {
  PaperBox,
  PaperBuildOptions,
  PaperComponent,
  PaperComponentEntry,
  PaperEmbed,
  PaperNode,
  PaperParagraph,
  PaperBindings,
  PaperPadFit,
  PaperColorSlot,
  PaperPropDeclaration,
  PaperRun,
  PaperStyleMeta,
  PaperSvgDefNode,
  PaperSvgStroke,
  PaperTextDecoration,
  PaperTree,
} from "../types/paper-scene.js";
import type { RichTextInfo, RichTextStyle } from "../types/rich-text.js";
import { captureElement, capturedTransformFor } from "../utils/capture.js";
import { parseColor } from "../utils/css-color.js";
import { renderedFontStack } from "../utils/font-family.js";
import { elementRect } from "../utils/element-rect.js";
import {
  contentRect,
  flatChildNodes,
  flatChildren,
  flatDescendants,
  layoutParent,
} from "../utils/flat-tree.js";
import { contentHost } from "../utils/form-fields.js";
import { loadImageAssets } from "../utils/image-asset.js";
import { rgbaToPaperColor } from "../utils/oklch.js";
import {
  boxCss,
  containerCss,
  cssUrls,
  isFlowContainer,
  itemCss,
  pxValue,
  transformCss,
} from "../utils/paper-css.js";
import { isCollapsedPseudo } from "../utils/pseudo-elements.js";
import { inlineProps, standaloneSvg } from "../utils/svg-markup.js";
import { inlineSvgUses } from "../utils/svg-use.js";
import {
  cleanLayerName,
  explicitElementName,
} from "./dom-to-scene.js";
import {
  buildInlineRun,
  isInlineTextNode,
  listMarker,
} from "./rich-text.js";

interface SvgWalk {
  defs: PaperSvgDefNode[];
  ids: Map<string, string>;
}

interface WalkContext {
  images: Map<string, string>;
  counter: { value: number };
  prefix: string;
  asHtml: boolean;
}

function nextId(ctx: WalkContext): string {
  const id = `${ctx.prefix}${ctx.counter.value}`;
  ctx.counter.value += 1;
  return id;
}

function randomId(): string {
  let out = "01";
  for (let i = 0; i < 24; i += 1) {
    out += CROCKFORD[Math.floor(Math.random() * 32)];
  }
  return out;
}

function hash(input: string): string {
  let h = 0x81_1c_9d_c5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01_00_01_93);
  }
  return (h >>> 0).toString(36);
}

function letterId(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function solidMeta(rgba: [number, number, number, number]) {
  return [{ type: "solid" as const, color: rgbaToPaperColor(rgba), isVisible: true }];
}

function labelFor(el: Element, fallback: string): string {
  return (
    explicitElementName(el) ??
    cleanLayerName(el.getAttribute(COMPONENT_ATTRIBUTE)) ??
    cleanLayerName(el.id) ??
    PAPER_TAG_LABELS[el.tagName.toLowerCase()] ??
    fallback
  );
}

function isAbsolute(parentFlow: boolean, style: CSSStyleDeclaration | null): boolean {
  return !parentFlow || style?.position === "absolute" || style?.position === "fixed";
}

function placement(
  rect: PaperBox,
  parent: PaperBox | null,
  parentFlow: boolean,
  style: CSSStyleDeclaration | null
): Record<string, unknown> {
  if (!parent) {
    return {};
  }
  const absolute = isAbsolute(parentFlow, style);
  const css: Record<string, unknown> = parentFlow && style ? itemCss(style) : {};
  if (absolute) {
    css.position = "absolute";
    css.left = pxValue(rect.left - parent.left);
    css.top = pxValue(rect.top - parent.top);
    for (const key of ["marginTop", "marginRight", "marginBottom", "marginLeft"]) {
      delete css[key];
    }
  }
  return css;
}

function paddingBox(el: Element, rect: DOMRect): PaperBox {
  const style = getComputedStyle(el);
  const left = rect.left + (Number.parseFloat(style.borderLeftWidth) || 0);
  const top = rect.top + (Number.parseFloat(style.borderTopWidth) || 0);
  return { left, top, width: rect.width, height: rect.height };
}

function styleFields(style: RichTextStyle): Record<string, unknown> {
  const css: Record<string, unknown> = {
    fontFamily: renderedFontStack(style.fontFamily),
    fontWeight: style.fontWeight,
    fontSize: pxValue(style.fontSize),
    lineHeight: pxValue(style.lineHeight),
  };
  if (style.italic) {
    css.fontStyle = "italic";
  }
  if (style.shadow !== "none") {
    css.textShadow = style.shadow;
  }
  if (style.letterSpacing) {
    css.letterSpacing = pxValue(style.letterSpacing);
  }
  const transform = PAPER_TEXT_TRANSFORM[style.textCase];
  if (transform) {
    css.textTransform = transform;
  }
  if (style.decoration === "UNDERLINE") {
    css.textDecorationLine = "underline";
  } else if (style.decoration === "STRIKETHROUGH") {
    css.textDecorationLine = "line-through";
  }
  return css;
}

function cssColor(rgba: [number, number, number, number]): string {
  const [r, g, b, a] = rgba;
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${Math.round(a * 1000) / 1000})`;
}

function runDiff(style: RichTextStyle, base: RichTextStyle): Record<string, unknown> {
  const own = styleFields(style);
  const ref = styleFields(base);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(own)) {
    if (ref[key] !== value) {
      out[key] = value;
    }
  }
  for (const key of Object.keys(ref)) {
    if (!(key in own)) {
      out[key] = key === "fontStyle" ? "normal" : key === "textTransform" ? "none" : key === "textDecorationLine" ? "none" : out[key];
    }
  }
  return out;
}

function decorationMeta(line: string): PaperTextDecoration {
  return {
    isVisible: line !== "none",
    color: null,
    skipInk: "auto",
    line: line === "none" ? "underline" : line,
    style: "solid",
    thickness: "1px",
    underlineOffset: "auto",
  };
}

function textTree(
  info: RichTextInfo,
  ctx: WalkContext,
  parent: PaperBox | null,
  parentFlow: boolean
): PaperTree {
  const { truncation } = info;
  const cssTruncates = truncation?.lines === 1 && !ctx.asHtml;
  const chars = truncation && !cssTruncates ? truncation.chars : info.chars;
  const counts = new Map<number, number>();
  for (const c of chars) {
    counts.set(c.style, (counts.get(c.style) ?? 0) + 1);
  }
  const baseIndex = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const base = info.styles[baseIndex] as RichTextStyle;
  const paragraphs: PaperRun[][] = [[]];
  const slots: string[] = [];
  let current = "";
  let currentStyle = -1;
  const flush = () => {
    if (current === "") {
      return;
    }
    const style = info.styles[currentStyle] as RichTextStyle;
    const paragraph = paragraphs.at(-1) as PaperRun[];
    slots.push(current);
    if (currentStyle === baseIndex) {
      paragraph.push(current);
    } else {
      const diff = runDiff(style, base);
      const colorDiffers = style.color.some((v, i) => Math.abs(v - (base.color[i] ?? 0)) > 1e-3);
      const meta: PaperStyleMeta = {};
      if (colorDiffers) {
        meta.fill = solidMeta(style.color);
      }
      if ("textDecorationLine" in diff) {
        meta.textDecoration = decorationMeta(String(diff.textDecorationLine));
        delete diff.textDecorationLine;
      }
      paragraph.push([
        current,
        {
          ...(Object.keys(diff).length > 0 ? { styles: diff } : {}),
          ...(Object.keys(meta).length > 0 ? { styleMeta: meta } : {}),
        },
      ]);
    }
    current = "";
  };
  for (const c of chars) {
    if (c.newline) {
      flush();
      paragraphs.push([]);
      currentStyle = -1;
      continue;
    }
    if (c.style !== currentStyle) {
      flush();
      currentStyle = c.style;
    }
    current += c.char;
  }
  flush();

  const b: Record<string, PaperParagraph> = {};
  paragraphs.forEach((runs, i) => {
    b[String(i)] = [letterId(i), runs.length > 0 ? runs : [""]];
  });

  const css: Record<string, unknown> = { ...styleFields(base) };
  const align = PAPER_TEXT_ALIGN[info.align];
  if (align) {
    css.textAlign = align;
  }
  const singleLine = truncation
    ? truncation.lines === 1
    : paragraphs.length === 1 && info.height < base.lineHeight * 1.5;
  if (cssTruncates) {
    Object.assign(css, {
      width: pxValue(info.width),
      overflow: "clip",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    });
  } else if (info.autoResize === "WIDTH_AND_HEIGHT" || (singleLine && (parentFlow || info.align === "LEFT"))) {
    css.width = "max-content";
  } else {
    css.width = pxValue(info.width);
    if (singleLine) {
      css.whiteSpace = "nowrap";
    }
  }
  const rect = { left: info.x, top: info.y, width: info.width, height: info.height };
  Object.assign(css, placement(rect, parent, parentFlow, null));
  const id = nextId(ctx);
  const node: PaperNode = {
    id,
    label: cleanLayerName(chars.map((c) => c.char).join("")) ?? "Text",
    component: "Text",
    styles: { ...css },
    "~": false,
    styleMeta: { fill: solidMeta(base.color) },
    b,
  };
  if (typeof node.styles.textDecorationLine === "string") {
    (node.styleMeta as PaperStyleMeta).textDecoration = decorationMeta(node.styles.textDecorationLine);
    delete node.styles.textDecorationLine;
  }
  return {
    node,
    children: [],
    css: { ...css, color: cssColor(base.color) },
    textSlots: slots,
    textHeight: info.height,
    singleLine,
  };
}

function markerTree(
  marker: RichTextInfo | ElementInfo,
  ctx: WalkContext,
  parent: PaperBox
): PaperTree {
  if (marker.kind === "text") {
    return textTree(marker, ctx, parent, false);
  }
  const paint = marker.paints[0];
  const css: Record<string, unknown> = {
    position: "absolute",
    left: pxValue(marker.x - parent.left),
    top: pxValue(marker.y - parent.top),
    width: pxValue(marker.width),
    height: pxValue(marker.height),
    borderRadius: pxValue(marker.cornerRadii[0]),
  };
  const ring = marker.borders.top.width > 0;
  if (ring) {
    css.border = `${pxValue(marker.borders.top.width)} solid ${marker.borders.top.color}`;
  }
  const node: PaperNode = {
    id: nextId(ctx),
    label: "Bullet",
    component: "Rectangle",
    styles: { ...css },
    "~": false,
  };
  const fullCss = { ...css };
  if (paint?.kind === "solid") {
    node.styleMeta = { fill: solidMeta(paint.color) };
    fullCss.backgroundColor = cssColor(paint.color);
  }
  return { node, children: [], css: fullCss };
}

function svgAttrName(name: string): string {
  if (name === "xlink:href") {
    return "href";
  }
  if (name.startsWith("data-") || name.startsWith("aria-")) {
    return name;
  }
  return name.replace(/[-:]([a-z])/g, (_m, c: string) => c.toUpperCase());
}

function svgRef(value: string, svg: SvgWalk): string {
  return value.replace(/url\(\s*["']?#([^"')]+)["']?\s*\)/g, (_m, id: string) => `url(#${svg.ids.get(id) ?? id})`);
}

function svgDefNode(el: Element, svg: SvgWalk, root: Element = el): PaperSvgDefNode {
  const attributes: Record<string, string> = {};
  const resolved = document.createElementNS(SVG_NS, el.tagName);
  for (const attr of Array.from(el.attributes)) {
    if (attr.name !== "class" && attr.name !== "style") {
      resolved.setAttribute(attr.name, attr.value);
    }
  }
  inlineProps(el, resolved, root);
  for (const attr of Array.from(resolved.attributes)) {
    const name = attr.name === "xlink:href" ? "href" : attr.name;
    if (name === "id") {
      attributes.id = svg.ids.get(attr.value) ?? attr.value;
    } else if (name === "href" && attr.value.startsWith("#")) {
      attributes.href = `#${svg.ids.get(attr.value.slice(1)) ?? attr.value.slice(1)}`;
    } else {
      attributes[name] = svgRef(attr.value, svg);
    }
  }
  return {
    name: el.tagName,
    type: "element",
    value: "",
    parent: null,
    attributes,
    children: flatChildren(el).map((child) => svgDefNode(child, svg, root)),
  };
}

function withAlpha(
  rgba: [number, number, number, number],
  opacity: number
): [number, number, number, number] {
  return [rgba[0], rgba[1], rgba[2], rgba[3] * (Number.isFinite(opacity) ? opacity : 1)];
}

function svgStroke(computed: CSSStyleDeclaration, svg: SvgWalk, attrs: Record<string, string>): PaperSvgStroke | null {
  const stroke = computed.stroke.trim();
  const width = Number.parseFloat(computed.strokeWidth);
  if (stroke === "none" || !(width > 0)) {
    return null;
  }
  const entry: PaperSvgStroke = { width };
  if (stroke.startsWith("url(")) {
    entry.type = "generic";
    entry.value = svgRef(stroke, svg);
    attrs.stroke = entry.value;
  } else {
    const rgba = parseColor(stroke);
    if (!rgba) {
      return null;
    }
    const color = withAlpha(rgba, Number.parseFloat(computed.strokeOpacity));
    entry.color = rgbaToPaperColor(color);
    attrs.stroke = cssColor(color);
  }
  attrs.strokeWidth = String(width);
  if (computed.strokeLinecap !== "butt") {
    entry.lineCap = computed.strokeLinecap;
    attrs.strokeLinecap = computed.strokeLinecap;
  }
  if (computed.strokeLinejoin !== "miter") {
    entry.lineJoin = computed.strokeLinejoin;
    attrs.strokeLinejoin = computed.strokeLinejoin;
  }
  const miter = Number.parseFloat(computed.strokeMiterlimit);
  if (Number.isFinite(miter) && miter !== 4) {
    entry.miterLimit = miter;
    attrs.strokeMiterlimit = String(miter);
  }
  if (computed.strokeDasharray && computed.strokeDasharray !== "none") {
    const dashes = computed.strokeDasharray
      .split(/[\s,]+/)
      .map((v) => Number.parseFloat(v))
      .filter(Number.isFinite);
    if (dashes.length > 0) {
      entry.dashArray = dashes;
      attrs.strokeDasharray = dashes.join(" ");
    }
    const offset = Number.parseFloat(computed.strokeDashoffset);
    if (offset) {
      entry.dashOffset = offset;
      attrs.strokeDashoffset = String(offset);
    }
  }
  return entry;
}

function svgTextRun(el: Element, value: string, ctx: WalkContext, svg: SvgWalk): PaperTree {
  const paint = svgPaint(el, svg);
  return {
    node: {
      id: nextId(ctx),
      label: cleanLayerName(value) ?? "Text",
      component: "SVGVisualElement",
      styles: {},
      "~": false,
      tag: "tspan",
      props: paint.props,
      styleMeta: paint.meta,
      textValue: value,
    },
    children: [],
    css: {},
    svgAttrs: paint.attrs,
  };
}

function svgPaint(
  el: Element,
  svg: SvgWalk
): { meta: PaperStyleMeta; attrs: Record<string, string>; props: Record<string, string> } {
  const meta: PaperStyleMeta = {};
  const attrs: Record<string, string> = {};
  const extra: Record<string, string> = {};
  const computed = getComputedStyle(el);
  const fill = computed.fill.trim();
  if (fill.startsWith("url(")) {
    const value = svgRef(fill, svg);
    meta.svgFill = { type: "generic", value };
    attrs.fill = value;
    if (Number.parseFloat(computed.fillOpacity) < 1) {
      extra.fillOpacity = computed.fillOpacity;
    }
  } else {
    const rgba = fill === "none" ? null : parseColor(fill);
    const color = rgba ? withAlpha(rgba, Number.parseFloat(computed.fillOpacity)) : null;
    if (color && color[3] > 0) {
      meta.svgFill = { color: rgbaToPaperColor(color) };
      attrs.fill = cssColor(color);
    } else {
      meta.svgFill = { color: rgbaToPaperColor([0, 0, 0, 1]), isVisible: false };
      attrs.fill = "none";
    }
  }
  const stroke = svgStroke(computed, svg, attrs);
  if (stroke) {
    meta.svgStroke = stroke;
    if (stroke.type === "generic" && Number.parseFloat(computed.strokeOpacity) < 1) {
      extra.strokeOpacity = computed.strokeOpacity;
    }
  }
  return { meta, attrs, props: extra };
}

function svgElementTree(el: Element, ctx: WalkContext, svg: SvgWalk): PaperTree | null {
  const tag = el.localName;
  if (PAPER_SVG_SKIPPED_TAGS.has(tag)) {
    return null;
  }
  if (PAPER_SVG_NON_RENDERED.has(tag)) {
    svg.defs.push(svgDefNode(el, svg));
    return null;
  }
  const computed = getComputedStyle(el);
  if (
    computed.display === "none" ||
    (computed.visibility !== "visible" && el.childElementCount === 0)
  ) {
    return null;
  }
  const isText = PAPER_SVG_TEXT_TAGS.has(tag);
  const props: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name === "style" || attr.name === "class" || PAPER_SVG_PAINT_ATTRS.has(attr.name)) {
      continue;
    }
    const name = svgAttrName(attr.name);
    if (name === "id") {
      props.id = svg.ids.get(attr.value) ?? attr.value;
    } else if (name === "href" && attr.value.startsWith("#")) {
      props.href = `#${svg.ids.get(attr.value.slice(1)) ?? attr.value.slice(1)}`;
    } else {
      props[name] = svgRef(attr.value, svg);
    }
  }
  const inherited = tag !== "text" && el.parentElement ? getComputedStyle(el.parentElement) : null;
  for (const [cssName, propName] of isText ? PAPER_SVG_TEXT_PRESENTATION : []) {
    const value = computed.getPropertyValue(cssName).trim();
    if (value && !el.hasAttribute(cssName) && value !== inherited?.getPropertyValue(cssName).trim()) {
      props[propName] = value;
    }
  }
  for (const [cssName, propName] of PAPER_SVG_PRESENTATION) {
    if (PAPER_SVG_PAINT_ATTRS.has(cssName) || el.hasAttribute(cssName)) {
      continue;
    }
    const value = computed.getPropertyValue(cssName).trim();
    if (value && value !== PAPER_SVG_PRESENTATION_DEFAULTS[cssName]) {
      props[propName] = svgRef(value, svg);
    }
  }
  const children: PaperTree[] = [];
  let textContent = "";
  const mixed = isText && Array.from(el.children).some((child) => !PAPER_SVG_SKIPPED_TAGS.has(child.localName));
  for (const child of Array.from(el.childNodes)) {
    if (child instanceof Element) {
      const sub = svgElementTree(child, ctx, svg);
      if (sub) {
        children.push(sub);
      }
    } else if (mixed && child.nodeType === Node.TEXT_NODE) {
      const value = (child.nodeValue ?? "").replace(/\s+/g, " ");
      if (value && computed.visibility === "visible") {
        children.push(svgTextRun(el, value, ctx, svg));
      }
    } else if (child.nodeType === Node.TEXT_NODE) {
      textContent += child.nodeValue ?? "";
    }
  }
  const content = tag === "text" ? textContent.trim() : textContent.replace(/\s+/g, " ");
  const text = children.length === 0 && content.trim() ? content : "";
  const title = el.querySelector(":scope > title")?.textContent;
  const node: PaperNode = {
    id: nextId(ctx),
    label:
      cleanLayerName(title) ??
      cleanLayerName(el.id) ??
      cleanLayerName(text) ??
      (tag[0]?.toUpperCase() ?? "") + tag.slice(1),
    component: "SVGVisualElement",
    styles: {},
    "~": false,
    tag,
    props,
  };
  if (text) {
    node.textValue = text;
  }
  const tree: PaperTree = { node, children, css: {} };
  if (PAPER_SVG_SHAPES.has(tag)) {
    const paint = svgPaint(el, svg);
    Object.assign(props, paint.props);
    if (Object.keys(paint.meta).length > 0) {
      node.styleMeta = paint.meta;
    }
    tree.svgAttrs = paint.attrs;
  }
  return tree;
}

function svgTree(
  svg: SVGSVGElement,
  ctx: WalkContext,
  parent: PaperBox | null,
  parentFlow: boolean
): PaperTree {
  const rect = svg.getBoundingClientRect();
  const style = getComputedStyle(svg);
  const restoreUses = inlineSvgUses(svg);
  const walk: SvgWalk = { defs: [], ids: new Map() };
  const prefix = `k${ctx.counter.value}_`;
  for (const withId of Array.from(svg.querySelectorAll("[id]"))) {
    walk.ids.set(withId.id, `${prefix}${withId.id}`);
  }
  const props: Record<string, string> = {};
  for (const attr of Array.from(svg.attributes)) {
    if (attr.name === "style" || attr.name === "class" || attr.name === "xmlns" || attr.name === "transform" || PAPER_SVG_PAINT_ATTRS.has(attr.name)) {
      continue;
    }
    props[svgAttrName(attr.name)] = attr.value;
  }
  props.width = String(Math.round(rect.width * 100) / 100);
  props.height = String(Math.round(rect.height * 100) / 100);
  const color = style.color;
  const css: Record<string, unknown> = {
    display: "block",
    width: pxValue(rect.width),
    height: pxValue(rect.height),
    color,
    ...transformCss(capturedTransformFor(svg), isAbsolute(parentFlow, style)),
    ...placement(
      { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      parent,
      parentFlow,
      style
    ),
  };
  const opacity = Number.parseFloat(style.opacity);
  if (opacity < 1) {
    css.opacity = opacity;
  }
  const children: PaperTree[] = [];
  for (const child of Array.from(svg.children)) {
    const sub = svgElementTree(child, ctx, walk);
    if (sub) {
      children.push(sub);
    }
  }
  restoreUses();
  const title = svg.querySelector(":scope > title")?.textContent;
  const node: PaperNode = {
    id: nextId(ctx),
    label: explicitElementName(svg) ?? cleanLayerName(title) ?? cleanLayerName(svg.id) ?? "SVG",
    component: "SVG",
    styles: { ...css },
    "~": false,
    props,
  };
  if (walk.defs.length > 0) {
    node.svgNonRenderedElements = walk.defs;
  }
  const tree: PaperTree = { node, children, css };
  if (ctx.asHtml) {
    tree.svgElement = standaloneSvg(svg, `${node.id}-`);
  }
  return tree;
}

function imageCss(el: Element, style: CSSStyleDeclaration, images: Map<string, string>): Record<string, unknown> {
  let url: string | null = null;
  if (el instanceof HTMLImageElement) {
    url = el.currentSrc || el.src;
  } else if (el instanceof HTMLCanvasElement) {
    try {
      url = el.toDataURL("image/png");
    } catch {
      url = null;
    }
  }
  if (!url) {
    return {};
  }
  const data = url.startsWith("data:") ? url : images.get(url);
  if (!data) {
    return {};
  }
  const fit = style.objectFit;
  return {
    backgroundImage: `url("${data}")`,
    backgroundSize: fit === "cover" || fit === "contain" ? fit : fit === "none" ? "auto" : "100% 100%",
    backgroundPosition: style.objectPosition,
    backgroundRepeat: "no-repeat",
  };
}

function contentFills(el: Element, rect: DOMRect, style: CSSStyleDeclaration): boolean {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const child of flatChildren(el)) {
    const childStyle = getComputedStyle(child);
    if (childStyle.position === "absolute" || childStyle.position === "fixed" || childStyle.display === "none") {
      continue;
    }
    const r = child.getBoundingClientRect();
    top = Math.min(top, r.top - (Number.parseFloat(childStyle.marginTop) || 0));
    bottom = Math.max(bottom, r.bottom + (Number.parseFloat(childStyle.marginBottom) || 0));
  }
  const textRect = contentRect(el);
  if (textRect.height > 0) {
    top = Math.min(top, textRect.top);
    bottom = Math.max(bottom, textRect.bottom);
  }
  if (!Number.isFinite(top)) {
    return false;
  }
  const innerTop = rect.top + (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.paddingTop) || 0);
  const innerBottom = rect.bottom - (Number.parseFloat(style.borderBottomWidth) || 0) - (Number.parseFloat(style.paddingBottom) || 0);
  if (Math.abs(top - innerTop) >= 1 || Math.abs(bottom - innerBottom) >= 1) {
    return false;
  }
  const singleRow =
    style.display.endsWith("flex") &&
    style.flexDirection.startsWith("row") &&
    style.flexWrap === "nowrap";
  return (
    !singleRow ||
    flatChildren(el).length === 0 ||
    flatChildren(el).some((child) => setsRowHeight(child, innerBottom - innerTop))
  );
}

function textFills(el: Element, rect: DOMRect, style: CSSStyleDeclaration): boolean {
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (flatChildren(el).length > 0 || !Number.isFinite(lineHeight) || lineHeight <= 0) {
    return false;
  }
  const lines = Math.max(1, Math.round(contentRect(el).height / lineHeight));
  const inset =
    (Number.parseFloat(style.paddingTop) || 0) +
    (Number.parseFloat(style.paddingBottom) || 0) +
    (Number.parseFloat(style.borderTopWidth) || 0) +
    (Number.parseFloat(style.borderBottomWidth) || 0);
  return Math.abs(lines * lineHeight + inset - rect.height) < 1;
}

function setsRowHeight(child: Element, rowHeight: number): boolean {
  const style = getComputedStyle(child);
  if (style.position === "absolute" || style.position === "fixed" || style.display === "none") {
    return false;
  }
  const rect = child.getBoundingClientRect();
  const outer =
    rect.height + (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0);
  if (Math.abs(outer - rowHeight) >= 1) {
    return false;
  }
  return !stretchedInRow(child, style) || textFills(child, rect, style) || contentFills(child, rect, style);
}

function elementTree(
  el: Element,
  ctx: WalkContext,
  parent: PaperBox | null,
  parentFlow: boolean
): PaperTree | null {
  const tag = el.localName;
  if (IGNORED_TAGS.has(tag)) {
    return null;
  }
  if (el.namespaceURI === SVG_NS) {
    return el instanceof SVGSVGElement ? svgTree(el, ctx, parent, parentFlow) : null;
  }
  const style = getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") {
    return null;
  }
  const rect = elementRect(el, style);
  if ((rect.width === 0 && rect.height === 0) || isCollapsedPseudo(el, rect)) {
    return null;
  }
  const host = contentHost(el);
  const flow = host === el && isFlowContainer(style);
  const box = paddingBox(el, rect);
  const children: PaperTree[] = [];
  const nameFor = (text: string) => cleanLayerName(text) ?? "Text";
  const marker = listMarker(el, style, nameFor);
  if (marker) {
    children.push(markerTree(marker, ctx, box));
  }
  const childNodes = flatChildNodes(host);
  const wholeContent = childNodes.every(isInlineTextNode);
  let pending: Node[] = [];
  const flushText = () => {
    if (pending.length === 0) {
      return;
    }
    const run = buildInlineRun(pending, host, wholeContent, nameFor);
    if (run) {
      children.push(textTree(run, ctx, box, flow));
    }
    pending = [];
  };
  for (const child of childNodes) {
    if (isInlineTextNode(child)) {
      pending.push(child);
      continue;
    }
    flushText();
    if (child instanceof Element) {
      const sub = elementTree(child, ctx, box, flow);
      if (sub) {
        children.push(sub);
      }
    }
  }
  flushText();

  const fit = flow ? null : paddedText(host, children, box, rect, style);
  const hug = fit !== null;
  const stretchedX = parentFlow && stretchedInColumn(el, style);
  const stretchedY = parentFlow && stretchedInRow(el, style);
  if (fit) {
    hugText(children[0] as PaperTree);
    if (stretchedX || !fit.hugWidth) {
      fillText(children[0] as PaperTree, rect, style);
    }
  }
  const css: Record<string, unknown> = {
    ...(flow ? containerCss(style) : {}),
    ...(hug ? { display: "flex", flexDirection: "column" } : {}),
    ...boxCss(style, ctx.images),
    ...imageCss(el, style, ctx.images),
    ...transformCss(capturedTransformFor(el), isAbsolute(parentFlow, style)),
  };
  if (fit) {
    if (!(fit.hugWidth || stretchedX)) {
      css.width = pxValue(rect.width);
    }
    if (!(fit.hugHeight || stretchedY)) {
      css.height = pxValue(rect.height);
    }
  } else if (!(flow && hugsRow(el, style, rect))) {
    css.width = pxValue(rect.width);
    const contentSized = flow && contentFills(el, rect, style);
    if (!contentSized) {
      css.height = pxValue(rect.height);
    }
  }
  Object.assign(
    css,
    placement({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }, parent, parentFlow, style)
  );
  const isImage = tag === "img" || tag === "canvas";
  const component = children.length === 0 ? "Rectangle" : "Frame";
  const node: PaperNode = {
    id: nextId(ctx),
    label: labelFor(el, isImage ? "Image" : component),
    component,
    styles: { ...css },
    "~": false,
  };
  const bg = parseColor(String(css.backgroundColor ?? ""));
  if (bg && bg[3] > 0) {
    delete node.styles.backgroundColor;
    node.styleMeta = { fill: solidMeta(bg) };
  }
  const tree: PaperTree = { node, children, css };
  const componentName = cleanLayerName(el.getAttribute(COMPONENT_ATTRIBUTE));
  if (componentName) {
    tree.componentName = componentName;
  }
  return tree;
}

function hugsRow(el: Element, style: CSSStyleDeclaration, rect: DOMRect): boolean {
  if (!style.display.includes("flex") || style.flexDirection !== "row" || style.flexWrap !== "nowrap") {
    return false;
  }
  let right = rect.left;
  let left = rect.right;
  let count = 0;
  for (const child of flatChildren(el)) {
    const childStyle = getComputedStyle(child);
    if (childStyle.position === "absolute" || childStyle.position === "fixed" || childStyle.display === "none") {
      continue;
    }
    if (Number.parseFloat(childStyle.flexGrow) > 0) {
      return false;
    }
    count += 1;
    const childRect = child.getBoundingClientRect();
    right = Math.max(right, childRect.right + (Number.parseFloat(childStyle.marginRight) || 0));
    left = Math.min(left, childRect.left - (Number.parseFloat(childStyle.marginLeft) || 0));
  }
  const textRect = contentRect(el);
  right = Math.max(right, textRect.right);
  if (textRect.width > 0) {
    left = Math.min(left, textRect.left);
  }
  const trailing = (Number.parseFloat(style.paddingRight) || 0) + (Number.parseFloat(style.borderRightWidth) || 0);
  const leading = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.borderLeftWidth) || 0);
  return (
    count > 0 &&
    !style.justifyContent.startsWith("space-") &&
    Math.abs(right + trailing - rect.right) < 1 &&
    Math.abs(left - leading - rect.left) < 1
  );
}

function paddedText(
  el: Element,
  children: PaperTree[],
  box: PaperBox,
  rect: DOMRect,
  style: CSSStyleDeclaration
): PaperPadFit | null {
  const [only] = children;
  if (children.length !== 1 || !only || only.node.component !== "Text") {
    return null;
  }
  const left = Number(String(only.css.left ?? "").replace("px", ""));
  const top = Number(String(only.css.top ?? "").replace("px", ""));
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padTop = Number.parseFloat(style.paddingTop) || 0;
  const horizontal =
    padLeft + (Number.parseFloat(style.paddingRight) || 0) + (Number.parseFloat(style.borderLeftWidth) || 0) + (Number.parseFloat(style.borderRightWidth) || 0);
  const vertical =
    padTop + (Number.parseFloat(style.paddingBottom) || 0) + (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
  const width = only.css.width === "max-content" ? null : Number(String(only.css.width).replace("px", ""));
  const natural = contentRect(el).width;
  only.naturalFit = width === null || Math.abs(natural - width) < 1;
  const contentWidth = rect.width - horizontal;
  const contentHeight = rect.height - vertical;
  const textWidth = width ?? natural;
  const textHeight = only.textHeight ?? 0;
  if (
    !(
      Math.abs(left - padLeft) < 0.75 &&
      Math.abs(top - padTop) < 1 &&
      textWidth <= contentWidth + 0.75 &&
      textHeight <= contentHeight + 0.75 &&
      box.width > 0
    )
  ) {
    return null;
  }
  return {
    hugWidth: Boolean(only.singleLine && only.naturalFit) && Math.abs(contentWidth - natural) < 0.75,
    hugHeight: Math.abs(contentHeight - textHeight) < 0.75,
  };
}

function horizontalPadding(style: CSSStyleDeclaration): number {
  return (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
}

function stretchedInRow(el: Element, style: CSSStyleDeclaration): boolean {
  const parent = layoutParent(el);
  if (!parent) {
    return false;
  }
  const parentStyle = getComputedStyle(parent);
  const inset =
    (Number.parseFloat(parentStyle.paddingTop) || 0) + (Number.parseFloat(parentStyle.paddingBottom) || 0);
  return (
    parentStyle.display.includes("flex") &&
    parentStyle.flexDirection.startsWith("row") &&
    parentStyle.flexWrap === "nowrap" &&
    PAPER_STRETCH_ALIGNS.has(style.alignSelf === "auto" ? parentStyle.alignItems : style.alignSelf) &&
    Math.abs(el.getBoundingClientRect().height - parent.clientHeight + inset) < 0.75
  );
}

function stretchedInColumn(el: Element, style: CSSStyleDeclaration): boolean {
  const parent = layoutParent(el);
  if (!parent) {
    return false;
  }
  const parentStyle = getComputedStyle(parent);
  return (
    parentStyle.display.includes("flex") &&
    parentStyle.flexDirection.startsWith("column") &&
    PAPER_STRETCH_ALIGNS.has(style.alignSelf === "auto" ? parentStyle.alignItems : style.alignSelf) &&
    Math.abs(el.getBoundingClientRect().width - parent.clientWidth + horizontalPadding(parentStyle)) < 0.75
  );
}

function fillText(tree: PaperTree, rect: DOMRect, style: CSSStyleDeclaration): void {
  const inset =
    (Number.parseFloat(style.paddingLeft) || 0) +
    (Number.parseFloat(style.paddingRight) || 0) +
    (Number.parseFloat(style.borderLeftWidth) || 0) +
    (Number.parseFloat(style.borderRightWidth) || 0);
  const width = tree.css.width;
  const fills =
    width === "max-content" ||
    Math.abs(Number.parseFloat(String(width)) - (rect.width - inset)) < 0.75;
  if (!fills) {
    return;
  }
  for (const target of [tree.node.styles, tree.css]) {
    delete target.width;
    if (!target.textOverflow) {
      delete target.whiteSpace;
    }
  }
}

function hugText(tree: PaperTree): void {
  for (const target of [tree.node.styles, tree.css]) {
    delete target.position;
    delete target.left;
    delete target.top;
    if (tree.singleLine && tree.naturalFit) {
      target.width = "max-content";
    }
  }
}

function stripPlacement(css: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(css)) {
    if (!PAPER_PLACEMENT_KEYS.has(key)) {
      out[key] = value;
    }
  }
  return out;
}

function placementOnly(css: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(css)) {
    if (PAPER_PLACEMENT_KEYS.has(key)) {
      out[key] = value;
    }
  }
  return out;
}

function roundedCss(css: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(css)) {
    out[key] = typeof value === "string" ? value.replace(/-?\d+(\.\d+)?px/g, (m) => `${Math.round(Number.parseFloat(m))}px`) : value;
  }
  return out;
}

function colorless(css: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(css)) {
    out[key] =
      typeof value === "string" && !key.startsWith("__")
        ? value.replace(PAPER_COLOR_RE, "@")
        : value;
  }
  return out;
}

function colorSlots(
  tree: PaperTree,
  root = true,
  out: PaperColorSlot[] = []
): PaperColorSlot[] {
  const css = root ? stripPlacement(tree.css) : tree.css;
  for (const [key, value] of Object.entries(css)) {
    if (typeof value === "string" && !key.startsWith("__")) {
      for (const match of value.match(PAPER_COLOR_RE) ?? []) {
        out.push({ key, value: match });
      }
    }
  }
  for (const child of tree.children) {
    colorSlots(child, false, out);
  }
  return out;
}

function templateLiteral(parts: string[], names: string[]): string {
  const escape = (text: string) => text.replace(/[\\`$]/g, (m) => `\\${m}`);
  let out = escape(parts[0] ?? "");
  names.forEach((name, i) => {
    out += `\${${name}}${escape(parts[i + 1] ?? "")}`;
  });
  return `\`${out}\``;
}

function boundStyle(
  css: Record<string, unknown>,
  bindings: PaperBindings
): Map<string, string> {
  const exprs = new Map<string, string>();
  for (const [key, value] of Object.entries(css)) {
    if (typeof value !== "string" || key.startsWith("__")) {
      continue;
    }
    const tokens = value.match(PAPER_COLOR_RE) ?? [];
    if (tokens.length === 0) {
      continue;
    }
    const names: (string | undefined)[] = tokens.map(() => {
      const slot = bindings.colorCursor.value;
      bindings.colorCursor.value += 1;
      return bindings.colorNames.get(slot);
    });
    if (names.every((name) => name === undefined)) {
      continue;
    }
    const parts = value.split(PAPER_COLOR_RE);
    const pieces: string[] = [parts[0] ?? ""];
    const bound: string[] = [];
    tokens.forEach((token, i) => {
      const name = names[i];
      if (name) {
        bound.push(name);
        pieces.push(parts[i + 1] ?? "");
      } else {
        pieces[pieces.length - 1] += `${token}${parts[i + 1] ?? ""}`;
      }
    });
    exprs.set(key, bound.length === 1 && pieces.every((piece) => piece === "") ? (bound[0] ?? "") : templateLiteral(pieces, bound));
  }
  return exprs;
}

function shapeOf(tree: PaperTree, root = true): string {
  const css = colorless(roundedCss(root ? stripPlacement(tree.css) : tree.css));
  const node = tree.node;
  const textShape = node.b
    ? JSON.stringify(
        Object.values(node.b).map(([, runs]) =>
          runs.map((run) => (typeof run === "string" ? "$" : ["$", run[1]]))
        )
      )
    : "";
  return JSON.stringify([
    node.component,
    node.tag,
    node.props,
    css,
    textShape,
    tree.children.map((child) => shapeOf(child, false)),
  ]);
}

function collectSlots(tree: PaperTree, out: string[] = []): string[] {
  out.push(...(tree.textSlots ?? []));
  for (const child of tree.children) {
    collectSlots(child, out);
  }
  return out;
}

function componentIdentifier(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const pascal = words.map((w) => (w[0]?.toUpperCase() ?? "") + w.slice(1)).join("");
  return /^[A-Za-z]/.test(pascal) ? pascal : `Component${pascal}`;
}

function jsValue(key: string, value: unknown): string {
  if (typeof value === "number" || PAPER_UNITLESS.has(key)) {
    const n = Number(value);
    return Number.isFinite(n) ? String(n) : JSON.stringify(String(value));
  }
  return JSON.stringify(String(value));
}

function styleLiteral(
  css: Record<string, unknown>,
  spread: boolean,
  exprs: Map<string, string> = new Map()
): string {
  const parts = Object.entries(css).map(
    ([k, v]) => `${k}:${exprs.get(k) ?? jsValue(k, v)}`
  );
  if (spread) {
    parts.push("...style");
  }
  return `{${parts.join(",")}}`;
}

interface JsxResult {
  source: string;
  compiled: string;
}

function defJsx(def: PaperSvgDefNode, ids: { value: number }): JsxResult {
  const id = letterId(ids.value);
  ids.value += 1;
  const entries = Object.entries(def.attributes).map(([k, v]) => [svgAttrName(k), v] as const);
  const children = def.children.map((child) => defJsx(child, ids));
  const attrs = entries.map(([k, v]) => ` ${k}=${JSON.stringify(v)}`).join("");
  const compiledAttrs = entries.map(([k, v]) => `,${JSON.stringify(k)}:${JSON.stringify(v)}`).join("");
  const source =
    children.length === 0
      ? `<${def.name}${attrs} $id="${id}" />`
      : `<${def.name}${attrs} $id="${id}">${children.map((c) => c.source).join("")}</${def.name}>`;
  const compiled = `$j(${JSON.stringify(def.name)},{$id:${JSON.stringify(id)}${compiledAttrs}}${children.length > 0 ? `,${children.map((c) => c.compiled).join(",")}` : ""})`;
  return { source, compiled };
}

function jsxFor(
  tree: PaperTree,
  ids: { value: number },
  bindings: PaperBindings,
  depth: number,
  root: boolean
): JsxResult {
  const { slotNames, slotCursor } = bindings;
  const id = letterId(ids.value);
  ids.value += 1;
  const pad = "  ".repeat(depth + 2);
  const css = root ? stripPlacement(tree.css) : tree.css;
  const node = tree.node;
  let tag = "div";
  let attrs = "";
  let compiledAttrs = "";
  if (node.component === "SVG" || node.component === "SVGVisualElement") {
    tag = node.component === "SVG" ? "svg" : (node.tag ?? "g");
    for (const [k, v] of Object.entries({ ...(node.props ?? {}), ...(tree.svgAttrs ?? {}) })) {
      if (k === "children") {
        continue;
      }
      attrs += ` ${k}=${JSON.stringify(v)}`;
      compiledAttrs += `,${JSON.stringify(k)}:${JSON.stringify(v)}`;
    }
  }
  const styleProp = Object.keys(css).length > 0 || root;
  const exprs = boundStyle(css, bindings);
  const sourceStyle = styleProp ? ` style={${styleLiteral(css, false, exprs)}}` : "";
  const compiledStyle = styleProp ? `style:${styleLiteral(css, root, exprs)},` : "";
  const childSources: string[] = [];
  const childCompiled: string[] = [];
  if (node.b) {
    const paragraphs = Object.values(node.b);
    paragraphs.forEach(([, runs], pIndex) => {
      if (pIndex > 0) {
        const brId = letterId(ids.value);
        ids.value += 1;
        childSources.push(`<br $id="${brId}" />`);
        childCompiled.push(`$j("br",{$id:${JSON.stringify(brId)}})`);
      }
      for (const run of runs) {
        const text = typeof run === "string" ? run : run[0];
        if (text === "") {
          continue;
        }
        const slot = slotCursor.value;
        slotCursor.value += 1;
        const prop = slotNames.get(slot);
        const sourceText = prop ? `{${prop}}` : `{${JSON.stringify(text)}}`;
        const compiledText = prop ?? JSON.stringify(text);
        if (typeof run === "string") {
          childSources.push(sourceText);
          childCompiled.push(compiledText);
        } else {
          const runCss: Record<string, unknown> = { ...(run[1].styles ?? {}) };
          const decoration = run[1].styleMeta?.textDecoration;
          if (decoration) {
            runCss.textDecorationLine = decoration.isVisible ? decoration.line : "none";
          }
          const fill = run[1].styleMeta?.fill?.[0];
          if (fill) {
            const color = parseColor(String(tree.css.__runColors ?? ""));
            if (color) {
              runCss.color = cssColor(color);
            }
          }
          const spanId = letterId(ids.value);
          ids.value += 1;
          childSources.push(`<span style={${styleLiteral(runCss, false)}} $id="${spanId}">${sourceText}</span>`);
          childCompiled.push(`$j("span",{style:${styleLiteral(runCss, false)},$id:${JSON.stringify(spanId)}},${compiledText})`);
        }
      }
    });
  } else if (node.textValue) {
    childSources.push(`{${JSON.stringify(node.textValue)}}`);
    childCompiled.push(JSON.stringify(node.textValue));
  }
  for (const def of node.svgNonRenderedElements ?? []) {
    const sub = defJsx(def, ids);
    childSources.push(sub.source);
    childCompiled.push(sub.compiled);
  }
  for (const child of tree.children) {
    const sub = jsxFor(child, ids, bindings, depth + 1, false);
    childSources.push(sub.source);
    childCompiled.push(sub.compiled);
  }
  const open = `<${tag}${attrs}${sourceStyle} $id="${id}"`;
  const source =
    childSources.length === 0
      ? `${pad}${open} />`
      : `${pad}${open}>\n${childSources.map((c) => (c.startsWith(pad) ? c : `${pad}  ${c}`)).join("\n")}\n${pad}</${tag}>`;
  const compiled = `$j(${JSON.stringify(tag)},{${compiledStyle}$id:${JSON.stringify(id)}${compiledAttrs}}${childCompiled.length > 0 ? `,${childCompiled.join(",")}` : ""})`;
  return { source, compiled };
}

function buildComponent(
  name: string,
  main: PaperTree,
  slotNames: Map<number, string>,
  defaults: string[],
  colorNames: Map<number, string>,
  colorDefaults: PaperColorSlot[]
): PaperComponent {
  const ids = { value: 0 };
  const jsx = jsxFor(
    main,
    ids,
    { slotNames, slotCursor: { value: 0 }, colorNames, colorCursor: { value: 0 } },
    0,
    true
  );
  const identifier = componentIdentifier(name);
  const colorProps = new Set(colorNames.values());
  const propEntries = [
    ...[...slotNames.entries()].map(([slot, prop]) => [prop, defaults[slot] ?? ""] as const),
    ...[...colorNames.entries()].map(([slot, prop]) => [prop, colorDefaults[slot]?.value ?? ""] as const),
  ];
  const sourceParams = propEntries.length > 0 ? `{ ${propEntries.map(([p, d]) => `${p} = ${JSON.stringify(d)}`).join(", ")} }` : "";
  const compiledParams = [...propEntries.map(([p, d]) => `${p}=${JSON.stringify(d)}`), "style"].join(",");
  const source = `export default function ${identifier}(${sourceParams}) {\n  return (\n${jsx.source}\n  );\n}\n`;
  const code = `function $c({${compiledParams}}){return(${jsx.compiled});}\nexports.default=$c;`;
  const propDeclarations: PaperPropDeclaration[] = propEntries.map(([prop]) => ({
    type: "value",
    name: prop,
    control: colorProps.has(prop)
      ? { type: "color", options: {}, multiple: false }
      : { type: "string", options: {} },
    hasDefault: true,
  }));
  return {
    id: `K${hash(`${name}\n${code}`)}`,
    name: identifier,
    source,
    idCounters: { "0": ids.value },
    bindings: { tokens: {} },
    compiled: {
      code,
      imports: [],
      tokens: [],
      propDeclarations,
      description: null,
      compilerVersion: PAPER_COMPILER_VERSION,
      layers: ids.value,
    },
  };
}

function findComponents(tree: PaperTree, out: PaperTree[] = []): PaperTree[] {
  if (tree.componentName) {
    out.push(tree);
  }
  for (const child of tree.children) {
    findComponents(child, out);
  }
  return out;
}

function propNameFor(index: number, total: number): string {
  return total === 1 ? "label" : `label${index + 1}`;
}

function resolveComponents(root: PaperTree): Map<string, PaperComponentEntry> {
  const entries = new Map<string, PaperComponentEntry>();
  const occurrences = new Map<string, PaperTree[]>();
  for (const tree of findComponents(root)) {
    const name = tree.componentName as string;
    occurrences.set(name, [...(occurrences.get(name) ?? []), tree]);
  }
  for (const [name, list] of occurrences) {
    const main = list[0] as PaperTree;
    const shape = shapeOf(main);
    const mainSlots = collectSlots(main);
    const matching = list.filter((t) => shapeOf(t) === shape);
    const differing = mainSlots
      .map((value, i) => ({ value, i }))
      .filter(({ value, i }) => matching.some((t) => collectSlots(t)[i] !== value))
      .map(({ i }) => i);
    const propNames = new Map<number, string>();
    differing.forEach((slot, k) => propNames.set(slot, propNameFor(k, differing.length)));
    const mainColors = colorSlots(main);
    const colorNames = new Map<number, string>();
    const used = new Set(propNames.values());
    mainColors.forEach(({ key, value }, i) => {
      if (!matching.some((t) => colorSlots(t)[i]?.value !== value)) {
        return;
      }
      let prop = key;
      for (let n = 2; used.has(prop); n++) {
        prop = `${key}${n}`;
      }
      used.add(prop);
      colorNames.set(i, prop);
    });
    const component = buildComponent(name, main, propNames, mainSlots, colorNames, mainColors);
    entries.set(name, { component, slots: mainSlots, shape, propNames, colorNames });
    for (const tree of matching) {
      const slots = collectSlots(tree);
      const colors = colorSlots(tree);
      const props: Record<string, unknown> = {};
      for (const [slot, prop] of propNames) {
        props[prop] = slots[slot] ?? "";
      }
      for (const [slot, prop] of colorNames) {
        props[prop] = colors[slot]?.value ?? "";
      }
      tree.node = {
        id: tree.node.id,
        label: component.name,
        component: "Frame",
        styles: {},
        "~": false,
        ref: {
          id: component.id,
          kind: 1,
          props,
          overrides: { $root: { styles: placementOnly(tree.css) } },
          "~": false,
        },
      };
      tree.children = [];
    }
  }
  return entries;
}

function flatten(tree: PaperTree, embed: PaperEmbed): void {
  embed.nodes[tree.node.id] = tree.node;
  if (tree.children.length > 0) {
    embed.parentToChildrenIndex[tree.node.id] = tree.children.map((c) => c.node.id);
  }
  for (const child of tree.children) {
    flatten(child, embed);
  }
}

function collectImageUrls(root: Element): string[] {
  const urls = new Set<string>();
  const elements = [root, ...flatDescendants(root)].flatMap((el) => {
    const host = contentHost(el);
    return host === el ? [el] : [el, ...Array.from(host.querySelectorAll("*"))];
  });
  for (const el of elements) {
    if (el instanceof HTMLImageElement) {
      const url = el.currentSrc || el.src;
      if (url && !url.startsWith("data:")) {
        urls.add(url);
      }
    }
    for (const url of cssUrls(getComputedStyle(el))) {
      if (!url.startsWith("data:")) {
        urls.add(url);
      }
    }
  }
  return [...urls];
}

export async function buildPaperTree(
  element: HTMLElement,
  prefix: string,
  asHtml = false
): Promise<PaperTree> {
  const restoreCollected = captureElement(element);
  let urls: string[];
  try {
    urls = collectImageUrls(element);
  } finally {
    restoreCollected();
  }
  const assets = await loadImageAssets(
    urls.map((url) => ({ url, scaleMode: "FILL" }))
  );
  const images = new Map<string, string>();
  for (const [url, asset] of assets) {
    images.set(url, asset.dataUrl);
  }
  const ctx: WalkContext = { images, counter: { value: 0 }, prefix, asHtml };
  const restore = captureElement(element);
  let tree: PaperTree | null;
  try {
    tree = elementTree(element, ctx, null, false);
  } finally {
    restore();
  }
  if (!tree) {
    throw new Error("Element produced no extractable layout");
  }
  return tree;
}

export async function buildPaperEmbed(
  element: HTMLElement,
  options: PaperBuildOptions = {}
): Promise<PaperEmbed> {
  const embedId = randomId();
  const tree = await buildPaperTree(element, `temp_${embedId}_`);
  if (options.name) {
    tree.node.label = options.name;
  }
  const entries = resolveComponents(tree);
  const rect = element.getBoundingClientRect();
  const left = Math.round(-rect.width / 2);
  const top = Math.round(-rect.height / 2);
  if (tree.node.ref) {
    tree.node.ref.overrides.$root = { styles: { left, top } };
  } else {
    tree.node.styles.left = left;
    tree.node.styles.top = top;
  }
  tree.node.tempWidth = Math.round(rect.width);
  tree.node.tempHeight = Math.round(rect.height);
  const embed: PaperEmbed = {
    id: embedId,
    fileId: PAPER_FILE_ID,
    topLevelNodeIds: [tree.node.id],
    nodes: {},
    images: {},
    parentToChildrenIndex: {},
    oldIdToNewIdMap: {},
    positions: { [tree.node.id]: [left, top] },
    layoutCaptures: {
      [tree.node.id]: {
        layoutMode: "freeform",
        mainAxis: "width",
        textWasMultiline: false,
      },
    },
  };
  flatten(tree, embed);
  if (entries.size > 0) {
    embed.components = Object.fromEntries(
      [...entries.values()].map((e) => [e.component.id, e.component])
    );
  }
  return embed;
}

export function paperEmbedHtml(embed: PaperEmbed, fallback: string): string {
  const json = JSON.stringify(embed).replaceAll("-->", "--\\u003e");
  return `<meta charset="utf-8"><!--<paper-paste-start data-embed="${json}"></paper-paste-start>-->${fallback}`;
}

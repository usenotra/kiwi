import {
  SceneBuilder,
  solidFill,
  transformAt,
} from "../builders/scene-builder.js";
import {
  IGNORED_TAGS,
  LAYER_WORD_SPLIT_RE,
  MAX_LAYER_NAME_LENGTH,
  SVG_GEOMETRY_SELECTOR,
  TEXT_ALIGN_MAP,
  WEIGHT_TO_STYLE,
  WHITESPACE_GLOBAL_RE,
  WHITESPACE_RE,
} from "../constants/dom-to-scene.js";
import { FLEX_DISPLAYS } from "../constants/auto-layout.js";
import {
  COMPONENT_ATTRIBUTE,
  STACK_CHILD_KEYS,
} from "../constants/components.js";
import { OBJECT_FIT_SCALE_MODE } from "../constants/css-paint.js";
import { CLIP_MASK_SHAPE, IDENTITY_AFFINE } from "../constants/svg-clip.js";
import { SVG_TEXT_SKIPPED_CONTAINERS } from "../constants/svg-text.js";
import { loadTextFont, parseFontSources } from "../fonts/loader.js";
import type { GradientSpec, ImageLayer, PaintBox } from "../types/css-paint.js";
import type {
  BorderSide,
  BoxBorders,
  BuildSceneFromElementOptions,
  ElementInfo,
  EmitContext,
  LayoutNode,
  SvgClip,
  SvgEffectGroup,
  SvgInfo,
  SvgShape,
} from "../types/dom-to-scene.js";
import type {
  FrameAutoLayout,
  Guid,
  Paint,
  SceneNode,
  StackChildOptions,
  Transform,
} from "../types/scene.js";
import type { StyleGetter } from "../types/svg-clip.js";
import type { PathPoint, PathSubpath } from "../types/svg-path.js";
import type { VectorSegment } from "../types/vector-network.js";
import { mapSubpath } from "../utils/svg-path.js";
import {
  flexItemInfo,
  inferAutoLayout,
  inferPaddedBox,
} from "../utils/auto-layout.js";
import { captureElement, capturedTransformFor } from "../utils/capture.js";
import { diffInstance } from "../utils/components.js";
import { parseColor } from "../utils/css-color.js";
import { parseBlendMode } from "../utils/css-value.js";
import {
  backgroundBlurEffect,
  cssBackgroundLayers,
  gradientPaint,
  imagePaint,
  layerPaint,
  parseBoxShadow,
} from "../utils/css-paint.js";
import { elementRect } from "../utils/element-rect.js";
import { flatChildNodes } from "../utils/flat-tree.js";
import { contentHost } from "../utils/form-fields.js";
import { outlineOf } from "../utils/outline.js";
import { loadImageAssets } from "../utils/image-asset.js";
import { isCollapsedPseudo } from "../utils/pseudo-elements.js";
import { resolveSvgPaint } from "../utils/svg-paint.js";
import { strokeScales } from "../utils/svg-stroke.js";
import {
  buildInlineRun,
  buildSvgText,
  emitRichText,
  isInlineTextNode,
  listMarker,
} from "./rich-text.js";
import { isRectClip, subpathBounds } from "../utils/polygon.js";
import {
  collectSvgClipSources,
  createStyleCache,
  resolveClip,
  svgClipRefs,
  svgShapeRuns,
} from "../utils/svg-clip.js";
import {
  cssFilterEffects,
  svgElementStyling,
  svgShapeStyling,
} from "../utils/svg-effects.js";
import {
  svgPrimitiveAttrs,
  svgPrimitiveToSubpaths,
} from "../utils/svg-primitive.js";
import { inlineSvgMarkers } from "../utils/svg-marker.js";
import { inlineSvgUses } from "../utils/svg-use.js";
import { TextLayoutCache } from "../utils/text-layout.js";

export type { BuildSceneFromElementOptions } from "../types/dom-to-scene.js";

const SVG_DASH_SEPARATOR_RE = /[\s,]+/;
const SVG_DASH_LENGTH_RE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:px)?$/i;

function opacityValue(value: string): number | undefined {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed < 1 ? Math.max(0, parsed) : undefined;
}

function isRendered(
  el: Element,
  svg: SVGSVGElement,
  getStyle: StyleGetter
): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (getStyle(node).display === "none") {
      return false;
    }
    if (node === svg) {
      break;
    }
  }
  return true;
}

function svgTitle(el: Element): string | null {
  for (const child of Array.from(el.children)) {
    if (child.tagName.toLowerCase() === "title") {
      return cleanLayerName(child.textContent);
    }
  }
  return null;
}

function svgShapeName(el: Element): string | undefined {
  const own = svgTitle(el) ?? cleanLayerName(el.getAttribute("id"));
  if (own) {
    return own;
  }
  const parent = el.parentElement;
  const siblings = parent
    ? Array.from(parent.children).filter(
        (child) => !["title", "desc"].includes(child.tagName.toLowerCase())
      )
    : [];
  if (parent && parent.tagName.toLowerCase() === "g" && siblings.length === 1) {
    return svgTitle(parent) ?? cleanLayerName(parent.getAttribute("id")) ?? undefined;
  }
  return undefined;
}


function svgStrokeCap(value: string): string {
  switch (value.trim()) {
    case "round":
      return "ROUND";
    case "square":
      return "SQUARE";
    default:
      return "NONE";
  }
}

function svgStrokeJoin(value: string): string {
  switch (value.trim()) {
    case "round":
      return "ROUND";
    case "bevel":
      return "BEVEL";
    default:
      return "MITER";
  }
}

export function parseSvgDasharray(value: string | null): number[] | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === "none") {
    return undefined;
  }

  const pattern: number[] = [];
  for (const part of trimmed.split(SVG_DASH_SEPARATOR_RE)) {
    if (!SVG_DASH_LENGTH_RE.test(part)) {
      return undefined;
    }
    const parsed = Number.parseFloat(part);
    if (!Number.isFinite(parsed)) {
      return undefined;
    }
    pattern.push(parsed);
  }

  if (!pattern.some((item) => item > 0)) {
    return undefined;
  }

  return pattern.length % 2 === 0 ? pattern : [...pattern, ...pattern];
}

function svgStrokeWeight(shape: SvgShape): number | undefined {
  if (!(shape.stroke || shape.strokeGradient)) {
    return undefined;
  }
  return shape.strokeWidth > 0 ? shape.strokeWidth : 1;
}

export function cleanLayerName(input: string | null | undefined): string | null {
  const cleaned = input?.replace(WHITESPACE_GLOBAL_RE, " ").trim();
  if (!cleaned) {
    return null;
  }
  if (cleaned.length <= MAX_LAYER_NAME_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_LAYER_NAME_LENGTH - 3).trim()}...`;
}

function titleCase(input: string): string {
  return input
    .split(LAYER_WORD_SPLIT_RE)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function leadingCommentName(el: Element): string | null {
  let sibling = el.previousSibling;
  while (sibling) {
    if (sibling.nodeType === Node.TEXT_NODE) {
      if ((sibling.textContent ?? "").trim() === "") {
        sibling = sibling.previousSibling;
        continue;
      }
      return null;
    }
    if (sibling.nodeType === Node.COMMENT_NODE) {
      return cleanLayerName(sibling.textContent);
    }
    return null;
  }
  return null;
}

export function explicitElementName(el: Element): string | null {
  return (
    cleanLayerName(el.getAttribute("data-figma-name")) ??
    cleanLayerName(el.getAttribute("data-layer-name")) ??
    cleanLayerName(el.getAttribute("aria-label")) ??
    cleanLayerName(el.getAttribute("title"))
  );
}

function compactText(input: string | null | undefined): string | null {
  return cleanLayerName(input);
}

function compactElementText(el: Element): string | null {
  const text = compactText(el.textContent);
  if (!text) {
    return null;
  }
  if (text.length > 48) {
    return null;
  }
  if (el.children.length > 1 && text.length > 24) {
    return null;
  }
  return text;
}

function numericFontWeight(fontWeight: string): number {
  if (fontWeight === "bold") {
    return 700;
  }
  if (fontWeight === "normal") {
    return 400;
  }
  const parsed = Number.parseInt(fontWeight, 10);
  return Number.isFinite(parsed) ? parsed : 400;
}

function textLayerName(
  text: string,
  fontSize: number,
  fontWeight: string,
  parentTag: string
): string {
  const label = compactText(text) ?? "Text";
  const weight = numericFontWeight(fontWeight);
  if (fontSize >= 28) {
    return `Heading - ${label}`;
  }
  if (parentTag === "p") {
    return `Paragraph - ${label}`;
  }
  if (weight >= 600 || parentTag === "button") {
    return `Label - ${label}`;
  }
  return `Text - ${label}`;
}

function elementFallbackName(
  el: Element,
  tag: string,
  style: CSSStyleDeclaration,
  rect: DOMRect,
  cornerRadii: [number, number, number, number],
  borders: BoxBorders
): string {
  const role = cleanLayerName(el.getAttribute("role"));
  if (role) {
    return titleCase(role);
  }

  const text = compactElementText(el);
  if (tag === "p") {
    return text ? `Paragraph - ${text}` : "Paragraph";
  }
  if (tag === "span") {
    if (!text && el.children.length === 0) {
      return "Spacer";
    }
    return text ? `Text Wrapper - ${text}` : "Text Wrapper";
  }
  if (tag === "button") {
    return text ? `Button - ${text}` : "Button";
  }
  if (tag === "a") {
    return text ? `Link - ${text}` : "Link";
  }
  if (tag !== "div") {
    return titleCase(tag);
  }

  const bg = parseColor(style.backgroundColor);
  const hasBackground = Boolean(bg && bg[3] > 0);
  const hasBorder = Boolean(uniformBorder(borders));
  const maxRadius = Math.max(...cornerRadii);
  const isDot =
    rect.width <= 18 &&
    rect.height <= 18 &&
    maxRadius >= Math.min(rect.width, rect.height) / 2 - 0.5;
  const isLine =
    hasBackground && rect.height <= 16 && rect.width >= rect.height * 4;

  if (text) {
    return `Group - ${text}`;
  }
  if (isDot) {
    return "Browser Dot";
  }
  if (isLine) {
    return "Content Line";
  }
  if (hasBorder && hasBackground) {
    return "Card";
  }
  if (hasBorder) {
    return "Container";
  }
  if (hasBackground && el.children.length === 0) {
    if (rect.width >= 100 && rect.height >= 100) {
      return "Background Block";
    }
    return "Shape";
  }
  if (hasBackground) {
    return "Background";
  }
  if (style.display === "flex" || style.display === "inline-flex") {
    return style.flexDirection === "row" ? "Row" : "Stack";
  }
  return "Group";
}

function elementLayerName(
  el: Element,
  tag: string,
  style: CSSStyleDeclaration,
  rect: DOMRect,
  cornerRadii: [number, number, number, number],
  borders: BoxBorders
): string {
  return (
    explicitElementName(el) ??
    leadingCommentName(el) ??
    elementFallbackName(el, tag, style, rect, cornerRadii, borders)
  );
}

function parsePx(s: string): number {
  if (!s || s === "normal") {
    return 0;
  }
  const trimmed = s.trim();
  if (trimmed.endsWith("px")) {
    const v = Number.parseFloat(trimmed.slice(0, -2));
    return Number.isFinite(v) ? v : 0;
  }
  const v = Number.parseFloat(trimmed);
  return Number.isFinite(v) ? v : 0;
}

function elementTransform(el: Element, rect: DOMRect): Transform {
  const captured = capturedTransformFor(el);
  if (!captured) {
    return transformAt(rect.left, rect.top);
  }
  const { matrix, originX, originY } = captured;
  return {
    m00: matrix.a,
    m01: matrix.c,
    m02:
      rect.left + originX + matrix.e - matrix.a * originX - matrix.c * originY,
    m10: matrix.b,
    m11: matrix.d,
    m12:
      rect.top + originY + matrix.f - matrix.b * originX - matrix.d * originY,
  };
}

function relativeTransform(
  transform: Transform,
  parentX: number,
  parentY: number
): Transform {
  return {
    ...transform,
    m02: transform.m02 - parentX,
    m12: transform.m12 - parentY,
  };
}

function cornerAxes(value: string, rect: DOMRect): [number, number] {
  const [x = "0", y = x] = value.trim().split(WHITESPACE_RE);
  const resolve = (part: string, size: number) =>
    part.endsWith("%") ? (parsePx(part) / 100) * size : parsePx(part);
  return [resolve(x, rect.width), resolve(y, rect.height)];
}

function parseCornerRadius(value: string, rect: DOMRect): number {
  return Math.min(...cornerAxes(value, rect));
}

function isEllipse(style: CSSStyleDeclaration, rect: DOMRect): boolean {
  return (
    Math.abs(rect.width - rect.height) > 0.5 &&
    [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ].every((value) => {
      const [x, y] = cornerAxes(value, rect);
      return Math.abs(x - rect.width / 2) < 0.5 && Math.abs(y - rect.height / 2) < 0.5;
    })
  );
}

function borderSide(width: string, color: string, style: string): BorderSide {
  const parsedWidth = parsePx(width);
  return {
    color: parsedWidth > 0 && style !== "none" ? color : "",
    width: parsedWidth > 0 && style !== "none" ? parsedWidth : 0,
  };
}

function sameBorderSide(a: BorderSide, b: BorderSide): boolean {
  return a.width === b.width && a.color === b.color;
}

function uniformBorder(borders: BoxBorders): BorderSide | null {
  const { top, right, bottom, left } = borders;
  if (top.width <= 0 || !top.color) {
    return null;
  }
  if (
    sameBorderSide(top, right) &&
    sameBorderSide(top, bottom) &&
    sameBorderSide(top, left)
  ) {
    return top;
  }
  return null;
}

function extractLayout(node: Node): LayoutNode | null {
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }
  if (!(node instanceof Element)) {
    return null;
  }
  const el = node;
  const tag = el.tagName.toLowerCase();
  if (IGNORED_TAGS.has(tag)) {
    return null;
  }

  if (tag === "svg") {
    if (!(el instanceof SVGSVGElement)) {
      return null;
    }
    const svg = el;
    const rect = svg.getBoundingClientRect();
    const getStyle = createStyleCache();
    const style = getStyle(svg);
    const fallbackColor = style.color;

    const shapes: SvgShape[] = [];
    const restoreUses = inlineSvgUses(svg);
    const restoreMarkers = inlineSvgMarkers(svg);
    const clipSources = collectSvgClipSources(svg, getStyle);
    const clipRoot = svg.getScreenCTM() ?? IDENTITY_AFFINE;
    const resolvedClips = new Map<string, SvgClip>();
    const effectGroupIds = new Map<Element, string>();
    const effectGroups: SvgEffectGroup[] = [];
    const layerContext = (el: SVGGraphicsElement) => {
      const clipRefs = svgClipRefs(el, svg, getStyle);
      const clipChain = clipRefs.flatMap(({ id, ref }) => {
        const source = clipSources.get(id);
        const key =
          source && resolveClip(source, ref, svg, clipRoot, resolvedClips);
        return key ? [key] : [];
      });
      const { group, ...styling } = svgShapeStyling(el, svg, getStyle);
      let effectGroup: string | null = null;
      if (group) {
        const { ancestor, ...groupStyling } = group;
        effectGroup =
          effectGroupIds.get(ancestor) ??
          `effect-group-${effectGroupIds.size + 1}`;
        if (!effectGroupIds.has(ancestor)) {
          effectGroupIds.set(ancestor, effectGroup);
          effectGroups.push({ id: effectGroup, ...groupStyling });
        }
      }
      const filterOutside =
        group !== null &&
        clipRefs.every(({ ref }) => group.ancestor.contains(ref));
      return { styling, clipChain, effectGroup, filterOutside };
    };
    const geomEls = svg.querySelectorAll(`${SVG_GEOMETRY_SELECTOR}, text`);
    for (const geomEl of geomEls) {
      if (!(geomEl instanceof SVGGraphicsElement)) {
        continue;
      }
      if (geomEl.closest("defs, symbol, clipPath, mask, filter")) {
        continue;
      }
      if (geomEl instanceof SVGTextContentElement) {
        if (
          geomEl.closest(SVG_TEXT_SKIPPED_CONTAINERS) ||
          !isRendered(geomEl, svg, getStyle)
        ) {
          continue;
        }
        const texts = buildSvgText(geomEl, (text, fontSize, fontWeight) =>
          textLayerName(text, fontSize, fontWeight, "svg")
        );
        if (texts.length > 0) {
          const { styling, ...context } = layerContext(geomEl);
          shapes.push({
            ...CLIP_MASK_SHAPE,
            ...context,
            fill: null,
            texts: texts.map((text) => ({ ...text, ...styling })),
          });
        }
        continue;
      }
      if (
        !isRendered(geomEl, svg, getStyle) ||
        getStyle(geomEl).visibility !== "visible"
      ) {
        continue;
      }
      const ctm = geomEl.getScreenCTM();
      if (!ctm) {
        continue;
      }
      const subpaths = svgPrimitiveToSubpaths(
        geomEl.tagName.toLowerCase(),
        svgPrimitiveAttrs(geomEl)
      );
      if (subpaths.length === 0) {
        continue;
      }
      const geomStyle = getStyle(geomEl);
      const ctmAffine = {
        a: ctm.a,
        b: ctm.b,
        c: ctm.c,
        d: ctm.d,
        e: ctm.e,
        f: ctm.f,
      };
      const transformed: PathSubpath[] = subpaths.map((sub) =>
        mapSubpath(sub, (p) => ({
          x: ctm.a * p.x + ctm.c * p.y + ctm.e,
          y: ctm.b * p.x + ctm.d * p.y + ctm.f,
        }))
      );
      const fillPaint = resolveSvgPaint(
        geomStyle.fill,
        geomEl,
        ctmAffine,
        subpathBounds(transformed)
      );
      const strokeWidth = parsePx(geomStyle.getPropertyValue("stroke-width"));
      const strokePaint =
        strokeWidth > 0
          ? resolveSvgPaint(geomStyle.stroke, geomEl, ctmAffine)
          : { color: null };
      const fill = fillPaint.color;
      const stroke = strokePaint.color;
      if (!(fill || fillPaint.gradient || fillPaint.image || stroke || strokePaint.gradient)) {
        continue;
      }
      const strokeDasharray = parseSvgDasharray(
        geomStyle.getPropertyValue("stroke-dasharray")
      );
      const fillRule: "nonzero" | "evenodd" =
        geomStyle.getPropertyValue("fill-rule").trim() === "evenodd"
          ? "evenodd"
          : "nonzero";
      const { styling, ...context } = layerContext(geomEl);
      const nonScaling =
        geomStyle.getPropertyValue("vector-effect").trim() ===
        "non-scaling-stroke";
      const scales = nonScaling
        ? { width: 1, length: 1 }
        : strokeScales(subpaths, ctmAffine);
      shapes.push({
        subpaths: transformed,
        name: svgShapeName(geomEl),
        fill,
        fillGradient: fillPaint.gradient,
        fillImage: fillPaint.image,
        fillOpacity: opacityValue(geomStyle.getPropertyValue("fill-opacity")),
        fillRule,
        stroke,
        strokeGradient: strokePaint.gradient,
        strokeOpacity: opacityValue(
          geomStyle.getPropertyValue("stroke-opacity")
        ),
        miterLimit:
          Number.parseFloat(geomStyle.getPropertyValue("stroke-miterlimit")) ||
          4,
        strokeLineCap: geomStyle.getPropertyValue("stroke-linecap"),
        strokeLineJoin: geomStyle.getPropertyValue("stroke-linejoin"),
        strokeDasharray:
          strokeDasharray?.map((dash) => dash * scales.length) ?? null,
        strokeWidth: strokeWidth * scales.width,
        ...context,
        ...styling,
      });
    }
    restoreMarkers();
    restoreUses();

    return {
      kind: "svg",
      name:
        explicitElementName(svg) ??
        svgTitle(svg) ??
        leadingCommentName(svg) ??
        "Icon",
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      transform: elementTransform(svg, rect),
      background: style.backgroundColor,
      color: fallbackColor,
      shapes,
      clips: [...resolvedClips.values()],
      effectGroups,
      clipsContent: style.getPropertyValue("overflow").trim() !== "visible",
      ...svgElementStyling(svg, style, svg),
    };
  }

  const style = getComputedStyle(el);
  const rect = elementRect(el, style);
  if ((rect.width === 0 && rect.height === 0) || isCollapsedPseudo(el, rect)) {
    return null;
  }
  if (style.display === "none" || style.visibility === "hidden") {
    return null;
  }

  const children: LayoutNode[] = [];
  const marker = listMarker(el, style, (text, fontSize, fontWeight) =>
    textLayerName(text, fontSize, fontWeight, tag)
  );
  const host = contentHost(el);
  const isFlex = host === el && FLEX_DISPLAYS.has(style.display);
  if (marker) {
    if (isFlex) {
      marker.flexItem = { absolute: true, grow: 0, alignSelf: "auto" };
    }
    children.push(marker);
  }
  const childNodes = flatChildNodes(host);
  const wholeContent = childNodes.every(isInlineTextNode);
  const nameFor = (text: string, fontSize: number, fontWeight: string) =>
    textLayerName(text, fontSize, fontWeight, tag);
  let pending: Node[] = [];
  const flush = () => {
    if (pending.length > 0) {
      const run = buildInlineRun(pending, host, wholeContent, nameFor);
      if (run) {
        children.push(run);
      }
      pending = [];
    }
  };
  for (const child of childNodes) {
    if (isInlineTextNode(child)) {
      pending.push(child);
      continue;
    }
    flush();
    const c = collapseTextWrapper(child, extractLayout(child));
    if (c) {
      if (isFlex && child instanceof Element) {
        c.flexItem = flexItemInfo(getComputedStyle(child));
      }
      children.push(c);
    }
  }
  flush();

  const box = {
    kind: "element",
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
  };
  const inferred = isFlex
    ? inferAutoLayout(box, style, children)
    : inferPaddedBox(box, style, children);
  if (inferred) {
    for (const [index, options] of inferred.children) {
      const child = children[index];
      if (child) {
        child.stackChild = options;
        if (child.kind === "element" && child.autoLayout) {
          fixFilledAxes(child.autoLayout, inferred.layout.mode, options);
        }
      }
    }
    if (inferred.order) {
      const ordered = inferred.order.flatMap((i) => children[i] ?? []);
      children.splice(0, children.length, ...ordered);
    }
  }

  const cornerRadii: [number, number, number, number] = [
    parseCornerRadius(style.borderTopLeftRadius, rect),
    parseCornerRadius(style.borderTopRightRadius, rect),
    parseCornerRadius(style.borderBottomRightRadius, rect),
    parseCornerRadius(style.borderBottomLeftRadius, rect),
  ];

  const borders: BoxBorders = {
    top: borderSide(
      style.borderTopWidth,
      style.borderTopColor,
      style.borderTopStyle
    ),
    right: borderSide(
      style.borderRightWidth,
      style.borderRightColor,
      style.borderRightStyle
    ),
    bottom: borderSide(
      style.borderBottomWidth,
      style.borderBottomColor,
      style.borderBottomStyle
    ),
    left: borderSide(
      style.borderLeftWidth,
      style.borderLeftColor,
      style.borderLeftStyle
    ),
  };

  const triangle = borderTriangle(el, rect, borders);
  if (triangle) {
    return triangle;
  }

  return {
    kind: "element",
    name: elementLayerName(el, tag, style, rect, cornerRadii, borders),
    tag,
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    transform: elementTransform(el, rect),
    background: style.backgroundColor,
    ...elementVisuals(el, tag, style, rect, borders),
    cornerRadii,
    borders,
    outline: outlineOf(style),
    ellipse:
      isEllipse(style, rect) &&
      (uniformBorder(borders) !== null || Object.values(borders).every((side) => side.width <= 0)),
    children,
    autoLayout: inferred?.layout,
    component: cleanLayerName(el.getAttribute(COMPONENT_ATTRIBUTE)) ?? undefined,
  };
}

function borderTriangle(
  el: Element,
  rect: DOMRect,
  borders: BoxBorders
): SvgInfo | null {
  const { top, right, bottom, left } = borders;
  const horizontal = left.width + right.width;
  const vertical = top.width + bottom.width;
  if (
    el.childNodes.length > 0 ||
    horizontal <= 0 ||
    vertical <= 0 ||
    Math.abs(horizontal - rect.width) > 0.5 ||
    Math.abs(vertical - rect.height) > 0.5
  ) {
    return null;
  }
  const corners = [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
  const tip = { x: rect.left + left.width, y: rect.top + top.width };
  const shapes = [top, right, bottom, left].flatMap((side, i): SvgShape[] => {
    const start = corners[i];
    const end = corners[(i + 1) % 4];
    const color = side.width > 0 ? parseColor(side.color) : null;
    if (!(color && color[3] > 0 && start && end)) {
      return [];
    }
    return [
      {
        ...CLIP_MASK_SHAPE,
        fill: side.color,
        subpaths: [{ points: [start, end, tip], closed: true }],
      },
    ];
  });
  if (shapes.length === 0) {
    return null;
  }
  return {
    kind: "svg",
    name: titleCase(el.tagName.toLowerCase()),
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    transform: transformAt(rect.left, rect.top),
    background: "transparent",
    color: "",
    shapes,
    clips: [],
    effectGroups: [],
    clipsContent: false,
    opacity: undefined,
    blendMode: undefined,
    effects: [],
  };
}

function elementVisuals(
  el: Element,
  tag: string,
  style: CSSStyleDeclaration,
  rect: DOMRect,
  borders: BoxBorders
): Pick<
  ElementInfo,
  "paints" | "effects" | "opacity" | "blendMode" | "clipsContent" | "dashPattern"
> {
  const paints = cssBackgroundLayers(style, {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
  });
  if (el instanceof HTMLImageElement) {
    const url = el.currentSrc || el.src;
    if (url) {
      paints.push({
        kind: "image",
        image: {
          url,
          scaleMode: OBJECT_FIT_SCALE_MODE[style.objectFit] ?? "STRETCH",
          element: el,
        },
      });
    }
  } else if (tag === "canvas" && el instanceof HTMLCanvasElement) {
    try {
      paints.push({
        kind: "image",
        image: { url: el.toDataURL("image/png"), scaleMode: "STRETCH" },
      });
    } catch {
      // tainted canvases cannot be exported
    }
  }
  const currentColor = parseColor(style.color) ?? [0, 0, 0, 1];
  const effects = [
    ...parseBoxShadow(style.boxShadow),
    ...(style.filter && style.filter !== "none"
      ? cssFilterEffects(style.filter, currentColor)
      : []),
    ...backgroundBlurEffect(
      style.getPropertyValue("backdrop-filter") ||
        style.getPropertyValue("-webkit-backdrop-filter")
    ),
  ];
  const opacity = Number.parseFloat(style.opacity);
  const overflow = [style.overflowX, style.overflowY];
  const uniform = uniformBorder(borders);
  const dashPattern = uniform ? strokeDashes(style.borderTopStyle, uniform.width) : undefined;
  return {
    paints,
    effects,
    opacity: Number.isFinite(opacity) && opacity < 1 ? opacity : undefined,
    blendMode: parseBlendMode(style.mixBlendMode),
    clipsContent: overflow.some((v) => v !== "visible"),
    dashPattern,
  };
}

function emitSvg(
  ctx: EmitContext,
  svgNode: SvgInfo,
  parent: Guid,
  parentX: number,
  parentY: number
): void {
  const { sb } = ctx;
  const bg = parseColor(svgNode.background);
  const fill = bg && bg[3] > 0 ? solidFill(bg[0], bg[1], bg[2], bg[3]) : null;
  const frameGuid = sb.addFrame({
    parent,
    name: svgNode.name,
    transform: relativeTransform(svgNode.transform, parentX, parentY),
    width: svgNode.width,
    height: svgNode.height,
    fill,
    clipsContent: svgNode.clipsContent,
    opacity: svgNode.opacity,
    blendMode: svgNode.blendMode,
    effects: svgNode.effects,
    stackChild: svgNode.stackChild,
  });

  const clips = new Map(svgNode.clips.map((clip) => [clip.id, clip]));
  const groups = new Map(
    svgNode.effectGroups.map((group) => [group.id, group])
  );

  const addClipContainers = (
    chain: SvgClip[],
    parentGuid: Guid
  ): { guid: Guid; x: number; y: number; width: number; height: number } => {
    let container = {
      guid: parentGuid,
      x: svgNode.x,
      y: svgNode.y,
      width: svgNode.width,
      height: svgNode.height,
    };
    for (const clip of chain) {
      const bounds = subpathBounds(clip.subpaths);
      if (!bounds) {
        continue;
      }
      const isRect = clip.opacity >= 1 && isRectClip(clip.subpaths);
      const next = {
        x: bounds.minX,
        y: bounds.minY,
        width: Math.max(1, bounds.maxX - bounds.minX),
        height: Math.max(1, bounds.maxY - bounds.minY),
      };
      const guid = sb.addFrame({
        parent: container.guid,
        name: `${svgNode.name} Clip`,
        x: next.x - container.x,
        y: next.y - container.y,
        width: next.width,
        height: next.height,
        clipsContent: isRect,
      });
      if (!isRect) {
        emitSvgSubpaths(
          ctx,
          {
            ...CLIP_MASK_SHAPE,
            fillRule: clip.fillRule,
            opacity: clip.opacity < 1 ? clip.opacity : undefined,
          },
          clip.subpaths,
          guid,
          next.x,
          next.y,
          `${svgNode.name} Mask`,
          true
        );
      }
      container = { guid, ...next };
    }
    return container;
  };

  const vectorCount = svgNode.shapes.filter((shape) => !shape.texts).length;
  let shapeNumber = 0;
  for (const run of svgShapeRuns(svgNode.shapes)) {
    const [first] = run;
    if (!first) {
      continue;
    }
    const group = first.effectGroup ? groups.get(first.effectGroup) : undefined;
    const outerEffects = group && first.filterOutside ? group.effects : [];
    const innerEffects = group && !first.filterOutside ? group.effects : [];
    let runParent = frameGuid;
    if (
      group &&
      (outerEffects.length > 0 ||
        group.opacity !== undefined ||
        group.blendMode !== undefined)
    ) {
      runParent = sb.addFrame({
        parent: frameGuid,
        name: `${svgNode.name} Group`,
        x: 0,
        y: 0,
        width: svgNode.width,
        height: svgNode.height,
        effects: outerEffects,
        opacity: group.opacity,
        blendMode: group.blendMode,
      });
    }
    const chain = first.clipChain.flatMap((id) => clips.get(id) ?? []);
    const container = addClipContainers(chain, runParent);
    const shapeParent =
      innerEffects.length > 0
        ? sb.addFrame({
            parent: container.guid,
            name: `${svgNode.name} Filter`,
            x: 0,
            y: 0,
            width: container.width,
            height: container.height,
            effects: innerEffects,
          })
        : container.guid;
    for (const shape of run) {
      if (shape.texts) {
        for (const text of shape.texts) {
          emitRichText(
            sb,
            ctx.textLayout,
            ctx.font,
            text,
            shapeParent,
            container.x,
            container.y,
            ctx.faces
          );
        }
        continue;
      }
      shapeNumber += 1;
      const suffix = vectorCount > 1 ? ` ${shapeNumber}` : "";
      emitSvgSubpaths(
        ctx,
        shape,
        shape.subpaths,
        shapeParent,
        container.x,
        container.y,
        shape.name ?? `${svgNode.name} Shape${suffix}`
      );
    }
  }
}

function shapePaint(
  color: string | null,
  gradient: GradientSpec | undefined,
  opacity: number | undefined,
  box: PaintBox
): Paint | null {
  const alpha = opacity ?? 1;
  if (gradient) {
    return gradientPaint(gradient, box, alpha);
  }
  const rgba = color ? parseColor(color) : null;
  if (!rgba || rgba[3] * alpha <= 0) {
    return null;
  }
  return solidFill(rgba[0], rgba[1], rgba[2], rgba[3] * alpha);
}

function emitSvgSubpaths(
  { sb, images }: EmitContext,
  shape: SvgShape,
  subpaths: PathSubpath[],
  parent: Guid,
  parentX: number,
  parentY: number,
  name: string,
  mask = false
): void {
  const bounds = subpathBounds(subpaths);
  if (!bounds) {
    return;
  }
  const { minX, minY, maxX, maxY } = bounds;
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);

  const vertices: Array<{ x: number; y: number }> = [];
  const segments: VectorSegment[] = [];
  const loops: Array<{ segmentIndices: number[] }> = [];
  const hasFill = Boolean(shape.fill || shape.fillGradient || shape.fillImage);

  for (const sub of subpaths) {
    const anchors = sub.points.filter((p) => !p.interp);
    let closing: PathPoint | null = null;
    let closesPath = sub.closed || hasFill;
    const first = anchors[0];
    const last = anchors.at(-1);
    if (anchors.length >= 2 && first && last && Math.hypot(first.x - last.x, first.y - last.y) < 0.0001) {
      closing = last;
      anchors.pop();
      closesPath = true;
    }
    const startIdx = vertices.length;
    for (const p of anchors) {
      vertices.push({ x: p.x - minX, y: p.y - minY });
    }
    const numVerts = anchors.length;
    if (numVerts < 2) {
      vertices.length = startIdx;
      continue;
    }
    const segStart = segments.length;
    const curve = (from: PathPoint, to: PathPoint, vStart: number, vEnd: number): VectorSegment =>
      to.c1 && to.c2
        ? {
            vStart,
            vEnd,
            tStartX: to.c1.x - from.x,
            tStartY: to.c1.y - from.y,
            tEndX: to.c2.x - to.x,
            tEndY: to.c2.y - to.y,
          }
        : { vStart, vEnd };
    for (let i = 0; i < numVerts - 1; i += 1) {
      segments.push(curve(anchors[i] as PathPoint, anchors[i + 1] as PathPoint, startIdx + i, startIdx + i + 1));
    }
    if (closesPath && (numVerts >= 3 || closing?.c1)) {
      const end = closing ? { ...(first as PathPoint), c1: closing.c1, c2: closing.c2 } : (first as PathPoint);
      segments.push(curve(anchors[numVerts - 1] as PathPoint, end, startIdx + numVerts - 1, startIdx));
      const loopSegs: number[] = [];
      for (let i = segStart; i < segments.length; i += 1) {
        loopSegs.push(i);
      }
      loops.push({ segmentIndices: loopSegs });
    }
  }

  if (vertices.length < 2 || segments.length === 0) {
    return;
  }

  const box = { x: minX, y: minY, width, height };
  const image = shape.fillImage && images.get(shape.fillImage.url);
  let fill: Paint | null = null;
  if (loops.length > 0 && image) {
    sb.addImage(image.hashHex, image.dataUrl);
    fill = imagePaint(image, "STRETCH", shape.fillOpacity);
  } else if (loops.length > 0) {
    fill = shapePaint(shape.fill, shape.fillGradient, shape.fillOpacity, box);
  }
  const stroke = shapePaint(
    shape.stroke,
    shape.strokeGradient,
    shape.strokeOpacity,
    box
  );

  if (!fill && !stroke) {
    return;
  }

  sb.addVector({
    parent,
    name,
    x: minX - parentX,
    y: minY - parentY,
    width,
    height,
    fill,
    stroke,
    strokeCap: svgStrokeCap(shape.strokeLineCap),
    dashPattern: shape.strokeDasharray ?? undefined,
    strokeJoin: svgStrokeJoin(shape.strokeLineJoin),
    strokeWeight: svgStrokeWeight(shape),
    miterLimit: shape.miterLimit,
    opacity: shape.opacity,
    blendMode: shape.blendMode,
    effects: shape.effects,
    mask,
    network: {
      vertices,
      segments,
      regions:
        fill && loops.length > 0
          ? [
              {
                loops,
                windingRule: shape.fillRule === "evenodd" ? "ODD" : "NONZERO",
              },
            ]
          : [],
    },
  });
}

function emitPartialBorders(
  sb: SceneBuilder,
  borders: BoxBorders,
  parent: Guid,
  width: number,
  height: number,
  absolute: boolean
): void {
  const sides: Array<{
    border: BorderSide;
    height: number;
    name: string;
    width: number;
    x: number;
    y: number;
  }> = [
    {
      border: borders.top,
      height: borders.top.width,
      name: "border-top",
      width,
      x: 0,
      y: 0,
    },
    {
      border: borders.right,
      height,
      name: "border-right",
      width: borders.right.width,
      x: width - borders.right.width,
      y: 0,
    },
    {
      border: borders.bottom,
      height: borders.bottom.width,
      name: "border-bottom",
      width,
      x: 0,
      y: height - borders.bottom.width,
    },
    {
      border: borders.left,
      height,
      name: "border-left",
      width: borders.left.width,
      x: 0,
      y: 0,
    },
  ];

  for (const side of sides) {
    if (side.border.width <= 0) {
      continue;
    }
    const color = parseColor(side.border.color);
    if (!color || color[3] <= 0) {
      continue;
    }
    sb.addFrame({
      parent,
      name: side.name,
      x: side.x,
      y: side.y,
      width: side.width,
      height: side.height,
      fill: solidFill(color[0], color[1], color[2], color[3]),
      stackChild: absolute ? { positioning: "ABSOLUTE" } : undefined,
    });
  }
}

function extractNestedSymbol(ctx: EmitContext, root: SceneNode, start: number, name: string): void {
  const { sb } = ctx;
  const instance: SceneNode = {
    ...root,
    guid: sb.allocGuid(),
    type: "INSTANCE",
    name,
    symbolData: { symbolID: root.guid, symbolOverrides: [], uniformScaleFactor: 1 },
  };
  root.type = "SYMBOL";
  root.name = name;
  root.parentIndex = { guid: sb.canvasGuid, position: sb.nextChildPosition(sb.canvasGuid) };
  root.transform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
  for (const key of STACK_CHILD_KEYS) {
    delete root[key];
  }
  sb.nodes.splice(start, 0, instance);
  ctx.extractedSymbols.push(root);
}

function emitElement(
  ctx: EmitContext,
  node: ElementInfo,
  parent: Guid,
  parentX: number,
  parentY: number
): void {
  if (!node.component) {
    emitElementBody(ctx, node, parent, parentX, parentY);
    return;
  }
  const { sb } = ctx;
  const start = sb.nodes.length;
  ctx.componentDepth += 1;
  emitElementBody(ctx, node, parent, parentX, parentY);
  ctx.componentDepth -= 1;
  const root = sb.nodes[start];
  if (!root) {
    return;
  }
  const existing = ctx.components.get(node.component);
  if (!existing) {
    if (ctx.componentDepth > 0) {
      extractNestedSymbol(ctx, root, start, node.component);
      ctx.components.set(node.component, {
        name: node.component,
        guid: root.guid,
        nodes: sb.nodes.slice(start + 1),
      });
      return;
    }
    root.type = "SYMBOL";
    root.name = node.component;
    ctx.components.set(node.component, {
      name: node.component,
      guid: root.guid,
      nodes: sb.nodes.slice(start),
    });
    return;
  }
  const subtree = sb.nodes.slice(start);
  const diff = diffInstance(existing.nodes, subtree);
  if (!diff) {
    return;
  }
  if (
    (root.stackChildPrimaryGrow || root.stackChildAlignSelf === "STRETCH") &&
    !diff.overrides.some((o) => o.guidPath.guids.length === 1 && o.guidPath.guids[0] === existing.guid && "size" in o)
  ) {
    diff.overrides.push({ guidPath: { guids: [existing.guid] }, size: root.size });
  }
  sb.nodes.splice(start + 1);
  root.type = "INSTANCE";
  root.name = node.component;
  root.symbolData = {
    symbolID: existing.guid,
    symbolOverrides: diff.overrides,
    uniformScaleFactor: 1,
  };
  if (diff.derived.length > 0) {
    root.derivedSymbolData = diff.derived;
  }
}

function placeExtractedSymbols(ctx: EmitContext, rootWidth: number): void {
  let y = 0;
  for (const symbol of ctx.extractedSymbols) {
    symbol.transform = { m00: 1, m01: 0, m02: rootWidth + 40, m10: 0, m11: 1, m12: y };
    const size = symbol.size;
    y += (size && typeof size === "object" && "y" in size ? Number(size.y) : 0) + 24;
  }
}

function emitElementBody(
  ctx: EmitContext,
  node: ElementInfo,
  parent: Guid,
  parentX: number,
  parentY: number
): void {
  const { sb } = ctx;
  const box = { x: node.x, y: node.y, width: node.width, height: node.height };
  const fills: Paint[] = [];
  for (const layer of node.paints) {
    const paint = layerPaint(layer, box, ctx.images);
    if (!paint) {
      continue;
    }
    if (layer.kind === "image") {
      const asset = ctx.images.get(layer.image.url);
      if (asset) {
        sb.addImage(asset.hashHex, asset.dataUrl);
      }
    }
    fills.push(paint);
  }
  const uniformStroke = uniformBorder(node.borders);
  const borderRgba = uniformStroke ? parseColor(uniformStroke.color) : null;
  const stroke =
    borderRgba && borderRgba[3] > 0 && uniformStroke
      ? solidFill(borderRgba[0], borderRgba[1], borderRgba[2], borderRgba[3])
      : null;

  const transform = relativeTransform(node.transform, parentX, parentY);
  const shape = {
    width: node.width,
    height: node.height,
    fills,
    stroke,
    strokeWeight: uniformStroke?.width,
    dashPattern: node.dashPattern,
    effects: node.effects,
  };
  if (node.ellipse && node.children.length === 0 && !node.outline && !node.autoLayout) {
    sb.addEllipse({
      ...shape,
      parent,
      name: node.name,
      transform,
      opacity: node.opacity,
      blendMode: node.blendMode,
      stackChild: node.stackChild,
    });
    return;
  }

  const frameGuid = sb.addFrame({
    ...(node.ellipse
      ? { width: node.width, height: node.height }
      : { ...shape, cornerRadii: node.cornerRadii }),
    parent,
    name: node.name,
    transform,
    clipsContent: node.clipsContent,
    opacity: node.opacity,
    blendMode: node.blendMode,
    autoLayout: node.autoLayout,
    stackChild: node.stackChild,
  });
  const absolute: StackChildOptions | undefined = node.autoLayout
    ? { positioning: "ABSOLUTE" }
    : undefined;
  if (node.ellipse) {
    sb.addEllipse({ ...shape, parent: frameGuid, name: "Background", stackChild: absolute });
  }

  for (const child of node.children) {
    if (child.kind === "text") {
      emitRichText(
        sb,
        ctx.textLayout,
        ctx.font,
        child,
        frameGuid,
        node.x,
        node.y,
        ctx.faces
      );
    } else if (child.kind === "svg") {
      emitSvg(ctx, child, frameGuid, node.x, node.y);
    } else {
      emitElement(ctx, child, frameGuid, node.x, node.y);
      if (child.clipsContent) {
        emitOutline(sb, child, frameGuid, relativeTransform(child.transform, node.x, node.y), absolute);
      }
    }
  }

  if (!uniformStroke) {
    emitPartialBorders(
      sb,
      node.borders,
      frameGuid,
      node.width,
      node.height,
      node.autoLayout !== undefined
    );
  }
  if (!node.clipsContent) {
    emitOutline(sb, node, frameGuid, transformAt(0, 0), absolute);
  }
}

function emitOutline(
  sb: SceneBuilder,
  node: ElementInfo,
  parent: Guid,
  transform: Transform,
  stackChild: StackChildOptions | undefined
): void {
  const { outline } = node;
  const color = outline ? parseColor(outline.color) : null;
  if (!(outline && color)) {
    return;
  }
  const grow = outline.offset + outline.width;
  const width = node.width + grow * 2;
  const height = node.height + grow * 2;
  if (width <= 0 || height <= 0) {
    return;
  }
  const shape = {
    parent,
    name: "Outline",
    transform: {
      ...transform,
      m02: transform.m02 - grow * (transform.m00 + transform.m01),
      m12: transform.m12 - grow * (transform.m10 + transform.m11),
    },
    width,
    height,
    fills: [],
    stroke: solidFill(...color),
    strokeWeight: outline.width,
    dashPattern: strokeDashes(outline.kind, outline.width),
    stackChild,
  };
  if (node.ellipse) {
    sb.addEllipse(shape);
    return;
  }
  const [topLeft, topRight, bottomRight, bottomLeft] = node.cornerRadii;
  const radius = (value: number) => (value > 0 ? Math.max(0, value + grow) : 0);
  sb.addFrame({
    ...shape,
    cornerRadii: [radius(topLeft), radius(topRight), radius(bottomRight), radius(bottomLeft)],
  });
}

function strokeDashes(kind: string, width: number): number[] | undefined {
  if (kind === "dashed") {
    return [2 * width, 2 * width];
  }
  return kind === "dotted" ? [width, width] : undefined;
}

function fixFilledAxes(
  layout: FrameAutoLayout,
  parentMode: FrameAutoLayout["mode"],
  options: StackChildOptions
): void {
  const fixAxis = (axisMode: FrameAutoLayout["mode"]) => {
    if (layout.mode === axisMode) {
      layout.primarySizing = "FIXED";
    } else {
      layout.counterSizing = "FIXED";
    }
  };
  if (options.grow) {
    fixAxis(parentMode);
  }
  if (options.alignSelf === "STRETCH") {
    fixAxis(parentMode === "HORIZONTAL" ? "VERTICAL" : "HORIZONTAL");
  }
}

function collapseTextWrapper(
  source: Node,
  node: LayoutNode | null
): LayoutNode | null {
  if (
    !node ||
    node.kind !== "element" ||
    !(source instanceof Element) ||
    node.component ||
    node.clipsContent ||
    explicitElementName(source) ||
    node.children.length !== 1 ||
    !isPlainWrapper(node)
  ) {
    return node;
  }
  const only = node.children[0];
  if (
    !only ||
    only.kind !== "text" ||
    Math.abs(only.x - node.x) > 0.5 ||
    Math.abs(only.y - node.y) > 0.5 ||
    Math.abs(only.width - node.width) > 0.5 ||
    Math.abs(only.height - node.height) > 0.5
  ) {
    return node;
  }
  return only;
}

function isPlainWrapper(node: ElementInfo): boolean {
  const { m00, m01, m10, m11 } = node.transform;
  const identity = m00 === 1 && m01 === 0 && m10 === 0 && m11 === 1;
  const borders = [
    node.borders.top,
    node.borders.right,
    node.borders.bottom,
    node.borders.left,
  ];
  return (
    identity &&
    node.paints.length === 0 &&
    node.effects.length === 0 &&
    node.outline === undefined &&
    node.opacity === undefined &&
    node.blendMode === undefined &&
    borders.every((side) => side.width <= 0)
  );
}

function collectImageLayers(node: LayoutNode, out: ImageLayer[]): ImageLayer[] {
  if (node.kind === "element") {
    for (const layer of node.paints) {
      if (layer.kind === "image") {
        out.push(layer.image);
      }
    }
    for (const child of node.children) {
      collectImageLayers(child, out);
    }
  }
  if (node.kind === "svg") {
    out.push(...node.shapes.flatMap((shape) => shape.fillImage ?? []));
  }
  return out;
}

export async function buildSceneFromElement(
  element: HTMLElement,
  options: BuildSceneFromElementOptions = {}
): Promise<SceneBuilder> {
  const restore = captureElement(element);
  let layout: LayoutNode | null;
  try {
    layout = extractLayout(element);
  } finally {
    restore();
  }
  if (!layout || layout.kind === "text") {
    throw new Error("Element produced no extractable layout");
  }

  let root: ElementInfo | SvgInfo = layout;
  const onlyChild = layout.kind === "element" ? layout.children[0] : undefined;
  if (
    layout.kind === "element" &&
    layout.children.length === 1 &&
    onlyChild &&
    onlyChild.kind !== "text" &&
    isPlainWrapper(layout)
  ) {
    root = onlyChild;
  }

  const sb = new SceneBuilder();
  const [font, images] = await Promise.all([
    loadTextFont(),
    loadImageAssets(collectImageLayers(root, [])),
  ]);
  const ctx: EmitContext = {
    sb,
    font,
    faces: parseFontSources(options.fonts),
    textLayout: font ? new TextLayoutCache(sb) : null,
    images,
    components: new Map(),
    componentDepth: 0,
    extractedSymbols: [],
  };
  const requestedName = cleanLayerName(options.name);
  if (root.kind === "svg") {
    emitSvg(
      ctx,
      requestedName ? { ...root, name: requestedName } : root,
      sb.canvasGuid,
      root.x,
      root.y
    );
  } else {
    emitElement(
      ctx,
      requestedName ? { ...root, name: requestedName } : root,
      sb.canvasGuid,
      root.x,
      root.y
    );
  }
  placeExtractedSymbols(ctx, root.width);
  return sb;
}

import type { Font } from "opentype.js";

import type { SceneBuilder } from "../builders/scene-builder.js";
import { solidFill, transformAt } from "../builders/scene-builder.js";
import { TEXT_ALIGN_MAP, WEIGHT_TO_STYLE } from "../constants/dom-to-scene.js";
import {
  FALLBACK_STRETCH_RANGE,
  FALLBACK_STRETCH_STEP,
} from "../constants/font-family.js";
import {
  BLOCK_TEXT_DISPLAYS,
  DEFAULT_ASCENT_RATIO,
  DEFAULT_DECORATION_THICKNESS,
  DEFAULT_DESCENT_RATIO,
  DEFAULT_STRIKE_OFFSET,
  DEFAULT_UNDERLINE_OFFSET,
  ELLIPSIS,
  LIST_MARKER_GLYPHS,
  MARKER_PADDING_PX,
  NON_TEXT_INLINE_TAGS,
  ORDERED_LIST_TYPES,
  PRESERVED_SPACE_MODES,
  ROMAN_NUMERALS,
  SYNTHETIC_ITALIC_SKEW,
  TEXT_TRANSFORM_CASE,
} from "../constants/rich-text.js";
import type { ElementInfo } from "../types/dom-to-scene.js";
import type {
  RichTextChar,
  RichTextInfo,
  RichTextStyle,
  TextTruncation,
} from "../types/rich-text.js";
import type { GradientSpec, PaintBox } from "../types/css-paint.js";
import type { Affine } from "../types/svg-clip.js";
import type { SvgTextChar } from "../types/svg-text.js";
import type {
  DerivedTextData,
  Guid,
  Paint,
  RGBA,
  TextBaseline,
  TextDecorationRun,
  TextGlyph,
  TextStroke,
  TextStyleOverride,
} from "../types/scene.js";
import { applyAffine } from "../utils/affine.js";
import { parseColor } from "../utils/css-color.js";
import { gradientPaint, parseBoxShadow } from "../utils/css-paint.js";
import { flatChildNodes, flatParent } from "../utils/flat-tree.js";
import type { FontFaces } from "../types/font-family.js";
import {
  isItalicFace,
  pickAvailableFont,
  pickFontFace,
} from "../utils/font-family.js";
import { resolveSvgPaint } from "../utils/svg-paint.js";
import { splitSvgText, svgTextChars, svgTextFrame } from "../utils/svg-text.js";
import type { TextLayoutCache } from "../utils/text-layout.js";

const WS_RE = /\s/;

let metricsContext: CanvasRenderingContext2D | null | undefined;

function fontMetrics(
  style: CSSStyleDeclaration,
  fontSize: number
): { ascent: number; descent: number } {
  if (metricsContext === undefined) {
    metricsContext = document.createElement("canvas").getContext("2d");
  }
  if (metricsContext) {
    metricsContext.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const m = metricsContext.measureText("Hg");
    if (m.fontBoundingBoxAscent > 0) {
      return { ascent: m.fontBoundingBoxAscent, descent: m.fontBoundingBoxDescent };
    }
  }
  return {
    ascent: fontSize * DEFAULT_ASCENT_RATIO,
    descent: fontSize * DEFAULT_DESCENT_RATIO,
  };
}

function hasBoxStyling(style: CSSStyleDeclaration): boolean {
  const bg = parseColor(style.backgroundColor);
  if (bg && bg[3] > 0) {
    return true;
  }
  if (style.backgroundImage && style.backgroundImage !== "none") {
    return true;
  }
  if (style.boxShadow && style.boxShadow !== "none") {
    return true;
  }
  return ["Top", "Right", "Bottom", "Left"].some((side) => {
    const width = Number.parseFloat(
      style.getPropertyValue(`border-${side.toLowerCase()}-width`)
    );
    const borderStyle = style.getPropertyValue(
      `border-${side.toLowerCase()}-style`
    );
    return width > 0 && borderStyle !== "none" && borderStyle !== "hidden";
  });
}

export function isInlineTextNode(node: Node): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    return true;
  }
  if (!(node instanceof Element)) {
    return node.nodeType === Node.COMMENT_NODE;
  }
  const tag = node.tagName.toLowerCase();
  if (tag === "br") {
    return true;
  }
  if (NON_TEXT_INLINE_TAGS.has(tag) || node instanceof SVGElement) {
    return false;
  }
  const style = getComputedStyle(node);
  if (style.display === "none") {
    return true;
  }
  if (style.display !== "inline" || hasBoxStyling(style)) {
    return false;
  }
  if (style.opacity !== "1" || style.transform !== "none") {
    return false;
  }
  return flatChildNodes(node).every(isInlineTextNode);
}

function decorationOf(el: Element, container: Element): string {
  for (
    let node: Element | null = el;
    node;
    node = flatParent(node)
  ) {
    const line = getComputedStyle(node).textDecorationLine;
    if (line.includes("underline")) {
      return "UNDERLINE";
    }
    if (line.includes("line-through")) {
      return "STRIKETHROUGH";
    }
    if (node === container) {
      break;
    }
  }
  return "NONE";
}

function lineHeightPx(
  style: CSSStyleDeclaration,
  ascent: number,
  descent: number
): number {
  const value = Number.parseFloat(style.lineHeight);
  if (style.lineHeight.endsWith("px") && Number.isFinite(value)) {
    return value;
  }
  return ascent + descent;
}

function styleFor(
  el: Element,
  container: Element,
  styles: RichTextStyle[],
  keys: Map<string, number>
): { index: number; preserveNewlines: boolean; preserveSpaces: boolean } {
  const style = getComputedStyle(el);
  const fontSize = Number.parseFloat(style.fontSize) || 16;
  const { ascent, descent } = fontMetrics(style, fontSize);
  const color = parseColor(style.color) ?? [0, 0, 0, 1];
  const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
  const entry: RichTextStyle = {
    fontFamily: style.fontFamily,
    fontWeight,
    italic: style.fontStyle === "italic" || style.fontStyle.startsWith("oblique"),
    fontSize,
    color,
    decoration: decorationOf(el, container),
    textCase: TEXT_TRANSFORM_CASE[style.textTransform] ?? "ORIGINAL",
    ascent,
    descent,
    lineHeight: lineHeightPx(style, ascent, descent),
    letterSpacing: Number.parseFloat(style.letterSpacing) || 0,
    shadow: style.textShadow || "none",
  };
  const key = JSON.stringify(entry);
  let index = keys.get(key);
  if (index === undefined) {
    index = styles.length;
    styles.push(entry);
    keys.set(key, index);
  }
  return {
    index,
    preserveNewlines: style.whiteSpace.startsWith("pre"),
    preserveSpaces: PRESERVED_SPACE_MODES.has(style.whiteSpace),
  };
}

function displayChar(char: string, textCase: string, wordStart: boolean): string {
  if (textCase === "UPPER") {
    return char.toUpperCase();
  }
  if (textCase === "LOWER") {
    return char.toLowerCase();
  }
  if (textCase === "TITLE" && wordStart) {
    return char.toUpperCase();
  }
  return char;
}

function collectChars(
  nodes: Node[],
  container: Element,
  chars: RichTextChar[],
  styles: RichTextStyle[],
  keys: Map<string, number>,
  range: Range
): void {
  for (const node of nodes) {
    if (node instanceof Text) {
      const parent = flatParent(node);
      const data = node.nodeValue ?? "";
      if (!parent || data.length === 0) {
        continue;
      }
      const { index, preserveNewlines, preserveSpaces } = styleFor(
        parent,
        container,
        styles,
        keys
      );
      const style = styles[index];
      if (!style) {
        continue;
      }
      for (let i = 0; i < data.length; i += 1) {
        const raw = data[i] ?? "";
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rects = range.getClientRects();
        const rect = rects[0];
        if (!rect) {
          continue;
        }
        const isNewline = preserveNewlines && raw === "\n";
        const char = isNewline ? "\n" : WS_RE.test(raw) ? " " : raw;
        const previous = chars.at(-1);
        if (char === " " && !preserveSpaces && (!previous || previous.char === " ")) {
          continue;
        }
        const wordStart = !previous || WS_RE.test(previous.char);
        chars.push({
          char,
          display: displayChar(char, style.textCase, wordStart),
          style: index,
          left: rect.left,
          right: rect.right,
          baseline: rect.top + style.ascent,
          newline: isNewline,
        });
      }
    } else if (node instanceof Element) {
      const tag = node.tagName.toLowerCase();
      if (tag === "br") {
        const previous = chars.at(-1);
        const rect = node.getBoundingClientRect();
        const { index } = styleFor(node, container, styles, keys);
        const style = styles[index];
        chars.push({
          char: "\n",
          display: "\n",
          style: index,
          left: previous?.right ?? rect.left,
          right: previous?.right ?? rect.left,
          baseline: previous?.baseline ?? rect.top + (style?.ascent ?? 0),
          newline: true,
        });
        continue;
      }
      if (getComputedStyle(node).display === "none") {
        continue;
      }
      collectChars(
        flatChildNodes(node),
        container,
        chars,
        styles,
        keys,
        range
      );
    }
  }
}

function trimEdges(chars: RichTextChar[]): RichTextChar[] {
  let start = 0;
  let end = chars.length;
  while (start < end && chars[start]?.char === " ") {
    start += 1;
  }
  while (end > start && chars[end - 1]?.char === " ") {
    end -= 1;
  }
  return chars.slice(start, end);
}

interface LineGroup {
  first: number;
  end: number;
  baseline: number;
  ascent: number;
  descent: number;
  lineHeight: number;
  left: number;
  right: number;
}

function groupLines(
  chars: RichTextChar[],
  styles: RichTextStyle[]
): LineGroup[] {
  const lines: LineGroup[] = [];
  let current: LineGroup | null = null;
  chars.forEach((c, index) => {
    const style = styles[c.style];
    const size = style?.fontSize ?? 16;
    const startsLine =
      !current ||
      (c.baseline > current.baseline + size * 0.5 && !c.newline) ||
      chars[index - 1]?.newline === true;
    if (startsLine) {
      current = {
        first: index,
        end: index + 1,
        baseline: c.baseline,
        ascent: style?.ascent ?? size,
        descent: style?.descent ?? 0,
        lineHeight: style?.lineHeight ?? size * 1.2,
        left: c.left,
        right: c.right,
      };
      lines.push(current);
      return;
    }
    if (!current) {
      return;
    }
    current.end = index + 1;
    current.baseline = Math.max(current.baseline, c.baseline);
    current.ascent = Math.max(current.ascent, style?.ascent ?? 0);
    current.descent = Math.max(current.descent, style?.descent ?? 0);
    current.lineHeight = Math.max(current.lineHeight, style?.lineHeight ?? 0);
    if (c.char !== " " && !c.newline) {
      current.left = Math.min(current.left, c.left);
      current.right = Math.max(current.right, c.right);
    }
  });
  return lines;
}

function halfLeading(line: LineGroup): number {
  return (line.lineHeight - (line.ascent + line.descent)) / 2;
}

function textWidth(style: RichTextStyle, text: string): number {
  if (metricsContext === undefined) {
    metricsContext = document.createElement("canvas").getContext("2d");
  }
  if (!metricsContext) {
    return style.fontSize;
  }
  metricsContext.font = `${style.italic ? "italic" : "normal"} ${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
  return metricsContext.measureText(text).width;
}

function truncate(
  chars: RichTextChar[],
  styles: RichTextStyle[],
  lines: LineGroup[],
  container: Element,
  style: CSSStyleDeclaration
): TextTruncation | undefined {
  const clamp = Number.parseInt(style.getPropertyValue("-webkit-line-clamp"), 10);
  const clips = style.overflowX !== "visible";
  const clamped = clips && clamp > 0 && lines.length > clamp;
  const right =
    container.getBoundingClientRect().right -
    Number.parseFloat(style.paddingRight) -
    Number.parseFloat(style.borderRightWidth);
  const overflows =
    clips &&
    lines.length === 1 &&
    style.textOverflow === "ellipsis" &&
    chars.some((c) => c.right > right + 0.5);
  if (!(clamped || overflows)) {
    return undefined;
  }
  const last = lines[clamped ? clamp - 1 : 0];
  const first = last ? chars[last.first] : undefined;
  const firstStyle = first ? styles[first.style] : undefined;
  if (!(last && first && firstStyle)) {
    return undefined;
  }
  const width = textWidth(firstStyle, ELLIPSIS);
  let start = last.end;
  while (start > last.first + 1 && (chars[start - 1]?.newline || (chars[start - 1]?.right ?? 0) > right - width)) {
    start -= 1;
  }
  while (clamped && start > last.first + 1 && chars[start - 1]?.char === " ") {
    start -= 1;
  }
  const previous = chars[start - 1] ?? first;
  return {
    lines: clamped ? clamp : 1,
    start,
    chars: [
      ...chars.slice(0, start),
      {
        char: ELLIPSIS,
        display: ELLIPSIS,
        style: previous.style,
        left: previous.right,
        right: previous.right + width,
        baseline: previous.baseline,
        newline: false,
      },
    ],
  };
}

export function buildInlineRun(
  nodes: Node[],
  container: Element,
  wholeContent: boolean,
  nameFor: (text: string, fontSize: number, fontWeight: string) => string
): RichTextInfo | null {
  const chars: RichTextChar[] = [];
  const styles: RichTextStyle[] = [];
  const range = document.createRange();
  collectChars(nodes, container, chars, styles, new Map(), range);
  range.detach?.();
  const trimmed = trimEdges(chars);
  if (!trimmed.some((c) => c.char.trim())) {
    return null;
  }
  const containerStyle = getComputedStyle(container);
  const allLines = groupLines(trimmed, styles);
  const truncation = wholeContent
    ? truncate(trimmed, styles, allLines, container, containerStyle)
    : undefined;
  const lines = truncation ? groupLines(truncation.chars, styles) : allLines;
  const firstLine = lines[0];
  const lastLine = lines.at(-1);
  if (!(firstLine && lastLine)) {
    return null;
  }
  const rect = container.getBoundingClientRect();
  const blockLike =
    wholeContent && BLOCK_TEXT_DISPLAYS.has(containerStyle.display);
  const noWrap =
    !truncation &&
    (containerStyle.whiteSpace === "nowrap" || containerStyle.whiteSpace === "pre");
  const left = Math.min(...lines.map((l) => l.left));
  const right = Math.max(...lines.map((l) => l.right));
  const y = firstLine.baseline - firstLine.ascent - halfLeading(firstLine);
  const bottom = lastLine.baseline + lastLine.descent + halfLeading(lastLine);
  let x = left;
  let width = Math.max(1, right - left);
  let align = "LEFT";
  if (blockLike && !noWrap) {
    const padLeft =
      Number.parseFloat(containerStyle.paddingLeft) +
      Number.parseFloat(containerStyle.borderLeftWidth);
    const padRight =
      Number.parseFloat(containerStyle.paddingRight) +
      Number.parseFloat(containerStyle.borderRightWidth);
    const contentLeft = rect.left + padLeft;
    const contentWidth = rect.width - padLeft - padRight;
    if (contentWidth >= width - 0.5 && left >= contentLeft - 0.5) {
      x = contentLeft;
      width = contentWidth;
      align = TEXT_ALIGN_MAP[containerStyle.textAlign] ?? "LEFT";
    }
  }
  const text = trimmed.map((c) => c.char).join("");
  const baseStyle = styles[trimmed[0]?.style ?? 0];
  return {
    kind: "text",
    name: nameFor(
      text,
      baseStyle?.fontSize ?? 16,
      String(baseStyle?.fontWeight ?? 400)
    ),
    chars: trimmed,
    styles,
    x,
    y,
    width,
    height: Math.max(1, bottom - y),
    align,
    autoResize: truncation
      ? "NONE"
      : align === "LEFT" && lines.length === 1 && !blockLike
        ? "WIDTH_AND_HEIGHT"
        : "HEIGHT",
    truncation,
  };
}

function svgTextStyle(
  owner: Element,
  textEl: SVGTextContentElement,
  toLocal: Affine
): { color: RGBA; gradient?: GradientSpec; stroke?: TextStroke } | null {
  const style = getComputedStyle(owner);
  const fade = (color: RGBA, property: string): RGBA => {
    const alpha = Number.parseFloat(style.getPropertyValue(property));
    return [color[0], color[1], color[2], color[3] * (Number.isFinite(alpha) ? alpha : 1)];
  };
  const fill = resolveSvgPaint(style.fill, textEl, toLocal);
  const fillColor = fill.color ? parseColor(fill.color) : null;
  const strokePaint = resolveSvgPaint(style.stroke, textEl, toLocal);
  const strokeRgba =
    parseColor(strokePaint.color ?? "") ?? strokePaint.gradient?.stops.at(-1)?.color;
  const width = Number.parseFloat(style.strokeWidth);
  const strokeWidth = (Number.isFinite(width) ? width : 1) * Math.hypot(toLocal.a, toLocal.b);
  const behind = style.getPropertyValue("paint-order").trim().startsWith("stroke");
  const stroke: TextStroke | undefined =
    strokeRgba && strokeRgba[3] > 0 && strokeWidth > 0
      ? {
          color: fade(strokeRgba, "stroke-opacity"),
          width: behind ? strokeWidth / 2 : strokeWidth,
          align: behind ? "OUTSIDE" : "CENTER",
        }
      : undefined;
  if (!(fillColor || fill.gradient || stroke)) {
    return null;
  }
  return {
    color: fade(fillColor ?? [0, 0, 0, fill.gradient ? 1 : 0], "fill-opacity"),
    gradient: fill.gradient,
    stroke,
  };
}

function buildSvgTextChunk(
  textEl: SVGTextContentElement,
  chunk: SvgTextChar[],
  ctm: Affine,
  nameFor: (text: string, fontSize: number, fontWeight: string) => string
): RichTextInfo | null {
  const frame = svgTextFrame(ctm, chunk[0]?.rotation ?? 0);
  const scale = Math.hypot(frame.toLocal.a, frame.toLocal.b);
  const styles: RichTextStyle[] = [];
  const indexes = new Map<Element, number | null>();
  let stroke: TextStroke | undefined;
  const styleIndex = (owner: Element): number | null => {
    const known = indexes.get(owner);
    if (known !== undefined) {
      return known;
    }
    const paint =
      getComputedStyle(owner).visibility === "visible"
        ? svgTextStyle(owner, textEl, frame.toLocal)
        : null;
    if (!paint) {
      indexes.set(owner, null);
      return null;
    }
    const own: RichTextStyle[] = [];
    styleFor(owner, textEl, own, new Map());
    const [base] = own;
    if (!base) {
      return null;
    }
    stroke ??= paint.stroke;
    styles.push({
      ...base,
      color: paint.color,
      gradient: paint.gradient,
      fontSize: base.fontSize * scale,
      ascent: base.ascent * scale,
      descent: base.descent * scale,
      lineHeight: (base.ascent + base.descent) * scale,
      letterSpacing: base.letterSpacing * scale,
    });
    indexes.set(owner, styles.length - 1);
    return styles.length - 1;
  };
  const chars: RichTextChar[] = [];
  for (const { char, owner, start, end, top } of chunk) {
    const index = styleIndex(owner);
    const style = index === null ? undefined : styles[index];
    if (index === null || !style) {
      continue;
    }
    const from = applyAffine(frame.toLocal, start);
    const to = applyAffine(frame.toLocal, end);
    const shift = top === undefined ? 0 : (top - start.y) * scale + style.ascent;
    const previous = chars.at(-1);
    chars.push({
      char,
      display: displayChar(char, style.textCase, !previous || WS_RE.test(previous.char)),
      style: index,
      left: Math.min(from.x, to.x),
      right: Math.max(from.x, to.x),
      baseline: from.y + shift,
      newline: false,
    });
  }
  const trimmed = trimEdges(chars);
  const [first] = trimmed;
  const base = first ? styles[first.style] : undefined;
  if (!(first && base)) {
    return null;
  }
  const used = trimmed.flatMap((c) => styles[c.style] ?? []);
  const left = Math.min(...trimmed.map((c) => c.left));
  const right = Math.max(...trimmed.map((c) => c.right));
  const ascent = Math.max(...used.map((style) => style.ascent));
  const descent = Math.max(...used.map((style) => style.descent));
  const { a, b, c, d, e, f } = frame.toScreen;
  const y = first.baseline - ascent;
  return {
    kind: "text",
    name: nameFor(
      trimmed.map((char) => char.char).join(""),
      base.fontSize,
      String(base.fontWeight)
    ),
    chars: trimmed,
    styles,
    x: left,
    y,
    width: Math.max(1, right - left),
    height: ascent + descent,
    transform: {
      m00: a,
      m01: c,
      m02: a * left + c * y + e,
      m10: b,
      m11: d,
      m12: b * left + d * y + f,
    },
    stroke,
    align: "LEFT",
    autoResize: "WIDTH_AND_HEIGHT",
  };
}

export function buildSvgText(
  textEl: SVGTextContentElement,
  nameFor: (text: string, fontSize: number, fontWeight: string) => string
): RichTextInfo[] {
  const ctm = textEl.getScreenCTM();
  if (!ctm) {
    return [];
  }
  return splitSvgText(svgTextChars(textEl)).flatMap(
    (chunk) => buildSvgTextChunk(textEl, chunk, ctm, nameFor) ?? []
  );
}

function listOrdinal(li: Element): number {
  const list = li.parentElement;
  let value =
    list instanceof HTMLOListElement && list.hasAttribute("start")
      ? list.start
      : 1;
  for (
    let sibling = list?.firstElementChild ?? null;
    sibling && sibling !== li;
    sibling = sibling.nextElementSibling
  ) {
    if (getComputedStyle(sibling).display === "list-item") {
      value += 1;
    }
  }
  const own = li.getAttribute("value");
  return own ? Number.parseInt(own, 10) || value : value;
}

function alphaOrdinal(n: number): string {
  let out = "";
  for (let v = n; v > 0; v = Math.floor((v - 1) / 26)) {
    out = String.fromCharCode(97 + ((v - 1) % 26)) + out;
  }
  return out;
}

function romanOrdinal(n: number): string {
  let out = "";
  let v = n;
  for (const [value, numeral] of ROMAN_NUMERALS) {
    while (v >= value) {
      out += numeral;
      v -= value;
    }
  }
  return out;
}

function markerText(type: string, li: Element): string | null {
  const glyph = LIST_MARKER_GLYPHS[type];
  if (glyph) {
    return glyph;
  }
  if (!ORDERED_LIST_TYPES.has(type)) {
    return null;
  }
  const n = listOrdinal(li);
  let label = String(n);
  if (type === "decimal-leading-zero") {
    label = n < 10 && n >= 0 ? `0${n}` : label;
  } else if (type.endsWith("alpha") || type.endsWith("latin")) {
    label = alphaOrdinal(n);
  } else if (type.endsWith("roman")) {
    label = romanOrdinal(n);
  }
  return `${type.startsWith("upper") ? label.toUpperCase() : label}.`;
}

function markerFont(style: CSSStyleDeclaration): string {
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

function measureMarker(
  style: CSSStyleDeclaration,
  value: string
): TextMetrics | null {
  if (metricsContext === undefined) {
    metricsContext = document.createElement("canvas").getContext("2d");
  }
  if (!metricsContext) {
    return null;
  }
  metricsContext.font = markerFont(style);
  return metricsContext.measureText(value);
}

function markerOrigin(
  el: Element,
  style: CSSStyleDeclaration,
  base: RichTextStyle
): { contentLeft: number; baseline: number } {
  const rect = el.getBoundingClientRect();
  const contentLeft =
    rect.left +
    Number.parseFloat(style.paddingLeft) +
    Number.parseFloat(style.borderLeftWidth);
  const top =
    rect.top +
    Number.parseFloat(style.paddingTop) +
    Number.parseFloat(style.borderTopWidth);
  const baseline =
    top + (base.lineHeight - base.ascent - base.descent) / 2 + base.ascent;
  return { contentLeft, baseline };
}

function shapeMarker(
  type: string,
  base: RichTextStyle,
  contentLeft: number,
  baseline: number
): ElementInfo {
  const ascent = Math.round(base.ascent);
  const offset = Math.trunc((ascent * 2) / 3);
  const size = Math.max(1, Math.trunc((offset + 1) / 2));
  const markerLeft = contentLeft - offset - MARKER_PADDING_PX - 1;
  const left = markerLeft + 1;
  const top = baseline - ascent + Math.trunc((3 * (ascent - offset)) / 2);
  const [r, g, b, a] = base.color;
  const color = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
  const none = { color: "transparent", width: 0 };
  const ring = type === "circle";
  const ringSide = { color, width: 1 };
  const radius = type === "square" ? 0 : size / 2;
  return {
    kind: "element",
    name: "Bullet",
    tag: "li",
    x: left,
    y: top,
    width: size,
    height: size,
    transform: transformAt(left, top),
    background: ring ? "transparent" : color,
    paints: ring ? [] : [{ kind: "solid", color: base.color }],
    effects: [],
    clipsContent: false,
    cornerRadii: [radius, radius, radius, radius],
    borders: ring
      ? { top: ringSide, right: ringSide, bottom: ringSide, left: ringSide }
      : { top: none, right: none, bottom: none, left: none },
    children: [],
  };
}

export function listMarker(
  el: Element,
  style: CSSStyleDeclaration,
  nameFor: (text: string, fontSize: number, fontWeight: string) => string
): RichTextInfo | ElementInfo | null {
  if (style.display !== "list-item" || style.listStylePosition !== "outside") {
    return null;
  }
  const text = markerText(style.listStyleType, el);
  if (!text) {
    return null;
  }
  const styles: RichTextStyle[] = [];
  const { index } = styleFor(el, el, styles, new Map());
  const base = styles[index];
  if (!base) {
    return null;
  }
  base.decoration = "NONE";
  base.textCase = "ORIGINAL";
  base.letterSpacing = 0;
  const { contentLeft, baseline } = markerOrigin(el, style, base);
  if (LIST_MARKER_GLYPHS[style.listStyleType] === text) {
    return shapeMarker(style.listStyleType, base, contentLeft, baseline);
  }
  const measure = (value: string): number =>
    measureMarker(style, value)?.width ?? value.length * base.fontSize * 0.5;
  const right = contentLeft - measure(" ");
  const chars: RichTextChar[] = [];
  let cursor = right - measure(text);
  const left = cursor;
  for (const char of text) {
    const width = measure(char);
    chars.push({
      char,
      display: char,
      style: index,
      left: cursor,
      right: cursor + width,
      baseline,
      newline: false,
    });
    cursor += width;
  }
  const y =
    baseline - base.ascent - (base.lineHeight - base.ascent - base.descent) / 2;
  return {
    kind: "text",
    name: nameFor(text, base.fontSize, String(base.fontWeight)),
    chars,
    styles,
    x: left,
    y,
    width: Math.max(1, right - left),
    height: base.lineHeight,
    align: "LEFT",
    autoResize: "WIDTH_AND_HEIGHT",
  };
}

function figmaFontStyle(style: RichTextStyle): string {
  const weight = WEIGHT_TO_STYLE[String(style.fontWeight)] ?? "Regular";
  if (!style.italic) {
    return weight;
  }
  return weight === "Regular" ? "Italic" : `${weight} Italic`;
}

function sameColor(a: RichTextStyle, b: RichTextStyle): boolean {
  return a.color.every((v, i) => Math.abs(v - (b.color[i] ?? 0)) < 1e-4);
}

function textFill(style: RichTextStyle, box: PaintBox): Paint {
  const gradient = style.gradient
    ? gradientPaint(style.gradient, box, style.color[3])
    : null;
  return gradient ?? solidFill(...style.color);
}

function overrideFor(
  style: RichTextStyle,
  base: RichTextStyle,
  family: string,
  baseFamily: string,
  styleID: number,
  box: PaintBox
): TextStyleOverride {
  const out: TextStyleOverride = { styleID };
  const fontStyle = figmaFontStyle(style);
  if (family !== baseFamily || fontStyle !== figmaFontStyle(base)) {
    out.fontName = { family, style: fontStyle, postscript: "" };
  }
  if (style.fontSize !== base.fontSize) {
    out.fontSize = style.fontSize;
  }
  if (style.decoration !== base.decoration) {
    out.textDecoration = style.decoration;
  }
  if (style.textCase !== base.textCase) {
    out.textCase = style.textCase;
  }
  if (!sameColor(style, base) || style.gradient !== base.gradient) {
    out.fillPaints = [textFill(style, box)];
  }
  return out;
}

function fallbackStretch(ratio: number): number {
  if (!Number.isFinite(ratio)) {
    return 1;
  }
  const clamped = Math.min(
    FALLBACK_STRETCH_RANGE[1],
    Math.max(FALLBACK_STRETCH_RANGE[0], ratio)
  );
  return Math.round(clamped / FALLBACK_STRETCH_STEP) * FALLBACK_STRETCH_STEP;
}

export function emitRichText(
  sb: SceneBuilder,
  textLayout: TextLayoutCache | null,
  font: Font | null,
  info: RichTextInfo,
  parent: Guid,
  parentX: number,
  parentY: number,
  faces: FontFaces = new Map()
): void {
  const counts = new Map<number, number>();
  for (const c of info.chars) {
    counts.set(c.style, (counts.get(c.style) ?? 0) + 1);
  }
  const baseIndex =
    [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const base = info.styles[baseIndex];
  if (!base) {
    return;
  }
  const families = info.styles.map((s) => pickAvailableFont(s.fontFamily));
  const baseFamily = families[baseIndex] ?? "Inter";

  const idFor = new Map<number, number>();
  const overrides: TextStyleOverride[] = [];
  info.styles.forEach((style, index) => {
    if (index === baseIndex) {
      idFor.set(index, 0);
      return;
    }
    const override = overrideFor(
      style,
      base,
      families[index] ?? baseFamily,
      baseFamily,
      overrides.length + 1,
      info
    );
    if (Object.keys(override).length === 1) {
      idFor.set(index, 0);
      return;
    }
    idFor.set(index, override.styleID);
    overrides.push(override);
  });

  let text = "";
  const offsets: number[] = [];
  const characterStyleIDs: number[] = [];
  for (const c of info.chars) {
    offsets.push(text.length);
    text += c.char;
    for (let i = 0; i < c.char.length; i += 1) {
      characterStyleIDs.push(idFor.get(c.style) ?? 0);
    }
  }

  let derived: DerivedTextData | undefined;
  if (textLayout && font) {
    const glyphs: TextGlyph[] = [];
    const logical: number[] = [];
    const decorationRects = new Map<
      number,
      Array<{ x: number; y: number; w: number; h: number }>
    >();
    const shown = info.truncation?.chars ?? info.chars;
    shown.forEach((c, index) => {
      const style = info.styles[c.style];
      const x = c.left - info.x;
      if (!c.newline) {
        for (let i = 0; i < c.char.length; i += 1) {
          logical.push(x);
        }
      }
      if (!style || c.newline) {
        return;
      }
      const styleID = idFor.get(c.style) ?? 0;
      if (style.decoration !== "NONE") {
        const offset =
          style.decoration === "UNDERLINE"
            ? DEFAULT_UNDERLINE_OFFSET
            : -DEFAULT_STRIKE_OFFSET;
        const rect = {
          x,
          y: c.baseline - info.y + offset * style.fontSize,
          w: c.right - c.left,
          h: DEFAULT_DECORATION_THICKNESS * style.fontSize,
        };
        const rects = decorationRects.get(styleID) ?? [];
        const previous = rects.at(-1);
        if (
          previous &&
          Math.abs(previous.y - rect.y) < 0.01 &&
          Math.abs(previous.x + previous.w - rect.x) < 1
        ) {
          previous.w = rect.x + rect.w - previous.x;
        } else {
          rects.push(rect);
        }
        decorationRects.set(styleID, rects);
      }
      if (c.char === " ") {
        return;
      }
      const face = pickFontFace(
        faces,
        [families[c.style] ?? baseFamily, ...style.fontFamily.split(",")],
        style.fontWeight,
        style.italic
      );
      const skew =
        style.italic && !(face && isItalicFace(face)) ? SYNTHETIC_ITALIC_SKEW : 0;
      let glyph = textLayout.glyph(
        face ?? font,
        c.display,
        style.fontWeight,
        style.fontSize,
        skew
      );
      const substituted = !face && (families[c.style] ?? baseFamily) !== "Inter";
      if (substituted && glyph.advance > 0 && c.display.length === 1) {
        const stretch = fallbackStretch(
          (c.right - c.left) / (glyph.advance * style.fontSize)
        );
        if (stretch !== 1) {
          glyph = textLayout.glyph(
            font,
            c.display,
            style.fontWeight,
            style.fontSize,
            skew,
            stretch
          );
        }
      }
      glyphs.push({
        commandsBlob: glyph.commandsBlob,
        position: { x, y: c.baseline - info.y },
        fontSize: style.fontSize,
        firstCharacter: offsets[index] ?? 0,
        advance: glyph.advance,
        rotation: 0,
      });
    });
    const decorations: TextDecorationRun[] = [...decorationRects.entries()].map(
      ([styleID, rects]) => ({ rects, styleID })
    );
    const baselines: TextBaseline[] = groupLines(shown, info.styles).map(
      (line) => ({
        position: { x: line.left - info.x, y: line.baseline - info.y },
        width: Math.max(0, line.right - line.left),
        lineY: line.baseline - line.ascent - halfLeading(line) - info.y,
        lineHeight: line.lineHeight,
        lineAscent: line.ascent,
        firstCharacter: offsets[line.first] ?? 0,
        endCharacter:
          (offsets[line.end - 1] ?? 0) +
          (info.chars[line.end - 1]?.char.length ?? 0),
      })
    );
    const metaKeys = new Map<string, NonNullable<DerivedTextData["fontMetaData"]>[number]>();
    info.styles.forEach((style, index) => {
      const family = families[index] ?? baseFamily;
      const fontStyle = figmaFontStyle(style);
      metaKeys.set(`${family}/${fontStyle}`, {
        key: { family, style: fontStyle, postscript: "" },
        fontLineHeight: style.lineHeight / style.fontSize,
        fontStyle: style.italic ? "ITALIC" : "NORMAL",
        fontWeight: style.fontWeight,
      });
    });
    derived = {
      layoutSize: { x: info.width, y: info.height },
      baselines,
      glyphs,
      ...(decorations.length > 0 ? { decorations } : {}),
      fontMetaData: [...metaKeys.values()],
      truncationStartIndex: info.truncation ? (offsets[info.truncation.start] ?? -1) : -1,
      truncatedHeight: info.truncation ? info.height : -1,
      logicalIndexToCharacterOffsetMap: logical,
    };
  }

  sb.addText({
    parent,
    stackChild: info.stackChild,
    name: info.name,
    text,
    x: info.x - parentX,
    y: info.y - parentY,
    transform: info.transform && {
      ...info.transform,
      m02: info.transform.m02 - parentX,
      m12: info.transform.m12 - parentY,
    },
    opacity: info.opacity,
    blendMode: info.blendMode,
    stroke: info.stroke,
    width: info.width,
    height: info.height,
    fontFamily: baseFamily,
    fontStyle: figmaFontStyle(base),
    fontSize: base.fontSize,
    lineHeight: base.lineHeight,
    letterSpacing: base.letterSpacing,
    color: base.color,
    fill: base.gradient ? textFill(base, info) : undefined,
    alignHorizontal: info.align,
    autoResize: info.autoResize,
    maxLines: info.truncation?.lines,
    effects: [...parseBoxShadow(base.shadow), ...(info.effects ?? [])],
    derivedTextData: derived,
    textCase: base.textCase === "ORIGINAL" ? undefined : base.textCase,
    textDecoration: base.decoration === "NONE" ? undefined : base.decoration,
    ...(overrides.length > 0
      ? { characterStyleIDs, styleOverrideTable: overrides }
      : {}),
  });
}

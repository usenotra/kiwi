import {
  SVG_TEXT_BASELINE_TOLERANCE,
  SVG_TEXT_CONTENT_TAGS,
  SVG_TEXT_GAP_EM,
} from "../constants/svg-text.js";
import type { Affine } from "../types/svg-clip.js";
import type {
  SvgTextChar,
  SvgTextFrame,
  SvgTextSource,
} from "../types/svg-text.js";
import { applyAffine, multiplyAffine } from "./affine.js";

const COLLAPSIBLE_RE = /[ \t\r\n\f]/;
const LINE_BREAK_RE = /[\t\r\n\f]/g;

function textSources(root: Element): SvgTextSource[] {
  const out: SvgTextSource[] = [];
  let afterSpace = true;
  const visit = (el: Element) => {
    const style = getComputedStyle(el);
    if (style.display === "none") {
      return;
    }
    const preserved = style.whiteSpace.startsWith("pre") || style.whiteSpace === "break-spaces";
    for (const node of Array.from(el.childNodes)) {
      if (node instanceof Element) {
        if (SVG_TEXT_CONTENT_TAGS.has(node.tagName.toLowerCase())) {
          visit(node);
        }
        continue;
      }
      if (!(node instanceof Text)) {
        continue;
      }
      for (const char of node.data) {
        const space = COLLAPSIBLE_RE.test(char);
        if (space && afterSpace && !preserved) {
          continue;
        }
        afterSpace = space && !preserved;
        out.push({
          char: char.replace(LINE_BREAK_RE, " "),
          length: char.length,
          owner: el,
        });
      }
    }
  };
  visit(root);
  return out;
}

function hasShiftedBaseline(el: Element): boolean {
  const style = getComputedStyle(el);
  return ["dominant-baseline", "alignment-baseline"].some((name) => {
    const value = style.getPropertyValue(name).trim();
    return !["", "auto", "baseline", "alphabetic"].includes(value);
  });
}

export function svgTextChars(textEl: SVGTextContentElement): SvgTextChar[] {
  const count = textEl.getNumberOfChars();
  const chars: SvgTextChar[] = [];
  let index = 0;
  for (const { char, length, owner } of textSources(textEl)) {
    if (index + length > count) {
      break;
    }
    const start = textEl.getStartPositionOfChar(index);
    const end = textEl.getEndPositionOfChar(index);
    const rotation = textEl.getRotationOfChar(index);
    chars.push({
      char,
      owner,
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
      rotation,
      top:
        rotation === 0 && hasShiftedBaseline(owner)
          ? textEl.getExtentOfChar(index).y
          : undefined,
    });
    index += length;
  }
  return chars;
}

export function svgTextFrame(ctm: Affine, rotation: number): SvgTextFrame {
  const scale = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1;
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    toLocal: {
      a: cos * scale,
      b: -sin * scale,
      c: sin * scale,
      d: cos * scale,
      e: 0,
      f: 0,
    },
    toScreen: multiplyAffine(ctm, {
      a: cos / scale,
      b: sin / scale,
      c: -sin / scale,
      d: cos / scale,
      e: 0,
      f: 0,
    }),
  };
}

export function splitSvgText(chars: SvgTextChar[]): SvgTextChar[][] {
  const chunks: SvgTextChar[][] = [];
  let previous: SvgTextChar | undefined;
  for (const char of chars) {
    const chunk = chunks.at(-1);
    if (chunk && previous && continues(previous, char)) {
      chunk.push(char);
    } else {
      chunks.push([char]);
    }
    previous = char;
  }
  return chunks;
}

function continues(previous: SvgTextChar, char: SvgTextChar): boolean {
  if (Math.abs(previous.rotation - char.rotation) > 0.1) {
    return false;
  }
  const { toLocal } = svgTextFrame(
    { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    char.rotation
  );
  const from = applyAffine(toLocal, previous.start);
  const fromEnd = applyAffine(toLocal, previous.end);
  const to = applyAffine(toLocal, char.start);
  const toEnd = applyAffine(toLocal, char.end);
  const style = getComputedStyle(char.owner);
  const em = Number.parseFloat(style.fontSize) || 16;
  const spacing = Math.abs(Number.parseFloat(style.letterSpacing) || 0);
  const gap = Math.min(
    Math.abs(to.x - fromEnd.x),
    Math.abs(from.x - toEnd.x)
  );
  return (
    Math.abs(from.y - to.y) <= em * SVG_TEXT_BASELINE_TOLERANCE &&
    gap <= em * SVG_TEXT_GAP_EM + spacing
  );
}

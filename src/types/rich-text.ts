import type { LayoutItemFields } from "./auto-layout.js";
import type { GradientSpec } from "./css-paint.js";
import type { FigmaEffect, RGBA, TextStroke, Transform } from "./scene.js";

export interface RichTextStyle {
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  color: RGBA;
  gradient?: GradientSpec;
  decoration: string;
  textCase: string;
  ascent: number;
  descent: number;
  lineHeight: number;
  letterSpacing: number;
  shadow: string;
}

export interface RichTextChar {
  char: string;
  display: string;
  style: number;
  left: number;
  right: number;
  baseline: number;
  newline: boolean;
}

export interface TextTruncation {
  lines: number;
  start: number;
  chars: RichTextChar[];
}

export interface RichTextInfo extends LayoutItemFields {
  kind: "text";
  name: string;
  chars: RichTextChar[];
  styles: RichTextStyle[];
  x: number;
  y: number;
  width: number;
  height: number;
  align: string;
  autoResize: string;
  truncation?: TextTruncation;
  transform?: Transform;
  opacity?: number;
  blendMode?: string;
  effects?: FigmaEffect[];
  stroke?: TextStroke;
}

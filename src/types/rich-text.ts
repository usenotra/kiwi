import type { LayoutItemFields } from "./auto-layout.js";
import type { RGBA } from "./scene.js";

export interface RichTextStyle {
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  color: RGBA;
  decoration: string;
  textCase: string;
  ascent: number;
  descent: number;
  lineHeight: number;
  letterSpacing: number;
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
}

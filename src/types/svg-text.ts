import type { Affine } from "./svg-clip.js";

export interface SvgTextChar {
  char: string;
  owner: Element;
  start: { x: number; y: number };
  end: { x: number; y: number };
  rotation: number;
  top?: number;
}

export interface SvgTextFrame {
  toLocal: Affine;
  toScreen: Affine;
}

export interface SvgTextSource {
  char: string;
  length: number;
  owner: Element;
}

import type { Affine } from "./svg-clip.js";
import type { PathPoint } from "./svg-path.js";
import type { RGBA } from "./scene.js";

export type GradientGeometry =
  | { kind: "linear"; start: PathPoint; end: PathPoint }
  | { kind: "radial"; center: PathPoint; rx: number; ry: number };

export interface GradientColorStop {
  color: RGBA;
  position: number;
}

export interface GradientSpec {
  geometry: GradientGeometry;
  toScreen: Affine;
  stops: GradientColorStop[];
}

export interface ImageLayer {
  url: string;
  scaleMode: string;
  element?: HTMLImageElement;
  markup?: string;
  embeds?: string[];
}

export type PaintLayer =
  | { kind: "solid"; color: RGBA }
  | { kind: "gradient"; spec: GradientSpec }
  | { kind: "image"; image: ImageLayer };

export interface ImageAsset {
  hash: number[];
  hashHex: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface PaintBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

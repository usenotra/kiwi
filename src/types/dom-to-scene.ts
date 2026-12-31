import type { FontFaces, FontSources } from "./font-family.js";
import type { Font } from "opentype.js";

import type { SceneBuilder } from "../builders/scene-builder.js";
import type { TextLayoutCache } from "../utils/text-layout.js";
import type { LayoutItemFields } from "./auto-layout.js";
import type { ComponentDefinition } from "./components.js";
import type { ImageAsset } from "./css-paint.js";
import type { GradientSpec, ImageLayer, PaintLayer } from "./css-paint.js";
import type { RichTextInfo } from "./rich-text.js";
import type {
  FigmaEffect,
  FrameAutoLayout,
  SceneNode,
  Transform,
} from "./scene.js";
import type { PathSubpath } from "./svg-path.js";

export interface BuildSceneFromElementOptions {
  name?: string;
  fonts?: FontSources;
}

export interface BorderSide {
  color: string;
  width: number;
}

export interface BoxBorders {
  top: BorderSide;
  right: BorderSide;
  bottom: BorderSide;
  left: BorderSide;
}

export interface ElementOutline {
  width: number;
  color: string;
  kind: string;
  offset: number;
}

export interface ElementInfo extends LayoutItemFields {
  kind: "element";
  name: string;
  tag: string;
  x: number;
  y: number;
  width: number;
  height: number;
  transform: Transform;
  background: string;
  paints: PaintLayer[];
  effects: FigmaEffect[];
  opacity?: number;
  blendMode?: string;
  clipsContent: boolean;
  dashPattern?: number[];
  cornerRadii: [number, number, number, number];
  borders: BoxBorders;
  outline?: ElementOutline;
  ellipse?: boolean;
  children: LayoutNode[];
  autoLayout?: FrameAutoLayout;
  component?: string;
}

export interface SvgShape extends SvgStyling {
  subpaths: PathSubpath[];
  texts?: RichTextInfo[];
  name?: string;
  fill: string | null;
  fillGradient?: GradientSpec;
  fillImage?: ImageLayer;
  fillOpacity?: number;
  fillRule: "nonzero" | "evenodd";
  stroke: string | null;
  strokeGradient?: GradientSpec;
  strokeOpacity?: number;
  miterLimit?: number;
  strokeLineCap: string;
  strokeLineJoin: string;
  strokeDasharray: number[] | null;
  strokeWidth: number;
  clipChain: string[];
  effectGroup: string | null;
  filterOutside: boolean;
}

export interface SvgStyling {
  opacity: number | undefined;
  blendMode: string | undefined;
  effects: FigmaEffect[];
}

export interface SvgClip {
  id: string;
  subpaths: PathSubpath[];
  fillRule: "nonzero" | "evenodd";
  opacity: number;
}

export interface SvgEffectGroup extends SvgStyling {
  id: string;
}

export interface SvgInfo extends SvgStyling, LayoutItemFields {
  kind: "svg";
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  transform: Transform;
  background: string;
  color: string;
  shapes: SvgShape[];
  clips: SvgClip[];
  effectGroups: SvgEffectGroup[];
  clipsContent: boolean;
}

export type LayoutNode = ElementInfo | RichTextInfo | SvgInfo;

export interface CapturedTransform {
  matrix: DOMMatrixReadOnly;
  originX: number;
  originY: number;
}

export interface EmitContext {
  sb: SceneBuilder;
  textLayout: TextLayoutCache | null;
  font: Font | null;
  faces: FontFaces;
  images: Map<string, ImageAsset>;
  components: Map<string, ComponentDefinition>;
  componentDepth: number;
  extractedSymbols: SceneNode[];
}

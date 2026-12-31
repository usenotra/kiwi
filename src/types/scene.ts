import type { VectorNetwork } from "./vector-network.js";

export interface Guid {
  sessionID: number;
  localID: number;
}

export interface Transform {
  m00: number;
  m01: number;
  m02: number;
  m10: number;
  m11: number;
  m12: number;
}

export interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface SolidFill {
  type: "SOLID";
  color: Color;
  opacity: number;
  visible: boolean;
  blendMode: string;
}

export interface GradientStop {
  color: Color;
  position: number;
}

export interface GradientPaint {
  type: "GRADIENT_LINEAR" | "GRADIENT_RADIAL";
  stops: GradientStop[];
  transform: Transform;
  opacity: number;
  visible: boolean;
  blendMode: string;
}

export interface ImagePaint {
  type: "IMAGE";
  image: { hash: number[]; name: string };
  imageThumbnail: { hash: number[]; name: string };
  imageScaleMode: string;
  transform: Transform;
  originalImageWidth: number;
  originalImageHeight: number;
  opacity: number;
  visible: boolean;
  blendMode: string;
}

export type Paint = SolidFill | GradientPaint | ImagePaint;

export interface TextStyleOverride {
  styleID: number;
  fontName?: { family: string; style: string; postscript: string };
  fontSize?: number;
  textDecoration?: string;
  textCase?: string;
  fillPaints?: Paint[];
}

export type RGBA = [number, number, number, number];

export interface TextBaseline {
  position: { x: number; y: number };
  width: number;
  lineY: number;
  lineHeight: number;
  lineAscent: number;
  firstCharacter: number;
  endCharacter: number;
}

export interface TextGlyph {
  commandsBlob: number;
  position: { x: number; y: number };
  fontSize: number;
  firstCharacter: number;
  advance: number;
  rotation: number;
}

export interface TextDecorationRun {
  rects: Array<{ x: number; y: number; w: number; h: number }>;
  styleID: number;
}

export interface DerivedTextData {
  layoutSize: { x: number; y: number };
  baselines: TextBaseline[];
  glyphs: TextGlyph[];
  decorations?: TextDecorationRun[];
  fontMetaData?: Array<{
    key: { family: string; style: string; postscript: string };
    fontLineHeight: number;
    fontStyle: string;
    fontWeight: number;
  }>;
  truncationStartIndex?: number;
  truncatedHeight?: number;
  logicalIndexToCharacterOffsetMap?: number[];
}

export interface SceneNode {
  [key: string]: unknown;
  guid: Guid;
}

export interface FigmaEffect {
  type: string;
  visible?: boolean;
  blendMode?: string;
  color?: Color;
  offset?: { x: number; y: number };
  radius?: number;
  spread?: number;
  showShadowBehindNode?: boolean;
}

export interface DropShadowOptions {
  dx: number;
  dy: number;
  blur: number;
  color: RGBA;
}

export interface StackChildOptions {
  positioning?: "AUTO" | "ABSOLUTE";
  grow?: number;
  alignSelf?: "AUTO" | "STRETCH" | "MIN" | "CENTER" | "MAX";
}

export interface FrameAutoLayout {
  mode: "HORIZONTAL" | "VERTICAL";
  spacing: number;
  counterSpacing?: number;
  wrap: boolean;
  padding: [number, number, number, number];
  primaryAlign: "MIN" | "CENTER" | "MAX" | "SPACE_EVENLY";
  counterAlign: "MIN" | "CENTER" | "MAX" | "BASELINE";
  primarySizing: "FIXED" | "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE";
  counterSizing: "FIXED" | "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE";
}

export interface NodeExtras {
  stackChild?: StackChildOptions;
  opacity?: number;
  blendMode?: string;
  effects?: FigmaEffect[];
  mask?: boolean;
}

export interface AddFrameOptions extends NodeExtras {
  parent?: Guid;
  name?: string;
  x?: number;
  y?: number;
  transform?: Transform;
  width: number;
  height: number;
  fill?: Paint | null;
  fills?: Paint[];
  stroke?: Paint | null;
  strokeWeight?: number;
  dashPattern?: number[];
  cornerRadii?: [number, number, number, number];
  stackMode?: string;
  stackSpacing?: number;
  padding?: [number, number, number, number];
  autoLayout?: FrameAutoLayout;
  clipsContent?: boolean;
}

export interface AddEllipseOptions extends NodeExtras {
  parent: Guid;
  name: string;
  transform?: Transform;
  width: number;
  height: number;
  fills: Paint[];
  stroke?: Paint | null;
  strokeWeight?: number;
  dashPattern?: number[];
}

export interface TextStroke {
  color: RGBA;
  width: number;
  align: "CENTER" | "OUTSIDE";
}

export interface AddTextOptions {
  stackChild?: StackChildOptions;
  parent: Guid;
  name?: string;
  text: string;
  x?: number;
  y?: number;
  transform?: Transform;
  width?: number;
  height?: number;
  fontFamily?: string;
  fontStyle?: string;
  fontSize?: number;
  lineHeight?: number;
  letterSpacing?: number;
  color?: RGBA;
  fill?: Paint;
  stroke?: TextStroke;
  opacity?: number;
  blendMode?: string;
  alignHorizontal?: string;
  alignVertical?: string;
  autoResize?: string;
  maxLines?: number;
  effects?: FigmaEffect[];
  derivedTextData?: DerivedTextData;
  textCase?: string;
  textDecoration?: string;
  characterStyleIDs?: number[];
  styleOverrideTable?: TextStyleOverride[];
}

export interface AddVectorOptions extends NodeExtras {
  parent: Guid;
  name?: string;
  x?: number;
  y?: number;
  transform?: Transform;
  width: number;
  height: number;
  fill?: Paint | null;
  stroke?: Paint | null;
  strokeCap?: string;
  dashPattern?: number[];
  strokeJoin?: string;
  strokeWeight?: number;
  miterLimit?: number;
  network: VectorNetwork;
}

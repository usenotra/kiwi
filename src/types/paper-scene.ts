export interface PaperColor {
  value: { mode: "oklch"; l: number; c: number; h: number; alpha?: number };
  mode: "hex";
}

export interface PaperSolidFill {
  type: "solid";
  color: PaperColor;
  isVisible: boolean;
}

export interface PaperTextDecoration {
  isVisible: boolean;
  color: null;
  skipInk: string;
  line: string;
  style: string;
  thickness: string;
  underlineOffset: string;
}

export interface PaperSvgFill {
  color?: PaperColor;
  isVisible?: boolean;
  type?: "generic";
  value?: string;
}

export interface PaperSvgStroke {
  color?: PaperColor;
  type?: "generic";
  value?: string;
  width: number;
  lineCap?: string;
  lineJoin?: string;
  miterLimit?: number;
  dashArray?: number[];
  dashOffset?: number;
}

export interface PaperSvgDefNode {
  name: string;
  type: "element";
  value: string;
  parent: null;
  attributes: Record<string, string>;
  children: PaperSvgDefNode[];
}

export interface PaperStyleMeta {
  fill?: PaperSolidFill[];
  svgFill?: PaperSvgFill;
  svgStroke?: PaperSvgStroke;
  textDecoration?: PaperTextDecoration;
  borders?: Record<string, unknown>;
  outerShadow?: Array<Record<string, unknown>>;
  outerShadowType?: string;
}

export type PaperRun = string | [string, { styles?: Record<string, unknown>; styleMeta?: PaperStyleMeta }];

export type PaperParagraph = [string, PaperRun[]];

export interface PaperRef {
  id: string;
  kind: 1;
  props: Record<string, unknown>;
  overrides: Record<string, { styles: Record<string, unknown> }>;
  "~": false;
}

export interface PaperNode {
  id: string;
  label: string;
  component: "Frame" | "Rectangle" | "Text" | "SVG" | "SVGVisualElement";
  styles: Record<string, unknown>;
  "~": false;
  styleMeta?: PaperStyleMeta;
  b?: Record<string, PaperParagraph>;
  tag?: string;
  props?: Record<string, string>;
  ref?: PaperRef;
  svgNonRenderedElements?: PaperSvgDefNode[];
  textValue?: string;
  tempWidth?: number;
  tempHeight?: number;
}

export interface PaperPropDeclaration {
  type: "value";
  name: string;
  control:
    | { type: "string"; options: Record<string, unknown> }
    | { type: "color"; options: Record<string, unknown>; multiple: false };
  hasDefault: true;
}

export interface PaperColorSlot {
  key: string;
  value: string;
}

export interface PaperBindings {
  slotNames: Map<number, string>;
  slotCursor: { value: number };
  colorNames: Map<number, string>;
  colorCursor: { value: number };
}

export interface PaperComponent {
  id: string;
  name: string;
  source: string;
  idCounters: Record<string, number>;
  bindings: { tokens: Record<string, unknown> };
  compiled: {
    code: string;
    imports: unknown[];
    tokens: unknown[];
    propDeclarations: PaperPropDeclaration[];
    description: null;
    compilerVersion: number;
    layers: number;
  };
}

export interface PaperEmbed {
  id: string;
  fileId: string;
  topLevelNodeIds: string[];
  nodes: Record<string, PaperNode>;
  images: Record<string, unknown>;
  parentToChildrenIndex: Record<string, string[]>;
  oldIdToNewIdMap: Record<string, string>;
  positions: Record<string, [number, number]>;
  layoutCaptures: Record<string, Record<string, unknown>>;
  components?: Record<string, PaperComponent>;
}

export interface PaperTree {
  node: PaperNode;
  children: PaperTree[];
  css: Record<string, unknown>;
  textSlots?: string[];
  componentName?: string;
  textHeight?: number;
  singleLine?: boolean;
  naturalFit?: boolean;
  svgAttrs?: Record<string, string>;
  svgElement?: SVGSVGElement;
}

export interface PaperBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PaperComponentEntry {
  component: PaperComponent;
  slots: string[];
  shape: string;
  propNames: Map<number, string>;
  colorNames: Map<number, string>;
}

export interface PaperBuildOptions {
  name?: string;
}

export interface PaperPasteData {
  html: string;
  plain: string;
  svg: string | null;
  embed?: PaperEmbed;
}

export interface PaperPadFit {
  hugWidth: boolean;
  hugHeight: boolean;
}

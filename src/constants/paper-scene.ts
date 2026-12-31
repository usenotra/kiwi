export const PAPER_COMPILER_VERSION = 14;

export const PAPER_FILE_ID = "01KIW1000000000000000000PS";

export const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const PAPER_FLOW_DISPLAYS = new Set([
  "flex",
  "inline-flex",
  "grid",
  "inline-grid",
]);

export const PAPER_FLEX_CONTAINER_PROPS = [
  "flexDirection",
  "flexWrap",
  "justifyContent",
  "alignItems",
  "alignContent",
  "rowGap",
  "columnGap",
] as const;

export const PAPER_GRID_CONTAINER_PROPS = [
  "gridTemplateColumns",
  "gridTemplateRows",
  "gridAutoFlow",
  "gridAutoColumns",
  "gridAutoRows",
  "justifyItems",
  "alignItems",
  "justifyContent",
  "alignContent",
  "rowGap",
  "columnGap",
] as const;

export const PAPER_FLEX_ITEM_PROPS = [
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "alignSelf",
  "justifySelf",
  "order",
  "gridColumnStart",
  "gridColumnEnd",
  "gridRowStart",
  "gridRowEnd",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
] as const;

export const PAPER_ALIGN_PROPS = new Set<string>([
  "justifyContent",
  "justifyItems",
  "justifySelf",
  "alignContent",
  "alignItems",
  "alignSelf",
]);

export const PAPER_VISUAL_PROPS = [
  "backgroundImage",
  "backgroundSize",
  "backgroundPosition",
  "backgroundRepeat",
  "backgroundClip",
  "boxShadow",
  "opacity",
  "mixBlendMode",
  "filter",
  "backdropFilter",
  "overflow",
  "cursor",
] as const;

export const PAPER_PROP_DEFAULTS: Record<string, string> = {
  flexDirection: "row",
  flexWrap: "nowrap",
  justifyContent: "normal",
  alignItems: "normal",
  alignContent: "normal",
  rowGap: "normal",
  columnGap: "normal",
  flexGrow: "0",
  flexShrink: "1",
  flexBasis: "auto",
  alignSelf: "auto",
  justifySelf: "auto",
  order: "0",
  gridColumnStart: "auto",
  gridColumnEnd: "auto",
  gridRowStart: "auto",
  gridRowEnd: "auto",
  marginTop: "0px",
  marginRight: "0px",
  marginBottom: "0px",
  marginLeft: "0px",
  gridTemplateColumns: "none",
  gridTemplateRows: "none",
  gridAutoFlow: "row",
  gridAutoColumns: "auto",
  gridAutoRows: "auto",
  justifyItems: "normal",
  backgroundImage: "none",
  backgroundSize: "auto",
  backgroundPosition: "0% 0%",
  backgroundRepeat: "repeat",
  backgroundClip: "border-box",
  boxShadow: "none",
  opacity: "1",
  mixBlendMode: "normal",
  filter: "none",
  backdropFilter: "none",
  overflow: "visible",
  cursor: "auto",
};

export const PAPER_SVG_PRESENTATION = [
  ["fill", "fill"],
  ["fill-opacity", "fillOpacity"],
  ["fill-rule", "fillRule"],
  ["stroke", "stroke"],
  ["stroke-width", "strokeWidth"],
  ["stroke-opacity", "strokeOpacity"],
  ["stroke-linecap", "strokeLinecap"],
  ["stroke-linejoin", "strokeLinejoin"],
  ["stroke-dasharray", "strokeDasharray"],
  ["stroke-dashoffset", "strokeDashoffset"],
  ["stroke-miterlimit", "strokeMiterlimit"],
  ["opacity", "opacity"],
] as const;

export const PAPER_SVG_TEXT_TAGS = new Set(["text", "tspan", "textPath"]);

export const PAPER_SVG_TEXT_PRESENTATION = [
  ["font-family", "fontFamily"],
  ["font-size", "fontSize"],
  ["font-weight", "fontWeight"],
  ["font-style", "fontStyle"],
  ["letter-spacing", "letterSpacing"],
  ["text-anchor", "textAnchor"],
  ["dominant-baseline", "dominantBaseline"],
  ["paint-order", "paintOrder"],
] as const;

export const PAPER_SVG_SKIPPED_TAGS = new Set(["title", "desc", "metadata", "script", "style"]);

export const PAPER_TEXT_ALIGN: Record<string, string> = {
  CENTER: "center",
  RIGHT: "right",
  JUSTIFIED: "justify",
};

export const PAPER_TEXT_TRANSFORM: Record<string, string> = {
  UPPER: "uppercase",
  LOWER: "lowercase",
  TITLE: "capitalize",
};

export const PAPER_PLACEMENT_KEYS = new Set<string>([
  "position",
  "left",
  "top",
  ...PAPER_FLEX_ITEM_PROPS,
]);

export const PAPER_UNITLESS = new Set(["opacity", "fontWeight", "flexGrow", "flexShrink", "order"]);

export const PAPER_TAG_LABELS: Record<string, string> = {
  div: "Frame",
  section: "Section",
  span: "Frame",
  img: "Image",
};

export const PAPER_SVG_NON_RENDERED = new Set([
  "defs",
  "linearGradient",
  "radialGradient",
  "clipPath",
  "mask",
  "filter",
  "marker",
  "pattern",
  "symbol",
]);

export const PAPER_SVG_SHAPES = new Set([
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "textPath",
  "use",
]);

export const PAPER_SVG_PAINT_ATTRS = new Set([
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "color",
]);

export const PAPER_SVG_PRESENTATION_DEFAULTS: Record<string, string> = {
  "fill-rule": "nonzero",
  opacity: "1",
};

export const PAPER_COLOR_RE = /rgba?\([^)]*\)|oklch\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g;

export const PAPER_STRETCH_ALIGNS = new Set(["normal", "stretch"]);

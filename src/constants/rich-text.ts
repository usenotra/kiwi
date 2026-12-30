export const NON_TEXT_INLINE_TAGS = new Set([
  "img",
  "svg",
  "video",
  "canvas",
  "iframe",
  "input",
  "select",
  "textarea",
  "button",
  "picture",
  "object",
  "embed",
]);

export const BLOCK_TEXT_DISPLAYS = new Set([
  "block",
  "list-item",
  "table-cell",
  "table-caption",
  "inline-block",
  "flow-root",
  "-webkit-box",
]);

export const TEXT_TRANSFORM_CASE: Record<string, string> = {
  uppercase: "UPPER",
  lowercase: "LOWER",
  capitalize: "TITLE",
};

export const DEFAULT_ASCENT_RATIO = 0.96875;
export const DEFAULT_DESCENT_RATIO = 0.2421875;

export const LIST_MARKER_GLYPHS: Record<string, string> = {
  disc: "\u2022",
  circle: "\u25E6",
  square: "\u25AA",
};

export const ORDERED_LIST_TYPES = new Set([
  "decimal",
  "decimal-leading-zero",
  "lower-alpha",
  "upper-alpha",
  "lower-latin",
  "upper-latin",
  "lower-roman",
  "upper-roman",
]);

export const ROMAN_NUMERALS: [number, string][] = [
  [1000, "m"],
  [900, "cm"],
  [500, "d"],
  [400, "cd"],
  [100, "c"],
  [90, "xc"],
  [50, "l"],
  [40, "xl"],
  [10, "x"],
  [9, "ix"],
  [5, "v"],
  [4, "iv"],
  [1, "i"],
];

export const SYNTHETIC_ITALIC_SKEW = 0.1763;

export const DEFAULT_UNDERLINE_OFFSET = 0.1852;

export const DEFAULT_STRIKE_OFFSET = 0.341;

export const DEFAULT_DECORATION_THICKNESS = 0.0682;

export const MARKER_PADDING_PX = 7;

export const PRESERVED_SPACE_MODES = new Set(["pre", "pre-wrap", "break-spaces"]);

export const ELLIPSIS = "\u2026";

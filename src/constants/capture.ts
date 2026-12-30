export const PSEUDO_ELEMENTS = ["::before", "::after"] as const;

export const PSEUDO_LAYER_TAGS = {
  "::before": "before",
  "::after": "after",
} as const;

export const PSEUDO_HIDDEN_ATTRIBUTES = {
  "::before": "data-kiwi-before",
  "::after": "data-kiwi-after",
} as const;

export const PSEUDO_HIDE_CSS = Object.entries(PSEUDO_HIDDEN_ATTRIBUTES)
  .map(([pseudo, attribute]) => `[${attribute}]:not(#_)${pseudo}{content:none!important}`)
  .join("");

export const PSEUDO_SKIPPED_TAGS = new Set([
  "br",
  "canvas",
  "embed",
  "iframe",
  "img",
  "input",
  "object",
  "select",
  "slot",
  "textarea",
  "video",
]);

export const PSEUDO_CONTENT_RE =
  /"((?:[^"\\]|\\.)*)"|attr\(\s*([\w-]+)[^)]*\)|url\("([^"]*)"\)|(open-quote)|(close-quote)|(\S+)/g;

export const CSS_ESCAPE_RE = /\\(?:([0-9a-f]{1,6})\s?|(.))/gi;

export const TRANSFORM_PROPERTIES = ["transform", "translate", "rotate", "scale"];

export const FIELD_TEXTLESS_TYPES = new Set(["color", "file", "hidden", "image", "range"]);

export const FIELD_BUTTON_TYPES = new Set(["button", "reset", "submit"]);

export const FIELD_TOGGLE_TYPES = new Set(["checkbox", "radio"]);

export const FIELD_BUTTON_LABELS: Record<string, string> = {
  reset: "Reset",
  submit: "Submit",
};

export const FIELD_ACCENT = "rgb(0, 117, 255)";

export const FIELD_OUTLINE = "rgb(118, 118, 118)";

export const FIELD_MENU_INSET = 4;

export const FIELD_MENU_ARROW = 10;

export const LAYOUT_EPSILON = 0.75;

export const FLEX_DISPLAYS = new Set(["flex", "inline-flex"]);

export const JUSTIFY_PREFERENCE: Record<string, "MIN" | "CENTER" | "MAX"> = {
  normal: "MIN",
  start: "MIN",
  "flex-start": "MIN",
  "flow-start": "MIN",
  left: "MIN",
  center: "CENTER",
  end: "MAX",
  "flex-end": "MAX",
  "flow-end": "MAX",
  right: "MAX",
};

export const ALIGN_PREFERENCE: Record<string, "MIN" | "CENTER" | "MAX"> = {
  normal: "MIN",
  stretch: "MIN",
  start: "MIN",
  "flex-start": "MIN",
  "flow-start": "MIN",
  "self-start": "MIN",
  baseline: "MIN",
  center: "CENTER",
  end: "MAX",
  "flex-end": "MAX",
  "flow-end": "MAX",
  "self-end": "MAX",
};

export const STRETCH_ALIGNS = new Set(["normal", "stretch"]);

export const HUG_SIZING = "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE";

export const PADDED_TEXT_ALIGN: Record<string, "CENTER" | "MAX"> = {
  center: "CENTER",
  "-webkit-center": "CENTER",
  right: "MAX",
  end: "MAX",
  "-webkit-right": "MAX",
};

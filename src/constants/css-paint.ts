export const DEG_PER_UNIT: Record<string, number> = {
  deg: 1,
  rad: 180 / Math.PI,
  turn: 360,
  grad: 0.9,
};

export const ANGLE_RE = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|turn|grad)$/i;

export const SIDE_ANGLES: Record<string, number> = {
  top: 0,
  right: 90,
  bottom: 180,
  left: 270,
};

export const RADIAL_SIZE_KEYWORDS = new Set([
  "closest-side",
  "farthest-side",
  "closest-corner",
  "farthest-corner",
]);

export const RASTER_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

export const OBJECT_FIT_SCALE_MODE: Record<string, string> = {
  cover: "FILL",
  contain: "FIT",
  "scale-down": "FIT",
  fill: "STRETCH",
  none: "FILL",
};

export const SVG_IMAGE_RASTER_SCALE = 2;

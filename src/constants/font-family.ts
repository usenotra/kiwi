export const METRIC_COMPATIBLE_FONTS: Record<string, string> = {
  georgia: "Gelasio",
  arial: "Arimo",
  helvetica: "Arimo",
  "helvetica neue": "Arimo",
  "liberation sans": "Arimo",
  "times new roman": "Tinos",
  times: "Tinos",
  "liberation serif": "Tinos",
  "courier new": "Cousine",
  courier: "Cousine",
  "liberation mono": "Cousine",
  calibri: "Carlito",
  cambria: "Caladea",
};

export const FALLBACK_STRETCH_RANGE: [number, number] = [0.75, 1.35];
export const FALLBACK_STRETCH_STEP = 0.05;

export const CSS_GENERIC_FONTS = new Set([
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
  "emoji",
  "fangsong",
  "-apple-system",
  "blinkmacsystemfont",
]);

export const FONT_PROBE_TEXT = "mmmmmmmmmmlli WwQq@#0123456789";
export const FONT_PROBE_SIZE = 72;
export const FONT_PROBE_BASES = ["monospace", "serif"];

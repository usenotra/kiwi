import type { Font } from "opentype.js";

export type FontSource = ArrayBuffer | Uint8Array;

export type FontSources = Record<string, FontSource | FontSource[]>;

export type FontFaces = Map<string, Font[]>;

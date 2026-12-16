import { type Font, parse } from "opentype.js";

import type { FontFaces, FontSource, FontSources } from "../types/font-family.js";

let fallbackFontPromise: Promise<Font> | null = null;

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function parseFallbackFont(): Promise<Font> {
  const { INTER_TTF_BASE64 } = await import("./inter-data.js");
  return parse(base64ToArrayBuffer(INTER_TTF_BASE64));
}

export async function loadFallbackFont(): Promise<Font> {
  fallbackFontPromise ??= parseFallbackFont().catch((error: unknown) => {
    fallbackFontPromise = null;
    throw error;
  });
  return fallbackFontPromise;
}

export async function loadTextFont(): Promise<Font | null> {
  try {
    return await loadFallbackFont();
  } catch (error) {
    console.warn("[kiwi] failed to load fallback text font", error);
    return null;
  }
}

function sourceBuffer(source: FontSource): ArrayBuffer {
  if (source instanceof ArrayBuffer) {
    return source;
  }
  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  return copy.buffer;
}

export function parseFontSources(sources: FontSources | undefined): FontFaces {
  const faces: FontFaces = new Map();
  for (const [family, value] of Object.entries(sources ?? {})) {
    const list = Array.isArray(value) ? value : [value];
    const parsed: Font[] = [];
    for (const source of list) {
      try {
        parsed.push(parse(sourceBuffer(source)));
      } catch (error) {
        console.warn(`[kiwi] failed to parse font for ${family}`, error);
      }
    }
    if (parsed.length > 0) {
      faces.set(family.trim().toLowerCase(), parsed);
    }
  }
  return faces;
}

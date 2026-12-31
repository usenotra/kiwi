import {
  RASTER_IMAGE_TYPES,
  SVG_IMAGE_RASTER_SCALE,
} from "../constants/css-paint.js";
import type { ImageAsset, ImageLayer } from "../types/css-paint.js";

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x80_00) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x80_00));
  }
  return btoa(binary);
}

async function canvasPng(
  source: CanvasImageSource,
  width: number,
  height: number
): Promise<Blob | null> {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return null;
    }
    ctx.drawImage(source, 0, 0, w, h);
    return canvas.convertToBlob({ type: "image/png" });
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }
  ctx.drawImage(source, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function decodeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not decode ${url}`));
    img.src = url;
  });
}

async function rasterize(blob: Blob, url: string): Promise<Blob | null> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await decodeImage(objectUrl);
    const scale = blob.type.includes("svg") ? SVG_IMAGE_RASTER_SCALE : 1;
    const width = (img.naturalWidth || 300) * scale;
    const height = (img.naturalHeight || 150) * scale;
    return await canvasPng(img, width, height);
  } catch {
    try {
      const img = await decodeImage(url);
      return await canvasPng(img, img.naturalWidth, img.naturalHeight);
    } catch {
      return null;
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fetchBlob(
  url: string,
  element?: HTMLImageElement
): Promise<Blob | null> {
  try {
    const response = await fetch(url);
    if (response.ok) {
      return await response.blob();
    }
  } catch {
    // fall through to the decoded element
  }
  if (element?.complete && element.naturalWidth > 0) {
    try {
      return await canvasPng(
        element,
        element.naturalWidth,
        element.naturalHeight
      );
    } catch {
      return null;
    }
  }
  return null;
}

async function svgMarkupBlob(markup: string, embeds: string[]): Promise<Blob> {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const images = Array.from(doc.querySelectorAll("image, feImage"));
  await Promise.all(
    embeds.map(async (url) => {
      const blob = await fetchBlob(url);
      const data = blob
        ? `data:${blob.type};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`
        : null;
      for (const image of images) {
        if (image.getAttribute("href") !== url) {
          continue;
        }
        if (data) {
          image.setAttribute("href", data);
        } else {
          image.remove();
        }
      }
    })
  );
  return new Blob([new XMLSerializer().serializeToString(doc)], {
    type: "image/svg+xml",
  });
}

async function blobSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

export async function loadImageAsset(
  layer: ImageLayer
): Promise<ImageAsset | null> {
  const fetched = layer.markup
    ? await svgMarkupBlob(layer.markup, layer.embeds ?? [])
    : await fetchBlob(layer.url, layer.element);
  if (!fetched) {
    return null;
  }
  const blob = RASTER_IMAGE_TYPES.has(fetched.type)
    ? fetched
    : await rasterize(fetched, layer.url);
  if (!blob) {
    return null;
  }
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
    const { width, height } = await blobSize(blob);
    return {
      hash: Array.from(digest),
      hashHex: toHex(digest),
      dataUrl: `data:${blob.type || "image/png"};base64,${toBase64(bytes)}`,
      width,
      height,
    };
  } catch {
    return null;
  }
}

export async function loadImageAssets(
  layers: ImageLayer[]
): Promise<Map<string, ImageAsset>> {
  const unique = new Map<string, ImageLayer>();
  for (const layer of layers) {
    if (!unique.has(layer.url)) {
      unique.set(layer.url, layer);
    }
  }
  const entries = await Promise.all(
    [...unique.values()].map(
      async (layer) => [layer.url, await loadImageAsset(layer)] as const
    )
  );
  const out = new Map<string, ImageAsset>();
  for (const [url, asset] of entries) {
    if (asset) {
      out.set(url, asset);
    }
  }
  return out;
}

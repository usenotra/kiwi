export const MAGIC = new Uint8Array([
  0x66, 0x69, 0x67, 0x2d, 0x6b, 0x69, 0x77, 0x69, 0x6a,
]);

export const PADDING = new Uint8Array([0x00, 0x00, 0x00]);

export const META_RE =
  /(?:<|&lt;)!--\(figmeta\)([A-Za-z0-9+/=]+)\(\/figmeta\)--(?:>|&gt;)/;

export const BUFFER_RE =
  /(?:<|&lt;)!--\(figma\)([A-Za-z0-9+/=]+)\(\/figma\)--(?:>|&gt;)/;

export const KIWI_PREFIX = new Uint8Array([
  0x66, 0x69, 0x67, 0x2d, 0x6b, 0x69, 0x77, 0x69,
]);

export const ZSTD_MAGIC = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]);

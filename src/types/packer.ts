export interface FigmaMetadata {
  fileKey: string;
  pasteID: number;
  dataType: string;
  imageHashes?: Record<string, string>;
}

export interface UnpackBufferOptions {
  zstdDecompress?: (data: Uint8Array) => Uint8Array | Promise<Uint8Array>;
}

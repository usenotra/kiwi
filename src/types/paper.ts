export type PaperPasteMode = "auto" | "html" | "embed";

export interface BuildPaperPasteHtmlOptions {
  unwrapSingleChild?: boolean;
  mode?: PaperPasteMode;
  name?: string;
}

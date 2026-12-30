import { SVG_NS } from "../constants/dom-to-scene.js";
import type { BuildPaperPasteHtmlOptions } from "../types/paper.js";
import type { PaperPasteData } from "../types/paper-scene.js";
import { outlineOf } from "../utils/outline.js";
import { hasPseudoLayer } from "../utils/pseudo-elements.js";
import { buildPaperEmbed, paperEmbedHtml } from "./paper-scene.js";

export type {
  BuildPaperPasteHtmlOptions,
  PaperPasteMode,
} from "../types/paper.js";
export type { PaperEmbed, PaperPasteData } from "../types/paper-scene.js";
export { buildPaperEmbed, paperEmbedHtml } from "./paper-scene.js";

function isWhitespaceText(node: ChildNode): boolean {
  return (
    node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() === ""
  );
}

function isVisuallyPlain(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  const transparent = (value: string) =>
    value === "transparent" || value === "rgba(0, 0, 0, 0)";
  const noBorder = ["Top", "Right", "Bottom", "Left"].every(
    (side) =>
      Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) === 0 ||
      style.getPropertyValue(`border-${side.toLowerCase()}-style`) === "none"
  );
  return (
    transparent(style.backgroundColor) &&
    style.backgroundImage === "none" &&
    style.boxShadow === "none" &&
    style.opacity === "1" &&
    style.transform === "none" &&
    style.filter === "none" &&
    noBorder &&
    !outlineOf(style) &&
    !hasPseudoLayer(element)
  );
}

export function paperRootElement(
  element: HTMLElement,
  unwrapSingleChild: boolean
): HTMLElement {
  if (!unwrapSingleChild || element.shadowRoot) {
    return element;
  }

  const meaningfulChildren = Array.from(element.childNodes).filter(
    (node) => !isWhitespaceText(node) && node.nodeType !== Node.COMMENT_NODE
  );
  const onlyChild = meaningfulChildren[0];

  if (
    meaningfulChildren.length === 1 &&
    onlyChild instanceof HTMLElement &&
    isVisuallyPlain(element)
  ) {
    return onlyChild;
  }

  return element;
}

function soleSvgChild(element: HTMLElement): Element | null {
  const [only] = element.children;
  const hasText = Array.from(element.childNodes).some(
    (node) => node.nodeType === Node.TEXT_NODE && !isWhitespaceText(node)
  );
  return element.children.length === 1 &&
    only?.namespaceURI === SVG_NS &&
    only.localName === "svg" &&
    !hasText
    ? only
    : null;
}

export function buildPaperPasteHtml(
  element: HTMLElement,
  options: BuildPaperPasteHtmlOptions = {}
): string {
  return paperRootElement(element, options.unwrapSingleChild ?? true).outerHTML;
}

function usesEmbed(options: BuildPaperPasteHtmlOptions): boolean {
  return (options.mode ?? "auto") !== "html";
}

export async function buildPaperPasteData(
  element: HTMLElement,
  options: BuildPaperPasteHtmlOptions = {}
): Promise<PaperPasteData> {
  const root = paperRootElement(element, options.unwrapSingleChild ?? true);
  const svg = soleSvgChild(root);
  const markup = svg
    ? new XMLSerializer().serializeToString(svg)
    : root.outerHTML;
  if (!usesEmbed(options)) {
    return { html: markup, plain: markup, svg: svg ? markup : null };
  }
  const embed = await buildPaperEmbed(root, { name: options.name });
  return {
    html: paperEmbedHtml(embed, markup),
    plain: root.textContent?.trim() ?? "",
    svg: null,
    embed,
  };
}

export async function copyAsPaper(
  element: HTMLElement,
  options: BuildPaperPasteHtmlOptions = {}
): Promise<void> {
  const data = await buildPaperPasteData(element, options);
  const payload: Record<string, Blob> = {
    "text/html": new Blob([data.html], { type: "text/html" }),
    "text/plain": new Blob([data.plain], { type: "text/plain" }),
  };

  if (
    data.svg &&
    "supports" in ClipboardItem &&
    ClipboardItem.supports("image/svg+xml")
  ) {
    payload["image/svg+xml"] = new Blob([data.svg], { type: "image/svg+xml" });
  }

  await navigator.clipboard.write([new ClipboardItem(payload)]);
}

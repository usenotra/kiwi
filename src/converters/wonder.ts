import {
  WONDER_CAPTURE_MARKER,
  WONDER_HEIGHT_ATTRIBUTE,
  WONDER_RICH_TEXT_ATTRIBUTE,
  WONDER_WIDTH_ATTRIBUTE,
} from "../constants/wonder.js";
import type { PaperColor, PaperNode, PaperTree } from "../types/paper-scene.js";
import type { BuildWonderPasteHtmlOptions, WonderRun } from "../types/wonder.js";
import { standaloneSvg } from "../utils/svg-markup.js";
import { paperRootElement } from "./paper.js";
import { buildPaperTree } from "./paper-scene.js";

export type { BuildWonderPasteHtmlOptions } from "../types/wonder.js";

function colorCss({ value }: PaperColor): string {
  return `oklch(${value.l} ${value.c} ${value.h} / ${value.alpha ?? 1})`;
}

function styleText(css: Record<string, unknown>): string {
  return Object.entries(css)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${String(value)}`)
    .join(";");
}

function textRuns(node: PaperNode): WonderRun[] {
  const runs: WonderRun[] = [];
  Object.values(node.b ?? {}).forEach(([, paragraph], index) => {
    if (index > 0) {
      runs.push({ text: "\n", css: {} });
    }
    for (const run of paragraph) {
      if (typeof run === "string") {
        runs.push({ text: run, css: {} });
        continue;
      }
      const [text, { styles, styleMeta }] = run;
      const css: Record<string, unknown> = { ...styles };
      const fill = styleMeta?.fill?.[0];
      if (fill) {
        css.color = colorCss(fill.color);
      }
      const decoration = styleMeta?.textDecoration;
      if (decoration) {
        css.textDecorationLine = decoration.isVisible ? decoration.line : "none";
      }
      runs.push({ text, css });
    }
  });
  return runs.filter((run) => run.text !== "");
}

function textElement(tree: PaperTree): HTMLElement {
  const element = document.createElement("div");
  const runs = textRuns(tree.node);
  const text = runs.map((run) => run.text).join("");
  const css = { ...tree.css };
  if (/^\s|\s$|\s{2}|[\n\t]/.test(text)) {
    css.whiteSpace = css.whiteSpace === "nowrap" ? "pre" : "pre-wrap";
  }
  element.setAttribute("style", styleText(css));
  if (runs.every((run) => Object.keys(run.css).length === 0)) {
    element.textContent = text;
    return element;
  }
  element.setAttribute(WONDER_RICH_TEXT_ATTRIBUTE, "true");
  for (const run of runs) {
    const span = document.createElement("span");
    if (Object.keys(run.css).length > 0) {
      span.setAttribute("style", styleText(run.css));
    }
    span.textContent = run.text;
    element.append(span);
  }
  return element;
}

function wonderElement(tree: PaperTree): Element {
  if (tree.node.b) {
    return textElement(tree);
  }
  if (tree.svgElement) {
    const svg = standaloneSvg(tree.svgElement, `${tree.node.id}-`);
    svg.setAttribute("width", String(tree.node.props?.width));
    svg.setAttribute("height", String(tree.node.props?.height));
    svg.setAttribute("style", styleText(tree.css));
    return svg;
  }
  const element = document.createElement("div");
  element.setAttribute(
    "style",
    styleText({ boxSizing: "border-box", position: "relative", ...tree.css })
  );
  element.append(...tree.children.map(wonderElement));
  return element;
}

export async function buildWonderPasteHtml(
  element: HTMLElement,
  options: BuildWonderPasteHtmlOptions = {}
): Promise<string> {
  const root = paperRootElement(element, options.unwrapSingleChild ?? true);
  const tree = await buildPaperTree(root, "kiwi-");
  const { width, height } = root.getBoundingClientRect();
  const output = wonderElement(tree);
  output.setAttribute(WONDER_WIDTH_ATTRIBUTE, String(Math.round(width * 100) / 100));
  output.setAttribute(WONDER_HEIGHT_ATTRIBUTE, String(Math.round(height * 100) / 100));
  return `${WONDER_CAPTURE_MARKER}${output.outerHTML}`;
}

export async function copyAsWonder(
  element: HTMLElement,
  options: BuildWonderPasteHtmlOptions = {}
): Promise<void> {
  const html = await buildWonderPasteHtml(element, options);
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([element.textContent?.trim() ?? ""], { type: "text/plain" }),
    }),
  ]);
}

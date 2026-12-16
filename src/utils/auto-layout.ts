import {
  ALIGN_PREFERENCE,
  FLEX_DISPLAYS,
  HUG_SIZING,
  JUSTIFY_PREFERENCE,
  LAYOUT_EPSILON,
  PADDED_TEXT_ALIGN,
  STRETCH_ALIGNS,
} from "../constants/auto-layout.js";
import type {
  FlexItemInfo,
  FlexLine,
  InferredAutoLayout,
  LayoutBox,
} from "../types/auto-layout.js";
import type { FrameAutoLayout, StackChildOptions } from "../types/scene.js";

type Align = "MIN" | "CENTER" | "MAX";

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= LAYOUT_EPSILON;
}

function px(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

export function flexItemInfo(style: CSSStyleDeclaration): FlexItemInfo {
  return {
    absolute: style.position === "absolute" || style.position === "fixed",
    grow: px(style.flexGrow),
    alignSelf: style.alignSelf,
  };
}

function hasPlainTransform(box: LayoutBox): boolean {
  const t = box.transform;
  if (!t) {
    return true;
  }
  return (
    near(t.m00, 1) &&
    Math.abs(t.m01) < 1e-6 &&
    Math.abs(t.m10) < 1e-6 &&
    near(t.m11, 1) &&
    near(t.m02, box.x) &&
    near(t.m12, box.y)
  );
}

function fitsAlign(align: Align, offset: number, free: number): boolean {
  if (align === "MIN") {
    return near(offset, 0);
  }
  if (align === "MAX") {
    return near(offset, free);
  }
  return near(offset, free / 2);
}

function uniformSpacing(gaps: number[]): number | null {
  if (gaps.length === 0) {
    return null;
  }
  const first = gaps[0] ?? 0;
  if (!gaps.every((g) => near(g, first))) {
    return null;
  }
  return gaps.reduce((sum, g) => sum + g, 0) / gaps.length;
}

export function inferAutoLayout(
  container: LayoutBox,
  style: CSSStyleDeclaration,
  children: LayoutBox[]
): InferredAutoLayout | null {
  if (!FLEX_DISPLAYS.has(style.display)) {
    return null;
  }
  const direction = style.flexDirection;
  const reversed = direction.endsWith("-reverse");
  if (style.flexWrap === "wrap-reverse") {
    return null;
  }
  const wrap = style.flexWrap === "wrap";
  if (reversed && wrap) {
    return null;
  }
  const horizontal = direction.startsWith("row");

  const padding: [number, number, number, number] = [
    px(style.paddingTop) + px(style.borderTopWidth),
    px(style.paddingRight) + px(style.borderRightWidth),
    px(style.paddingBottom) + px(style.borderBottomWidth),
    px(style.paddingLeft) + px(style.borderLeftWidth),
  ];
  const [padTop, padRight, padBottom, padLeft] = padding;
  const padMainStart = horizontal ? padLeft : padTop;
  const padCrossStart = horizontal ? padTop : padLeft;
  const innerMain =
    (horizontal ? container.width : container.height) -
    (horizontal ? padLeft + padRight : padTop + padBottom);
  const innerCross =
    (horizontal ? container.height : container.width) -
    (horizontal ? padTop + padBottom : padLeft + padRight);

  const flow: number[] = [];
  for (const [index, child] of children.entries()) {
    if (child.flexItem?.absolute) {
      continue;
    }
    if (!hasPlainTransform(child)) {
      return null;
    }
    flow.push(index);
  }
  if (flow.length === 0) {
    return null;
  }

  const box = (i: number) => children[i] as LayoutBox;
  const main = (i: number) =>
    horizontal ? box(i).x - container.x : box(i).y - container.y;
  const original = [...flow];
  if (!wrap) {
    flow.sort((a, b) => main(a) - main(b));
  }
  const reordered = flow.some((i, k) => i !== original[k]);
  const mainSize = (i: number) => (horizontal ? box(i).width : box(i).height);
  const cross = (i: number) =>
    horizontal ? box(i).y - container.y : box(i).x - container.x;
  const crossSize = (i: number) => (horizontal ? box(i).height : box(i).width);

  const lines: FlexLine[] = [];
  for (const i of flow) {
    const line = lines.at(-1);
    const last = line?.items.at(-1);
    const breaks =
      !line ||
      (wrap &&
        last !== undefined &&
        main(i) < main(last) + mainSize(last) - LAYOUT_EPSILON);
    if (breaks || !line) {
      lines.push({ items: [i], crossStart: cross(i), crossSize: crossSize(i) });
      continue;
    }
    line.items.push(i);
    const end = Math.max(line.crossStart + line.crossSize, cross(i) + crossSize(i));
    line.crossStart = Math.min(line.crossStart, cross(i));
    line.crossSize = end - line.crossStart;
  }
  if (!wrap) {
    const only = lines[0];
    if (only) {
      only.crossStart = padCrossStart;
      only.crossSize = innerCross;
    }
  }

  const gaps: number[] = [];
  for (const line of lines) {
    line.items.forEach((item, k) => {
      const previous = line.items[k - 1];
      if (previous !== undefined) {
        gaps.push(main(item) - (main(previous) + mainSize(previous)));
      }
    });
  }
  const cssGap = px(horizontal ? style.columnGap : style.rowGap);
  const measuredSpacing = uniformSpacing(gaps);
  if (gaps.length > 0 && measuredSpacing === null) {
    return null;
  }
  const spacing = measuredSpacing ?? cssGap;

  const edges = lines.map((line) => {
    const first = line.items[0] ?? 0;
    const last = line.items.at(-1) ?? 0;
    const lead = main(first) - padMainStart;
    const trail = innerMain - (main(last) + mainSize(last) - padMainStart);
    return { lead, trail, count: line.items.length };
  });

  let primaryAlign: FrameAutoLayout["primaryAlign"] | null = null;
  const justify = style.justifyContent;
  if (
    justify === "space-between" &&
    !wrap &&
    edges.every((e) => near(e.lead, 0) && (e.count < 2 || near(e.trail, 0)))
  ) {
    primaryAlign = edges.some((e) => e.count >= 2) ? "SPACE_EVENLY" : "MIN";
  } else {
    const preferred = JUSTIFY_PREFERENCE[justify] ?? "MIN";
    const candidates: Align[] = [preferred, "MIN", "CENTER", "MAX"];
    for (const candidate of candidates) {
      const fits = edges.every((e) =>
        fitsAlign(candidate, e.lead, e.lead + e.trail)
      );
      if (fits) {
        primaryAlign = candidate;
        break;
      }
    }
  }
  let mainPaddingShift = 0;
  if (!primaryAlign) {
    const only = edges[0];
    if (wrap || !only) {
      return null;
    }
    primaryAlign = "MIN";
    mainPaddingShift = only.lead;
  }

  const alignItems = style.alignItems;
  const childOptions = new Map<number, StackChildOptions>();
  let counterAlign: FrameAutoLayout["counterAlign"] | null = null;
  const preferredCross = ALIGN_PREFERENCE[alignItems] ?? "MIN";
  const crossCandidates: Align[] = [preferredCross, "MIN", "CENTER", "MAX"];
  const itemFits = (candidate: Align, i: number, line: FlexLine) =>
    fitsAlign(
      candidate,
      cross(i) - line.crossStart,
      line.crossSize - crossSize(i)
    );
  for (const candidate of crossCandidates) {
    if (lines.every((line) => line.items.every((i) => itemFits(candidate, i, line)))) {
      counterAlign = candidate;
      break;
    }
  }
  const onlyLine = lines[0];
  if (!counterAlign && !wrap && onlyLine) {
    const selfAligned = (i: number) => {
      const self = box(i).flexItem?.alignSelf ?? "auto";
      return self !== "auto" && self !== alignItems;
    };
    const base = onlyLine.items.filter((i) => !selfAligned(i));
    if (horizontal && alignItems.includes("baseline")) {
      counterAlign = "BASELINE";
    } else {
      counterAlign =
        crossCandidates.find((candidate) =>
          base.every((i) => itemFits(candidate, i, onlyLine))
        ) ?? null;
    }
    if (counterAlign) {
      for (const i of onlyLine.items) {
        if (base.includes(i)) {
          continue;
        }
        const own = ALIGN_PREFERENCE[box(i).flexItem?.alignSelf ?? ""] ?? "MIN";
        const aligns: Align[] = [own, "MIN", "CENTER", "MAX"];
        const fit = aligns.find((candidate) =>
          itemFits(candidate, i, onlyLine)
        );
        if (!fit) {
          return null;
        }
        childOptions.set(i, { alignSelf: fit });
      }
    }
  }
  if (!counterAlign) {
    return null;
  }

  let counterSpacing: number | undefined;
  if (wrap) {
    const firstLine = lines[0];
    if (!(firstLine && near(firstLine.crossStart, padCrossStart))) {
      return null;
    }
    const lineGaps = lines
      .slice(1)
      .map(
        (line, k) =>
          line.crossStart -
          ((lines[k]?.crossStart ?? 0) + (lines[k]?.crossSize ?? 0))
      );
    const measured = uniformSpacing(lineGaps);
    if (lineGaps.length > 0 && measured === null) {
      return null;
    }
    counterSpacing =
      measured ?? px(horizontal ? style.rowGap : style.columnGap);
  }

  for (const i of flow) {
    const item = box(i);
    if (wrap || item.kind !== "element") {
      continue;
    }
    const self = item.flexItem?.alignSelf ?? "auto";
    const resolved = self === "auto" ? alignItems : self;
    if (STRETCH_ALIGNS.has(resolved) && near(crossSize(i), innerCross)) {
      childOptions.set(i, { alignSelf: "STRETCH" });
    }
  }

  const contentFillsMain = edges.every(
    (e) => near(e.lead, 0) && near(e.trail, 0)
  );
  const hasGrowers = flow.some(
    (i) => box(i).kind === "element" && (box(i).flexItem?.grow ?? 0) > 0
  );
  const primarySizing =
    !(wrap || hasGrowers) && contentFillsMain && primaryAlign !== "SPACE_EVENLY"
      ? HUG_SIZING
      : "FIXED";
  const lastLine = lines.at(-1);
  const intrinsic = flow.filter((i) => childOptions.get(i)?.alignSelf !== "STRETCH");
  const contentCross = wrap
    ? lastLine
      ? lastLine.crossStart + lastLine.crossSize - padCrossStart
      : 0
    : Math.max(0, ...intrinsic.map(crossSize));
  const counterSizing = near(contentCross, innerCross) ? HUG_SIZING : "FIXED";

  if (primarySizing === "FIXED" && !wrap) {
    const growers = flow.filter(
      (i) => box(i).kind === "element" && (box(i).flexItem?.grow ?? 0) > 0
    );
    const firstGrower = growers[0];
    if (firstGrower !== undefined) {
      const grow = box(firstGrower).flexItem?.grow ?? 0;
      const size = mainSize(firstGrower);
      const uniform = growers.every(
        (i) => box(i).flexItem?.grow === grow && near(mainSize(i), size)
      );
      if (uniform) {
        for (const i of growers) {
          childOptions.set(i, { ...childOptions.get(i), grow: 1 });
        }
      }
    }
  }

  for (const [index, child] of children.entries()) {
    if (child.flexItem?.absolute) {
      childOptions.set(index, { positioning: "ABSOLUTE" });
    }
  }

  if (mainPaddingShift !== 0) {
    if (horizontal) {
      padding[3] += mainPaddingShift;
      padding[1] -= mainPaddingShift;
    } else {
      padding[0] += mainPaddingShift;
      padding[2] -= mainPaddingShift;
    }
  }

  return {
    layout: {
      mode: horizontal ? "HORIZONTAL" : "VERTICAL",
      spacing,
      counterSpacing,
      wrap,
      padding,
      primaryAlign,
      counterAlign,
      primarySizing,
      counterSizing,
    },
    children: childOptions,
    order: reordered
      ? [...flow, ...children.keys()].filter(
          (i, k, all) => all.indexOf(i) === k
        )
      : undefined,
  };
}

export function inferPaddedBox(
  container: LayoutBox,
  style: CSSStyleDeclaration,
  children: LayoutBox[]
): InferredAutoLayout | null {
  if (FLEX_DISPLAYS.has(style.display) || style.display.includes("grid")) {
    return null;
  }
  const [only] = children;
  if (children.length !== 1 || !only || only.kind !== "text" || !hasPlainTransform(only)) {
    return null;
  }
  const padding: [number, number, number, number] = [
    px(style.paddingTop) + px(style.borderTopWidth),
    px(style.paddingRight) + px(style.borderRightWidth),
    px(style.paddingBottom) + px(style.borderBottomWidth),
    px(style.paddingLeft) + px(style.borderLeftWidth),
  ];
  const [top, right, bottom, left] = padding;
  const fits =
    Math.abs(only.x - container.x - left) <= LAYOUT_EPSILON &&
    Math.abs(only.y - container.y - top) <= LAYOUT_EPSILON &&
    Math.abs(container.width - left - right - only.width) <= LAYOUT_EPSILON &&
    Math.abs(container.height - top - bottom - only.height) <= LAYOUT_EPSILON;
  if (!fits) {
    return null;
  }
  return {
    layout: {
      mode: "VERTICAL",
      spacing: 0,
      wrap: false,
      padding,
      primaryAlign: "MIN",
      counterAlign: PADDED_TEXT_ALIGN[style.textAlign] ?? "MIN",
      primarySizing: "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE",
      counterSizing: "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE",
    },
    children: new Map([[0, {}]]),
  };
}

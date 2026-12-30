import {
  OVERRIDE_FIELDS,
  ROOT_OVERRIDE_SKIP,
} from "../constants/components.js";
import type {
  DerivedSymbolEntry,
  InstanceDiff,
  SymbolOverride,
} from "../types/components.js";
import type { Guid, SceneNode } from "../types/scene.js";

function guidKey(guid: unknown): string {
  if (guid && typeof guid === "object" && "sessionID" in guid && "localID" in guid) {
    return `${guid.sessionID}:${guid.localID}`;
  }
  return "";
}

function parentKey(node: SceneNode): string {
  const parentIndex = node.parentIndex;
  if (parentIndex && typeof parentIndex === "object" && "guid" in parentIndex) {
    return guidKey(parentIndex.guid);
  }
  return "";
}

function sameHeight(a: SceneNode, b: SceneNode): boolean {
  const ha = a.size && typeof a.size === "object" && "y" in a.size ? Number(a.size.y) : 0;
  const hb = b.size && typeof b.size === "object" && "y" in b.size ? Number(b.size.y) : 0;
  return Math.abs(ha - hb) < 0.5;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function fieldDiff(
  main: SceneNode,
  other: SceneNode,
  skip: Set<string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of OVERRIDE_FIELDS) {
    if (skip.has(field)) {
      continue;
    }
    if (!same(main[field], other[field]) && other[field] !== undefined) {
      out[field] = other[field];
    }
  }
  return out;
}

function symbolOf(node: SceneNode): Guid | null {
  const data = node.symbolData;
  if (data && typeof data === "object" && "symbolID" in data) {
    const id = data.symbolID;
    if (id && typeof id === "object" && "sessionID" in id && "localID" in id) {
      return { sessionID: Number(id.sessionID), localID: Number(id.localID) };
    }
  }
  return null;
}

function overridesOf(node: SceneNode): SymbolOverride[] {
  const data = node.symbolData;
  if (data && typeof data === "object" && "symbolOverrides" in data) {
    const list = data.symbolOverrides;
    return Array.isArray(list) ? list : [];
  }
  return [];
}

interface Tree {
  node: SceneNode;
  children: Tree[];
}

function buildTree(nodes: SceneNode[]): Tree | null {
  const root = nodes[0];
  if (!root) {
    return null;
  }
  const byKey = new Map<string, Tree>();
  for (const node of nodes) {
    byKey.set(guidKey(node.guid), { node, children: [] });
  }
  for (const node of nodes.slice(1)) {
    byKey.get(parentKey(node))?.children.push(byKey.get(guidKey(node.guid)) as Tree);
  }
  return byKey.get(guidKey(root.guid)) ?? null;
}

function pushDerived(
  derived: DerivedSymbolEntry[],
  path: Guid[],
  diff: Record<string, unknown>,
  other: SceneNode,
  resized: boolean
): void {
  const entry: DerivedSymbolEntry = { guidPath: { guids: path } };
  if ("textData" in diff && other.derivedTextData) {
    entry.derivedTextData = other.derivedTextData;
  }
  if (resized || "transform" in diff) {
    entry.size = other.size;
    entry.transform = other.transform;
  }
  if (Object.keys(entry).length > 1) {
    derived.push(entry);
  }
}

function nestedPath(main: SceneNode, other: SceneNode, guids: Guid[]): Guid[] {
  const symbol = guidKey(symbolOf(other));
  if (guids.length === 1 && guidKey(guids[0]) === symbol) {
    return [main.guid];
  }
  return [main.guid, ...guids];
}

function nestedOverrides(
  main: SceneNode,
  other: SceneNode,
  baseline: SymbolOverride[],
  out: InstanceDiff
): void {
  for (const nested of overridesOf(other)) {
    const match = baseline.find((o) => same(o.guidPath, nested.guidPath));
    if (match && same(match, nested)) {
      continue;
    }
    out.overrides.push({
      ...nested,
      guidPath: { guids: nestedPath(main, other, nested.guidPath.guids) },
    });
  }
  const derivedList = other.derivedSymbolData;
  if (Array.isArray(derivedList)) {
    for (const entry of derivedList as DerivedSymbolEntry[]) {
      out.derived.push({
        ...entry,
        guidPath: { guids: nestedPath(main, other, entry.guidPath.guids) },
      });
    }
  }
}

function matchTree(main: Tree, other: Tree, root: boolean, rootGuid: Guid, out: InstanceDiff): boolean {
  const m = main.node;
  const o = other.node;
  if (!root && m.type !== o.type) {
    return false;
  }
  if (main.children.length !== other.children.length) {
    return false;
  }
  const path = root ? [rootGuid] : [m.guid];
  const diff = fieldDiff(m, o, root ? ROOT_OVERRIDE_SKIP : new Set<string>());
  if ("vectorData" in diff) {
    return false;
  }
  const resized = !root && "size" in diff;
  if (m.type === "TEXT" && "size" in diff) {
    diff.textAutoResize = sameHeight(m, o) ? "WIDTH_AND_HEIGHT" : "NONE";
    if (diff.textAutoResize === "WIDTH_AND_HEIGHT") {
      delete diff.size;
    }
  }
  if (Object.keys(diff).length > 0) {
    out.overrides.push({ guidPath: { guids: path }, ...diff });
    pushDerived(out.derived, path, diff, o, resized);
  }
  if (!root && m.type === "INSTANCE") {
    if (guidKey(symbolOf(m)) !== guidKey(symbolOf(o))) {
      return false;
    }
    nestedOverrides(m, o, overridesOf(m), out);
  }
  return main.children.every((child, i) =>
    matchTree(child, other.children[i] as Tree, false, rootGuid, out)
  );
}

export function diffInstance(
  mainNodes: SceneNode[],
  instanceNodes: SceneNode[]
): InstanceDiff | null {
  const main = buildTree(mainNodes);
  const other = buildTree(instanceNodes);
  if (!main || !other) {
    return null;
  }
  const out: InstanceDiff = { overrides: [], derived: [] };
  return matchTree(main, other, true, main.node.guid, out) ? out : null;
}

import type { Guid, SceneNode } from "./scene.js";

export interface SymbolOverride {
  guidPath: { guids: Guid[] };
  [field: string]: unknown;
}

export interface DerivedSymbolEntry {
  guidPath: { guids: Guid[] };
  derivedTextData?: unknown;
  size?: unknown;
  transform?: unknown;
}

export interface ComponentDefinition {
  name: string;
  guid: Guid;
  nodes: SceneNode[];
}

export interface InstanceDiff {
  overrides: SymbolOverride[];
  derived: DerivedSymbolEntry[];
}

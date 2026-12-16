export type SvgMarkerSlot = "start" | "mid" | "end";

export interface SvgMarkerVertex {
  x: number;
  y: number;
  angle: number;
  slot: SvgMarkerSlot;
}

export interface SvgMarkerDirection {
  x: number;
  y: number;
}

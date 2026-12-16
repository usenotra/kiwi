export interface PathPoint {
  x: number;
  y: number;
  c1?: { x: number; y: number };
  c2?: { x: number; y: number };
  interp?: boolean;
}

export interface PathSubpath {
  points: PathPoint[];
  closed: boolean;
}

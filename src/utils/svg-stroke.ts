import type { Affine } from "../types/svg-clip.js";
import type { PathSubpath } from "../types/svg-path.js";

export function strokeScales(
  subpaths: PathSubpath[],
  ctm: Affine
): { width: number; length: number } {
  const det = Math.abs(ctm.a * ctm.d - ctm.b * ctm.c);
  let local = 0;
  let screen = 0;
  for (const { points, closed } of subpaths) {
    points.forEach((point, i) => {
      const previous = points[i - 1] ?? (closed ? points.at(-1) : undefined);
      if (!previous) {
        return;
      }
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      local += Math.hypot(dx, dy);
      screen += Math.hypot(ctm.a * dx + ctm.c * dy, ctm.b * dx + ctm.d * dy);
    });
  }
  if (local <= 0 || screen <= 0) {
    const scale = Math.sqrt(det);
    return { width: scale, length: scale };
  }
  return { width: (det * local) / screen, length: screen / local };
}

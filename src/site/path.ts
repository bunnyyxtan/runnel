export interface Point { readonly x: number; readonly y: number }

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Points along a soft bend that starts and ends going straight down. */
export function bend(from: Point, to: Point, gap: number): Point[] {
  const steps = Math.max(2, Math.ceil((Math.abs(to.x - from.x) * 1.1 + Math.abs(to.y - from.y)) / gap));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const s = 1 - t;
    return {
      x: s ** 3 * from.x + 3 * s * s * t * from.x + 3 * s * t * t * to.x + t ** 3 * to.x,
      y: s ** 3 * from.y + 3 * s * s * t * mix(from.y, to.y, 0.62) + 3 * s * t * t * mix(from.y, to.y, 0.38) + t ** 3 * to.y,
    };
  });
}

/** One line through all corners, without repeating the points where two bends meet. */
export const through = (corners: readonly Point[], gap: number): Point[] =>
  corners.slice(1).flatMap((to, i) => bend(corners[i]!, to, gap).slice(i === 0 ? 0 : 1));

/** The place at `t` (0 to 1) of a line whose points are evenly spaced. */
export function along(points: readonly Point[], t: number): Point {
  const at = Math.min(Math.max(t, 0), 1) * (points.length - 1);
  const i = Math.min(Math.floor(at), points.length - 2);
  const a = points[i]!;
  const b = points[i + 1]!;
  return { x: mix(a.x, b.x, at - i), y: mix(a.y, b.y, at - i) };
}

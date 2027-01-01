import type { Water } from './water.ts';

export interface Clock {
  readonly now: number;
  /** Seconds, stands still when the water does. */
  readonly time: number;
  /** Seconds since the last picture, never more than 0.05. */
  readonly step: number;
  readonly isStill: boolean;
}
export interface Stage {
  readonly water: Water;
  width: number;
  isWide: boolean;
  /** How far the long stream runs from the edge of the page. */
  side: number;
  /** Asks for one more picture when the water stands still. */
  redraw: () => void;
}
/** One scene of the page. It paints water in page pixels, white on nothing. */
export interface Part {
  measure(): void;
  paint(ink: CanvasRenderingContext2D, clock: Clock): void;
}

export const topOf = (element: Element): number => element.getBoundingClientRect().top + scrollY;
export const find = <T extends HTMLElement>(selector: string, inside: ParentNode = document): T => {
  const found = inside.querySelector<T>(selector);
  if (!found) throw new Error(`The page has no ${selector}`);
  return found;
};
export const all = <T extends HTMLElement>(selector: string, inside: ParentNode = document): T[] => [...inside.querySelectorAll<T>(selector)];
export const clamp = (value: number, low = 0, high = 1): number => Math.min(Math.max(value, low), high);
export const easeOut = (t: number): number => 1 - (1 - t) ** 3;
export const money = (value: number): string => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function dot(ink: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  if (r <= 0) return;
  ink.beginPath();
  ink.arc(x, y, r, 0, 7);
  ink.fill();
}
/** A body of water between two wavy lines. */
export function body(ink: CanvasRenderingContext2D, left: number, right: number, top: (x: number) => number, bottom: (x: number) => number): void {
  const gap = 14;
  ink.beginPath();
  ink.moveTo(left, top(left));
  for (let x = left; x < right; x += gap) ink.lineTo(x, top(x));
  ink.lineTo(right, top(right));
  for (let x = right; x > left; x -= gap) ink.lineTo(x, bottom(x));
  ink.lineTo(left, bottom(left));
  ink.fill();
}
/** Small waves on a surface. */
export const swell = (x: number, time: number): number => Math.sin(x * 0.0065 + time * 0.9) * 5 + Math.sin(x * 0.017 - time * 1.4) * 2.5;

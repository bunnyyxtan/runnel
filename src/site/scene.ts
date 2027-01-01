import { createGate } from './gate.ts';
import { createMap } from './map.ts';
import { all, body, type Clock, find, type Part, type Stage, swell, topOf } from './part.ts';
import { type Point, through } from './path.ts';
import { createPool } from './pool.ts';
import type { Water } from './water.ts';
import { createCompare, createHow } from './waves.ts';

const SLOW_MS = 26;
const LOWEST_QUALITY = 0.45;

export function createScene(water: Water, canvas: HTMLCanvasElement, startsStill: boolean): void {
  const root = document.documentElement;
  const stage: Stage = { water, width: 0, isWide: false, side: 0, redraw: () => requestAnimationFrame(draw) };
  const pool = createPool(stage);
  const gate = createGate(stage);
  const parts: Part[] = [pool, createCompare(), createHow(), createMap(stage), gate];
  const last = find('.last');
  let trail: Point[] = [];
  let sea = 0;
  let quality = 1;
  let isStill = startsStill;
  let time = 3;
  let before = performance.now();
  let tempo = 16;

  /** One stream leaves the pool, runs down beside the page, and ends in the vessel above the gate. */
  function route(): Point[] {
    const corners: Point[] = [{ x: pool.drain, y: pool.floor - 20 }];
    all('.compare, .how, .sees').forEach((section, i) => {
      const x = i % 2 === 0 ? stage.width - stage.side : stage.side;
      const from = topOf(section);
      const pad = parseFloat(getComputedStyle(section).paddingTop) || parseFloat(getComputedStyle(find('.wrap', section)).paddingTop);
      corners.push({ x, y: from + pad * 0.9 }, { x, y: from + section.offsetHeight - pad * 0.9 });
    });
    const title = find('.safety h2').getBoundingClientRect();
    corners.push({ x: corners.at(-1)!.x, y: (stage.isWide ? title.top - 40 : title.bottom - 8) + scrollY }, gate.mouth());
    return through(corners, 9);
  }
  function measure(): void {
    water.resize(quality);
    stage.width = root.clientWidth;
    stage.isWide = stage.width >= 992;
    stage.side = stage.isWide ? Math.max(24, (stage.width - find('.hero .wrap').offsetWidth) / 4) : 6;
    pool.drain = stage.width - stage.side;
    for (const part of parts) part.measure();
    trail = route();
    sea = topOf(last) + Math.min(120, last.offsetHeight * 0.16);
  }

  function paintTrail(ink: CanvasRenderingContext2D, page: number, now: number): void {
    const end = page + canvas.clientHeight + 60;
    ink.beginPath();
    let isOpen = false;
    for (const { x, y } of trail) {
      if (y < page - 60 || y > end) { isOpen = false; continue; }
      const sway = Math.sin(y * 0.013 - now * 1.6) * 3;
      if (isOpen) ink.lineTo(x + sway, y); else ink.moveTo(x + sway, y);
      isOpen = true;
    }
    ink.lineWidth = stage.isWide ? 17 : 10;
    ink.lineJoin = ink.lineCap = 'round';
    ink.stroke();
  }

  function draw(now: number): void {
    const step = Math.min((now - before) / 1000, 0.05);
    before = now;
    if (!isStill) time += step;
    const clock: Clock = { now, time, step, isStill };
    // The picture is taller than the window and moves with the page, so a fast scroll never tears water from its box.
    const page = Math.max(0, Math.min(scrollY - (canvas.clientHeight - innerHeight) / 2, root.scrollHeight - canvas.clientHeight));
    canvas.style.transform = `translateY(${page}px)`;
    water.draw(page, time, (ink) => {
      paintTrail(ink, page, time);
      for (const part of parts) part.paint(ink, clock);
      if (sea < page + canvas.clientHeight) body(ink, -40, stage.width + 40, (x) => sea + swell(x, time) * 1.5, () => root.scrollHeight + 60);
    });
  }

  let frames = 0;
  let next = 0;
  function loop(now: number): void {
    if (isStill || document.hidden) return;
    tempo += (Math.min(now - before, 100) - tempo) * 0.04;
    if (++frames > 90 && tempo > SLOW_MS) {
      if (quality < LOWEST_QUALITY) return setStill(true);
      quality *= 0.72;
      frames = 0;
      tempo = 16;
      water.resize(quality);
    }
    draw(now);
    next = requestAnimationFrame(loop);
  }
  // A hidden page keeps its last request, so without the first line every visit to another tab would add one more loop.
  const start = (): void => { cancelAnimationFrame(next); before = performance.now(); next = requestAnimationFrame(loop); };

  function setStill(wanted: boolean): void {
    isStill = wanted;
    root.classList.toggle('still', isStill);
    calm.textContent = isStill ? 'Play animation' : 'Pause animation';
    if (isStill) stage.redraw(); else start();
  }
  const calm = find<HTMLButtonElement>('.calm');
  calm.hidden = startsStill;
  calm.addEventListener('click', () => setStill(!isStill));

  measure();
  // The browser went to a linked section before the scenes made the page longer.
  document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
  let waiting = 0;
  new ResizeObserver(() => { clearTimeout(waiting); waiting = window.setTimeout(() => { measure(); stage.redraw(); }, 80); }).observe(document.body);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !isStill) start(); });
  window.addEventListener('scroll', () => { if (isStill) stage.redraw(); }, { passive: true });
  window.addEventListener('pointermove', ({ clientX, clientY }) => {
    const y = clientY + scrollY;
    if (!isStill && ((y > pool.surface && y < pool.floor) || y > sea)) water.hit(clientX, y, 14, 0.1);
  }, { passive: true });
  setStill(startsStill);
  if (startsStill) return;
  // The cards land first. Only then is it known where their streams begin.
  void Promise.allSettled(document.getAnimations().map(({ finished }) => finished)).then(() => { measure(); pool.begin(); });
}

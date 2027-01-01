import { createScene } from './scene.ts';
import { createWater, type Water } from './water.ts';

/** Without a graphics card one picture may take this long. Above it the page would feel slow. */
const MOST_MS = 40;

// The page is complete without any of this. Only a browser that can draw the water gets the wet version.
const canvas = document.createElement('canvas');
canvas.className = 'water';
canvas.setAttribute('aria-hidden', 'true');
const sections = [...document.querySelectorAll('main > section')];
/** Set when the water had to go: the number of the section that was being read. */
const dry = (history.state as { dry?: number } | null)?.dry;
// Only for this one time. After the next reload the water gets another try.
if (dry !== undefined) history.replaceState(null, '');
/** Something went wrong with the water, or the device took the graphics card away: load the page again without it. */
const dryUp = (): void => {
  history.scrollRestoration = 'manual';
  history.replaceState({ dry: sections.findLastIndex((section) => section.getBoundingClientRect().top < innerHeight / 2) }, '');
  location.reload();
};
if (dry !== undefined && dry > 0) addEventListener('load', () => sections[dry]?.scrollIntoView({ behavior: 'instant' }));
const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The speed is measured before anything changes, so nobody sees the page switch back. */
function fillCanvas(): Water | null {
  document.body.prepend(canvas);
  const water = createWater(canvas, !isStill);
  if (!water?.isSoft) return water;
  water.resize(water.start());
  return water.cost(MOST_MS) > MOST_MS ? null : water;
}
const water = dry === undefined ? fillCanvas() : null;
if (!water) canvas.remove();
else {
  canvas.addEventListener('webglcontextlost', dryUp);
  document.documentElement.classList.add('wet');
  if (!isStill) document.documentElement.classList.add('flows');
  void document.fonts.load('600 100px Onest').then(() => createScene(water, canvas, isStill)).catch(dryUp);
}

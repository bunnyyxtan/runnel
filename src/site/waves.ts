import { all, body, clamp, find, type Part, swell, topOf } from './part.ts';

const BAND = 74;
const REACH = 40;
const RUN_SECONDS = 1.1;

/**
 * A scene that stands still while the page moves on. At each of the `places` (0 to 1 of the way) a wave starts, runs over
 * the picture by itself and leaves the next one behind, so nobody ever stands in front of half a picture.
 */
function createWaves(section: HTMLElement, pictures: readonly HTMLElement[], places: readonly number[], onStep: (step: number) => void = () => undefined): Part {
  let step = 0;
  let done = places.map(() => 0);
  return {
    measure() {
      const wrap = find('.wrap', section);
      const isPinned = getComputedStyle(wrap).position === 'sticky';
      // In a low window the scene may be taller than the window. Then it stops only when its lower end is in view.
      wrap.style.insetBlockStart = isPinned ? `${Math.min(0, innerHeight - wrap.offsetHeight)}px` : '';
      section.classList.toggle('pinned', isPinned);
      if (!isPinned) for (const picture of pictures) picture.style.clipPath = '';
    },
    paint(ink, { time, step: seconds, isStill }) {
      if (!section.classList.contains('pinned')) return;
      const way = (scrollY - topOf(section)) / (section.offsetHeight - innerHeight);
      // While the water rests no wave runs: the next picture is simply there.
      const canRun = !isStill && way > -0.5 && way < 1.5;
      done = done.map((t, i) => (canRun ? clamp(t + (way > places[i]! ? 1 : -1) * seconds / RUN_SECONDS) : Number(way > places[i]!)));
      const box = pictures[0]!.getBoundingClientRect();
      const top = box.top + scrollY;
      let reached = 0;
      for (const [i, run] of done.entries()) {
        const t = run * run * (3 - 2 * run);
        pictures[i + 1]!.style.clipPath = `inset(${((1 - t) * 100).toFixed(2)}% 0 0)`;
        if (t > 0.5) reached = i + 1;
        if (t === 0 || t === 1) continue;
        const y = top + box.height * (1 - t);
        const height = BAND * Math.min(1, Math.sin(Math.PI * t) * 3);
        // Round ends, like a drop that is much wider than high.
        const thick = (x: number): number => height * Math.sqrt(Math.max(0, 1 - ((2 * (x - box.left + REACH)) / (box.width + 2 * REACH) - 1) ** 10));
        body(ink, box.left - REACH, box.right + REACH, (x) => y - thick(x) + swell(x * 1.6, time * 2) * 2.4, (x) => y + thick(x) * 0.8 + swell(x * 1.3 + 400, time * 1.7) * 2);
      }
      if (reached !== step) { step = reached; onStep(step); }
    },
  };
}

export function createCompare(): Part {
  return createWaves(find('.compare'), all('.records > div'), [0.42]);
}
export function createHow(): Part {
  const section = find('.how');
  const steps = all('li > div', section);
  const mark = (now: number): void => steps.forEach((step, i) => step.classList.toggle('now', i === now));
  mark(0);
  return createWaves(section, all('picture', section), [0.3, 0.66], mark);
}

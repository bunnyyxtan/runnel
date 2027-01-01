import { all, clamp, dot, find, type Part, type Stage } from './part.ts';
import { through } from './path.ts';

interface Link { readonly from: HTMLElement; readonly to: HTMLElement; readonly start: number; readonly end: number; full: number }

const sees = (node: HTMLElement, view: string): boolean => (node.dataset['seen'] ?? '').split(' ').includes(view);

/** Who can see what: the money as streams between the boxes. A stream that somebody cannot see runs dry. */
export function createMap(stage: Stage): Part {
  const map = find('.map');
  const node = (name: string): HTMLElement => find(name, map);
  const items = all('.sees dl > div');
  map.hidden = false;
  const links: Link[] = [
    ...['.one', '.two', '.three'].flatMap((column, i) => [
      { from: node(`.name${column}`), to: node(`.address${column}`), start: 0.5, end: 0.5, full: 1 },
      { from: node(`.address${column}`), to: node('.shared'), start: 0.5, end: (i * 2 + 1) / 6, full: 1 },
    ]),
    { from: node('.shared'), to: node('.balance'), start: 0.25, end: 0.5, full: 1 },
    { from: node('.shared'), to: node('.wallet'), start: 0.75, end: 0.5, full: 1 },
  ];
  let view = '';
  const veil = document.createElement('div');
  veil.className = 'veil';
  map.before(veil);

  /** The row that is being read decides whose eyes we look through. Before the first one they are your own. */
  function look(): void {
    const line = stage.isWide ? innerHeight * 0.55 : map.getBoundingClientRect().bottom + 90;
    const reading = items.findLast((item) => {
      const { top, height } = item.getBoundingClientRect();
      return top + (stage.isWide ? height / 2 : 0) < line;
    });
    const next = reading?.dataset['view'] ?? 'you';
    if (next === view) return;
    view = next;
    map.dataset['view'] = view;
    for (const box of all('[data-seen]', map)) box.classList.toggle('unseen', !sees(box, view));
    for (const item of items) item.classList.toggle('now', item === reading);
  }

  return {
    measure() {
      const { offsetHeight } = map;
      veil.style.height = `${offsetHeight}px`;
      veil.style.marginBlockEnd = `${-offsetHeight}px`;
    },
    paint(ink, { time, step, isStill }) {
      const area = map.getBoundingClientRect();
      if (area.bottom < -200 || area.top > innerHeight + 200) return;
      look();
      for (const link of links) {
        const isFull = sees(link.to, view) && (sees(link.from, view) || link.from.classList.contains('name'));
        link.full = isStill ? Number(isFull) : clamp(link.full + (isFull ? 2.4 : -2.4) * step);
        if (link.full === 0) continue;
        const from = link.from.getBoundingClientRect();
        const to = link.to.getBoundingClientRect();
        const line = through([{ x: from.left + from.width * link.start, y: from.bottom + scrollY - 14 }, { x: to.left + to.width * link.end, y: to.top + scrollY + 14 }], 3);
        const size = stage.isWide ? 8.5 : 6.5;
        // It dries up from the source, and fills from there again.
        const range = isFull ? [0, link.full] : [1 - link.full, 1];
        for (const [i, { x, y }] of line.entries()) {
          const t = i / (line.length - 1);
          if (t < range[0]! || t > range[1]!) continue;
          dot(ink, x, y, size + 1.4 * Math.sin(y * 0.09 - time * 6));
        }
      }
    },
  };
}

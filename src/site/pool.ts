import { all, body, clamp, dot, easeOut, find, money, type Part, type Stage, swell, topOf } from './part.ts';
import { along, type Point, through } from './path.ts';

const INK = '#0b2230';
const FALL_MS = 1500;
const COUNT_MS = 900;
const POUR_MS = 1300;
const FLOOR = 46;

interface Tap { readonly card: HTMLElement; readonly name: string; readonly pays: number; line: Point[]; opened: number }
interface Payment { readonly tap: Tap; readonly started: number }
interface Drop { readonly x: number; readonly y: number; readonly dx: number; readonly dy: number; readonly r: number }

/** The first screen: three clients pay, each into their own stream, and everything runs into one balance. */
export function createPool(stage: Stage): Part & { begin(): void; floor: number; drain: number; surface: number } {
  const pool = find('.pool');
  const wrap = find('.hero .wrap');
  const said = find('.said');
  const taps: Tap[] = all('.join li').map((card) => ({ card, name: find('strong', card).textContent, pays: Number(card.dataset['pays']), line: [], opened: Infinity }));
  let payments: Payment[] = [];
  let drops: Drop[] = [];
  let balance = 0;
  let shown = -1;
  let counted = { from: 0, at: 0 };
  /** These pay by themselves when the page opens. */
  const first = new Set(taps);
  const read = find('.join > p b').firstChild!;

  const current = (now: number): number => {
    const t = clamp((now - counted.at) / COUNT_MS);
    return t === 1 ? balance : Math.round((counted.from + (balance - counted.from) * easeOut(t)) * 100) / 100;
  };
  const tell = (tap: Tap): void => { read.nodeValue = `${money(balance)} `; said.textContent = `${tap.name} paid ${money(tap.pays)} USDT. Your balance is ${money(balance)} USDT.`; };

  /** The number lies on the ground of the pool and is seen through the water. */
  function write(value: number): void {
    if (value === shown) return;
    shown = value;
    const pad = parseFloat(getComputedStyle(wrap).paddingLeft);
    const room = wrap.clientWidth - 2 * pad;
    const height = part.floor - FLOOR - part.surface;
    const size = Math.min(room / 5.05, height * 0.66);
    const small = Math.max(17, size * 0.105);
    const line = small * 1.5 + size * 0.84;
    stage.water.words({ x: wrap.getBoundingClientRect().left + pad, y: part.surface + (height - line) * 0.4, width: room, height: line + size * 0.2 }, (ink) => {
      ink.fillStyle = INK;
      ink.font = `600 ${small}px Onest`;
      ink.fillText('Your balance', size * 0.05, small);
      ink.font = `600 ${size}px Onest`;
      ink.letterSpacing = `${-size * 0.05}px`;
      const text = money(value);
      ink.fillText(text, 0, line);
      const end = ink.measureText(text).width;
      ink.letterSpacing = '0px';
      ink.font = `500 ${size * 0.2}px Onest`;
      ink.fillText('USDT', Math.min(end + size * 0.1, room - size * 0.54), line);
    });
  }

  function pay(tap: Tap): void {
    const now = performance.now();
    if (tap.opened === Infinity) tap.opened = now;
    payments = [...payments, { tap, started: now }];
  }
  function arrive({ tap }: Payment, now: number): void {
    const x = tap.line.at(-1)!.x;
    stage.water.hit(x, part.surface + 8, 34, -0.9);
    stage.water.hit(x, part.surface + 26, 16, 0.8);
    drops = [...drops, ...Array.from({ length: 9 }, (_, i) => ({ x: x + (i - 4) * 3, y: part.surface - 6, dx: (i - 4) * (22 + Math.random() * 26), dy: -190 - Math.random() * 190, r: 5 + Math.random() * 5 }))];
    counted = { from: current(now), at: now };
    balance += tap.pays;
    tell(tap);
  }

  for (const tap of taps) {
    const button = find<HTMLButtonElement>('button', tap.card);
    button.hidden = false;
    button.addEventListener('click', () => {
      if (!document.documentElement.classList.contains('still')) return pay(tap);
      tap.opened = 0;
      balance += tap.pays;
      tell(tap);
      stage.redraw();
    });
  }

  const part = {
    floor: 0,
    surface: 0,
    drain: 0,
    begin(): void {
      taps.forEach((tap, i) => setTimeout(() => { if (first.delete(tap)) pay(tap); }, 500 + i * 850));
    },
    measure(): void {
      part.surface = topOf(pool) + 56;
      part.floor = topOf(pool) + pool.offsetHeight;
      for (const [i, tap] of taps.entries()) {
        const box = tap.card.getBoundingClientRect();
        const start = { x: box.left + box.width / 2, y: box.bottom + scrollY - 6 };
        const lean = stage.isWide ? [-0.05, 0.012, 0.045][i]! * stage.width : 0;
        tap.line = through([start, { x: start.x + lean, y: part.surface + 30 }], 5);
      }
      shown = -1;
    },
    paint(ink: CanvasRenderingContext2D, { now, time, step, isStill }: Parameters<Part['paint']>[1]): void {
      if (isStill && first.size + payments.length > 0) {
        // Nothing falls while the water rests, so whatever is still on its way is there at once.
        for (const tap of [...first, ...payments.map((payment) => payment.tap)]) {
          balance += tap.pays;
          tap.opened = 0;
        }
        first.clear();
        payments = [];
        drops = [];
        counted = { from: balance, at: 0 };
        read.nodeValue = `${money(balance)} `;
      }
      for (const payment of payments) if (now - payment.started >= FALL_MS) arrive(payment, now);
      payments = payments.filter(({ started }) => now - started < FALL_MS);
      const { surface, floor, drain } = part;
      for (const { x, y, dy } of drops) if (y > surface + 6 && dy > 0) stage.water.hit(x, surface + 12, 10, -0.35);
      drops = drops.filter(({ y, dy }) => y <= surface + 6 || dy <= 0).map((drop) => ({ ...drop, x: drop.x + drop.dx * step, y: drop.y + drop.dy * step, dy: drop.dy + 1150 * step }));
      write(current(now));

      body(ink, -40, stage.width + 40, (x) => surface + swell(x, time), (x) => floor - FLOOR + Math.sin(x * 0.004 + 1) * 6 + (FLOOR + 14) * Math.exp(-(((x - drain) / 62) ** 2)));
      for (const { opened, line } of taps) {
        const open = isStill ? Number(opened !== Infinity) : clamp((now - opened) / POUR_MS) ** 1.7;
        const end = Math.floor(line.length * open);
        for (let i = 0; i < end; i++) {
          const { x, y } = line[i]!;
          const down = i / line.length;
          const head = open < 1 && end - i < 6 ? 4 : 0;
          dot(ink, x + Math.sin(y * 0.021 - time * 2.1) * 2.6 * down, y, 8.5 + 2.2 * Math.sin(y * 0.045 - time * 7) + 50 * Math.max(0, down - 0.86) + head);
        }
      }
      for (const { tap, started } of payments) {
        const t = clamp((now - started) / FALL_MS) ** 1.55;
        for (let i = 0; i < 9; i++) {
          const { x, y } = along(tap.line, t - i * 0.016);
          dot(ink, x, y, 25 * (1 - i / 11) * Math.min(1, t * 9 + 0.35));
        }
      }
      for (const { x, y, r } of drops) dot(ink, x, y, r);
    },
  };
  return part;
}

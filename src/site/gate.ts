import { body, clamp, dot, find, money, type Part, type Stage, swell } from './part.ts';

const PAYMENT = 200;
const POUR_MS = 2200;
const FALL_MS = 380;

/** The gate under your money. It opens for your key and for nothing else. */
export function createGate(stage: Stage): Part & { mouth(): { x: number; y: number } } {
  const gate = find('.gate');
  const vessel = find('.vessel', gate);
  const door = find('.door', gate);
  const payee = find('.payee', gate);
  const amount = find('b', payee);
  const told = find('.told', gate);
  gate.hidden = false;
  let started = -Infinity;
  let shown = 0;

  find('.key', gate).addEventListener('click', () => {
    if (performance.now() - started < POUR_MS + FALL_MS) return;
    started = performance.now();
    told.textContent = 'Your key opens the gate for this one payment.';
    stage.redraw();
  });
  find('.stranger', gate).addEventListener('click', () => {
    if (performance.now() - started < POUR_MS + FALL_MS) return;
    told.textContent = 'Nothing moves. Without your key nobody can sign, and we cannot either.';
    gate.classList.remove('refused');
    void gate.offsetWidth;
    gate.classList.add('refused');
  });

  return {
    mouth: () => {
      const box = vessel.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + scrollY + 60 };
    },
    measure: () => undefined,
    paint(ink, { now, time, isStill }) {
      const box = vessel.getBoundingClientRect();
      if (box.bottom < -400 || box.top > innerHeight + 200) return;
      const past = isStill && started > 0 ? POUR_MS + FALL_MS : now - started;
      const isOpen = past < POUR_MS;
      gate.classList.toggle('open', isOpen);
      const paid = started === -Infinity ? 0 : PAYMENT * clamp((past - FALL_MS) / POUR_MS);
      if (paid !== shown) {
        shown = paid;
        amount.textContent = money(paid);
        if (paid === PAYMENT) told.textContent = `${money(PAYMENT)} USDT has left, signed with your key.`;
      }

      const top = box.top + scrollY;
      const bottom = top + box.height;
      const low = started === -Infinity ? 0 : 16 * clamp(past / POUR_MS);
      body(ink, box.left + 8, box.right - 8, (x) => top + 44 + low + swell(x * 1.8, time * 1.3) * 0.9, () => bottom - 9);

      const hole = door.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const end = payee.getBoundingClientRect().top + scrollY + 4;
      const start = hole.bottom + scrollY - 14;
      const head = clamp(past / FALL_MS) ** 1.6;
      const tail = clamp((past - POUR_MS) / FALL_MS) ** 1.6;
      if (past > POUR_MS + FALL_MS) return;
      for (let y = start + (end - start) * tail; y < start + (end - start) * head; y += 4) {
        const t = (y - start) / (end - start);
        dot(ink, x + Math.sin(y * 0.05 - time * 5) * 2, y, 13 - 3 * t + 2 * Math.sin(y * 0.06 - time * 11) + 90 * Math.max(0, t - 0.9));
      }
    },
  };
}

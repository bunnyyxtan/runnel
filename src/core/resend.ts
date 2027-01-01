import { followMoves } from './accounts.ts';
import { USDT } from './checks.ts';
import { type Desk, ServiceError } from './desk.ts';
import { openMoves, ownQuotes } from './ledger.ts';
import { hasRival, isInTime, isLost, isResting, type Move } from './moves.ts';
import { NearError } from './near.ts';

const HOUR_MS = 3600_000;

/**
 * Sends the same signed text once more, for a move whose sending got lost.
 * NEAR's ledger accepts one signed text only once, so a repeat moves nothing, even when the first one turns up later.
 */
export const sendAgain = (desk: Desk, id: string): Promise<void> => desk.exclusive(async () => {
  const find = (): Move | undefined => openMoves(desk.ledger.data).find((item) => item.id === id);
  const move = find();
  if (!move || move.started || isResting(move, desk.near.now())) return;

  const rows = await desk.near.quotes(move.index, move.sentAt - HOUR_MS);
  const row = rows.find((item) => item.depositAddress === id);
  if (!row) throw new NearError('quote_missing');
  if (row.status !== 'PENDING_DEPOSIT') return followMoves(desk);
  if (!isInTime(move, desk.near.nearTime())) throw new ServiceError('retry_closed');
  if (move.kind === 'pay' && hasRival(rows, ownQuotes(desk.ledger.data), desk.mainAccount, row)) throw new ServiceError('paid_elsewhere');
  // The list can be behind the balance. When the money is gone already, the first one has arrived.
  if (((await desk.near.balances(move.index)).get(USDT) ?? 0n) < BigInt(move.amountIn)) throw new ServiceError('retry_uncovered');

  const triedAt = desk.near.now();
  await desk.ledger.update((data) => ({ ...data, moves: data.moves.map((item) => (item.id === id && item.state === 'sent' && !item.started ? { ...item, triedAt } : item)) }));
  // Following goes on beside this step and may have seen the move start or end meanwhile. Then it was not marked above.
  if (find()?.triedAt === triedAt) await desk.near.submit(move.signed);
});

/** Moves inside the owner's own accounts, so nobody has to be asked. What cannot be sent now is looked at again in the next round. */
export async function resendGathered(desk: Desk): Promise<void> {
  const lost = openMoves(desk.ledger.data, 'collect').filter((move) => isLost(move, desk.near.nearTime()));
  for (const move of lost) await sendAgain(desk, move.id).catch(() => undefined);
}

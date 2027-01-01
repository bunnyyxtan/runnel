import { useEffect, useRef, useState } from 'react';
import { formatAmount, UNIT } from '../core/money.ts';
import type { Activity, ClientView } from '../core/service.ts';
import { checksummed } from '../core/wallet-address.ts';
import { useService, useSnapshot } from '../app/service-context.ts';
import { when } from '../app/text.ts';
import { ShortAddress } from '../ui/Address.tsx';
import { Button } from '../ui/Button.tsx';
import styles from './DemoBar.module.css';
import type { DemoWorld } from './world.ts';

const PAYMENT = 250n * UNIT;
const MESSAGE_MS = 8000;
/** The address on BNB Chain that everybody's payouts through NEAR come from (seen in our test with real money, 27 Dec 2026). */
const SHARED = checksummed('0x073c8a225c8cf9d3f9157f5c1a1dbe02407f5720');

function Event({ item, clients }: { item: Activity; clients: readonly ClientView[] }) {
  const isIn = item.type === 'in';
  const from = isIn ? checksummed(`0x${item.id.slice(0, 40)}`) : SHARED;
  const to = isIn ? (clients.find((client) => client.index === item.clientIndex)?.address ?? '') : item.wallet!;
  const amount = `${formatAmount(item.amount, 2, 'nearest')} USDT`;
  return (
    <li>
      <div><h3>You see</h3><p>{isIn ? <>{item.clientName} paid you {amount}</> : <>You paid {amount} from your balance</>}</p></div>
      <div><h3>The public sees</h3><p><ShortAddress address={from} /> sent {amount} to <ShortAddress address={to} /></p></div>
      <p className={styles.time}>{when(item.at)}</p>
    </li>
  );
}

function PublicView({ onClose }: { onClose: () => void }) {
  const { activity, clients } = useSnapshot();
  return (
    <>
      <div className={styles.head}><h2 id="public-title">What the public sees</h2><Button kind="secondary" onClick={onClose}>Close</Button></div>
      <p>Every payment on a blockchain is public. This is what somebody can read about yours.</p>
      <ul className={styles.events}>{activity.filter((item) => item.state === 'done').map((item) => <Event key={item.id} item={item} clients={clients} />)}</ul>
      <h3>What the record does not say</h3>
      <p>That these addresses are yours, that they belong together, or how much you have.</p>
      <h3>What somebody could still guess</h3>
      <p>Amounts and times are public. If you send on exactly what just came in, people may connect the two. The app warns you when that happens.</p>
    </>
  );
}

/** The frame around the demo: says that nothing here is real, and lets the visitor play the client and the stranger. */
export function DemoBar({ world }: { world: DemoWorld }) {
  const service = useService();
  const { phase, clients } = useSnapshot();
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  // The newest client pays first, then the one before, and so on.
  const [paid, setPaid] = useState(0);
  const payer = clients.at(-1 - (paid % clients.length));
  useEffect(() => {
    const timer = setTimeout(() => setMessage(''), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [paid]);

  function pay(): void {
    if (!payer) return;
    world.payIn(payer.address, PAYMENT);
    setMessage(`${payer.name} paid 250 USDT`);
    setPaid(paid + 1);
    void service.cycle();
  }
  return (
    <aside className={styles.bar} aria-label="Demo">
      <p role="status">{message || 'Demo with pretend money'}</p>
      <a href="/app/">Open real app</a>
      {phase === 'open' && payer && (
        <div className={styles.buttons}>
          <button type="button" onClick={pay}>Get paid 250 USDT</button>
          <button type="button" onClick={() => { setOpen(true); dialog.current?.showModal(); }}>Public view</button>
        </div>
      )}
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="public-title" onClose={() => setOpen(false)}>
        {isOpen && <PublicView onClose={() => dialog.current?.close()} />}
      </dialog>
    </aside>
  );
}

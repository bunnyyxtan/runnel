import { useEffect, useState } from 'react';
import type { Activity, Snapshot } from '../../core/service.ts';
import { FullAddress } from '../../ui/Address.tsx';
import { Button, LinkButton } from '../../ui/Button.tsx';
import { amountsHidden, useFlag } from '../../ui/flag.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Money } from '../../ui/Money.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { BRAND } from '../../brand.ts';
import { formatAmount, TYPED_DECIMALS, UNIT } from '../../core/money.ts';
import { sameAddress } from '../../core/wallet-address.ts';
import { useDemo } from '../demo-context.ts';
import { payeesOf } from '../payees.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { Page } from '../Shell.tsx';
import { NotRead } from './lists.tsx';
import form from '../../ui/form.module.css';
import { isUnclear, PAYOUT, SEES, STATE, UNCLEAR, when } from '../text.ts';
import { useAction } from '../use-action.ts';
import styles from './Payment.module.css';

const SLOW_AFTER_MS = 2 * 60_000;
const BACK = { href: '#/activity', name: 'Activity' };

function useNow(isRunning: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [isRunning]);
  return now;
}

const OUTCOME = {
  returned: 'The payment could not be delivered, and NEAR Intents gave the money back. Check your balance and the wallet address before you try again.',
  failed: 'The payment network could not finish this payment. Check your balance on the Home page before you try again.',
  expired: 'This payment was never picked up, and it can no longer go through. The money is still in your balance.',
} as const;

function Steps({ item }: { item: Activity }) {
  const isDone = item.state === 'done';
  const steps = [
    { name: 'Signed on this device', done: true },
    { name: isDone ? 'Paid out by NEAR Intents' : 'NEAR Intents is paying it out', done: isDone },
    { name: isDone && item.txHash ? 'Arrived in the wallet' : 'Arrives in the wallet', done: isDone && item.txHash !== undefined },
  ];
  const current = steps.findIndex((step) => !step.done);
  return (
    <ol className={styles.steps}>
      {steps.map((step, i) => (
        <li key={i} aria-current={i === current ? 'step' : undefined} className={step.done ? styles.done : i === current ? styles.now : styles.later}>
          <span className={styles.dot} aria-hidden="true">{step.done && <Icon name="check" size={16} />}</span>
          {step.name}
          {step.done && <span className="visually-hidden"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

function Lost() {
  const service = useService();
  const again = useAction(() => service.retryPayout());
  return (
    <>
      <Notice tone="warn" title="NEAR Intents has not picked up this payment yet" action={<Button busy={again.busy && 'Checking and sending'} onClick={() => void again.run()}>Try again</Button>}>
        The connection may have dropped. Do not pay in another way, because this payment can still go through. If you try again, the same signed payment is sent once more. NEAR Intents accepts it only once. You can do this for about 10 minutes after sending.
      </Notice>
      {again.error && <div role="alert"><Notice tone="danger">{again.error} The first try can still go through, so do not pay in another way.</Notice></div>}
    </>
  );
}

/** `stage` belongs to the open payout only. For any other entry it is null, and then there is nothing to do or to advise. */
function Outgoing({ item, stage }: { item: Activity; stage: Snapshot['payoutStage'] }) {
  const { payout } = useSnapshot();
  const now = useNow(stage === 'started');
  if (item.state === 'returned' || item.state === 'failed' || item.state === 'expired') return <Notice tone="warn" title={STATE[item.state]}>{OUTCOME[item.state]}</Notice>;
  if (item.state === 'done') {
    return (
      <>
        <Steps item={item} />
        {!item.txHash && <Notice tone="warn" title="No entry on the blockchain yet">NEAR Intents reports this payment as finished, but has not named its entry on the public record. Ask the receiver whether the money has arrived.</Notice>}
      </>
    );
  }
  if (stage === 'lost') return <Lost />;
  if (stage === 'unknown') {
    return (
      <Notice tone="warn" title="No connection">
        The app cannot see whether NEAR Intents has this payment. Check your internet and keep this page open. Do not pay in another way, because this payment can still go through.
      </Notice>
    );
  }
  if (stage === 'late') {
    return (
      <Notice tone="warn" title="NEAR Intents has not picked up this payment">
        The time for trying again is over, and you can close this page. After about 3 days the payment can no longer go through, and the money stays in your balance. Until then, do not pay in another way. The app does not send another payment before that, so nothing is paid twice.
      </Notice>
    );
  }
  const isSlow = stage === 'started' && now - item.at > SLOW_AFTER_MS;
  return (
    <>
      <Steps item={item} />
      {isSlow ? (
        <Notice tone="warn" title="This takes longer than usual">
          You do not need to do anything. NEAR Intents is working on this payment. Until it is finished the app does not send another one, so nothing is paid twice.
        </Notice>
      ) : stage && <p>{stage === 'fresh' && payout?.triedAt && 'Tried again. '}{PAYOUT[stage]}</p>}
    </>
  );
}

export function Payment({ id }: { id: string }) {
  const snapshot = useSnapshot();
  const { activity, clients, ready, payout, payoutStage } = snapshot;
  const stage = payout?.id === id ? payoutStage : null;
  const item = activity.find((entry) => entry.id === id);
  const isDemo = useDemo() !== null;
  const isHidden = useFlag(amountsHidden) && !stage;
  // Only somebody who has seen it on its way sees it arrive.
  const [isWatched, setWatched] = useState(false);
  if (item?.state === 'sent' && !isWatched) setWatched(true);
  if (!item && ready === null) return <Page title="Payment" back={BACK}><NotRead /></Page>;
  if (!item) {
    return <Page title="Payment not found" back={BACK}><p>This payment is not in the list of this account.</p></Page>;
  }
  const isIn = item.type === 'in';
  const client = clients.find(({ index }) => index === item.clientIndex);
  // From this browser's own payments only: a line that nothing but the list of NEAR knows is not offered for saving.
  const payee = item.wallet === undefined ? undefined : payeesOf(snapshot).find(({ wallet }) => sameAddress(wallet, item.wallet!));
  const [fromClient, toWallet, anyone] = SEES;
  // What came in rounds down: 249.996 is not the 250 somebody owed.
  const rounding = isIn ? 'down' : 'nearest';
  const digits = formatAmount(item.amount, TYPED_DECIMALS, rounding);
  // The large figure has two digits after the point. What is left out of it stands among the facts.
  const exact = !isHidden && item.amount >= UNIT && digits !== formatAmount(item.amount, 2, rounding) ? digits : null;
  const title = isIn ? `Received from ${item.clientName}` : item.state === 'done' ? (item.txHash ? 'Payment arrived' : 'Payment finished') : item.state === 'sent' ? (isUnclear(stage) ? `Payment ${UNCLEAR.toLowerCase()}` : 'Payment on its way') : 'Payment not delivered';
  return (
    <Page title={title} back={BACK}>
      <div className={`${form.split} ${styles.page}`}>
        <div className={`${form.panel} ${styles.payment}`}>
          <p className={styles.amount}>
            <Money always={!isHidden} value={item.amount} sign={isIn ? 'plus' : 'minus'} unit rounding={rounding} exact={item.amount < UNIT} />
            {item.state === 'done' && <span className={`${styles.arrived} ${isWatched ? styles.watched : ''}`} aria-hidden="true"><Icon name="check" size={26} /></span>}
          </p>
          {!isIn && <div role="status" aria-atomic="false" className={styles.news}><Outgoing item={item} stage={stage} /></div>}
          {client && <LinkButton href={`#/clients/${client.index}`} kind="secondary">Open {client.name}</LinkButton>}
          {payee && item.state === 'done' && <LinkButton href={`#/wallets/${payee.id}`} kind="secondary">{payee.name === undefined ? 'Save this wallet' : `Open ${payee.name}`}</LinkButton>}
        </div>
        <div className={`${form.panel} ${styles.payment}`}>
          <dl className={styles.facts}>
            {exact && <div><dt>Exact amount</dt><dd>{exact} USDT</dd></div>}
            <div><dt>{isIn ? 'Arrived' : 'Sent'}</dt><dd>{when(item.at)}</dd></div>
            {item.wallet && <div><dt>To this wallet</dt><dd>{payee?.name}<FullAddress address={item.wallet} /></dd></div>}
            {client && <div><dt>To the address you gave {client.name}</dt><dd><FullAddress address={client.address} />{isDemo && <small>Demo address. Do not send real money to it.</small>}</dd></div>}
            {item.fee !== undefined && <div><dt>Network fee</dt><dd><Money always={!isHidden} value={item.fee} unit rounding="nearest" /></dd></div>}
          </dl>
          {item.txHash && !isDemo && <p><a href={`https://bscscan.com/tx/${encodeURIComponent(item.txHash)}`} target="_blank" rel="noreferrer">See it on the public record (BscScan, new tab)</a></p>}
        </div>
        {(item.state === 'sent' || item.state === 'done') && (
          <section className={`${form.panel} ${styles.sees}`} aria-labelledby="sees">
            <div className={styles.head}><h2 id="sees">Who can see this payment</h2><a href="/#who-sees-what">What NEAR Intents and {BRAND} can see</a></div>
            <dl className={styles.others}>{[isIn ? fromClient : toWallet, anyone].map(([who, what]) => <div key={who}><dt>{who}</dt><dd>{what}</dd></div>)}</dl>
          </section>
        )}
      </div>
    </Page>
  );
}

import { useState } from 'react';
import { formatAmount } from '../../core/money.ts';
import { Button, LinkButton } from '../../ui/Button.tsx';
import { amountsHidden, useFlag } from '../../ui/flag.ts';
import { Hidden, Money } from '../../ui/Money.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { useCopyAddress } from '../copy-address.ts';
import { useSnapshot } from '../service-context.ts';
import { usePageHeading } from '../Shell.tsx';
import { HomeNotices } from './HomeNotices.tsx';
import { ClientRows, CopyMessage, newestFirst } from './ClientRows.tsx';
import { ActivityList } from './lists.tsx';
import { OnlyUsdt } from './OnlyUsdt.tsx';
import { GET_PAID, isUnclear, PAYOUT, UNCLEAR } from '../text.ts';
import { HowTo } from './HowTo.tsx';
import styles from './Home.module.css';

const LATEST = 5;
/** With the line for a new one, as tall as the latest payments beside it. */
const CLIENTS = 3;

/** Counts how often the money here has grown while the page was open. */
function useArrivals(total: bigint | null): number {
  const [seen, setSeen] = useState({ total, times: 0 });
  if (total !== seen.total) setSeen({ total, times: seen.times + Number(total !== null && seen.total !== null && total > seen.total) });
  return seen.times;
}

export function Home() {
  const heading = usePageHeading('Home');
  const { ready, onItsWay, delayed, checking, offline, clients, activity, searchNeeded, payout, payoutStage } = useSnapshot();
  const copying = useCopyAddress();
  const current = newestFirst(clients).filter((client) => !client.archived);
  const isHidden = useFlag(amountsHidden);
  const arrivals = useArrivals(ready === null ? null : ready + onItsWay);
  const paying = payout && formatAmount(BigInt(payout.amountOut), 2, 'nearest');
  const amount = (before: string): string => (isHidden ? '' : `${before}${paying} USDT`);
  return (
    <div className={styles.home}>
      <div className={styles.top}>
        <h1 ref={heading} tabIndex={-1} className="visually-hidden">Home</h1>
        <HomeNotices />
        <section className={styles.balance} aria-label="Balance">
          {arrivals > 0 && <span key={arrivals} className={styles.ripple} aria-hidden="true" />}
          <div>
            <p className={styles.label}>Ready to send<Button kind="quiet" icon={isHidden ? 'eye' : 'eyeOff'} onClick={() => amountsHidden.set(!isHidden)}>{isHidden ? 'Show amounts' : 'Hide amounts'}</Button></p>
            <p className={styles.amount}>
              {ready === null ? <span className={styles.loading}>{offline ? 'Not known yet' : 'Checking'}</span> : <>{isHidden ? <Hidden /> : formatAmount(ready)} <span className={styles.unit}>USDT</span></>}
            </p>
            <p className={styles.under} role="status">
              {onItsWay > 0n ? <>Plus <Money value={onItsWay} unit />, {delayed ? 'not ready yet. The app keeps trying.' : 'ready in a moment'}</> : ready === null ? '' : checking ? 'Checking for new payments' : 'Up to date'}
            </p>
          </div>
          {/* With nobody to pay you yet and nothing to send, the button that matters is the one below: Add a client. */}
          {(clients.length > 0 || (ready ?? 0n) > 0n) && <div className={styles.actions}><LinkButton href="#/send" icon="send">Send</LinkButton></div>}
        </section>
        {payout && payoutStage && (
          <div role="status">
            <Notice
              tone={isUnclear(payoutStage) ? 'warn' : 'info'}
              title={isUnclear(payoutStage) ? `Payment${amount(' of ')} ${UNCLEAR.toLowerCase()}` : `Sending${amount(' ') || ' a payment'}`}
              action={<LinkButton href={`#/activity/${payout.id}`} kind="secondary">{isUnclear(payoutStage) ? 'Open it' : 'Follow it'}</LinkButton>}
            >
              {PAYOUT[payoutStage]}
            </Notice>
          </div>
        )}
      </div>
      {activity.length > 0 && (
        <section className={`${styles.panel} ${styles.latest}`} aria-labelledby="latest">
          <div className={styles.head}><h2 id="latest">Latest</h2><a href="#/activity">See all activity</a></div>
          <ActivityList items={activity.slice(0, LATEST)} show="few" />
        </section>
      )}
      {current.length > 0 ? (
        <section className={styles.panel} aria-labelledby="clients">
          <div className={styles.head}><h2 id="clients">Get paid</h2><a href="#/clients">All clients</a></div>
          <OnlyUsdt />
          <ClientRows clients={current.slice(0, CLIENTS)} copying={copying} canAdd />
          <CopyMessage copied={copying.copied} />
        </section>
      ) : !searchNeeded && (
        <section className={styles.panel} aria-labelledby="clients">
          <div className={styles.empty}>
            <h2 id="clients">Get paid</h2>
            <p>Every client gets an address of their own, and every payment to it lands in your balance here.</p>
            <LinkButton href="#/clients/new" icon="plus">Add a client</LinkButton>
          </div>
        </section>
      )}
      {activity.length === 0 && ready !== null && <HowTo text={GET_PAID} />}
    </div>
  );
}

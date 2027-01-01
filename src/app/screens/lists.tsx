import { type ReactNode, useState } from 'react';
import type { Activity } from '../../core/service.ts';
import { ShortAddress } from '../../ui/Address.tsx';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Money } from '../../ui/Money.tsx';
import { nameOf } from '../payees.ts';
import { useSnapshot } from '../service-context.ts';
import { clockOf, dayOf, isUnclear, STATE, UNCLEAR, when } from '../text.ts';
import styles from './lists.module.css';

function Row({ href, mark, title, detail, end, isNew = false, isOut = false }: { href: string; mark?: ReactNode; title: ReactNode; detail: ReactNode; end: ReactNode; isNew?: boolean; isOut?: boolean }) {
  return (
    <li>
      <a href={href} className={`${styles.row} ${isNew ? styles.fresh : ''}`}>
        {mark && <span className={`${styles.mark} ${isOut ? styles.out : ''}`} aria-hidden="true">{mark}</span>}
        <span className={styles.words}><strong>{title}</strong>{detail && <span className={styles.detail}>{detail}</span>}</span>
        <span className={styles.end}>{end}</span>
        <Icon name="next" size={18} />
      </a>
    </li>
  );
}

/** In place of figures and lists while NEAR has not answered yet. */
export const NotRead = () => <p>{useSnapshot().offline ? 'No connection. Payments show up here as soon as you are back online.' : 'Checking for payments'}</p>;

const STEP = 12;

/** Payments that follow each other on one day, under the name of that day. */
function days(items: readonly Activity[]): [day: string, items: Activity[]][] {
  const found: [string, Activity[]][] = [];
  for (const item of items) {
    const day = dayOf(item.at);
    const last = found.at(-1);
    if (last?.[0] === day) last[1].push(item);
    else found.push([day, [item]]);
  }
  return found;
}

/** `few`: the last ones, for the first page. `all`: day by day, some at a time. `one`: the same on the page of one client or one wallet, where the name and the direction would only repeat themselves. */
export function ActivityList({ items, show }: { items: readonly Activity[]; show: 'few' | 'all' | 'one' }) {
  const { payout, payoutStage, wallets } = useSnapshot();
  const [first] = useState(() => new Set(items.map(({ id }) => id)));
  const [count, setCount] = useState(STEP);
  const isOne = show === 'one';
  const nameIn = (item: Activity): ReactNode => (item.type === 'in' ? item.clientName : <>To {nameOf(wallets, item.wallet) ?? <ShortAddress address={item.wallet ?? ''} />}</>);
  const state = (item: Activity): string | null => (item.id === payout?.id && isUnclear(payoutStage) ? UNCLEAR : item.state === 'done' ? null : STATE[item.state]);
  const row = (item: Activity): ReactNode => (
    <Row
      key={item.id}
      href={`#/activity/${item.id}`}
      isNew={first.size > 0 && !first.has(item.id) && item === items[0]}
      isOut={item.type === 'out'}
      mark={!isOne && <Icon name={item.type} size={20} />}
      title={isOne ? clockOf(item.at) : nameIn(item)}
      detail={state(item) ?? (show === 'few' ? when(item.at) : show === 'all' && clockOf(item.at))}
      end={<><span className="visually-hidden">{item.type === 'in' ? 'Received ' : 'Sent '}</span><Money value={item.amount} sign={item.type === 'in' ? 'plus' : 'minus'} rounding={item.type === 'in' ? 'down' : 'nearest'} /></>}
    />
  );
  if (show === 'few') return <ul className={`${styles.list} ${styles.few}`}>{items.map(row)}</ul>;
  const Day = isOne ? 'h3' : 'h2';
  return (
    <div className={`${styles.days} ${isOne ? styles.plain : ''}`}>
      {days(items.slice(0, count)).map(([day, those]) => (
        <section key={day} aria-label={day}><Day className={styles.day}>{day}</Day><ul className={styles.list}>{those.map(row)}</ul></section>
      ))}
      {items.length > count && <Button kind="secondary" wide onClick={() => setCount(count + STEP)}>Show older payments</Button>}
    </div>
  );
}

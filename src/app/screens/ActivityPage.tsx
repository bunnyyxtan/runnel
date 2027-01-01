import { useState } from 'react';
import { sum } from '../../core/money.ts';
import { Money } from '../../ui/Money.tsx';
import form from '../../ui/form.module.css';
import { useSnapshot } from '../service-context.ts';
import { Page } from '../Shell.tsx';
import { ActivityList, NotRead } from './lists.tsx';
import styles from './lists.module.css';

const FILTERS = [
  { type: null, name: 'All', none: 'Payments you receive and send will be listed here.' },
  { type: 'in', name: 'Received', none: 'Nothing has arrived yet.' },
  { type: 'out', name: 'Sent', none: 'You have not sent anything yet.' },
] as const;

export function ActivityPage() {
  const { activity, ready, clients } = useSnapshot();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>(FILTERS[0]);
  const items = activity.filter(({ type }) => filter.type === null || type === filter.type);
  return (
    <Page title="Activity">
      <div className={`${form.split} ${form.list}`}>
        <div className={form.panel}>
          {activity.length > 0 && (
            <div role="group" aria-label="Which payments" className={styles.filter}>
              {FILTERS.map((one) => <button key={one.name} type="button" aria-pressed={one === filter} onClick={() => setFilter(one)}>{one.name}</button>)}
            </div>
          )}
          {items.length > 0 && <ActivityList key={filter.name} items={items} show="all" />}
          {ready === null ? <NotRead /> : items.length === 0 && <p>{filter.none}</p>}
        </div>
        {activity.length > 0 && ready !== null && (
          <section className={form.panel} aria-labelledby="total">
            <h2 id="total">In total</h2>
            <dl className={styles.total}>
              <div><dt>Received</dt><dd><Money value={sum(clients.map((client) => client.received))} unit /></dd></div>
              <div><dt>Sent</dt><dd><Money value={sum(activity.filter((item) => item.type === 'out' && item.state === 'done').map((item) => item.amount))} unit rounding="nearest" /></dd></div>
            </dl>
          </section>
        )}
      </div>
    </Page>
  );
}

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { sum } from '../../core/money.ts';
import type { ClientView } from '../../core/service.ts';
import { ShortAddress } from '../../ui/Address.tsx';
import { Button } from '../../ui/Button.tsx';
import { amountsHidden, useFlag } from '../../ui/flag.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Money } from '../../ui/Money.tsx';
import type { Copied, Copying } from '../copy-address.ts';
import { useSnapshot } from '../service-context.ts';
import { when } from '../text.ts';
import { Entry, initial, Table } from './Entry.tsx';
import styles from './lists.module.css';

/** The newest client first: whoever was added last still needs their address. Payments do not change the order, so no row moves away under the pointer. */
export const newestFirst = (clients: readonly ClientView[]): ClientView[] => [...clients].reverse();

/** At the lower edge of the window. Outside the page: in some browsers something fixed to the window would be caught in a box that is measured. */
export const CopyMessage = ({ copied }: { copied: Copied | null }) => createPortal(<p role="status" className={styles.said}>{copied?.text}</p>, document.body);

/** Leads to the client, and copies their address on the spot. `table`: with what they have paid, in columns where there is room for them. */
export function ClientRows({ clients, copying: { copied, copy }, table = false, canAdd = false }: { clients: readonly ClientView[]; copying: Copying; table?: boolean; canAdd?: boolean }) {
  const { activity, ready, clients: all } = useSnapshot();
  const isHidden = useFlag(amountsHidden);
  const total = sum(all.map((client) => client.received));
  const lastPaid = (index: number): ReactNode => {
    const at = activity.find((item) => item.clientIndex === index)?.at;
    return at === undefined ? 'No payment yet' : <><span className="visually-hidden">Last payment </span>{when(at)}</>;
  };
  const rows = clients.map((client) => {
    const isCopied = copied?.index === client.index && copied.isDone;
    return (
      <Entry
        key={client.index}
        href={`#/clients/${client.index}`}
        mark={initial(client.name)}
        name={client.name}
        detail={<ShortAddress address={client.address} />}
        button={<Button kind="secondary" icon={isCopied ? 'check' : 'copy'} onClick={() => void copy(client)}>{isCopied ? 'Copied' : 'Copy'}<span className="visually-hidden"> address for {client.name}</span></Button>}
        {...(table && { cells: {
          last: ready !== null && lastPaid(client.index),
          sum: ready !== null && (
            <>
              <span className="visually-hidden">Received </span><Money value={client.received} />
              {!isHidden && <span className={styles.bar} aria-hidden="true"><span style={{ inlineSize: `${total > 0n ? Number((client.received * 1000n) / total) / 10 : 0}%` }} /></span>}
            </>
          ),
        } })}
      />
    );
  });
  if (table) return <Table columns={['Name', 'Address', 'Last payment', 'Received']}>{rows}</Table>;
  return (
    <ul className={styles.list}>
      {rows}
      {canAdd && <Entry href="#/clients/new" mark={<Icon name="plus" size={20} />} name="Add a client" detail="With an address of their own" />}
    </ul>
  );
}

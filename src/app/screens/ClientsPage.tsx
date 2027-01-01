import { useState } from 'react';
import type { ClientView } from '../../core/service.ts';
import { LinkButton } from '../../ui/Button.tsx';
import { TextField } from '../../ui/Field.tsx';
import form from '../../ui/form.module.css';
import { useCopyAddress } from '../copy-address.ts';
import { useSnapshot } from '../service-context.ts';
import { Page } from '../Shell.tsx';
import { GET_PAID } from '../text.ts';
import { Advice, type Point } from './Advice.tsx';
import { ClientRows, CopyMessage, newestFirst } from './ClientRows.tsx';
import styles from './Clients.module.css';
import { FindClients } from './FindClients.tsx';
import { HowTo } from './HowTo.tsx';
import { NotRead } from './lists.tsx';
import { OnlyUsdt } from './OnlyUsdt.tsx';

/** From this many clients on, looking through the list by eye takes longer than typing. */
const SEARCH_FROM = 6;
const TELL_A_CLIENT: readonly Point[] = [
  { name: 'It is always the same address', detail: 'They can save it in their wallet and use it for every payment.' },
  { name: 'They need no account here', detail: 'They pay from the wallet they already use.' },
  { name: 'It is only for them', detail: 'If two clients share an address, each can look up what the other pays.' },
];

export function ClientsPage() {
  const { clients, ready, searchNeeded } = useSnapshot();
  const copying = useCopyAddress();
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const isWanted = ({ name, address }: ClientView): boolean => name.toLowerCase().includes(wanted) || address.toLowerCase().includes(wanted);
  const found = newestFirst(clients).filter(isWanted);
  const [current, archived] = [found.filter((client) => !client.archived), found.filter((client) => client.archived)];
  const count = clients.filter((client) => !client.archived).length;
  const addButton = <LinkButton href="#/clients/new" icon="plus">Add a client</LinkButton>;
  return (
    <Page title="Clients">
      <FindClients />
      <CopyMessage copied={copying.copied} />
      {clients.length === 0 ? !searchNeeded && (
        <div className={`${form.column} ${form.wide}`}>
          <section className={`${form.panel} ${styles.none}`} aria-labelledby="none">
            <h2 id="none">No clients yet</h2>
            <p>Add your first client. They get their own address, and every payment to it lands in your balance.</p>
            {addButton}
          </section>
          <HowTo text={GET_PAID} />
        </div>
      ) : (
        <div className={`${form.split} ${form.list}`}>
          <div className={form.column}>
            <section className={form.panel} aria-labelledby="current">
              <div className={styles.head}>
                <h2 id="current">{count === 0 ? 'No current clients' : count === 1 ? '1 client' : `${count} clients`}</h2>
                {addButton}
              </div>
              {clients.length >= SEARCH_FROM && <TextField label="Find a client" type="search" placeholder="Name or address" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />}
              <OnlyUsdt />
              {ready === null && <NotRead />}
              <p role="status" className={styles.message}>{found.length === 0 && `No client matches “${query.trim()}”.`}</p>
              {current.length > 0 && <ClientRows clients={current} copying={copying} table />}
            </section>
            {archived.length > 0 && (
              <section className={form.panel} aria-labelledby="archived">
                <div><h2 id="archived">Archived</h2><p className={form.quiet}>Their addresses still work, and payments to them reach your balance.</p></div>
                <ClientRows clients={archived} copying={copying} table />
              </section>
            )}
          </div>
          <Advice title="What to tell a client" points={TELL_A_CLIENT} />
        </div>
      )}
    </Page>
  );
}

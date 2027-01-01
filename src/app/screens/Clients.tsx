import { useState } from 'react';
import type { ClientView } from '../../core/service.ts';
import { FullAddress } from '../../ui/Address.tsx';
import { Button, LinkButton } from '../../ui/Button.tsx';
import { TextField } from '../../ui/Field.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Money } from '../../ui/Money.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { QrCode } from '../../ui/QrCode.tsx';
import form from '../../ui/form.module.css';
import { useCopyAddress } from '../copy-address.ts';
import { DEMO_NOTE, useDemo } from '../demo-context.ts';
import { go } from '../route.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { Page, takeFocus } from '../Shell.tsx';
import { useAction } from '../use-action.ts';
import styles from './Clients.module.css';
import { GET_PAID } from '../text.ts';
import { HowTo } from './HowTo.tsx';
import { ActivityList, NotRead } from './lists.tsx';
import { OnlyUsdt } from './OnlyUsdt.tsx';
import { MAX_NAME, Rename } from './Rename.tsx';

const CLIENTS = { href: '#/clients', name: 'Clients' };

export function NewClient() {
  const service = useService();
  const { wordsChecked } = useSnapshot();
  const [name, setName] = useState('');
  const add = useAction(async () => {
    const { index } = await service.addClient(name);
    // Whoever has gone to another page in the meantime stays there.
    if (location.hash === '#/clients/new') go(`clients/${index}`);
  });
  if (!wordsChecked) {
    return (
      <Page title="Add a client" back={CLIENTS}>
        <Notice tone="warn" title="First write down your 12 words" action={<LinkButton href="#/account/words">Write them down</LinkButton>}>
          They are the only way back to the money your clients send you.
        </Notice>
      </Page>
    );
  }
  return (
    <Page title="Add a client" back={CLIENTS}>
      <div className={`${form.column} ${form.wide}`}>
        <form className={`${form.panel} ${form.alone}`} noValidate onSubmit={(event) => { event.preventDefault(); void add.run(); }}>
          <TextField name="client" label="Name of the client" hint="Only you see this name. It is stored encrypted in this browser." autoComplete="off" maxLength={MAX_NAME} value={name} error={add.error} onChange={(event) => { setName(event.target.value); add.clear(); }} />
          <Button type="submit" wide busy={add.busy && 'Creating the address'}>Create their address</Button>
        </form>
        <HowTo text={GET_PAID} />
      </div>
    </Page>
  );
}

function ShareButtons({ client }: { client: ClientView }) {
  const isDemo = useDemo() !== null;
  const { copied, copy } = useCopyAddress();
  const share = (): void => void navigator.share({ text: isDemo ? DEMO_NOTE : `USDT on BNB Chain (BEP20):\n${client.address}` }).catch(() => undefined);
  return (
    <>
      <div className={styles.buttons}>
        <Button icon={copied?.isDone ? 'check' : 'copy'} onClick={() => void copy(client)}>{copied?.isDone ? 'Copied' : <>Copy<span className="visually-hidden"> address</span></>}</Button>
        {'share' in navigator && <Button kind="secondary" icon="share" onClick={share}>Share</Button>}
      </div>
      <p role="status" className={styles.message}>{copied?.text}</p>
    </>
  );
}

export function ClientPage({ index }: { index: number }) {
  const { clients, activity, ready } = useSnapshot();
  const isDemo = useDemo() !== null;
  const service = useService();
  const [rename, setRename] = useState<'not_yet' | 'open' | 'closed'>('not_yet');
  const archive = useAction((archived: boolean) => service.archiveClient(index, archived));
  const client = clients.find((item) => item.index === index);
  if (!client) return <Page title="Client not found" back={CLIENTS}><p>This client is not in this account.</p></Page>;
  const payments = activity.filter((item) => item.clientIndex === index);
  return (
    <Page title={client.name} back={CLIENTS} action={rename !== 'open' && (
      <div className={styles.actions}>
        <Button kind="quiet" icon="edit" ref={rename === 'closed' ? takeFocus : undefined} onClick={() => setRename('open')}>Rename</Button>
        <Button kind="quiet" icon="archive" onClick={() => void archive.run(!client.archived)}>{client.archived ? 'Bring back' : 'Archive'}</Button>
      </div>
    )}>
      <div role="status" className={styles.archived}>
        {archive.error ? <Notice tone="warn">{archive.error}</Notice> : client.archived && <Notice title="Archived">Their address still works, and payments to it reach your balance.</Notice>}
      </div>
      {rename === 'open' && <Rename old={client.name} onSave={(name) => service.renameClient(index, name)} onDone={() => setRename('closed')} />}
      <div className={form.split}>
        <section className={`${form.panel} ${styles.address}`} aria-labelledby="address">
          <h2 id="address">Their address for paying you</h2>
          <div className={styles.rules}>
            <OnlyUsdt />
            {isDemo && <p className={styles.care}><Icon name="info" />Demo address. Do not send real money to it.</p>}
          </div>
          <div className={styles.code}><QrCode text={isDemo ? DEMO_NOTE : client.address} label={`QR code of the address for ${client.name}`} /></div>
          <FullAddress address={client.address} />
          <ShareButtons client={client} />
          <p>It stays the same for every payment.</p>
        </section>

        <section className={form.panel} aria-labelledby="payments">
          <div className={styles.head}><h2 id="payments">Payments</h2>{ready !== null && <span>Received <Money value={client.received} unit /></span>}</div>
          {client.otherCoins.length > 0 && (
            <Notice tone="warn" title="Another coin arrived here">
              {client.name} sent something other than USDT. It belongs to your account and is not lost, but this app cannot show its value or send it yet.
            </Notice>
          )}
          {payments.length > 0 ? <ActivityList items={payments} show="one" /> : ready === null ? <NotRead /> : <p>Nothing has arrived yet. Payments show up here by themselves.</p>}
        </section>
      </div>
    </Page>
  );
}

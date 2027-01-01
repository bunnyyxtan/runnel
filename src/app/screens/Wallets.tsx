import { type FormEvent, useState } from 'react';
import { sum } from '../../core/money.ts';
import { type Activity, ServiceError, type Snapshot } from '../../core/service.ts';
import { sameAddress } from '../../core/wallet-address.ts';
import { FullAddress, ShortAddress } from '../../ui/Address.tsx';
import { Button, LinkButton } from '../../ui/Button.tsx';
import { TextField } from '../../ui/Field.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Money } from '../../ui/Money.tsx';
import { Notice } from '../../ui/Notice.tsx';
import form from '../../ui/form.module.css';
import { findPayee, listedPayees, type Payee, payeesOf } from '../payees.ts';
import { go } from '../route.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { Page, takeFocus } from '../Shell.tsx';
import { explain, when } from '../text.ts';
import { useAction } from '../use-action.ts';
import { Advice, type Point } from './Advice.tsx';
import styles from './Clients.module.css';
import { Entry, initial, Table } from './Entry.tsx';
import { ActivityList, NotRead } from './lists.tsx';
import { MAX_NAME, Rename } from './Rename.tsx';
import { useWallet, WalletField } from './WalletField.tsx';

const WALLETS = { href: '#/wallets', name: 'Wallets' };
const ABOUT_NAMES: readonly Point[] = [
  { name: 'The first payment asks for your password', detail: 'You compare the whole address once. After that you pick the wallet by its name.' },
  { name: 'A name keeps its address', detail: 'If somebody gives you a new address, remove the old wallet and save the new one.' },
  { name: 'Only in this browser', detail: 'The names are encrypted here. Your 12 words do not bring them back on another device.' },
];
const ABOUT_ADDRESSES: readonly Point[] = [
  { name: 'Ask the person', detail: 'Let them send you the address, and compare a few groups of it on the phone.' },
  { name: 'Do not copy it from a list of payments', detail: 'Scammers make small payments from addresses that look like ones you know.' },
  { name: 'Look at the network', detail: 'It has to be a wallet on BNB Chain. Exchanges call it BEP20 or BSC.' },
];

const paymentsTo = (activity: Snapshot['activity'], wallet: string): Activity[] => activity.filter((item) => item.type === 'out' && item.wallet !== undefined && sameAddress(item.wallet, wallet));
const arrived = (payments: readonly Activity[]): Activity[] => payments.filter(({ state }) => state === 'done');

function WalletRow({ payee: { id, name, wallet } }: { payee: Payee }) {
  const { activity, ready } = useSnapshot();
  const paid = arrived(paymentsTo(activity, wallet));
  const [last] = paid;
  return (
    <Entry
      href={`#/wallets/${id}`}
      mark={name === undefined ? <Icon name="wallets" size={20} /> : initial(name)}
      name={name ?? <>Give it a name<span className="visually-hidden">, the wallet {wallet.slice(0, 6)}</span></>}
      detail={<ShortAddress address={wallet} />}
      button={<LinkButton kind="secondary" href={`#/send/${id}`}>Send<span className="visually-hidden"> to {name ?? wallet.slice(0, 6)}</span></LinkButton>}
      cells={{
        last: ready !== null && (last ? <><span className="visually-hidden">Last payment </span>{when(last.at)}</> : 'Not paid yet'),
        sum: ready !== null && <><span className="visually-hidden">Sent </span><Money value={sum(paid.map(({ amount }) => amount))} rounding="nearest" /></>,
      }}
    />
  );
}

export function WalletsPage() {
  const snapshot = useSnapshot();
  const payees = listedPayees(snapshot);
  const saveButton = <LinkButton href="#/wallets/new" icon="plus">Save a wallet</LinkButton>;
  return (
    <Page title="Wallets" back={{ href: '#/send', name: 'Send', isNarrow: true }}>
      {payees.length === 0 ? (
        <div className={`${form.column} ${form.wide}`}>
          <section className={`${form.panel} ${styles.none}`} aria-labelledby="none">
            <h2 id="none">No saved wallets yet</h2>
            <p>Give a name to a wallet you pay, for example your landlord or your account at an exchange. Then you pick it by its name when you send.</p>
            {saveButton}
          </section>
          <Advice title="Good to know" points={ABOUT_NAMES} />
        </div>
      ) : (
        <div className={`${form.split} ${form.list}`}>
          <section className={form.panel} aria-labelledby="payees">
            <div className={styles.head}><h2 id="payees">{payees.length === 1 ? '1 wallet' : `${payees.length} wallets`}</h2>{saveButton}</div>
            {snapshot.ready === null && <NotRead />}
            <Table columns={['Name', 'Address', 'Last payment', 'Sent']}>{payees.map((payee) => <WalletRow key={payee.id} payee={payee} />)}</Table>
          </section>
          <Advice title="Good to know" points={ABOUT_NAMES} />
        </div>
      )}
    </Page>
  );
}

/** `known`: a wallet that was paid and has no name yet. */
export function SaveWallet({ known = '' }: { known?: string }) {
  const service = useService();
  const [name, setName] = useState('');
  const [wallet, setWallet] = useState(known);
  const [errors, setErrors] = useState<{ name?: string | null; wallet?: string | null }>({});
  const { problem, payee } = useWallet(wallet);
  const save = useAction(async () => {
    try {
      go(`wallets/${(await service.saveWallet({ name, wallet })).id}`);
    } catch (error) {
      if (!(error instanceof ServiceError && error.code === 'name_taken')) throw error;
      setErrors({ name: explain(error) });
    }
  });
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const found = {
      name: name.trim() ? null : explain(new ServiceError('name_empty')),
      wallet: problem ?? (payee?.name === undefined ? null : explain(new ServiceError('wallet_saved'))),
    };
    setErrors(found);
    const first = found.name ? 'name' : found.wallet ? 'wallet' : null;
    if (first) (event.currentTarget.elements.namedItem(first) as HTMLElement).focus();
    else void save.run();
  }
  return (
    <Page title="Save a wallet" back={WALLETS}>
      <div className={`${form.column} ${form.wide}`}>
        <form className={`${form.panel} ${form.alone}`} noValidate onSubmit={submit}>
          <TextField name="name" label="Name" hint="Only you see it. It is stored encrypted in this browser." placeholder="Landlord" autoComplete="off" maxLength={MAX_NAME} value={name} error={errors.name} onChange={(event) => { setName(event.target.value); setErrors({ ...errors, name: null }); save.clear(); }} />
          <WalletField value={wallet} error={errors.wallet} onValue={(value) => { setWallet(value); setErrors({ ...errors, wallet: null }); save.clear(); }} />
          {save.error && <div role="alert"><Notice tone="danger">{save.error}</Notice></div>}
          <Button type="submit" wide busy={save.busy && 'Saving'}>Save wallet</Button>
        </form>
        <Advice title="Get the right address" points={ABOUT_ADDRESSES} />
      </div>
    </Page>
  );
}

function SavedWalletPage({ payee: { id, name, wallet, paidAt } }: { payee: Payee & { name: string } }) {
  const { activity, ready } = useSnapshot();
  const service = useService();
  const [open, setOpen] = useState<'rename' | 'remove' | null>(null);
  /** The button that opened something gets the focus back when that is closed. */
  const [closed, setClosed] = useState<typeof open>(null);
  const close = (): void => { setClosed(open); setOpen(null); };
  const remove = useAction(async () => { await service.removeWallet(id); go('wallets'); });
  const payments = paymentsTo(activity, wallet);
  return (
    <Page title={name} back={WALLETS} action={open === null && (
      <div className={styles.actions}>
        <Button kind="quiet" icon="edit" ref={closed === 'rename' ? takeFocus : undefined} onClick={() => setOpen('rename')}>Rename</Button>
        <Button kind="quiet" icon="remove" ref={closed === 'remove' ? takeFocus : undefined} onClick={() => setOpen('remove')}>Remove</Button>
      </div>
    )}>
      {open === 'rename' && <Rename old={name} onSave={(next) => service.renameWallet(id, next)} onDone={close} />}
      {open === 'remove' && (
        <div role="group" aria-label={`Remove ${name}?`} className={styles.asked}>
          <Notice tone="warn" title={`Remove ${name}?`} action={<><Button kind="danger" busy={remove.busy && 'Removing'} onClick={() => void remove.run()}>Remove wallet</Button><Button kind="secondary" ref={takeFocus} onClick={close}>Keep it</Button></>}>
            {remove.error ? <span role="alert">{remove.error}</span> : 'The name and the address leave your lists. Your payments stay.'}
          </Notice>
        </div>
      )}
      <div className={form.split}>
        <section className={`${form.panel} ${styles.payee}`} aria-labelledby="address">
          <h2 id="address">Their address</h2>
          <FullAddress address={wallet} />
          {paidAt === undefined && <p className={styles.care}><Icon name="info" />This browser has not paid it yet. The first payment asks for your password.</p>}
          <LinkButton href={`#/send/${id}`} icon="send">Send USDT</LinkButton>
        </section>
        <section className={form.panel} aria-labelledby="payments">
          <div className={styles.head}><h2 id="payments">Payments</h2>{ready !== null && <span>Sent <Money value={sum(arrived(payments).map(({ amount }) => amount))} unit rounding="nearest" /></span>}</div>
          {payments.length > 0 ? <ActivityList items={payments} show="one" /> : ready === null ? <NotRead /> : <p>Nothing sent yet. Your payments to this wallet show up here.</p>}
        </section>
      </div>
    </Page>
  );
}

/** A saved wallet, or the form that gives a name to one that was only paid. */
export function WalletPage({ id }: { id: string }) {
  const payee = findPayee(payeesOf(useSnapshot()), id);
  if (!payee) return <Page title="Wallet not found" back={WALLETS}><p>This wallet is not in your list.</p></Page>;
  const { name } = payee;
  return name === undefined ? <SaveWallet known={payee.wallet} /> : <SavedWalletPage payee={{ ...payee, name }} />;
}

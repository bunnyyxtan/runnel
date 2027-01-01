import { type FormEvent, useState } from 'react';
import { formatAmount, parseAmount, TYPED_DECIMALS } from '../../core/money.ts';
import type { Preview } from '../../core/service.ts';
import { Button, LinkButton } from '../../ui/Button.tsx';
import { TextField } from '../../ui/Field.tsx';
import { amountsHidden, useFlag } from '../../ui/flag.ts';
import { Notice } from '../../ui/Notice.tsx';
import { findPayee, payeesOf } from '../payees.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { Page } from '../Shell.tsx';
import form from '../../ui/form.module.css';
import { AMOUNT, HOW_TO_SEND, isUnclear } from '../text.ts';
import { useAction } from '../use-action.ts';
import { HowTo } from './HowTo.tsx';
import { PayeePicker } from './PayeePicker.tsx';
import { Review } from './Review.tsx';
import styles from './Send.module.css';
import { useWallet, WalletField } from './WalletField.tsx';

interface Draft {
  wallet: string;
  amount: string;
  /** Set by "Send everything", cleared as soon as the amount is edited. */
  all: boolean;
}

/** `id`: a wallet from the owner's own list. Anything else in the link is ignored, so that a link from a stranger can never put an address here. */
export function Send({ id }: { id: string | undefined }) {
  const service = useService();
  const snapshot = useSnapshot();
  const { ready, payout, payoutStage } = snapshot;
  const isHidden = useFlag(amountsHidden);
  const [draft, setDraft] = useState<Draft>(() => ({ wallet: findPayee(payeesOf(snapshot), id)?.wallet ?? '', amount: '', all: false }));
  const { problem, payee } = useWallet(draft.wallet);
  const [errors, setErrors] = useState<{ wallet?: string | undefined; amount?: string | undefined }>({});
  /** The amount that was more than the balance. Money can arrive while the message is on screen, so it is compared again each time. */
  const [refused, setRefused] = useState<bigint | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const check = useAction(async (wallet: string, amount: bigint | 'all') => setPreview(await service.preview(wallet, amount)));

  if (preview) return <Review preview={preview} onBack={() => setPreview(null)} />;
  if (payout && isUnclear(payoutStage)) {
    return (
      <Page title="Send USDT">
        <Notice tone="warn" title="Your last payment is not confirmed yet" action={<LinkButton href={`#/activity/${payout.id}`}>Open it</LinkButton>}>
          Open it to see what you can do now. You can send again when it is clear what happened to it. This way nothing is ever paid twice.
        </Notice>
      </Page>
    );
  }
  if (payout) {
    return (
      <Page title="Send USDT">
        <div className={form.split}>
          <section className={`${form.panel} ${styles.wait}`}>
            <h2>A payment is still on its way</h2>
            <p>You can send again when it has arrived. This way nothing is ever paid twice.</p>
            <LinkButton href={`#/activity/${payout.id}`}>Follow it</LinkButton>
          </section>
          <HowTo text={HOW_TO_SEND} />
        </div>
      </Page>
    );
  }

  const change = (next: Partial<Draft>): void => {
    // While the fee is on its way, the form stays as it was sent.
    if (check.busy) return;
    setDraft({ ...draft, ...next });
    setErrors({});
    setRefused(null);
    check.clear();
  };

  const tooMuch = (amount: bigint | null): boolean => amount !== null && ready !== null && amount > ready;
  const amountError = tooMuch(refused) ? `${isHidden ? 'This is more than you have ready.' : `You have ${formatAmount(ready!, TYPED_DECIMALS)} USDT ready.`} Enter a smaller amount or send everything.` : errors.amount;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const amount = parseAmount(draft.amount);
    const more = !draft.all && amount.ok && tooMuch(amount.value) ? amount.value : null;
    const found = {
      wallet: problem ?? undefined,
      amount: draft.all || amount.ok ? undefined : AMOUNT[amount.problem],
    };
    setErrors(found);
    setRefused(more);
    const first = found.wallet ? 'wallet' : found.amount || more !== null ? 'amount' : null;
    if (first) (event.currentTarget.elements.namedItem(first) as HTMLElement).focus();
    else void check.run(draft.wallet, draft.all || !amount.ok ? 'all' : amount.value);
  }

  return (
    <Page title="Send USDT">
      <div className={`${form.column} ${form.wide}`}>
        <form className={`${form.panel} ${form.alone}`} onSubmit={submit} noValidate>
          <PayeePicker chosen={payee?.id} onPick={(wallet) => change({ wallet })} />
          <WalletField value={draft.wallet} error={errors.wallet} onValue={(wallet) => change({ wallet })} />
          <TextField
            name="amount" label="They receive" suffix="USDT" inputMode="decimal" autoComplete="off" placeholder="250.00" value={draft.amount} error={amountError}
            action={ready !== null && ready > 0n && <Button kind="inline" onClick={() => change({ amount: formatAmount(ready, TYPED_DECIMALS), all: true })}>Send everything</Button>}
            onChange={(event) => change({ amount: event.target.value, all: false })}
            hint={ready === null ? 'Checking your balance' : isHidden ? 'Your balance is hidden.' : `You have ${formatAmount(ready)} USDT.`}
          />
          <p role="status" className={styles.found}>{draft.all && 'Everything will be sent. The network fee comes out of it.'}</p>
          {check.error && <div role="alert"><Notice tone="danger">{check.error}</Notice></div>}
          <Button type="submit" wide busy={check.busy && 'Getting the fee'}>Check payment</Button>
        </form>
        <HowTo text={HOW_TO_SEND} />
      </div>
    </Page>
  );
}

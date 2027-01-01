import { type FormEvent, useState } from 'react';
import { formatAmount, TYPED_DECIMALS } from '../../core/money.ts';
import { type Hint, type Preview, ServiceError } from '../../core/service.ts';
import { FullAddress } from '../../ui/Address.tsx';
import { Button } from '../../ui/Button.tsx';
import { PasswordField } from '../../ui/Field.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Money } from '../../ui/Money.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { go } from '../route.ts';
import { nameOf } from '../payees.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { Page } from '../Shell.tsx';
import form from '../../ui/form.module.css';
import { DemoFill } from './DemoFill.tsx';
import { explain } from '../text.ts';
import { useAction } from '../use-action.ts';
import styles from './Review.module.css';

function hintText(hint: Hint): string {
  if (hint.kind === 'paid_before') return 'You have paid this wallet before. Anyone can see on the blockchain that these payments went to the same place.';
  return `${hint.clientName} paid you ${formatAmount(hint.amount)} USDT this week, so people could link the two payments. Another amount, or a few days in between, makes that harder.`;
}

export function Review({ preview, onBack }: { preview: Preview; onBack: () => void }) {
  const service = useService();
  const name = nameOf(useSnapshot().wallets, preview.wallet);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [startedElsewhere, setStartedElsewhere] = useState(false);
  // With "Send everything" the fee comes out of the amount, otherwise on top of it. The other figure is exact.
  const action = preview.all ? `Send everything, about ${formatAmount(preview.receives, 2, 'nearest')} USDT` : `Send ${formatAmount(preview.receives, TYPED_DECIMALS, 'nearest')} USDT`;

  const pay = useAction(async (payAnyway: boolean) => {
    try {
      const { id } = await service.pay(preview.id, { password, payAnyway });
      go(`activity/${id}`);
    } catch (error) {
      const code = error instanceof ServiceError ? error.code : null;
      if (code === 'maybe_paid_elsewhere') return setStartedElsewhere(true);
      if (code === 'password_wrong' || code === 'password_needed') return setPasswordError(explain(error));
      throw error;
    }
  });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void pay.run(startedElsewhere);
  };

  return (
    <Page title="Check before you send">
      <form className={form.split} onSubmit={submit} noValidate>
        <div className={form.panel}>
          <dl className={styles.facts}>
            <div className={styles.main}><dt>They receive{preview.all && ' (about)'}</dt><dd className={styles.big}><Money always value={preview.receives} unit rounding="nearest" exact={!preview.all} /></dd></div>
            <div><dt>To this wallet</dt>{name && <dd className={styles.name}>{name}</dd>}<dd className={styles.wallet}><FullAddress address={preview.wallet} /></dd>{preview.newWallet && <dd className={styles.compare}><Icon name="warn" />New for this browser. Compare the whole address with the one you were given.</dd>}</div>
            <div className={styles.pair}><dt>Network fee (about)</dt><dd><Money always value={preview.fee} unit rounding="nearest" /></dd></div>
            <div className={styles.pair}><dt>Leaves your balance{!preview.all && ' (about)'}</dt><dd><Money always value={preview.total} unit rounding="nearest" exact={preview.all} /></dd></div>
            <div className={styles.pair}><dt>Network</dt><dd>BNB Chain (BEP20)</dd></div>
          </dl>
          {preview.unchecked && <Notice tone="warn">This address was written without capital letters, so the app cannot detect a typing mistake. Compare every group.</Notice>}
          {preview.hints.map((hint) => <Notice key={hint.kind}>{hintText(hint)}</Notice>)}
        </div>

        <div className={form.panel}>
          {preview.newWallet && (
            <PasswordField
              name="password" label="Your password" hint="Asked for the first payment to a wallet." autoComplete="current-password" value={password} error={passwordError}
              action={<DemoFill what="password" onFill={(known) => { setPassword(known); setPasswordError(null); }} />}
              onChange={(event) => { setPassword(event.target.value); setPasswordError(null); }}
            />
          )}
          {startedElsewhere && (
            <div role="alert">
              <Notice tone="danger" title="This may already be on its way">
                A payment like this was started on another device, or before this browser was cleared, and could still go through. If you send now, the wallet may be paid twice.
              </Notice>
            </div>
          )}
          {pay.error && <div role="alert"><Notice tone="danger">{pay.error}</Notice></div>}
          <p className={styles.last}><Icon name="shield" />Signed in this browser, after one more check. A sent payment cannot be taken back.</p>
          <div className={styles.actions}>
            <Button type="submit" kind={startedElsewhere ? 'danger' : 'primary'} busy={pay.busy && 'Checking and signing'}>{startedElsewhere ? `${action} anyway` : action}</Button>
            <Button kind="secondary" disabled={pay.busy} onClick={onBack}>Go back</Button>
          </div>
        </div>
      </form>
    </Page>
  );
}

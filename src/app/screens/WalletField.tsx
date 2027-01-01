import { sameAddress, type WalletCheck } from '../../core/wallet-address.ts';
import { checkFor } from '../../core/wallets.ts';
import { AreaField } from '../../ui/Field.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { type Payee, payeesOf } from '../payees.ts';
import { useSnapshot } from '../service-context.ts';
import { walletProblem, when } from '../text.ts';
import { DemoFill } from './DemoFill.tsx';
import styles from './Send.module.css';

/** What is known about an address while somebody types it. The payee is found even when the address is refused. */
export function useWallet(input: string): { check: WalletCheck; problem: string | null; payee: Payee | undefined } {
  const snapshot = useSnapshot();
  const check = checkFor(snapshot, input);
  return { check, problem: walletProblem(check, snapshot), payee: payeesOf(snapshot).find(({ wallet }) => sameAddress(wallet, input.replace(/\s/g, ''))) };
}

function noteOn(isUnchecked: boolean, payee: Payee | undefined): string {
  const saved = payee?.name === undefined ? '' : `Saved as “${payee.name}”. `;
  if (payee?.paidAt !== undefined) return `${saved}You have paid this wallet before. Last payment: ${when(payee.paidAt)}.`;
  const typing = isUnchecked ? 'Complete, but written without capital letters, so a typing mistake cannot be found. ' : saved ? '' : 'No typing mistake found. ';
  return `${saved}${typing}This browser has not paid it before.`;
}

/** Asks for the address of a wallet, and says below it what the app has already found out, before anybody presses anything. */
export function WalletField({ value, error, onValue }: { value: string; error: string | null | undefined; onValue: (value: string) => void }) {
  const { check, payee } = useWallet(value);
  return (
    <>
      <AreaField
        name="wallet" address label="Wallet address" hint="A BNB Chain wallet (BEP20)" rows={2} value={value} error={error}
        action={<DemoFill what="wallet" onFill={onValue} />}
        onChange={(event) => onValue(event.target.value)}
      />
      <p role="status" className={styles.found}>{check.ok && <><Icon name={check.unchecked ? 'info' : 'check'} size={20} />{noteOn(check.unchecked, payee)}</>}</p>
    </>
  );
}

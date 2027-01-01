import { ShortAddress } from '../../ui/Address.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { listedPayees } from '../payees.ts';
import { useSnapshot } from '../service-context.ts';
import { initial, Mark } from './Entry.tsx';
import styles from './Send.module.css';

const SHOWN = 6;

/** Fills in a wallet with one press. It offers the ones used last, always in the order of the whole list, so that nobody presses the wrong one out of habit. */
export function PayeePicker({ chosen, onPick }: { /** The id of the one whose address is in the field. */ chosen: string | undefined; onPick: (wallet: string) => void }) {
  const payees = listedPayees(useSnapshot());
  const lastUsed = new Set(payees.toSorted((a, b) => b.usedAt - a.usedAt).slice(0, SHOWN));
  return (
    <div role="group" aria-labelledby="payees" className={styles.payees}>
      <div className={styles.head}><span id="payees">Wallets you pay</span>{payees.length > 0 ? <a href="#/wallets">All wallets</a> : <a href="#/wallets/new">Save a wallet</a>}</div>
      {payees.length === 0 ? <p>Save a wallet, and you can pick it here by its name.</p> : (
        <ul>
          {payees.filter((payee) => lastUsed.has(payee)).map(({ id, name, wallet }) => {
            const isChosen = id === chosen;
            return (
              <li key={id}>
                <button type="button" aria-pressed={isChosen} onClick={() => onPick(wallet)}>
                  <Mark>{isChosen || name === undefined ? <Icon name={isChosen ? 'check' : 'wallets'} size={20} /> : initial(name)}</Mark>
                  <span className={styles.name}>{name ?? <ShortAddress address={wallet} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

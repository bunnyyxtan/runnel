import { groups } from '../core/wallet-address.ts';
import styles from './Address.module.css';

/** The whole address in two rows of five groups, so that it can be compared piece by piece. */
export function FullAddress({ address }: { address: string }) {
  const [start = '', first = '', ...rest] = groups(address);
  return (
    <span className={styles.full}>
      <span className="visually-hidden">{address}</span>
      <span aria-hidden="true" className={styles.groups}>{[start + first, ...rest].map((group, i) => <span key={i}>{group}</span>)}</span>
    </span>
  );
}

/** Only for recognising a line in a list. Never for checking a payment. */
export const ShortAddress = ({ address }: { address: string }) => <span className={styles.short}>{address.slice(0, 6)}…{address.slice(-4)}</span>;

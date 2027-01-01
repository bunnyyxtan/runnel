import type { ReactNode } from 'react';
import { Icon } from '../../ui/Icon.tsx';
import styles from './lists.module.css';

export const Mark = ({ children }: { children: ReactNode }) => <span className={styles.mark} aria-hidden="true">{children}</span>;
export const initial = (name: string): string | undefined => [...name][0]?.toUpperCase();

interface EntryProps {
  href: string;
  mark: ReactNode;
  name: ReactNode;
  detail: ReactNode;
  button?: ReactNode;
  /** Only in a table: the last payment, and the sum. */
  cells?: { last: ReactNode; sum: ReactNode };
}
/** A client or a wallet in a list. The whole line leads to its page, and the button lies above that link. */
export const Entry = ({ href, mark, name, detail, button, cells }: EntryProps) => (
  <li className={`${styles.row} ${styles.entry}`}>
    <Mark>{mark}</Mark>
    <span className={styles.words}><a href={href}><strong>{name}</strong></a><span className={styles.detail}>{detail}</span></span>
    {button}
    {cells && <><span className={styles.extra}>{cells.last}</span><span className={styles.end}>{cells.sum}</span><Icon name="next" size={18} /></>}
  </li>
);

/** Columns where the card has room for them. */
export const Table = ({ columns, children }: { columns: readonly string[]; children: ReactNode }) => (
  <div className={styles.table}>
    <p className={styles.columns} aria-hidden="true">{columns.map((name) => <span key={name}>{name}</span>)}</p>
    <ul className={styles.list}>{children}</ul>
  </div>
);

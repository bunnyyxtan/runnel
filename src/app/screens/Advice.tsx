import { Icon } from '../../ui/Icon.tsx';
import form from '../../ui/form.module.css';
import styles from './Advice.module.css';

export interface Point { readonly name: string; readonly detail: string; readonly isOpen?: boolean }
/** Short facts. `marked`: each with a tick, or with a warning for something that is still to do. */
export const Points = ({ points, marked = false }: { points: readonly Point[]; marked?: boolean }) => (
  <ul className={styles.points}>
    {points.map(({ name, detail, isOpen }) => (
      <li key={name} className={isOpen ? styles.open : undefined}>{marked && <span aria-hidden="true"><Icon name={isOpen ? 'warn' : 'check'} size={18} /></span>}<p><strong>{name}</strong>{detail}</p></li>
    ))}
  </ul>
);
/** Beside a page that has little on it, where a wide window has room. */
export const Advice = ({ title, points }: { title: string; points: readonly Point[] }) => (
  <section className={`${form.panel} ${form.beside}`} aria-labelledby="advice"><h2 id="advice">{title}</h2><Points points={points} /></section>
);

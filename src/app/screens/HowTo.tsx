import form from '../../ui/form.module.css';
import type { HowToText } from '../text.ts';
import styles from './HowTo.module.css';

/** What to do, step by step. It stands beside a page that has little on it yet, on wide windows only. */
export const HowTo = ({ text: { title, steps } }: { text: HowToText }) => (
  <section className={`${form.panel} ${form.beside}`} aria-labelledby="how-to">
    <h2 id="how-to">{title}</h2>
    <ol className={styles.steps}>
      {steps.map(([name, detail], i) => (
        <li key={name}>
          <span className={styles.number} aria-hidden="true">{i + 1}</span>
          <span className={styles.words}><strong>{name}</strong><span>{detail}</span></span>
        </li>
      ))}
    </ol>
  </section>
);

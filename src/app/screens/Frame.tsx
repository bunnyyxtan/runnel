import type { ReactNode } from 'react';
import { BRAND } from '../../brand.ts';
import { Join } from '../../ui/Join.tsx';
import { type Back, Page } from '../Shell.tsx';
import styles from './Frame.module.css';

/** The frame for everything that happens before the account is open: one thing at a time, on wide windows beside the picture of the idea. */
export function Frame({ title, back, children }: { title: string; back?: Back; children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <header className={styles.top}><a href="/"><img src="/icon.svg" alt="" width="32" height="32" />{BRAND}</a></header>
      <main className={styles.main}>
        <Page title={title} back={back}>
          <div className={styles.panel}>{children}</div>
        </Page>
      </main>
      <div className={styles.picture}><Join wet /></div>
    </div>
  );
}

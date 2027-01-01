import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { BRAND } from '../brand.ts';
import type { Service } from '../core/service.ts';
import { Button } from '../ui/Button.tsx';
import { useFlag } from '../ui/flag.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { lockIsNear } from './auto-lock.ts';
import { go, useRoute } from './route.ts';
import { useService } from './service-context.ts';
import styles from './Shell.module.css';

/** `isWide`: only in the menu of large windows. The bar at the bottom of small ones has room for five, and there the way leads through another page. */
const PLACES: readonly { path: string; name: string; icon: IconName; isWide?: boolean }[] = [
  { path: '', name: 'Home', icon: 'home' },
  { path: 'clients', name: 'Clients', icon: 'clients' },
  { path: 'send', name: 'Send', icon: 'send' },
  { path: 'wallets', name: 'Wallets', icon: 'wallets', isWide: true },
  { path: 'activity', name: 'Activity', icon: 'activity' },
  { path: 'account', name: 'Account', icon: 'account' },
];

/** Whoever locks on purpose starts on the first page next time. The automatic lock keeps the place. */
export function lockUp(service: Service): void {
  go('');
  void service.lock();
}

/** Nobody has used the app for a while. Any touch or key keeps it open, the button is there for people who look for one. */
function LockWarning() {
  const isNear = useFlag(lockIsNear);
  return (
    <div role="status" className={styles.warning}>
      {isNear && <p><Icon name="lock" />The app locks itself in a few seconds, because nobody is using it. <Button kind="secondary">Stay open</Button></p>}
    </div>
  );
}

/** Brand, navigation and the lock button around every page of the open account. The button is at the top on small windows and at the end of the menu on large ones, one of them at a time. */
export function Shell({ children }: { children: ReactNode }) {
  const service = useService();
  const [first = '', detail = ''] = useRoute();
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <a href="#main" className={styles.skip} onClick={(event) => { event.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
        <a href="#/" className={styles.brand}><img src="/icon.svg" alt="" width="32" height="32" />{BRAND}</a>
        <Button kind="quiet" icon="lock" onClick={() => lockUp(service)}>Lock</Button>
      </header>
      <nav className={styles.nav} aria-label="Main">
        {PLACES.map(({ path, name, icon, isWide }) => (
          <a key={path} href={`#/${path}`} className={isWide ? styles.wide : undefined} aria-current={first === path ? 'page' : undefined}>
            <Icon name={icon} size={24} />{name}
          </a>
        ))}
      </nav>
      <nav className={styles.foot} aria-label="More">
        {/* In a new tab, because leaving this page locks the app. */}
        <a href="/#questions" target="_blank" rel="noopener"><Icon name="help" size={24} />Help<span className="visually-hidden"> (opens in a new tab)</span></a>
        <button type="button" onClick={() => lockUp(service)}><Icon name="lock" size={24} />Lock</button>
      </nav>
      <main id="main" tabIndex={-1} className={styles.main}><div key={`${first}/${detail}`} className={styles.page}>{children}</div></main>
      <LockWarning />
    </div>
  );
}

/** Names the page and gives its heading the focus, which tells screen readers that a new page has opened. */
export function usePageHeading(title: string): RefObject<HTMLHeadingElement | null> {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | ${BRAND}`;
    scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [title]);
  return heading;
}

/** For something that replaces what had the focus: as a `ref` it takes the focus once, when it appears. */
export const takeFocus = (element: HTMLElement | null): void => element?.focus();

/** `isNarrow`: only where the page is not in the menu. */
export type Back = { name: string; isNarrow?: boolean } & ({ href: string } | { onClick: () => void });

function BackLink({ back }: { back: Back }) {
  const content = <><Icon name="back" size={20} />{back.name}</>;
  const look = `${styles.back} ${back.isNarrow ? styles.narrow : ''}`;
  return 'href' in back ? <a href={back.href} className={look}>{content}</a> : <button type="button" onClick={back.onClick} className={look}>{content}</button>;
}

/** `action`: something small that changes what the heading says. */
export function Page({ title, back, action, children }: { title: string; back?: Back | undefined; action?: ReactNode; children: ReactNode }) {
  const heading = usePageHeading(title);
  return (
    <div>
      {back && <BackLink back={back} />}
      <div className={styles.title}><h1 ref={heading} tabIndex={-1}>{title}</h1>{action}</div>
      {children}
    </div>
  );
}

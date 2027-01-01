import { type FormEvent, useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { PasswordField } from '../../ui/Field.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Notice } from '../../ui/Notice.tsx';
import form from '../../ui/form.module.css';
import { useDemo } from '../demo-context.ts';
import { go } from '../route.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { Page, takeFocus } from '../Shell.tsx';
import { useAction } from '../use-action.ts';
import styles from './Account.module.css';
import { Advice, type Point, Points } from './Advice.tsx';
import { DemoFill } from './DemoFill.tsx';
import { NewPassword } from './NewPassword.tsx';
import { WordList, Words } from './Words.tsx';

const ACCOUNT = { href: '#/account', name: 'Account' };

/** Asks for the password before something sensitive. */
function PasswordGate({ onSubmit, action, busy, danger = false }: { onSubmit: (password: string) => Promise<void>; action: string; busy: string; danger?: boolean }) {
  const [password, setPassword] = useState('');
  const check = useAction(() => onSubmit(password));
  const submit = (event: FormEvent): void => { event.preventDefault(); void check.run(); };
  return (
    <form className={form.stack} noValidate onSubmit={submit}>
      <PasswordField
        name="password" label="Your password" autoComplete="current-password" value={password} error={check.error}
        action={<DemoFill what="password" onFill={(known) => { setPassword(known); check.clear(); }} />}
        onChange={(event) => { setPassword(event.target.value); check.clear(); }}
      />
      <Button type="submit" wide kind={danger ? 'danger' : 'primary'} busy={check.busy && busy}>{action}</Button>
    </form>
  );
}

const ABOUT_WORDS: readonly Point[] = [
  { name: 'On paper', detail: 'Not as a photo or in a file. Those can be copied without you noticing.' },
  { name: 'In a safe place', detail: 'Where you find them again and nobody else looks.' },
  { name: 'Never on a website', detail: 'You need them only to get your account back in this app.' },
];
const ABOUT_PASSWORDS: readonly Point[] = [
  { name: 'Long is better than complicated', detail: 'A few words that do not belong together are easy to remember and hard to guess.' },
  { name: 'Only for this app', detail: 'A password you use elsewhere can be stolen there.' },
  { name: 'Nobody can reset it', detail: 'If you forget it, your 12 words let you set a new one.' },
];
const AFTER_REMOVING: readonly Point[] = [
  { name: 'Your money stays where it is', detail: 'It is in your account in NEAR Intents, not in this browser.' },
  { name: 'This browser forgets', detail: 'The keys and all names you gave are deleted here.' },
  { name: 'Your 12 words bring you back', detail: 'In this browser or on any other device.' },
];

function Protection() {
  const isDemo = useDemo() !== null;
  const { wordsChecked } = useSnapshot();
  return (
    <section className={form.panel} aria-labelledby="safety">
      <h2 id="safety">How your money is protected</h2>
      <Points
        marked
        points={[
          wordsChecked ? { name: '12 words written down', detail: 'They bring your account back on any device.' } : { name: '12 words not written down yet', detail: 'Without them your money is lost if this device is lost.', isOpen: true },
          { name: 'Keys only in this browser', detail: 'Stored encrypted with your password. We never receive them.' },
          { name: 'Only your keys can send', detail: 'Your balance is in your own account in NEAR Intents, the payment network behind this app.' },
          { name: 'Checked before it is signed', detail: 'The app compares the wallet and the amount with the record NEAR Intents shows for the payment.' },
          { name: isDemo ? 'The real app locks itself' : 'Locks itself', detail: 'After 5 minutes without use.' },
        ]}
      />
      <p className={form.quiet}>No outside firm has checked this app yet, so start with a small amount. <a href="/#safety">What you still have to trust</a></p>
    </section>
  );
}

export function WordsPage() {
  const service = useService();
  const { wordsChecked } = useSnapshot();
  const [words, setWords] = useState<string | null>(null);
  return (
    <Page title={wordsChecked ? 'Your 12 words' : 'Write down your 12 words'} back={ACCOUNT}>
      <div className={`${form.column} ${form.wide}`}>
        <div className={`${form.panel} ${form.alone}`}>
          {!words && (
            <>
              <Notice tone="warn">Make sure nobody is looking at your screen, and that you are not sharing it.</Notice>
              <PasswordGate action="Show my words" busy="Checking your password" onSubmit={async (password) => setWords(await service.revealWords(password))} />
            </>
          )}
          {words && !wordsChecked && <Words words={words} onDone={async () => { await service.wordsWereChecked(); go(''); }} />}
          {words && wordsChecked && (
            <>
              <WordList ref={takeFocus} words={words} />
              <Notice tone="warn" title="Only for you">Whoever has these words can take your money. We never ask for them.</Notice>
              <Button wide onClick={() => go('account')}>Hide the words</Button>
            </>
          )}
        </div>
        <Advice title="Keep them safe" points={ABOUT_WORDS} />
      </div>
    </Page>
  );
}

export function PasswordPage() {
  const service = useService();
  const [old, setOld] = useState('');
  const [isDone, setDone] = useState(false);
  return (
    <Page title="Change your password" back={ACCOUNT}>
      <div className={`${form.column} ${form.wide}`}>
        <div className={`${form.panel} ${form.alone}`}>
          {isDone ? (
            <>
              <div ref={takeFocus} tabIndex={-1}><Notice tone="good" title="Password changed">From now on this browser opens your account with the new password.</Notice></div>
              <Button wide onClick={() => go('account')}>Done</Button>
            </>
          ) : (
            <NewPassword action="Change password" busy="Saving" onSubmit={async (next) => { await service.changePassword(old, next); setDone(true); }}>
              <PasswordField name="old" label="Current password" autoComplete="current-password" value={old} action={<DemoFill what="password" onFill={setOld} />} onChange={(event) => setOld(event.target.value)} />
            </NewPassword>
          )}
        </div>
        <Advice title="A good password" points={ABOUT_PASSWORDS} />
      </div>
    </Page>
  );
}

export function RemovePage() {
  const service = useService();
  const { wordsChecked } = useSnapshot();
  return (
    <Page title="Remove from this browser" back={ACCOUNT}>
      <div className={`${form.column} ${form.wide}`}>
        <div className={`${form.panel} ${form.alone}`}>
          <Points points={AFTER_REMOVING} />
          {wordsChecked
            ? <PasswordGate danger action="Remove my account from here" busy="Removing" onSubmit={async (password) => { await service.removeFromDevice(password); go(''); }} />
            : <Notice tone="danger" title="Write down your 12 words first" action={<Button onClick={() => go('account/words')}>Write them down</Button>}>Without them you would lose your money.</Notice>}
        </div>
      </div>
    </Page>
  );
}

export function AccountPage() {
  const links = [
    { path: 'account/words', icon: 'words', name: 'Your 12 words', detail: 'The only way back if you lose this device' },
    { path: 'account/password', icon: 'lock', name: 'Change your password', detail: 'It opens your account in this browser' },
    { path: 'account/remove', icon: 'remove', name: 'Remove from this browser', detail: 'For a shared or old device' },
  ] as const;
  return (
    <Page title="Account">
      <div className={form.split}>
        <div className={form.column}>
          <ul className={`${form.panel} ${styles.links}`}>
            {links.map(({ path, icon, name, detail }) => (
              <li key={path}><a href={`#/${path}`}><Icon name={icon} /><span><strong>{name}</strong><span>{detail}</span></span><Icon name="next" size={18} /></a></li>
            ))}
          </ul>
          <p className={styles.more}><a href="#/wallets" className={styles.help}>Wallets</a><a href="/#questions" className={styles.help}>Help</a><a href="/#who-sees-what">Who can see what</a><a href="/terms/">Terms</a><a href="/privacy/">Privacy</a></p>
        </div>
        <Protection />
      </div>
    </Page>
  );
}

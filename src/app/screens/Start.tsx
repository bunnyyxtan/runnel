import { type ReactNode, useEffect, useState } from 'react';
import { BRAND } from '../../brand.ts';
import { Button } from '../../ui/Button.tsx';
import { AreaField, PasswordField } from '../../ui/Field.tsx';
import { useFlag } from '../../ui/flag.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Notice } from '../../ui/Notice.tsx';
import form from '../../ui/form.module.css';
import { useService } from '../service-context.ts';
import { explain } from '../text.ts';
import { IDLE_LIMIT_MS, lockedItself } from '../auto-lock.ts';
import { useAction } from '../use-action.ts';
import { useDemo } from '../demo-context.ts';
import { DemoFill } from './DemoFill.tsx';
import { Frame } from './Frame.tsx';
import { NewPassword } from './NewPassword.tsx';
import { wordsText } from './words-text.ts';
import styles from './Start.module.css';

/** The 12 words and a new password. Used for restoring an account and for a forgotten password. */
function WordsAndPassword({ onSubmit, action, children }: { onSubmit: (words: string, password: string) => Promise<string | null>; action: string; children: ReactNode }) {
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // No account is open here, so the lock has nothing to close. The typed words must not stay on the screen either.
  useEffect(() => {
    if (!words) return;
    const timer = setTimeout(() => { setWords(''); setProblem('Your words were removed after 5 minutes, so that nobody else can read them. Enter them again.'); }, IDLE_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [words]);
  return (
    <NewPassword action={action} busy="Opening your account" onSubmit={async (password) => setProblem(await onSubmit(words, password))}>
      {children}
      <AreaField name="words" label="Your 12 words" hint="In the order you wrote them down, with spaces between them." rows={3} value={words} error={problem} onChange={(event) => { setWords(event.target.value); setProblem(null); }} />
    </NewPassword>
  );
}

/** Nothing is stored in this browser yet. */
export function Welcome({ onWords }: { onWords: (words: string) => void }) {
  const service = useService();
  const isDemo = useDemo() !== null;
  const [step, setStep] = useState<'choose' | 'create' | 'restore'>('choose');
  const back = { name: 'Back', onClick: () => setStep('choose') };

  if (step === 'create') {
    return (
      <Frame title="Choose a password" back={back}>
        <p>It opens your account in this browser. Nobody can reset it, not even us. If you forget it, the 12 words on the next page let you set a new one.</p>
        <NewPassword action="Continue" busy="Creating your account" onSubmit={async (password) => onWords(await service.create(password))} />
      </Frame>
    );
  }
  if (step === 'restore') {
    return (
      <Frame title="Restore your account" back={back}>
        <WordsAndPassword action="Restore my account" onSubmit={async (words, password) => {
          const problem = await service.restore(words, password);
          return problem && wordsText(problem);
        }}>
          <Notice>Check the address at the top of your browser first. Enter your words only in this app.</Notice>
        </WordsAndPassword>
      </Frame>
    );
  }
  return (
    <Frame title="A separate address for every client">
      <p>Give each client their own address for payments in USDT. All the money lands in one balance that you can send from.</p>
      <ul className={styles.points}>
        <li><Icon name="lock" />Made in this browser. Only you hold the keys.</li>
        <li><Icon name="shield" />Every payment is checked before you sign it.</li>
        <li><Icon name="check" />No email and no sign-up.</li>
      </ul>
      <Button wide onClick={() => setStep('create')}>Create an account</Button>
      <Button kind="secondary" wide onClick={() => setStep('restore')}>I have 12 words</Button>
      {!isDemo && <p>Want to look around first? <a href="/demo/">Try {BRAND} with pretend money</a></p>}
      <p className={form.quiet}>By creating an account you accept the <a href="/terms/">terms</a>. The <a href="/privacy/">privacy notice</a> says what is stored where.</p>
    </Frame>
  );
}

/** An account is stored here and waits for its password. */
export function Unlock() {
  const service = useService();
  const [password, setPassword] = useState('');
  const [isReset, setReset] = useState(false);
  const isByItself = useFlag(lockedItself);
  const unlock = useAction(async () => {
    if (!(await service.unlock(password))) throw new WrongPassword();
  });

  if (isReset) {
    return (
      <Frame title="Set a new password" back={{ name: 'Back', onClick: () => setReset(false) }}>
        <WordsAndPassword action="Set the new password" onSubmit={async (words, next) => {
          const problem = await service.resetPassword(words, next);
          return problem && wordsText(problem);
        }}>
          <p>Your 12 words prove that this account is yours. Your clients and payments stay as they are.</p>
        </WordsAndPassword>
      </Frame>
    );
  }
  return (
    <Frame title="Unlock your account">
      {isByItself && <Notice>The app locked itself because nobody used it for 5 minutes.</Notice>}
      <form className={form.stack} noValidate onSubmit={(event) => { event.preventDefault(); void unlock.run(); }}>
        <PasswordField
          name="password" label="Password" autoComplete="current-password" value={password} error={unlock.error}
          action={<DemoFill what="password" onFill={(known) => { setPassword(known); unlock.clear(); }} />}
          onChange={(event) => { setPassword(event.target.value); unlock.clear(); }}
        />
        <Button type="submit" wide busy={unlock.busy && 'Unlocking'}>Unlock</Button>
        <Button kind="quiet" onClick={() => setReset(true)}>I forgot my password</Button>
        <p className={form.quiet}>Your account is stored in this browser, encrypted with your password.</p>
      </form>
    </Frame>
  );
}

class WrongPassword extends Error {
  override name = 'ServiceError';
  readonly code = 'password_wrong';
}

export function OtherTab({ takeOver }: { takeOver: () => Promise<boolean> }) {
  const [isStuck, setStuck] = useState(false);
  const take = useAction(async () => setStuck(!(await takeOver())));
  return (
    <Frame title="Open in another tab">
      <p>To protect your money, {BRAND} works in one tab at a time. If you use this tab, the other one locks itself.</p>
      <div role="status">{isStuck && <Notice tone="warn">The other tab is still finishing something. Wait a few seconds and try again, or close it.</Notice>}</div>
      <Button wide busy={take.busy && 'Waiting for the other tab'} onClick={() => void take.run()}>Use this tab</Button>
    </Frame>
  );
}

export function CannotStart({ error }: { error: unknown }) {
  return (
    <Frame title="This browser cannot save your account">
      <p>{explain(error)}</p>
      <p>Private windows often block saving. Open this page in a normal window of an up-to-date browser.</p>
      <Button wide onClick={() => location.reload()}>Try again</Button>
    </Frame>
  );
}

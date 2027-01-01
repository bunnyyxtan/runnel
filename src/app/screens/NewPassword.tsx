import { type ReactNode, useState } from 'react';
import { passwordProblem } from '../../core/vault.ts';
import { Button } from '../../ui/Button.tsx';
import { PasswordField } from '../../ui/Field.tsx';
import { Notice } from '../../ui/Notice.tsx';
import form from '../../ui/form.module.css';
import { useAction } from '../use-action.ts';

const PROBLEM = { short: 'Use at least 10 characters.', common: 'This password is easy to guess. Use a few words that do not belong together.' } as const;

interface NewPasswordProps {
  /** Runs once the password is good enough. */
  onSubmit: (password: string) => Promise<void>;
  action: string;
  busy: string;
  /** Fields above the password. */
  children?: ReactNode;
}
/** One password field with the rules that matter. It can be shown, so nobody has to type it twice. */
export function NewPassword({ onSubmit, action, busy, children }: NewPasswordProps) {
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAction(onSubmit);
  return (
    <form
      className={form.stack} noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const found = passwordProblem(password);
        setProblem(found && PROBLEM[found]);
        if (found) (event.currentTarget.elements.namedItem('password') as HTMLElement).focus();
        else void save.run(password);
      }}
    >
      {children}
      <PasswordField name="password" label="New password" hint="At least 10 characters. A few words in a row are easy to remember." autoComplete="new-password" value={password} error={problem} onChange={(event) => { setPassword(event.target.value); setProblem(null); save.clear(); }} />
      {save.error && <div role="alert"><Notice tone="danger">{save.error}</Notice></div>}
      <Button type="submit" wide busy={save.busy && busy}>{action}</Button>
    </form>
  );
}

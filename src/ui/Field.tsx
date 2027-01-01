import { type ComponentProps, type ReactNode, useId, useState } from 'react';
import { Icon } from './Icon.tsx';
import styles from './Field.module.css';

interface Common {
  label: string;
  hint?: ReactNode;
  /** Something that fills in the field. Stands at the end of the line with its name. */
  action?: ReactNode;
  error?: string | null | undefined;
}
interface Ids {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

function Frame({ label, hint, action, error, children }: Common & { children: (ids: Ids) => ReactNode }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={styles.field}>
      <div className={styles.head}><label htmlFor={id} className={styles.label}>{label}</label>{action}</div>
      {hint && <div id={`${id}-hint`} className={styles.hint}>{hint}</div>}
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      <div role="alert">{error && <p id={`${id}-error`} className={styles.error}><Icon name="warn" size={20} />{error}</p>}</div>
    </div>
  );
}

export function TextField({ label, hint, action, error, suffix, ...input }: Common & { suffix?: string } & Omit<ComponentProps<'input'>, 'id' | 'className'>) {
  return (
    <Frame {...{ label, hint, action, error }}>
      {(ids) => (
        <div className={styles.box}>
          <input {...input} {...ids} className={styles.input} />
          {suffix && <span className={styles.suffix}>{suffix}</span>}
        </div>
      )}
    </Frame>
  );
}

export function AreaField({ label, hint, action, error, address, ...area }: Common & { address?: boolean } & Omit<ComponentProps<'textarea'>, 'id' | 'className'>) {
  return (
    <Frame {...{ label, hint, action, error }}>
      {(ids) => (
        <div className={styles.box}>
          <textarea autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" {...area} {...ids} className={`${styles.input} ${styles.area} ${address ? styles.address : ''}`} />
        </div>
      )}
    </Frame>
  );
}

export function PasswordField({ label, hint, action, error, ...input }: Common & Omit<ComponentProps<'input'>, 'id' | 'className' | 'type'>) {
  const [isShown, setShown] = useState(false);
  return (
    <Frame {...{ label, hint, action, error }}>
      {(ids) => (
        <div className={styles.box}>
          <input autoCapitalize="off" autoCorrect="off" spellCheck={false} {...input} {...ids} type={isShown ? 'text' : 'password'} className={styles.input} />
          <button type="button" className={styles.show} aria-pressed={isShown} onClick={() => setShown(!isShown)}>
            {isShown ? 'Hide' : 'Show'}<span className="visually-hidden"> password</span>
          </button>
        </div>
      )}
    </Frame>
  );
}

import type { ComponentProps, ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import styles from './Button.module.css';

/** `inline` stands in a line of text, for example beside the name of a field. */
type Kind = 'primary' | 'secondary' | 'quiet' | 'danger' | 'inline';
interface Look {
  kind?: Kind;
  icon?: IconName;
  wide?: boolean;
}
const looks = ({ kind = 'primary', wide }: Look): string => [styles.button, styles[kind], wide && styles.wide].filter(Boolean).join(' ');

interface ButtonProps extends Look, Omit<ComponentProps<'button'>, 'className'> {
  /** While this text is set, the button shows it and does nothing. */
  busy?: string | false;
  children: ReactNode;
}
export function Button({ kind, icon, wide, busy, children, onClick, type = 'button', ...rest }: ButtonProps) {
  return (
    <button {...rest} type={type} className={looks({ kind, wide } as Look)} aria-disabled={busy ? true : undefined} onClick={(event) => (busy ? event.preventDefault() : onClick?.(event))}>
      {busy ? <span className={styles.spinner} aria-hidden="true" /> : icon && <Icon name={icon} />}
      {busy || children}
    </button>
  );
}

interface LinkButtonProps extends Look {
  href: string;
  children: ReactNode;
}
export function LinkButton({ href, icon, children, ...look }: LinkButtonProps) {
  return (
    <a href={href} className={looks(look)}>
      {icon && <Icon name={icon} />}
      {children}
    </a>
  );
}

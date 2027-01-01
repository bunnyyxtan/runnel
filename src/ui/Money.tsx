import { formatAmount, TYPED_DECIMALS } from '../core/money.ts';
import { amountsHidden, useFlag } from './flag.ts';
import styles from './Money.module.css';

const SIGNS = { plus: '+', minus: '\u2212' } as const;

/** In place of a figure while the owner hides them. Always as wide, so that it does not give away the size. */
export const Hidden = () => <><span aria-hidden="true">•••••</span><span className="visually-hidden">Amount hidden</span></>;

interface MoneyProps {
  value: bigint;
  sign?: 'plus' | 'minus' | undefined;
  unit?: boolean;
  rounding?: 'down' | 'nearest';
  /** Shows every digit that can be typed. */
  exact?: boolean;
  /** Where somebody decides about a payment, its figures are never hidden. */
  always?: boolean;
}
/** Balances round down, so the app never shows money that is not there. */
export function Money({ value, sign, unit = false, rounding = 'down', exact = false, always = false }: MoneyProps) {
  const isHidden = useFlag(amountsHidden) && !always;
  return (
    <span className={styles.money}>
      {isHidden ? <Hidden /> : <>{sign && SIGNS[sign]}{exact ? formatAmount(value, TYPED_DECIMALS, 'nearest') : formatAmount(value, 2, rounding)}</>}
      <span className={unit ? undefined : 'visually-hidden'}> USDT</span>
    </span>
  );
}

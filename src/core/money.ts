/** USDT on BNB Chain has 18 decimals. Amounts are always whole numbers of the smallest unit. */
export const DECIMALS = 18;
export const UNIT = 10n ** BigInt(DECIMALS);

export const sum = (amounts: readonly (string | bigint)[]): bigint => amounts.reduce<bigint>((total, amount) => total + BigInt(amount), 0n);

export const TYPED_DECIMALS = 6;
const MAX_WHOLE_DIGITS = 12;

export type AmountProblem = 'empty' | 'unreadable' | 'ambiguous' | 'decimals' | 'zero' | 'large';
export type ParsedAmount = { ok: true; value: bigint } | { ok: false; problem: AmountProblem };

const fail = (problem: AmountProblem): ParsedAmount => ({ ok: false, problem });

/** Turns "1,250.50", "1.250,50", "250,5" into 1250.50 or 250.5. "1,250" and "1.250" could mean either, so they are refused. */
function normalise(text: string): string | AmountProblem {
  if (/^\d{1,3}(,\d{3})+\.\d+$|^\d{1,3}(,\d{3}){2,}$/.test(text)) return text.replaceAll(',', '');
  if (/^\d{1,3}(\.\d{3})+,\d+$|^\d{1,3}(\.\d{3}){2,}$/.test(text)) return text.replaceAll('.', '').replace(',', '.');
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(text)) return 'ambiguous';
  if (/^\d+,\d+$/.test(text)) return text.replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(text) ? text : 'unreadable';
}

export function parseAmount(input: string): ParsedAmount {
  const text = input.replace(/\s/g, '');
  if (!text) return fail('empty');
  const plain = normalise(text);
  if (plain === 'ambiguous' || plain === 'unreadable') return fail(plain);
  const [whole = '', fraction = ''] = plain.split('.');
  if (fraction.length > TYPED_DECIMALS) return fail('decimals');
  if (whole.replace(/^0+/, '').length > MAX_WHOLE_DIGITS) return fail('large');
  const value = BigInt(whole || '0') * UNIT + BigInt(fraction.padEnd(DECIMALS, '0'));
  return value === 0n ? fail('zero') : { ok: true, value };
}

/** Balances round down, so the app never shows money that is not there. Fees may use 'nearest'. */
export function formatAmount(value: bigint, maxDecimals = 2, rounding: 'down' | 'nearest' = 'down'): string {
  const step = 10n ** BigInt(DECIMALS - maxDecimals);
  const steps = (value + (rounding === 'nearest' ? step / 2n : 0n)) / step;
  const digits = steps.toString().padStart(maxDecimals + 1, '0');
  const whole = digits.slice(0, -maxDecimals).replace(/\B(?=(\d{3})+$)/g, ',');
  const fraction = digits.slice(-maxDecimals).replace(/0+$/, '').padEnd(2, '0');
  return `${whole}.${fraction}`;
}

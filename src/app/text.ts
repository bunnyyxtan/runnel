import type { AmountProblem } from '../core/money.ts';
import type { MoveState } from '../core/moves.ts';
import type { NearProblem } from '../core/near.ts';
import type { ServiceProblem, Snapshot } from '../core/service.ts';
import { sameAddress, type WalletCheck, type WalletProblem } from '../core/wallet-address.ts';
import { nameOf } from './payees.ts';

const TRY_AGAIN = 'Nothing was sent. Try again in a minute.';
const SERVICE: Record<ServiceProblem, string> = {
  locked: 'The app was locked, and nothing was sent. Unlock it and try again.',
  account_exists: 'This browser already holds an account. Unlock it instead.',
  already_open: 'The account is already open.',
  other_account: 'These words belong to a different account than the one in this browser.',
  words_not_checked: 'Write down your 12 words first. They are the only way back to your money.',
  search_needed: 'Wait until your clients have been found, then try again.',
  name_empty: 'Enter a name.',
  name_taken: 'You already use this name. Choose another one.',
  password_weak: 'Choose a longer password that is hard to guess.',
  money_moving: 'Money is still on its way inside your account. Try again when it has arrived.',
  password_needed: 'Enter your password.',
  password_wrong: 'This password does not open the account. Check capital letters and try again.',
  wallet_refused: 'This wallet cannot receive the payment. Check the address.',
  wallet_saved: 'You have already saved this wallet.',
  not_enough: 'This is more than you have, including the fee. Enter a smaller amount or send everything.',
  fee_too_high: `The network fee is unusually high right now. ${TRY_AGAIN}`,
  preview_old: 'The figures are too old. Check the payment once more.',
  payout_open: 'Another payment is still on its way. You can send again when it has arrived.',
  payout_running_elsewhere: 'A payment from another device is still on its way. You can send again when it has arrived.',
  maybe_paid_elsewhere: 'A payment like this was started on another device.',
  paid_elsewhere: 'Another payment like this was started, on another device or by an earlier try in this browser. This one was not sent again, so that nothing is paid twice.',
  retry_closed: 'The time for trying again is over, and nothing was sent again.',
  retry_uncovered: 'Your balance does not cover this payment any more, so nothing was sent again. The payment may already be on its way.',
};
const NEAR: Record<NearProblem, string> = {
  no_connection: 'No connection. Check your internet and try again.',
  refused: `The payment network gave an answer that does not fit. ${TRY_AGAIN}`,
  unavailable: `The payment network is not available. ${TRY_AGAIN}`,
  amount_too_low: 'This amount is too small to send. Enter a larger one.',
  wallet_refused: 'This wallet cannot receive the payment. Check the address.',
  session_expired: `The connection ran out. ${TRY_AGAIN}`,
  rate_limited: 'Too many requests from your network. Wait one minute and try again.',
  not_allowed_here: 'This service is not available in your country or region.',
  bad_request: `This request was not accepted. ${TRY_AGAIN}`,
  address_unsound: 'The new address was not made the way this app asks for, so it will not be used. Try again to get another one.',
  quote_missing: `The payment network did not confirm in time. ${TRY_AGAIN}`,
};
/** The security checks said no. The reason is for support, the sentence is for the owner. */
const refusal = (code: string): string => `Stopped for your safety: the payment details that came back did not match what you confirmed. Nothing was sent. (Reason: ${code})`;

export function explain(error: unknown): string {
  if (!(error instanceof Error)) return 'This did not work. Try again.';
  if (error.name === 'CheckError') return refusal((error as Error & { code: string }).code);
  const { code, problem } = error as Error & { code?: ServiceProblem; problem?: NearProblem };
  if (error.name === 'ServiceError' && code) return SERVICE[code];
  if (error.name === 'NearError' && problem) return NEAR[problem];
  return 'This browser could not save or read its data. Close other tabs of this app and try again.';
}

export const AMOUNT: Record<AmountProblem, string> = {
  empty: 'Enter an amount.',
  zero: 'Enter an amount above zero.',
  unreadable: 'Enter the amount in numbers, for example 250 or 99.50.',
  ambiguous: 'This can mean a thousand or a small amount. Write 1250 or 1.25.',
  decimals: 'Use at most 6 digits after the point.',
  large: 'This amount is too large. Check the number of zeros.',
};
const WALLET: Record<WalletProblem, string> = {
  empty: 'Paste the wallet address.',
  format: 'A BNB Chain address starts with 0x, followed by numbers and the letters a to f. Copy it again.',
  length: 'A wallet address has 42 characters. Part of it may be missing. Copy it again.',
  typo: 'This address contains a typing mistake. Copy it again from the wallet.',
  not_a_wallet: 'This is the address of a coin or an empty address, not of a wallet. Money sent there is lost.',
  own_address: 'This is an address of one of your clients in this app. Enter the wallet that should receive the money.',
};
/** Why this address cannot be paid, or null. */
export function walletProblem(check: WalletCheck, { wallets, paidWallets }: Pick<Snapshot, 'wallets' | 'paidWallets'>): string | null {
  if (check.ok) return null;
  if (check.problem !== 'look_alike') return WALLET[check.problem];
  const name = nameOf(wallets, check.known);
  if (paidWallets.some(({ wallet }) => sameAddress(wallet, check.known))) {
    return `This address starts and ends like ${name ? `“${name}”` : 'a wallet you have paid before'}, but it is a different one. Scammers create such addresses. Copy it again from the person you want to pay.`;
  }
  // Nobody has proved yet which of the two is right.
  return `This address starts and ends like “${name}”, which you saved but have not paid. One of the two may be false. Ask the person for their address again before you pay either. If the saved one is wrong, remove it.`;
}
export const STATE: Record<MoveState, string> = {
  sent: 'On its way',
  done: 'Arrived',
  returned: 'Came back to you',
  failed: 'Not paid out',
  expired: 'Never left',
};
type PayoutStage = Snapshot['payoutStage'];
/** Nobody can say yet whether NEAR Intents will pay it. */
export const isUnclear = (stage: PayoutStage): boolean => stage === 'lost' || stage === 'late' || stage === 'unknown';
export const UNCLEAR = 'Not confirmed yet';
/** What to do about the open payout now. Leaving too early would mean missing the few minutes in which it can be sent again. */
export const PAYOUT: Record<NonNullable<PayoutStage>, string> = {
  fresh: 'Keep this page open until NEAR Intents has picked up the payment.',
  started: 'The payment goes on, even if you close the app.',
  lost: 'It may have been lost on the way. Open it to try again.',
  late: 'NEAR Intents has not picked it up, and the time for trying again is over. Open it to see what happens now.',
  unknown: 'There is no connection, so the app cannot see whether it has left. Check your internet and keep this page open.',
};

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayAndYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const DAY_MS = 24 * 3600_000;

export function dayOf(time: number, now = Date.now()): string {
  const date = new Date(time);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (time >= midnight) return 'Today';
  if (time >= midnight - DAY_MS) return 'Yesterday';
  return (date.getFullYear() === new Date(now).getFullYear() ? day : dayAndYear).format(date);
}
export const clockOf = (time: number): string => clock.format(new Date(time));
export const when = (time: number, now = Date.now()): string => `${dayOf(time, now)}, ${clockOf(time)}`;

export interface HowToText { readonly title: string; readonly steps: readonly (readonly [name: string, detail: string])[] }
export const GET_PAID: HowToText = {
  title: 'How you get paid',
  steps: [
    ['Add a client', 'Every client gets an address of their own.'],
    ['Give them the address', 'Copy it or show the QR code. It stays the same for every payment.'],
    ['Spend it all together', 'Payments from all your clients land in one balance.'],
  ],
};
export const HOW_TO_SEND: HowToText = {
  title: 'How sending works',
  steps: [
    ['Enter the wallet and the amount', 'You see the network fee before you send.'],
    ['Compare the whole address', 'A payment on the blockchain cannot be taken back.'],
    ['Send it', 'You can follow the payment until it arrives.'],
  ],
};

/** The same words as on the first page, where all five are. A test compares them. */
export const SEES = [
  ['Your client', 'The address you gave them, their own payment, and that it moved on to an address many people share. Not your other clients, and not your balance.'],
  ['The person you pay', 'The amount, the time, and a sending address that many people share. Not which clients the money came from.'],
  ['Anyone else', 'Every payment on the public record, with its address, amount and time. The record does not say that the addresses are yours or belong together.'],
] as const;

import * as v from 'valibot';
import { USDT } from '../src/core/checks.ts';

const QUOTE_LIFETIME_MS = 15 * 60_000;

const account = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/));
const amount = v.pipe(v.string(), v.regex(/^[1-9]\d{0,29}$/));

/** The only four things a browser can ask for. Unknown keys are refused, so nobody can add a fee or a private-to-public switch. */
export const QuoteAsk = v.variant('kind', [
  v.strictObject({ kind: v.literal('address'), account }),
  v.pipe(v.strictObject({ kind: v.literal('collect'), from: account, to: account, amount }), v.check((ask) => ask.from !== ask.to)),
  v.strictObject({
    kind: v.literal('pay'),
    from: account,
    wallet: v.pipe(v.string(), v.regex(/^0x[0-9a-fA-F]{40}$/)),
    amount,
    /** 'receive': the wallet gets exactly this amount. 'send': exactly this amount leaves the balance. */
    exact: v.picklist(['receive', 'send']),
    preview: v.boolean(),
  }),
]);
export type QuoteAsk = v.InferOutput<typeof QuoteAsk>;

const PRIVATE = { depositType: 'CONFIDENTIAL_INTENTS', refundType: 'CONFIDENTIAL_INTENTS' } as const;
const SAME_COIN = { originAsset: USDT, destinationAsset: USDT, slippageTolerance: 0 } as const;

/** Writes the request to NEAR. Nothing from the browser is passed through unread. */
export function toUpstream(ask: QuoteAsk, now: number): Record<string, unknown> {
  const deadline = new Date(now + QUOTE_LIFETIME_MS).toISOString();
  switch (ask.kind) {
    case 'address':
      return {
        dry: false, swapType: 'ANY_INPUT', originAsset: '1cs_v1:any', destinationAsset: '1cs_v1:original', amount: '0', slippageTolerance: 50,
        depositType: 'INTENTS', refundType: 'INTENTS', refundTo: ask.account,
        recipientType: 'CONFIDENTIAL_INTENTS', recipient: ask.account, confidentiality: 'basic',
        deadline: '2038-01-01T00:00:00.000Z', // NEAR's documented value for an address that never expires
      };
    case 'collect':
      return { ...PRIVATE, ...SAME_COIN, dry: false, swapType: 'EXACT_INPUT', amount: ask.amount, refundTo: ask.from, recipientType: 'CONFIDENTIAL_INTENTS', recipient: ask.to, deadline };
    case 'pay':
      return { ...PRIVATE, ...SAME_COIN, dry: ask.preview, swapType: ask.exact === 'receive' ? 'EXACT_OUTPUT' : 'EXACT_INPUT', amount: ask.amount, refundTo: ask.from, recipientType: 'DESTINATION_CHAIN', recipient: ask.wallet, deadline };
  }
}

const digits = v.pipe(v.string(), v.regex(/^\d{1,40}$/));
const UpstreamQuote = v.object({ quote: v.object({ amountIn: digits, amountOut: digits, depositAddress: v.optional(v.pipe(v.string(), v.regex(/^[0-9a-z._-]{2,64}$/))) }) });

/** Cuts NEAR's answer down to what the browser needs. Throws when the answer does not look like a quote. */
export function fromUpstream(answer: unknown): v.InferOutput<typeof UpstreamQuote>['quote'] {
  return v.parse(UpstreamQuote, answer).quote;
}

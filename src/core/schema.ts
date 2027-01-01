import * as v from 'valibot';

/** Everything that arrives from outside passes one of these shapes first. Unknown extra fields are dropped, except where strictObject is used. */
const text = v.pipe(v.string(), v.maxLength(400));
const amount = v.pipe(v.string(), v.regex(/^\d{1,40}$/), v.transform((digits: string) => BigInt(digits)));

export const Session = v.object({
  accessToken: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)),
  refreshToken: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)),
  expiresIn: v.pipe(v.number(), v.minValue(1)),
});
export const Refreshed = v.object({ accessToken: Session.entries.accessToken, expiresIn: Session.entries.expiresIn });

export const Balances = v.object({ balances: v.array(v.object({ tokenId: text, available: amount })) });

const ChainAddress = v.object({ blockchain: text, address: text });
const Row = v.pipe(
  v.object({
    depositAddress: text,
    recipient: text,
    refundTo: text,
    originAsset: text,
    destinationAsset: text,
    amountIn: amount,
    amountOut: amount,
    appFees: v.array(v.unknown()),
    status: text,
    confidentiality: text,
    createdAt: v.pipe(text, v.check((value) => !Number.isNaN(Date.parse(value)), 'date')),
    requestDeadline: v.optional(v.nullable(text)),
    destinationChainTxHashes: v.optional(v.nullable(v.array(text))),
    chainDepositAddresses: v.optional(v.nullable(v.array(ChainAddress))),
  }),
  v.transform(({ destinationChainTxHashes, chainDepositAddresses, requestDeadline, ...row }) => ({
    ...row,
    txHashes: destinationChainTxHashes ?? [],
    ...(chainDepositAddresses ? { addresses: chainDepositAddresses } : {}),
    ...(requestDeadline ? { requestDeadline } : {}),
  })),
);
/** One line of NEAR's own list of a user's quotes. */
export type QuoteRow = v.InferOutput<typeof Row>;

export const QuoteList = v.object({
  data: v.array(v.object({ attributes: Row })),
  links: v.optional(v.object({ next: v.optional(v.nullable(v.string())) })),
  meta: v.optional(v.object({ timestamp: v.optional(text) })),
});

export const Unsigned = v.object({ intent: v.object({ standard: v.literal('raw_ed25519'), payload: v.pipe(v.string(), v.maxLength(4000)) }) });

/** The transfer instruction. Strict on every level: one unexpected key and it is not signed. */
export const Instruction = v.strictObject({
  verifying_contract: v.string(),
  signer_id: v.string(),
  deadline: v.string(),
  nonce: v.pipe(v.string(), v.regex(/^[A-Za-z0-9+/]{43}=$/)),
  intents: v.strictTuple([v.strictObject({ intent: v.literal('transfer'), receiver_id: v.string(), tokens: v.record(v.string(), v.string()) })]),
});

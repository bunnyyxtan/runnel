// Run by the owner. A small real-money proof with the app's own code (about 0.30 USDT, of which about 0.02 is network fee).
//   node scripts/prove.ts            shows the address to pay into, then waits for the money
// It proves four things that were only tested in private so far: exact payouts, zero slippage, sending without a key,
// and that sending the same signed instruction twice does not pay twice.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { createApi } from '../server/api.ts';
import { USDT } from '../src/core/checks.ts';
import { formatAmount, UNIT } from '../src/core/money.ts';
import { type Move, send } from '../src/core/moves.ts';
import { createNear } from '../src/core/near.ts';
import { createSigner } from '../src/core/signer.ts';
import { checkWallet, groups } from '../src/core/wallet-address.ts';

const folder = `${homedir()}/near-money-test/proof`;
const powershell = (command: string, input = ''): string => {
  const run = spawnSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8', input });
  if (run.status !== 0) throw new Error('Windows could not read or save the test key');
  return run.stdout.trim();
};
/** The test words are kept encrypted for this Windows user only, so the money can never get stuck. */
function testWords(create: () => string): string {
  const file = `${folder}/words.dpapi`;
  try {
    readFileSync(file);
  } catch {
    mkdirSync(folder, { recursive: true });
    const sealed = powershell('$t = [Console]::In.ReadToEnd().Trim(); ConvertTo-SecureString $t -AsPlainText -Force | ConvertFrom-SecureString', create());
    writeFileSync(file, sealed, { flag: 'wx' });
  }
  return powershell(`$s = ConvertTo-SecureString ((Get-Content '${file}' -Raw).Trim()); [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))`);
}

const partnerKey = process.env.NEAR_INTENTS_KEY ?? powershell("[Environment]::GetEnvironmentVariable('NEAR_INTENTS_KEY','User')");
const api = createApi({ partnerKey, appOrigin: 'http://localhost', allow: async () => true, clientKey: () => '', place: () => ({}), log: () => {} });
const signer = createSigner();
const fresh = createSigner();
const first = await fresh.create();
if (await signer.restore(testWords(() => first))) throw new Error('The saved test words are damaged');

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const near = createNear({
  signer, sleep, deviceNow: Date.now, quoteUrl: 'http://localhost/api/quote',
  fetch: ((url: string, init: RequestInit) => (url.startsWith('http://localhost') ? api(new Request(url, { ...init, headers: { ...(init.headers as object), origin: 'http://localhost' } })) : fetch(url, init))) as typeof fetch,
});
const ask = createInterface({ input: process.stdin, output: process.stdout });
const yes = async (question: string): Promise<boolean> => /^yes$/i.test((await ask.question(`${question} Type YES: `)).trim());
const balance = async (index: number): Promise<bigint> => (await near.balances(index)).get(USDT) ?? 0n;
const show = (amount: bigint): string => `${formatAmount(amount, 6)} USDT`;
const save = async (move: Move): Promise<void> => writeFileSync(`${folder}/move-${move.id.slice(0, 8)}.json`, JSON.stringify(move));

async function follow(move: Move): Promise<string> {
  for (let i = 0; i < 40; i++) {
    await sleep(3000);
    const row = (await near.quotes(move.index, move.sentAt - 3600_000)).find((item) => item.depositAddress === move.id);
    if (row && ['SUCCESS', 'REFUNDED', 'FAILED'].includes(row.status)) return `${row.status} ${row.txHashes.join(' ')}`;
    if (i % 5 === 0) console.log('  waiting...', row?.status ?? 'not listed yet');
  }
  return 'no final answer yet';
}
/** Sends the same signed text again, exactly as the app sends it. Only meaningful while the account still holds enough to pay twice. */
async function sendAgain(move: Move): Promise<void> {
  const before = await balance(move.index);
  if (before < BigInt(move.amountIn)) throw new Error('Not enough left to test a second payment');
  const answer = await near.submit(move.signed);
  console.log(`  the same instruction again: NEAR's answer is "${answer}". Watching the balance for one minute...`);
  await sleep(60_000);
  const after = await balance(move.index);
  console.log(`  balance before ${show(before)}, after ${show(after)}: ${before === after ? 'NOT counted twice, good' : 'CHANGED, stop and tell Claude'}`);
}

const [main, client] = [await signer.accountId(0), await signer.accountId(1)];
let home = await near.permanentAddress(1);
if (!home) {
  await near.askQuote(1, { kind: 'address', account: client });
  for (let i = 0; i < 5 && !home; i++) home = (await sleep(1000), await near.permanentAddress(1));
}
if (!home) throw new Error('NEAR gave no address');
const waiting = (await balance(0)) + (await balance(1));
console.log(`\nTest address, USDT on BNB Chain (BEP20):\n${home.address}\n${groups(home.address).join(' ')}\nIn the test account now: ${show(waiting)}`);

if (waiting < UNIT / 5n) {
  console.log('Send 0.30 USDT to it from your own wallet. This window waits up to 15 minutes.');
  for (let i = 0; i < 90 && (await balance(1)) < UNIT / 5n; i++) await sleep(10_000);
}
const arrived = await balance(1);
if (arrived > 0n) {
  console.log(`\n1. ${show(arrived)} is there. Gather it into the main balance (private, free).`);
  if (!(await yes('Go on?'))) process.exit();
  const move = await send({ near, signer, save }, 1, { kind: 'collect', from: client, to: main, asset: USDT, maxIn: arrived, minOut: arrived }, { kind: 'collect', from: client, to: main, amount: arrived.toString() });
  console.log('  ', await follow(move));
}
const ready = await balance(0);
console.log(`\nMain balance: ${show(ready)}`);
const wallet = checkWallet(await ask.question('Your own wallet for the payout (0x...): '), { own: [home.address], known: [] });
if (!wallet.ok) throw new Error(`This wallet cannot be used: ${wallet.problem}`);

const exact = UNIT / 10n;
const plans: [string, bigint, 'receive' | 'send'][] = [['2. Exactly 0.10 USDT arrives', exact, 'receive'], ['3. Everything that is left', 0n, 'send']];
for (const [title, wanted, mode] of plans) {
  const left = await balance(0);
  const amount = mode === 'send' ? left : wanted;
  if (amount < UNIT / 50n || amount > left) { console.log(`${title}: skipped, balance ${show(left)}`); continue; }
  const request = { kind: 'pay', from: main, wallet: wallet.wallet, amount: amount.toString(), exact: mode } as const;
  const preview = await near.askQuote(0, { ...request, preview: true });
  const [total, receives] = [BigInt(preview.amountIn), BigInt(preview.amountOut)];
  console.log(`\n${title}. To ${groups(wallet.wallet).join(' ')}\n  it receives ${show(receives)}, leaves your balance ${show(total)}`);
  if (!(await yes('Send it?'))) continue;
  const slack = UNIT / 100n;
  const terms = { kind: 'pay', from: main, to: wallet.wallet, asset: USDT, ...(mode === 'send' ? { maxIn: total, minOut: receives - slack } : { maxIn: total + slack, minOut: receives }) } as const;
  const move = await send({ near, signer, save }, 0, terms, { ...request, preview: false });
  console.log('  ', await follow(move));
  if (mode === 'receive') await sendAgain(move);
}
console.log(`\nLeft in the test account: ${show((await balance(0)) + (await balance(1)))}\nDone. Copy everything above to Claude.`);
ask.close();

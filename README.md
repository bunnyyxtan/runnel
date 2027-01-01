# Runnel

Give every client their own payment address. Spend it all together.

Payments on a blockchain are public. If you give all your clients the same address, each of them can read what the others pay you and how much you have. Runnel gives every client a permanent address of their own for USDT on BNB Chain. All the money lands in one private balance on NEAR Intents, and you send from it to any BNB Chain wallet.

**Live app:** https://runnelpay.xyz · **Demo with pretend money:** https://runnelpay.xyz/demo/

A runnel is a small stream; many of them flow into one river. The name is written in one place, `src/brand.ts`.

## Built with NEAR

Runnel has no smart contract and no database. The private part is NEAR Confidential Intents, used through the 1Click API.

| NEAR | What it does in Runnel | Code |
|---|---|---|
| NEAR accounts | Every client is a NEAR account of its own. All of them come from the same 12 words, on NEAR's standard key path. | `src/core/phrase.ts` |
| Confidential Intents, permanent address | `POST /v0/quote` gives each account a permanent BNB Chain address. USDT sent there lands in that account's private balance. | `server/quote-shapes.ts` |
| Sign-in with a signed text | `/v0/auth/authenticate`: the browser proves that it holds the key. Only then does NEAR show the private balance and payments. | `src/core/near.ts` |
| Private balances and history | `/v0/account/balances` and `/v0/quotes` are read for each client and shown as one balance. | `src/core/near.ts` |
| Confidential payouts | The money of several clients is put together inside NEAR Intents, then paid out to any BNB Chain wallet. `/v0/generate-intent` writes the instruction, the browser checks and signs it, `/v0/submit-intent` sends it. | `src/core/moves.ts`, `src/core/checks.ts` |
| NEAR RPC (FastNEAR, with a second provider) | Reads the current salt of the `intents.near` contract, which the sign-in needs. | `src/core/near.ts` |

Runnel calls the API directly and not through the SDK. Every client has a NEAR session of its own, and each answer is checked before anything is signed.

The app received and paid out real USDT on BNB Chain with this setup on 30 December 2026.

## Run it

You need Node 22.19 or newer.

```
npm ci
npm run build
npm start
```

Open http://localhost:4173.

- `/` the first page
- `/demo/` the whole app with pretend money. It needs no key and talks to nobody.
- `/app/` the real app. It needs a NEAR Intents partner key on the server: copy `.env.example` to `.env` and fill in `NEAR_INTENTS_KEY`. The key never reaches the browser.

## Check it

```
npm test          unit tests: keys, amounts, instructions, payments that break off halfway, hostile answers
npm run types
npm run lint
npm run e2e       browser tests on phone and desktop sizes, with accessibility checks (uses Microsoft Edge)
node scripts/live-browser.ts    the real app in a browser against the real NEAR, without money (start it with a key first)
```

Run `npm run build` before `npm run e2e`. The tests use a pretend NEAR and never move money. The ones in `e2e/water.spec.ts` need a graphics card, and `e2e/soft.spec.ts` needs Windows.

The site runs on Cloudflare Workers, which differs from Node in some details. So one unit test runs the server in Cloudflare's own runtime, and `E2E_HOST=cloudflare npm run e2e` does the same with all browser tests.

## Put it online

1. In `src/brand.ts`, fill in `SITE` (the web address) and `CONTACT`. Choose the address once: an account is stored in the browser under this address, and under another one people would have to enter their 12 words again.
2. With your own domain, set `"workers_dev": false` in `wrangler.jsonc` and add `"routes": [{ "pattern": "your.domain", "custom_domain": true }]`.
3. `npx wrangler login`, then `npm run deploy`. It stops with a message if something from step 1 or 2 is missing.
4. `npx wrangler secret put NEAR_INTENTS_KEY`, and paste the partner key when it asks. Until then only the demo works.

After that, every push to `main` goes online by itself: Cloudflare (Workers Builds) runs the type check and the unit tests, then `npm run deploy`. A push that fails them changes nothing online. Other branches are not built.

## How it works

1. **Account.** The browser makes 12 words (BIP39). A separate worker holds them and is the only place that signs. In browser storage they are encrypted with your password (scrypt, AES-GCM).
2. **Clients.** Each client is one more key from the same words, with its own private account on NEAR Intents and its own permanent BNB Chain address. The same words find all of them again on another device. The Clients page lists them, copies their addresses, and lets you rename or archive a client. An archived client only leaves the lists: their address still works, and payments to it still reach the balance.
3. **Getting paid.** The client sends USDT to their address from any wallet. NEAR Intents credits the private account behind it.
4. **Sending.** The app moves the money of all clients into your main account inside NEAR Intents, then pays it out. Before it signs, it compares the instruction with what you confirmed: amount, wallet, coin and highest fee. An instruction that differs is not signed.
5. **Wallets.** The people and exchanges you pay can get a name. You pick them by that name when you send, and you still see the whole address before you confirm.

The app talks to the NEAR Intents 1Click API directly from the browser. Only `POST /v0/quote` needs the partner key, so the server has one route, `/api/quote`. It has no database.

```
src/core     keys, signing, checks, payments. No screens in here.
src/app      the screens
src/demo     the pretend NEAR behind /demo/. Not part of the real app's files.
src/site     the first page: its styles, its pictures, and the water that shows how the money flows
server       the one route, security headers, limits. Entries for Cloudflare Workers and for Node.
test, e2e    unit tests and browser tests
```

The first page is complete without any script. A browser that is quick enough gets the water on top: `src/site/water.ts` draws it with WebGL, written for this page, without a library. Without a graphics card it draws a lighter version, if one picture takes at most 40 ms. `src/site/pace.ts` decides how sharp the water is and when it rests. `scene.ts` runs it and lowers its quality when a device is slow. People who ask their device for less motion get it standing still, and there is a button to pause it. If the device takes the graphics card away, the page goes on without water.

The pictures of the app on the first page come from the demo. After a change in the app, take them again with `node scripts/pictures.ts` (needs ffmpeg and a graphics card).

## Protection you can see

- Before a payment is signed, the app shows the whole address in groups of four, says whether it is complete, and whether this browser has paid it before. It warns when an amount would connect a payout to a client.
- The first payment to a wallet needs the password again.
- Wallets can be saved under a name and picked by it. The name is a help for people, never a reason to trust: a saved wallet that this browser has not paid yet still needs the password, and its address can only be changed by removing it and saving another one. An address that starts and ends like a paid or saved one is refused. Links inside the app never carry the address of a wallet, so a link from a stranger cannot fill in one.
- The app locks itself after five minutes without use. It warns 30 seconds before, and says afterwards why it is locked.
- Every payment has a page of its own, which says who can see that payment.
- "Hide amounts" covers the balance and every figure in the lists and on the page of a payment. Only the figures of a payment you are making stay visible, until it is finished.

## Who can see what

- A **client** can look up their own address: their payments, and that the money moves on to an address that many people share. The page does not list your other clients or your balance.
- **Everybody** can see the payout on BNB Chain: amount, time and the wallet that receives it. It comes from the shared address.
- **NEAR Intents** runs the private accounts and sees them.
- **Our server** passes on quote requests. It sees account numbers, amounts and the wallet you pay. The sign-in it passes on would also let it read balances and payments for up to 15 minutes. It does not do that, and it stores and logs none of this.

Somebody who compares amounts and times can still guess that a payment and a payout belong together.

## Known limits

- USDT on BNB Chain only.
- The server cannot check a NEAR session on its own. An origin check, strict shapes and a limit per visitor protect the partner key.
- A payment whose sending got lost can be sent again for about 10 minutes, with "Try again". It is the same signed text, and NEAR's ledger accepts one signed text only once. Moves between your own accounts are sent again automatically in that time, while the app is open and unlocked.
- After that the app waits until the signed text has run out, about 3 days. Until then it sends no other payment, and if a move from a client was lost, the money of other clients waits too. It stays in your accounts.
- "Try again" is refused when NEAR's list shows another payment to the same wallet or with the same amount that this browser did not record, for example from another device of yours.
- NEAR's list does not show whether money goes to the private or the public side of an account. The app notices a wrong delivery only by comparing the balance afterwards, and then stops collecting.
- The free plan of Cloudflare answers 100,000 requests a day for all sites of one account together. After that the site shows an error until midnight UTC.
- With `npm start` the server does not know a visitor's country. The Cloudflare version refuses the places that NEAR restricts.
- `/terms/` and `/privacy/` are drafts. No lawyer has checked them.

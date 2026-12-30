# Security Reference

Gofurs del Sol Staking Fun is a web app for the staking pool of the token
Gofurs del Sol (GOFURS), on Solana mainnet. It is easily either self-hosted, or
alternatively, hosted on the Internet as a public app. A server written in
TypeScript merely serves the same exact content to each web browser that opens
the app, and a browser wallet signs each transaction. This document lists the
app's security controls. For each one it says what the control protects, which
code holds it, and which check keeps it in place.

Three terms recur. The gate is `npm run check`, the one command that runs this
project's lint passes, type check, tests and audits
([docs/test-details.md](test-details.md)). An rpc endpoint is an outside
party's server that answers questions about Solana and takes transactions for
it, and every call to one goes through the Rpc Decider, this project's module
in `lib/rpc/`. Spin is an outside party's model checker: `npm run spec` has it
try a small model of the code in every order of events, as an optional step of
the gate ([spec/README.md](../spec/README.md)).

Each section below ends with "Kept by": the stage of the gate, the lint rule or
the test file that fails when the control is taken out. The rules that a change
to the code must follow are in
[docs/claude/CLAUDE-SECURITY.md](claude/CLAUDE-SECURITY.md), and the parts
named here are described in [docs/architecture.md](architecture.md).

---

## Table of Contents

- [What's at Stake](#whats-at-stake)
- [Summary of Primary Controls](#summary-of-primary-controls)
- [Network](#network)
- [The Wallet and Signing](#the-wallet-and-signing)
- [Transaction Safety](#transaction-safety)
- [Input Validation](#input-validation)
- [Injection Prevention](#injection-prevention)
- [Filesystem Safety](#filesystem-safety)
- [The Files the App Keeps](#the-files-the-app-keeps)
- [The Browser's Storage](#the-browsers-storage)
- [Hosting the App for Others](#hosting-the-app-for-others)
- [Third-Party Links and Data](#third-party-links-and-data)
- [Supply Chain & Dependencies](#supply-chain--dependencies)
- [Runtime Hardening](#runtime-hardening)
- [Code Review Controls](#code-review-controls)
- [Test-Time State Protection](#test-time-state-protection)
- [What the App Does Not Protect Against](#what-the-app-does-not-protect-against)

---

## What's at Stake

The person's tokens are in their own wallet. Their stakes are in the accounts
of the staking program, an outside party's program on the chain, which this app
calls and does not own. The app holds neither. It has no private key and no
seed phrase: no part of the page or of the server asks for one, takes one or
stores one. A wallet here is a browser extension that keeps the person's keys
and signs with them.

The harm the app could do is to prepare a wrong transaction, which the person
then signs:

- **A stake that cannot be undone.** A stake locks its GOFURS until its lock-up
  ends, from 60 to 1,095 days in this pool, and the staking program has no
  early withdrawal
  ([docs/blockchain-contract-info.md](blockchain-contract-info.md)).
- **A fee paid for nothing.** A transaction that fails on the chain still pays
  the chain's fee.
- **A transaction that is not the app's.** A signed transaction can move any
  SOL and any token its signer owns, so one written by something other than
  this app could send them anywhere.

The wallet's own window is the last check. The wallet shows the transaction in
a window of its own, which belongs to the extension and not to the page, and
signs only when the person approves there. So nothing moves without that
approval, whatever a page or a server prepared. The controls below make a wrong
transaction unlikely to reach that window, and none replaces reading what the
wallet shows.

## Summary of Primary Controls

| Control                                                                                                                                              | What it protects                                                                               | Where                                                                                                                       | Kept by                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app takes no key, and the repository holds none                                                                                                  | The person's keys stay in the wallet                                                           | `app/staking/ui/wallets.ts`                                                                                                 | `npm run audit:keys`, `npm run audit:secrets`                                                                                                                    |
| The server listens on its own computer only                                                                                                          | No other computer reaches the server, but through a web server that its host puts in front     | The schema of `server.json`, in `lib/config/settings.ts`                                                                    | `tests/config-settings.test.ts`                                                                                                                                  |
| The checks of `Host`, of the method, and of `Origin` with `x-gofurs: 1`                                                                              | No page of another website reads from the server, or changes anything through it               | `lib/http/guard.ts`                                                                                                         | `tests/http-guard.test.ts`, `tests/server-security.test.ts`                                                                                                      |
| The Content Security Policy and the response headers                                                                                                 | The page runs its own script only, and is never framed                                         | `lib/http/respond.ts`                                                                                                       | `tests/http-respond.test.ts`, `tests/server-pages.test.ts`                                                                                                       |
| A trial run before the wallet is asked                                                                                                               | The person is asked to sign only what would succeed                                            | `lib/chain/build.ts`                                                                                                        | `tests/chain-build.test.ts`                                                                                                                                      |
| The check of the signed transaction                                                                                                                  | The server sends only what it prepared, paid by the wallet it prepared it for                  | `lib/chain/signed.ts`                                                                                                       | `tests/chain-signed.test.ts`                                                                                                                                     |
| One transaction on its way for a wallet, and one follower for each                                                                                   | Nothing is sent twice                                                                          | `lib/chain/tx-tracker.ts`, `lib/chain/follow.ts`                                                                            | `tests/chain-tx-tracker.test.ts`, and `spec/transaction.pml` through `npm run spec`                                                                              |
| A compute budget and a bounded price on every transaction                                                                                            | A transaction's fee has a ceiling                                                              | `lib/chain/build.ts`                                                                                                        | `tests/chain-build.test.ts`                                                                                                                                      |
| A JSON Schema for every settings file and every request body                                                                                         | No unchecked value reaches the code                                                            | `lib/config/`, `lib/staking/api-schema.ts`                                                                                  | `tests/config-schema.test.ts`, `tests/staking-api.test.ts`                                                                                                       |
| No HTML from strings, and one module that sends the page's requests                                                                                  | Text from the chain or from a service never runs as markup                                     | `lib/ui/template.ts`, `lib/ui/api.ts`                                                                                       | `npm run lint:js`, `tests/lint-config-bans.test.ts`, `tests/lint-page-doors.test.ts`                                                                             |
| Every rpc call through the Rpc Decider                                                                                                               | The app reads and sends on the configured network only                                         | `lib/rpc/`                                                                                                                  | `npm run lint:js`, `tests/rpc-health.test.ts`                                                                                                                    |
| The server writes down nothing that a person set, and has a list of history providers, with its keys, only until the request that brought it is over | What a person sets, a key to a service among it, is in their own browser, and in no one else's | `lib/chain/past-lists.ts`, `lib/config/own-settings.ts`, `app/staking/ui/local-settings.ts`, `lib/rpc/history-providers.ts` | `tests/chain-past-lists.test.ts`, `tests/own-settings.test.ts`, `tests/page-local-settings.test.ts`, `tests/server-settings-routes.test.ts`, `spec/settings.pml` |
| The settings that every client gets are picked by name                                                                                               | An address in an override that holds the host's key is in no page                              | `lib/config/client-settings.ts`                                                                                             | `tests/client-settings.test.ts`, `tests/settings-block.test.ts`                                                                                                  |
| One module reaches the browser's storage, and what it holds is checked each time it is handed back                                                   | A changed value there never reaches a transaction                                              | `lib/ui/browser-store.ts`, `lib/staking/kept-schema.ts`, `lib/staking/kept-exchange.ts`                                     | `npm run lint:js`, `tests/lint-page-doors.test.ts`, `tests/kept-schema.test.ts`, `tests/kept-exchange.test.ts`                                                   |
| No request names a path                                                                                                                              | A request cannot read or write a file of the person's                                          | `app/staking/server/app-files.ts`                                                                                           | `npm run audit:security`, `tests/server-pages.test.ts`                                                                                                           |
| The files the running app keeps are for its own account alone                                                                                        | No other account of the computer reads the log, which names wallets                            | `lib/storage/owner-only.ts`, `lib/storage/run-record.ts`, `lib/log/log-file.ts`                                             | `tests/log-file.test.ts`, `tests/run-record.test.ts`                                                                                                             |
| No log and no error holds a key, or an address that can carry one. An answer holds the person's own list alone, for the browser that sent it         | A log can be sent to someone who helps, and gives no key away                                  | `lib/log/log.ts`, `lib/http/page-handler.ts`, `lib/rpc/history-providers.ts`                                                | `npm run audit:security`, `tests/log.test.ts`, `tests/server-settings-routes.test.ts`                                                                            |
| Audited dependencies and checked workflows                                                                                                           | What an install brings in, and what GitHub runs                                                | `package.json`, `.github/workflows/`                                                                                        | `npm run audit:npm`, `npm run lint:github-actions`, `tests/workflows.test.ts`                                                                                    |
| The tests leave the settings as they found them                                                                                                      | A person's overrides outlast a run of the tests                                                | `scripts/folders-kept/`                                                                                                     | `npm run test:folders-kept`                                                                                                                                      |

## Network

The server is an HTTP server that answers its own computer alone. `checkSender` in
`lib/http/guard.ts` checks who sent each request, before a file is served or a
route is tried. These checks, the body's size and the body's JSON Schema all
come before the chain is read, so a refusal costs no rpc call.

| Check                                | A request is refused when                                                                                                                                                                                                                                | The answer                                                                          | What it stops                                                                                                                                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The `Host` check                     | Its `Host` header is not `<host>:<port>`, `127.0.0.1:<port>` or `localhost:<port>`                                                                                                                                                                       | 421, `This server answers only on this machine.`                                    | DNS rebinding: a website points its own domain name at `127.0.0.1`, so that its page's requests arrive at a local server. Such a request still carries the website's name in `Host`                                       |
| GET and POST only                    | Its method is any other. GET reads. POST changes something, or brings along what the person set in the app. A TRACE is refused sooner: it cannot be held as a `Request`, so `lib/http/node-adapter.ts` answers it 400, `That request could not be read.` | 405, `This server does not answer that method.`, with the header `allow: GET, POST` | A request that reaches a route by a method the checks were not written for                                                                                                                                                |
| A POST comes from the app's own page | It is a POST whose `Origin` header is not `http://` followed by one of those three values, or which lacks the header `x-gofurs: 1`                                                                                                                       | 403, `That request did not come from the app itself.`                               | A change asked for by a page of another origin. A browser lets such a page send a header like `x-gofurs` only once the server has allowed it, in answer to a CORS preflight request, and this server sends no CORS header |

- **Loopback only.** A loopback address is one that only programs on the same
  computer can reach. The server listens on `host` and `port` of
  `config/defaults/server.json`: `127.0.0.1` and `4747` as shipped. The file's
  schema takes `127.0.0.1`, `::1` or `localhost` as `host`. With any other the
  app does not start, and says
  `config server.json: "host" must be one of: 127.0.0.1, ::1, localhost`. No
  command-line option replaces the host. The server builds each request's
  address from the address it listens on, never from `Host`
  (`lib/http/node-adapter.ts`). A request names a path on that address. A
  target that starts with two slashes, or is a whole address of its own, would
  be read as another server's address, and a lone `*` names no path at all. The
  same module answers each 400, `That request could not be read.`, before
  `checkSender` sees it.
- **One channel that is not HTTP, for development alone.** An app that
  `npm run build-and-start` started has a message channel to that command, and
  hears one fixed word on it: that the page was built again
  (`lib/launcher/client-built.ts`). The channel has no address and no port, so
  nothing can connect to it. The word carries no data. The app then reads the
  files on its own list again, from its own folder. An app that was started in
  any other way has no such channel.
- **The Content Security Policy.** A Content Security Policy is a response
  header that tells the browser what a page may load, and where it may send
  requests. Each of the app's three pages is served with `PAGE_CSP` of
  `lib/http/respond.ts`:

  ```text
  default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'
  ```

  The page loads script and styles from the server alone, and sends requests to
  the server alone. An image comes from the server too, or is one that the page
  holds itself, as text (`data:`): so it shows the copies of the tokens' logos
  that the browser stores. An image cannot run as script. No page shows the app
  in a frame. The policy admits no inline script and no inline style, and the
  pages hold none. The app's HTML has one block of JSON, the settings the
  client starts with: a browser reads it as text and never runs it, and no
  value in it can end it early (`lib/config/settings-block.ts`).

- **The other headers.** Every response carries these five, set by `secured` in
  the same module:

  | Header                       | Value                                 | What it does                                                                                                                                                                                                                                                                                                                                                               |
  | ---------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `x-content-type-options`     | `nosniff`                             | The browser takes a file as the type the server names, and guesses no other                                                                                                                                                                                                                                                                                                |
  | `x-frame-options`            | `DENY`                                | No page shows the app in a frame, in a browser that does not read `frame-ancestors`                                                                                                                                                                                                                                                                                        |
  | `referrer-policy`            | `no-referrer`                         | A link the person follows tells the site it leads to nothing about the page it came from                                                                                                                                                                                                                                                                                   |
  | `cross-origin-opener-policy` | `same-origin`                         | A window of another origin gets no hold on the app's window                                                                                                                                                                                                                                                                                                                |
  | `cache-control`              | `no-cache, no-store, must-revalidate` | The browser keeps no copy of a page or of an answer by itself. It keeps only the page's script, stylesheet and images, which are the same for everyone: their value is `public, max-age=31536000, immutable` ([The Files It Serves](engineering.md#the-files-it-serves)). What the page stores there is a part of its own ([The Browser's Storage](#the-browsers-storage)) |

**Kept by:** `tests/http-guard.test.ts`, `tests/http-respond.test.ts` and
`tests/config-settings.test.ts`. `tests/server-security.test.ts` and
`tests/server-pages.test.ts` serve all the app's routes and pages, and write
the requests that matter to a socket byte for byte, as a hostile sender could.

## The Wallet and Signing

- **Wallets are found, never named.** The Wallet Standard is an outside party's
  convention by which a wallet extension announces itself to a page.
  `app/staking/ui/wallets.ts` lists the announced wallets with `getWallets()`
  of the npm package `@wallet-standard/app`, and offers each one that has the
  features `standard:connect` and `solana:signTransaction`. Nothing is
  connected until the person picks a wallet, at every visit, and approves in
  the wallet. The page then knows the account's address, and never a key.
- **The app builds, and the wallet only signs.** The server builds each
  transaction. The page hands its bytes to the wallet's
  `solana:signTransaction`, which signs without sending, and posts the signed
  bytes back. The server sends them, so everything that is sent has passed the
  server's checks.
- **A trial run comes first.** Before the wallet is asked, the server runs the
  transaction on the chain without sending it, with the rpc method
  `simulateTransaction`, which changes nothing (`lib/chain/build.ts`). When the
  run shows that it would fail, the server logs
  `[tx] a trial run failed, wallet= …: …`, answers 422 with the reason in the
  person's words, and the wallet is never asked.
- **The signed bytes must be the transaction the app built.** `readSigned` in
  `lib/chain/signed.ts` reads what the wallet returned, before anything is
  sent. Each planned instruction must be in it, in order, with the same
  program, the same accounts and the same data. The wallet that pays must be
  the one the transaction was prepared for, and the signature must be that
  wallet's own: the server checks it against the wallet's address. So no one
  else can answer for the wallet. Bytes that are no transaction are refused,
  and so is a form the app cannot check: a message of version 1, or accounts
  named through an address lookup table. A refusal is answered 422, as in
  `The wallet returned a different transaction from the one that was prepared. Nothing was sent.`
  A wallet may add instructions of its own, as some do to guard the wallet's
  balances, and may set its own fee. Those are left to the person's reading of
  the wallet's window.
- **A declined signature sends nothing.** When the person says no in the
  wallet, or presses the card's Cancel button, the page posts to
  `/api/tx/{id}/declined`, and the transaction ends as `declined`:
  `The transaction was canceled before it was signed. Nothing was sent.` Only a
  transaction that waits for its signature can be declined, so a late
  "declined" never ends one on its way. One that has waited for
  `signatureMinutes` of `config/defaults/transactions.json`, 60 as shipped, is
  given up.
- **A wallet changed mid-way ends the action.** When the wallet or its account
  changes while the person is asked to confirm, the page prepares nothing:
  `The wallet changed while you were asked to confirm, so no transaction was prepared.`
  When it changes between the click and the arrival of the prepared
  transaction, the page declines that transaction and asks no wallet
  (`app/staking/ui/tx-flow.ts`):
  `The wallet changed while the transaction was being prepared, so it was dropped unsigned. Nothing was sent.`
  And `sign` in `wallets.ts` refuses an account other than the one a
  transaction was prepared for.

**Kept by:** `tests/chain-build.test.ts`, `tests/chain-signed.test.ts` and
`tests/chain-tx-tracker.test.ts`. The Spin models `spec/pages.pml` and
`spec/transaction.pml` check the rules of a changed wallet and of declining.
`tests/page-wallets.test.ts` covers how the page tells a person's "no" from a
wallet's failure. `tests/page-tx-flow.test.ts` and
`tests/page-tx-signing.test.ts` cover the page's side of a transaction, with a
wallet that is made up. The rest of `wallets.ts` runs only in a browser with a
wallet, and is checked by hand ([docs/test-details.md](test-details.md)).

## Transaction Safety

The settings named below are in `config/defaults/transactions.json`, with their
shipped values in parentheses.

- **Refused early, at no cost.** Before anything is built,
  `lib/staking/plan.ts` checks what would make the staking program refuse: the
  amount, the wallet's balance, the pool's lock-up range and switches, and
  whether the stake is there and unlocked. A stake also names its number, and
  the plan refuses a number that is in use.
- **A limit and a price on every transaction.** A compute unit is Solana's
  measure of a transaction's work: a transaction names a limit of units, and a
  price for each. `buildTransaction` in `lib/chain/build.ts` puts
  `SetComputeUnitLimit` and `SetComputeUnitPrice` first in every transaction.
  The limit is what the trial run used, or 300,000 units when the run gives no
  figure, plus `unitMarginPercent` (20 percent), plus `unitHeadroom` (20,000
  units), and at most 1,400,000 units. The price is the
  `priorityFee.percentile` (60) of the fees recently paid on the accounts the
  transaction changes, kept between `priorityFee.minMicroLamports` (1,000) and
  `priorityFee.maxMicroLamports` (250,000), in millionths of a lamport for one
  unit. When those fees cannot be read, the least is paid.
- **The fee ceiling.** A lamport is the smallest unit of SOL: 1 SOL is
  1,000,000,000 lamports. A transaction's fee is 5,000 lamports for its
  signature, plus its limit times its price: at most 355,000 lamports as
  shipped, which is 0.000355 SOL. An override can raise
  `priorityFee.maxMicroLamports` to the 100,000,000 its schema allows, which
  makes the ceiling 0.140005 SOL. The ceiling binds the transaction as the app
  builds it: the check of the signed bytes does not cover the two fee
  instructions, so a fee that the wallet set is the wallet's.
- **Checked again, then sent.** The signed transaction is run once more without
  being sent, with its signature verified (`lib/chain/follow.ts`). One that
  would fail is reported as failed and is never sent, so it costs no fee. When
  the chain cannot be reached for that check, nothing is sent, and the page
  says so.
- **The blockhash lifetime.** Every transaction carries a blockhash, which
  names a recent block, and the chain takes the transaction only up to a set
  block height. One whose blockhash the chain does not know at that check is
  reported as expired, and is not sent. A sent one is called expired only once
  a final block is past its last valid block height, and `settleChecks` (5)
  reads at or after that block find no trace of it. When the wallet replaced
  the app's blockhash, the follower counts `validBlocks` (150) from the block
  height it read at the check.
- **Followed to final.** The follower sends the same signed bytes every
  `resendSeconds` (4) and reads the status every `statusSeconds` (2). It calls
  a transaction landed or failed only once a confirmed block holds it, then
  watches for up to `finalitySeconds` (45) until that block is final: a
  confirmed block is very likely to stay, and a final one cannot change. A read
  that fails settles nothing.
- **Never sent twice.** A signature lands once at most, so sending the same
  bytes again cannot make a transaction land twice. A failover of the Rpc
  Decider sends the same bytes to the next endpoint, and never asks for another
  signature. The same signed bytes arriving at the server again start no second
  follower (`lib/chain/tx-tracker.ts`). While a wallet's transaction is on its
  way, a request to prepare another for that wallet is answered 409.
- **The configured pool and network.** As it starts, the app reads the stake
  pool once (`lib/staking/pool-reader.ts`). Its account must belong to
  `program` of `config/defaults/staking.json`, decode as a stake pool, and take
  the `mint` named there, or the app does not start. Every rpc endpoint in use
  must answer the genesis hash in `config/defaults/chains.json`.

**Kept by:** `tests/chain-build.test.ts`, the `tests/staking-plan-*.test.ts`
files, `tests/chain-follow.test.ts` and `tests/chain-tx-tracker.test.ts`, with
`tests/staking-pool-shape.test.ts` and `tests/rpc-health.test.ts` for the pool
and the network. `spec/transaction.pml` checks that a wallet never has two
transactions on their way, and that the same signed bytes start nothing twice.

## Input Validation

The page's own checks help the person as they type, and are never a control.
The server checks every request again, and the staking program is the only
authority on a stake.

- **Settings.** JSON Schema is an outside party's standard for saying which
  values a JSON document may hold, and Ajv is an outside party's npm package
  that checks a document against a schema. Every file in `config/defaults/` has
  a schema in `lib/config/`, listed in `lib/config/file-schemas.ts`. Ajv runs
  in strict mode, and each schema is closed: a key it does not name is an
  error. A wrong file, checked with its override merged in, stops the app
  before it opens a port, and stops the build before anything is built
  ([docs/configuration.md](configuration.md)).
- **Request bodies.** A POST body is at most 56 KiB: 16 KiB for the request
  itself, and 40 KiB for what the person set in the app, which it brings along.
  It is measured before and while it is read: a longer one is answered 413,
  `That upload is too large.` (`lib/http/body.ts`). It must be JSON, or the
  answer is 400, `The request is not JSON.` Then it is checked against its
  schema in `lib/staking/api-schema.ts`, which takes no key it does not name. A
  body that does not fit is answered 400 with a sentence that names the field,
  and never repeats the value sent. A transaction's id in a path is 1 to 64
  letters, digits and hyphens (`lib/http/id-path.ts`).

  | Field                | What it must be                                                                                                                                                                                                                                                                                                                                                                    |
  | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `wallet`             | Text of 32 to 44 characters, which must then pass `isAddress` of `@solana/kit`. Otherwise: 400, `That is not a Solana wallet address.` For the Stats figures it is the text that a person typed into the search: at most 4,096 characters, which then must read as an address                                                                                                      |
  | `amount`             | Text of 1 to 20 digits: the amount in the token's smallest unit                                                                                                                                                                                                                                                                                                                    |
  | `lockupSeconds`      | A whole number from 1 to 10,000,000,000                                                                                                                                                                                                                                                                                                                                            |
  | `nonce`              | A whole number from 0 to 10,000: the stake's number                                                                                                                                                                                                                                                                                                                                |
  | `unwrap`             | `true` or `false`                                                                                                                                                                                                                                                                                                                                                                  |
  | `transaction`        | Text of 4 to 1,700 characters of base64: the signed bytes, which are 1,232 bytes at most                                                                                                                                                                                                                                                                                           |
  | `address`            | A provider of the chain's past to add: at most 4,096 characters, which must then read as an https address                                                                                                                                                                                                                                                                          |
  | `key`                | A key to such a provider: at most 4,096 characters, which must then read as 8 to 64 letters, digits, dashes and underscores, or as the provider's own address with such a key in it                                                                                                                                                                                                |
  | `name`               | Text of 1 to 300 characters: a provider in the list                                                                                                                                                                                                                                                                                                                                |
  | `names`              | The providers in another order: at most ten names, none twice                                                                                                                                                                                                                                                                                                                      |
  | `fresh`              | `true` or `false`: whether the chain is to be read anew                                                                                                                                                                                                                                                                                                                            |
  | `format`, `zone`     | A calendar file's format, one of `ics`, `google-csv` and `outlook-csv`, and its time zone, at most 64 characters, which must be one that the server knows. Otherwise: 400                                                                                                                                                                                                          |
  | `pool`, `walletPast` | What the browser kept of the chain's past, each an object. The next entries say how it is checked                                                                                                                                                                                                                                                                                  |
  | `own`                | What the person set in the app, as their browser keeps it: how often prices are updated, a whole number of minutes from 1 to 1,440; the order of the rpc endpoints, at most ten names, none twice; and at most ten providers of the chain's past, each with its name, and an https address of at most 2,048 characters or a key of 8 to 64 letters, digits, dashes and underscores |

- **A provider of the chain's past.** What a person adds under Settings,
  History Providers is used only once it has passed its check: an https
  address, the configured network, a healthy state, a recent slot, and the
  pool's past back to its first transaction. Every list that a browser sends
  along is checked in the same way before the past is read through it. An
  answer that sends the server on to another address is not followed: it counts
  as a failure (`lib/rpc/endpoint-transport.ts`). A wallet's secret key is no
  provider's key by its
  length, so one pasted there by mistake is refused at the field, with the
  sentence `Never type a wallet's secret key or seed phrase anywhere in this app.`
  No refusal repeats what was typed.

- **What the browser hands back.** The page hands the server what its browser
  kept of the chain's past, in the body of the four requests that it is of use
  to (`/api/activity`, `/api/history`, `/api/calendar` and `/api/kept/hand`).
  Such a body may be longer: as long as the page may keep, and 56 KiB more, which
  is 2,000,000 characters and 56 KiB as shipped (`browser.characters`, in
  `history.json`). It is checked as
  a request body, and then each kept past in it is checked against a closed
  schema of its own (`lib/staking/kept-schema.ts`), which holds every address,
  signature and amount to its form and limits the length of every list. A kept
  past must also be of this network, this stake pool, this wallet and the
  pool's reward vaults (`lib/staking/kept-past.ts`). One that fails a check is
  passed over, and that past is read from the network
  ([The Browser's Storage](#the-browsers-storage)).
- **Amounts and addresses.** A token amount is a `bigint` in the token's
  smallest unit, from the chain to the page: the server reads `amount` with
  `BigInt`, and sends an amount to the page as text. `lib/format-amount.ts`
  writes an amount for a person, and reads what a person typed, in whole-number
  arithmetic, so no digit is lost to rounding. An address in a settings file
  must pass `isAddress` too.

**Kept by:** `tests/config-schema.test.ts` holds every shipped file to its
schema. `tests/http-body.test.ts`, `tests/http-schema-body.test.ts`,
`tests/staking-api.test.ts` and `tests/server-routes-bodies.test.ts` cover the
bodies, `tests/kept-schema.test.ts`, `tests/kept-past.test.ts` and
`tests/server-routes-kept.test.ts` what the browser hands back, and
`tests/format-amount.test.ts` the amounts. `tests/provider-list.test.ts`,
`tests/history-providers.test.ts` and `tests/server-settings-routes.test.ts`
cover what a person sets in the app, and `tests/own-settings.test.ts` that the
page and the server read it alike. `npm run typecheck` runs
TypeScript's compiler with `strict`, which keeps a `bigint` and a `number`
apart.

## Injection Prevention

The page shows text that comes from outside the app: a token's name from the
chain, a wallet's name from an extension, a message from an rpc endpoint. None
of it is ever parsed as HTML.

- **Templates and `textContent`.** The page draws no HTML from a string. A row
  is a `<template>` element of the page's own HTML, cloned by `cloneTemplate`
  in `lib/ui/template.ts` and filled with `textContent`, which never parses
  markup. Were a script element injected all the same, the Content Security
  Policy admits script from the server's own files only, so it would not run.
- **One module sends the page's requests.** `lib/ui/api.ts` is the only page
  module that calls `fetch`. It sets `x-gofurs: 1` on every POST, and reads
  every answer's error.
- **The lint rules.** ESLint is an outside party's linter for JavaScript and
  TypeScript. `npm run lint:js` runs it over every file with the rules in
  `eslint.config.ts`, and a warning fails it:

  | Rule                    | What it bans                                                                                                                                                                                                                                   | Where                                                                          |
  | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
  | `no-restricted-syntax`  | An assignment to `innerHTML`, `outerHTML` or `srcdoc`; a call of `insertAdjacentHTML`, `setHTML`, `setHTMLUnsafe`, `parseHTML`, `parseHTMLUnsafe`, `createContextualFragment` or `parseFromString`; and `document.write` or `document.writeln` | Every file                                                                     |
  | `no-restricted-syntax`  | An assignment to a property of `window`, and `import()`                                                                                                                                                                                        | Every file                                                                     |
  | `no-restricted-syntax`  | `Math.random()`                                                                                                                                                                                                                                | Every file but the tests                                                       |
  | `no-restricted-globals` | `fetch`, `XMLHttpRequest`, `WebSocket` and `EventSource`                                                                                                                                                                                       | Page code: `app/` and `lib/ui/`, except the server's files and `lib/ui/api.ts` |
  | `no-restricted-globals` | `localStorage`, `sessionStorage`, `indexedDB`, `caches` and `cookieStore`                                                                                                                                                                      | Page code, except `lib/ui/browser-store.ts`                                    |
  | `no-restricted-globals` | `console`                                                                                                                                                                                                                                      | Page code, except `lib/ui/page-log.ts`                                         |
  | `no-restricted-imports` | The rpc factories of `@solana/kit`, and the packages they are built from                                                                                                                                                                       | Every file but `lib/rpc/rpc-decider.ts`                                        |

- **The log.** `cleanLine` in `lib/log/log-line.ts` shows every control
  character in a log line as its code, a line break among them, except color
  codes and tabs. So text from outside cannot drive the person's terminal, or
  add a line of its own to the log.

**Kept by:** `npm run lint:js`, with no `eslint-disable` for one of its rules.
`tests/lint-config-bans.test.ts` and `tests/lint-page-doors.test.ts` show that
each ban holds where it should.
html-validate, an outside party's HTML linter, fails an inline `style`
attribute (`npm run lint:html`). `tests/page-markup.test.ts` holds each page to
no style and no script of its own, `tests/ui-api.test.ts` covers the header,
and `tests/log.test.ts` the log's cleaning.

## Filesystem Safety

No path comes from a request. Three come from the command line, where the
person who starts the app chooses them: `--overrides <folder>`,
`--data <folder>` and `--log-file [path]`.

- **What the running app reads.** The settings, from `config/defaults/` and
  from the overrides folder, by names that must match `^[a-z0-9_-]+\.json$`,
  so no path leaves those two folders (`lib/config/read-config.ts`). The
  page's files and the saved logos, from fixed places, as it starts. An app
  that `npm run build-and-start` started also reads the page's files again
  after each new build of them. The record of the copy that runs, from the
  account's data folder. And its own code, with its dependencies' code. It
  never reads its own logs.
- **What writes a file.** The running app writes three files of its own, and
  none into the folder it is installed in. Only the build writes there:

  | Program                                                          | Where it writes                                                                                                                                                                                                                                                                                                                                                                                                                    |
  | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | The running app                                                  | Into its data folder and its log folder, which the system gives the account for a program's own use ([The Files the App Keeps](#the-files-the-app-keeps)). Transactions are remembered in memory only. The page sets no cookie. It keeps four values in the browser's local storage, which is the browser's to write and not the app's ([The Browser's Storage](#the-browsers-storage))                                            |
  | The build, `npm run build`, and the watch, `npm run build:watch` | Into `app/staking/dist/` and nowhere else: the pages, the files that they name, the tokens' logos, and `launcher.js` when the package is packed. The watch writes only the first two. There either one also removes what an earlier build wrote of the same files. Each write goes to a temporary file beside its place and is then renamed, so an app that starts meanwhile never reads half a file (`lib/storage/build-file.ts`) |
  | An install for the whole account, and `npm run desktop-icon`     | The app's icon: onto the person's desktop, on Linux also into their applications menu, and on macOS a small program file into the app's data folder. On Linux the install runs through `sudo`, as root. Root writes into no folder of a person's: a second process makes the icon, as the person who typed the command, and is handed none of root's paths (`lib/desktop-icon/owner.ts`)                                           |
  | `npm run build:pages`, a development command                     | Into `_site/`                                                                                                                                                                                                                                                                                                                                                                                                                      |
  | `npm run spec`, a development command                            | Into folders of its own under the system's temp directory, and into `logs/spec-report.txt`                                                                                                                                                                                                                                                                                                                                         |

- **The served-file list.** The server gives ten files, from a fixed list:
  `LISTED` in `app/staking/server/app-files.ts`. It reads them from the folder
  that the build writes, `app/staking/dist/`. A request's path is looked up
  among their addresses, and is never joined to a folder. Any other path is
  tried as an API route, then answered 404. So is the name of anything else in
  that folder, such as the installed command.

  | Plain address                                           | The file                                    |
  | ------------------------------------------------------- | ------------------------------------------- |
  | `/`                                                     | The app's page, `index.html`                |
  | `/app.js`                                               | The page's script                           |
  | `/user-manual.html`, `/disclosure.html`                 | The page of that name                       |
  | `/styles.css`                                           | The stylesheet                              |
  | `/favicon.svg`, `/favicon.ico`, `/apple-touch-icon.png` | The page's icon                             |
  | `/token-logo.png`, `/staking-token-logo.png`            | A saved logo; 404 when the build saved none |

  Each but the three pages is served at an address with a fingerprint of its
  content, so that a browser can keep it
  ([The Files It Serves](engineering.md#the-files-it-serves)). Each but the
  pages and the logos has the fingerprint in its name in the folder too. It is
  not served when that name does not fit what it holds.

**Kept by:** `npm run audit:security` runs the rule
`security/detect-non-literal-fs-filename` of eslint-plugin-security, an outside
party's ESLint plugin, over every file. The few modules that open a path held
in a variable are exempt, each with its reason, in the table
[Exempt files](claude/CLAUDE-SECURITY.md#exempt-files).
`tests/lint-config-security.test.ts` holds the exempt files to that table.
`tests/server-pages.test.ts` asks for paths that climb out of the folder, and
`tests/read-config.test.ts` covers the names. `tests/icon-owner.test.ts` covers
whose desktop the icon goes on, and `tests/icon-shortcut.test.ts` that no path
in it can end its quotes and add a command.

## The Files the App Keeps

The app writes three files while it runs. An installed app writes them where
the system keeps a program's data and logs for the account that runs it. A
checkout keeps its logs in its own `logs/`
([installation notes](installation-notes.md#what-the-app-writes-while-it-runs)
name each folder). Each is made with a mode that lets only that account read
it, and so is a folder the app makes for it (`lib/storage/owner-only.ts`).
Windows has no such modes: a file there has the rights of the folder it is in,
which is the person's own. What a person sets in the app is in none of them:
their browser keeps it ([The Browser's Storage](#the-browsers-storage)).

- **`running.json`, the copy that runs.** Its process, the address it listens
  on, and since when. The app removes the record as it stops. A record is never
  believed by itself. The address in it must be one of this computer's own, or
  it is no record, and what is at that address is asked for the app's name. So
  a changed record cannot send the browser to another website, and one that a
  killed copy left behind stops no start.
- **The log and the error log.** They name the wallet that was connected, its
  stakes and its transactions, and what went wrong. Each keeps within
  `maxMegabytes` of `config/defaults/logging.json`, 5 as shipped, and one older
  file beside it. The app sends them to no one. A person who gives a log to
  someone who helps shows them the wallets in it.

What no log ever holds is a key, or an address that can carry one:

- **An endpoint is named, never addressed.** The code writes its name.
- **A request is named by its method and its path**, never by what follows the
  path (`lib/http/page-handler.ts`). A person could have pasted anything into a
  field of the page.
- **A web address ends with its host.** `lib/log/log.ts` cuts each one, in a
  line and in a stack, in every place the log is kept. It is the second wall,
  for an error that someone else's code wrote.
- **The lint rule** `gofurs-del-sol/no-secret-logging` refuses a log call that
  is handed a value whose name says it is a secret.
- **The page's log,** in the browser's console, keeps to the same rules, and
  has no line with what a person typed or with a transaction's bytes.

**Kept by:** `tests/log-file.test.ts` and `tests/run-record.test.ts` cover the
modes, and what a damaged or a changed file does.
`tests/server-settings-routes.test.ts` and `tests/history-providers.test.ts`
hold every message, and what the page shows, to no key and no address.
`tests/log.test.ts` covers the cut of an address, and
`tests/no-secret-logging.test.ts` the lint rule, which `npm run audit:security`
runs over every file.

## The Browser's Storage

The app has no account of anyone, so what it keeps for a person is in that
person's own browser. The page keeps four values in the browser's local
storage, each only once there is something to keep:

- **What the person set in the app**, under the key
  `gofurs-del-sol-staking:settings`: their order of the rpc endpoints, by
  name; their list of history providers, with their keys to those that need
  one; and how often prices are updated.
- **The final part of the chain's past**, under the key
  `gofurs-del-sol-staking:past`, for faster loading: a copy of what the app
  worked out from it ([The Kept Past](architecture.md#the-kept-past)).
- **A copy of the coin's logo**, under the key `gofurs-del-sol-staking:logo`,
  and **one of the staking token's**, under the key
  `gofurs-del-sol-staking:staking-logo`, so that a logo shows also when the
  request for it fails.

A browser keeps a store for each address, whatever program answers there. So
all four are read by whoever can use the browser's profile, and by a page that
another program serves at the app's address, `http://127.0.0.1:4747` as
shipped, while the app is not running. No other website reads them, and the
page's Content Security Policy lets no script run there but the app's own.

What the person set:

- **Why not a cookie.** A browser sends the cookies of `127.0.0.1` along to
  every program that listens on that computer, whatever its port. A key would
  go to each of them. Local storage is sent to no one by itself.
- **Where it goes.** The page sends it to the app's server, in the body of each
  request whose answer goes by it, and never in an address, which can end up in
  a log on the way. The server uses it for that answer, sends a key on to its
  own provider alone, and writes none of it down.
- **How long the server has it.** A list of history providers is in the
  server's memory only while a request that brought it is under way. Then it is
  gone, with its addresses, its keys and what its providers told, since any of
  them could be malicious (`lib/chain/past-lists.ts`). Node's `fetch` would hold
  the addresses of its first 250 requests until the app ends, so the app has it
  hold none (`keepNoAddresses` in `lib/rpc/endpoint-transport.ts`). What Node's
  own HTTP client still has for a while is the name of a provider's host, with no
  key: it keeps the connection open for a further request.
- **Without a list.** A request that brings none goes by the server's own,
  `historyEndpoints` in `rpc.json`. It is the list that the app shows until a
  person sets one.
- **The orders of the rpc endpoints.** They are names from `rpc.json`, and nothing
  else. The server holds the eight that were used last
  (`lib/chain/chain-orders.ts`).
- **What a key is.** One to a service that reads the chain. It is no wallet's
  key, and moves nothing. It is stored as plain text, since the page must be
  able to use it by itself.
- **Checked twice.** The page checks the stored value as it reads it, and takes
  one of any other shape for nothing set (`lib/config/own-settings.ts`). The
  server checks it again in each request.
- **Cleared at a press.** Settings, Clear Local Settings removes it. Each open
  tab runs by itself. So another one keeps what it read as it opened, a key
  included, until it is reloaded or closed. A change of the history providers
  that is made there stores the list of that tab again. The dialog says that
  another open tab keeps its settings, and the User Manual says to reload or
  close it.

The final part of the past:

- **What it holds.** The stake pool's transactions counted by day, and when the
  pool opened. And for the wallets connected most recently, 20 as shipped
  (`browser.wallets`): the wallet's address, and each of its stakes with its
  amount, its lock-up, when it was made and unstaked, the two transactions that
  did so, and what it was paid. All of it is public on the chain. It holds no
  key, no seed phrase, no setting and no price.
- **What it tells.** Which wallets were connected in this browser.
- **How much.** All of it takes at most `browser.characters` characters,
  2,000,000 as shipped, and a wallet's past takes a few thousand. What does not
  fit is let go, the wallet seen longest ago first. With `characters` at 0 the
  page stores nothing of the past, and removes what an earlier visit stored.
  The server then takes none from a browser either.
- **Never trusted.** The server checks what it is handed each time: its shape,
  and the network, the pool, the wallet and the reward vaults it was read of.
  It does not check it against the chain again, which would be the read that
  the copy spares. So the copy is used only to show the past: the timeline of a
  wallet's stakes, the activity map, when the pool opened, and the transaction
  a calendar entry names. No transaction is built from it, and no balance, open
  stake or reward comes from it. Those are read from the chain.
- **Deleted at a press.** Settings, Stored History has a button that deletes
  the value. The page then stores nothing more until it is reloaded or opened
  again. Another open tab of the app runs by itself, and can store the history
  again. The dialog says so, and the User Manual says to close the app's other
  tabs first. What the server read through its own list of providers, it still
  holds for as long as it runs. So the app can show that past from there until
  the server is started again.
- **The stop is never stored.** The page holds in its memory that it stopped,
  so the stop ends when its tab is reloaded or closed.

The copies of the logos:

- **What they hold.** The pictures alone, as text: about 30,000 characters and
  46,000 as shipped. Nothing of them is the person's.
- **What one can do.** Nothing but be shown. The page takes a stored text only
  when it is the data of a PNG, and shows it as an element's background. So
  neither the stored text nor the picture can run as code.
- **When one changes.** At each visit the page asks the server for its picture,
  and stores that one when it is another. When the server has none, or does not
  answer, the copy stays.
- **How they are deleted.** In the browser's own settings, with the rest of the
  site's data. The next visit stores them again.

Of all four:

- **One module.** `lib/ui/browser-store.ts` is the only page code that reaches
  the browser's storage. It takes the storage from the page's entry point, and
  answers every way a read or a write can fail. What is kept is decided in
  three places alone: `app/staking/ui/local-settings.ts`,
  `app/staking/ui/kept-past.ts` and `app/staking/ui/token-logos.ts`.
- **Safari's notice.** Safari deletes what a site has stored once seven days of
  use have passed without a click, a tap or a key press on the site, and tells
  neither the person nor the page. So in Safari alone, at each visit, the page
  shows a notice before it stores anything: it says what will be stored, and
  that closing the tab stores nothing. Choosing Continue is such a click. The
  page then asks Safari to keep what it stores (`navigator.storage.persist`),
  and Safari alone decides. `isSafari` in `lib/ui/browser.ts` is the page's one
  question about a browser's name.

**Kept by:** `npm run lint:js` refuses `localStorage`, `sessionStorage`,
`indexedDB`, `caches` and `cookieStore` in page code outside
`lib/ui/browser-store.ts`, and `tests/lint-page-doors.test.ts` holds that ban.
`tests/ui-browser-store.test.ts` covers each way the storage can fail.
`tests/page-local-settings.test.ts` and `tests/own-settings.test.ts` cover what
the person set, and that no line of the page's log has a key or an address of
it. `tests/page-token-logos.test.ts` covers the copies of the logos.
`tests/page-kept-past.test.ts`, `tests/page-kept-keeper.test.ts` and
`tests/page-kept-hand.test.ts` cover what is kept, when, and what is handed to
the app, and `tests/page-kept-facts.test.ts` that a deletion stops the writing,
and for how long. `spec/stored-history.pml` checks the rules of writing and
deleting in two tabs, in every order of events.
`tests/page-provider-changes.test.ts` and `spec/settings.pml` hold that a change
which was on its way as the settings were cleared in the same tab stores no key.
`tests/chain-past-lists.test.ts`, `tests/service-own-settings.test.ts` and
`spec/settings.pml` hold that a list of providers is gone from the server with
the last request that brought it.
`tests/ui-browser.test.ts` covers which browsers see the notice, and
`tests/kept-schema.test.ts`, `tests/kept-past.test.ts` and
`tests/kept-exchange.test.ts` the server's checks.

## Hosting the App for Others

One server merely serves the same exact content to every client, however many
there are ([One Server, Any Number of Clients](architecture.md#one-server-any-number-of-clients)).
It has no account, no session and no cookie to steal, and no one's settings to
give away. So the app can be hosted on the Internet as a public app. The
README's [Hosting](../README.md#hosting) says how. A public copy differs from
one on a person's own computer in these ways:

- **The way in.** The server still answers its own computer only. A web server
  of the host's own stands in front, speaks HTTPS with the visitors, and passes
  each request on under the app's own address. It writes the app's address in
  the place of its own in `Host`, and in an `Origin` that is its own. The
  `Origin` of any other website stays as it is, and the app refuses it. So a
  page of another website can still change nothing. HTTPS also covers what a
  request brings along, a key to a history provider among it.
- **The visitors trust the host.** The host's server sees each visitor's wallet
  address, each transaction, and each key to a history provider, as they pass
  through it. Its log names the wallets. And a host could serve a changed app.
  The visitor's last check is the wallet's own window, as always.
- **Only a wallet's owner can stake, claim or unstake with it.** Nothing
  happens on the chain before the owner approves it in their own wallet, in
  their own browser. No one else can do that through a public copy.
- **Anyone can ask.** The checks of `Host`, `Origin` and `x-gofurs` hold a
  browser's pages, and no other program. So anyone can ask a public copy for
  any wallet's figures, which are public on the chain. A program can also ask
  it to prepare a transaction for a wallet that is not its own. That moves
  nothing. The owner, with their wallet connected, is then shown a transaction
  they did not ask for, waiting for their signature. Cancel ends it. The
  program can also decline, or replace, one that waits for the owner's
  signature: the owner starts again, and nothing was paid. It cannot sign one,
  or stop one that is signed.
- **An address of a visitor's choice.** A visitor can add a history provider by
  its address, and the host's server is what asks it. The address must be an
  https one, and an answer that sends the server on elsewhere is not followed.
  What the visitor learns is whether an rpc service answers there, and why it
  cannot be used if not. The server reads an answer up to 32 megabytes. What
  such a provider says goes into that visitor's answers alone, and how far it
  says that the chain has got is held against no other list. All of it is gone
  from the server once the request is over. A host keeps the server off its
  private networks all the same: the README's example does.
- **A past of a visitor's making.** The server cannot tell a made-up past that
  fits from a true one. What a browser hands over with a request that goes by
  the server's own list is shown to others. No transaction is built from it. A
  host sets `characters` to 0, under `browser` in `history.json`, and the server
  takes none.
- **No limit for each visitor.** The Rpc Decider paces what the app asks of each
  rpc endpoint, so many visitors make the app slow, and do not get it shut out.
  The app does not count what one visitor asks for, nor how many lists of
  history providers their requests bring at one time. A web server or a service
  in front can.

**Kept by:** `tests/http-guard.test.ts` covers a request with another website's
`Origin`, `tests/rpc-endpoint-transport.test.ts` an answer that sends the
server on, and `tests/service-kept.test.ts` that nothing is taken where
`characters` is 0. `tests/chain-past-lists.test.ts` and
`tests/rpc-endpoint-records.test.ts` cover a provider that says something false
of how far the chain has got. The web server in front is the host's own, and no
test here covers it.

## Third-Party Links and Data

| Link or data    | How the app treats it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The Buy link    | The Buy button leads to another website: Raydium, a decentralized exchange, as shipped (`buy.url` in `config/defaults/staking.json`). It first opens a dialog, "Before You Leave This App", which shows the full address and says: "There is no guarantee of the security of the linked website. You accept all responsibility for any consequences of pressing the button, and of anything you do on that website." Its first button is "Stay Here". The link carries the token's mint, and no referral code                                                                                                                                                                                                                                                                        |
| The logo's link | The coin's logo in the top row leads to the page of the token's liquidity pool on DEXTools, an outside party's website of charts, as shipped (`liquidityPool.url` in `config/defaults/staking.json`). It opens in a new tab, like a link to the explorer, and its name says so before it is pressed: `DEX Liquidity Pool: opens on www.dextools.io, in a new tab`                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Explorer links  | The block explorer is an outside party's website that shows the chain's accounts and transactions: Solscan, as shipped. A link to it, and every other link that leaves the app, carries `target="_blank"` and `rel="noopener noreferrer"`. So the site that opens gets no hold on the app's window, and is not told which page it came from                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Prices          | Numbers, never code. The server asks GeckoTerminal, an outside party's price service, through the npm package `crypto-price-fetchers`, which is another of the owner's projects. A price is used as a number and shown as text, and no transaction depends on one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The logos       | Checked images, never code. Each install fetches the coin's logo from DEX Screener, an outside party's website of prices, and the staking token's from wsrv.nl, an outside party's service that sends an image in another size. Each fetch has 20 seconds and 256 kilobytes, all as shipped (`config/defaults/token-logo.json`). It accepts a PNG only, told by the file's first bytes and never by its name, of at most 1,024 pixels a side (`lib/token-logo/png.ts`). An SVG is not accepted, since an SVG can carry script. The server checks the saved files again when it starts. A logo that fails is left out. The page takes no picture that the browser cannot decode as one, from the server or from its own copies. Where it has no logo of the coin, it writes `$gofurs` |

The project runs no server of its own, so the app reports nothing to the
project or to its owner. What each other party learns
([docs/infra.md](infra.md) describes each service). The computer meant is the
one the app's server runs on:

| Who                                                                                                                                                                  | What they learn                                                                                                                                                  | When                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Whoever hosts the app, where that is not the person                                                                                                                  | The person's IP address, their wallet's address, each transaction, and each key to a history provider that they set                                              | While the app is open                                     |
| The rpc endpoint in use                                                                                                                                              | The computer's IP address, the accounts the app reads, a connected wallet's among them, and each signed transaction                                              | While the app runs                                        |
| The provider of the chain's past in use                                                                                                                              | The computer's IP address, the stake pool, the accounts of a connected wallet's stakes, the transactions read, and the person's key where the provider needs one | When the Stats section or a wallet's past stakes are read |
| GeckoTerminal                                                                                                                                                        | The computer's IP address, and the addresses of the two tokens priced. No wallet's address                                                                       | While the app runs                                        |
| The coin logo's host                                                                                                                                                 | The computer's IP address, and the token's mint                                                                                                                  | Once for each build                                       |
| wsrv.nl, for the staking token's logo                                                                                                                                | The computer's IP address, and the address of the picture                                                                                                        | Once for each build                                       |
| npm, or GitHub for a copy that came from there                                                                                                                       | The computer's IP address. The request says nothing of the person, and does not name the version that runs                                                       | When a person opens _Check for Updates_                   |
| The block explorer, the site of the Buy link, that of the logo's link, the page where a provider gives its keys, and GitHub, for _Feedback_ and the links of _About_ | What a browser sends to any site, and the address or the transaction an explorer's link names. What a person writes on GitHub is public                          | When the person follows a link                            |
| The browser wallet                                                                                                                                                   | Each transaction it is asked to sign                                                                                                                             | When the person signs                                     |

**Kept by:** `tests/page-markup.test.ts` fails a link that opens a new tab that
could reach back into the page, and `tests/page-links.test.ts` covers the
explorer's links. The `tests/token-logo-*.test.ts` files cover the logos,
`tests/usd-prices.test.ts` the prices, and `tests/release-check.test.ts` the
question to npm or GitHub. No test asks an outside service.

## Supply Chain & Dependencies

`package.json` names each dependency by a range, and has no `overrides`.
`package-lock.json` records the exact version and the checksum of every package
of one install, and the workflows install from it with `npm ci`. Whoever
installs a release gets those same versions
([Dependencies](engineering.md#dependencies)). Four audits and two linters
check what is installed, what is written, and what GitHub runs:

| Command                   | The tool                                                                                                                                                                                  | What fails it                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `npm run audit:npm`       | `npm audit --audit-level=high --omit=dev`, which asks npm's advisory database: the one stage of the gate that reaches an outside service                                                  | A finding of high severity or above in a dependency that ships                                                                   |
| `npm run audit:secrets`   | secretlint, an outside party's scanner for credentials, with its recommended rules                                                                                                        | A credential in any file that `.gitignore` does not leave out                                                                    |
| `npm run audit:keys`      | This project's own scan, `scripts/solana-key-scan/`, of every file that git tracks or would track                                                                                         | A Solana keypair, as a byte array or as base58 text, or a seed phrase of 12 or 24 BIP-39 words whose checksum holds              |
| `npm run audit:security`  | ESLint with `eslint-security.config.ts`: eslint-plugin-security, another outside party's plugin, eslint-plugin-no-secrets, and this project's own rule `gofurs-del-sol/no-secret-logging` | An unsafe pattern, text random enough to be a secret, or a log call handed a value named as a password, a key, a token or a seed |
| `npm run lint:zizmor`     | zizmor, an outside party's security linter for GitHub Actions workflows                                                                                                                   | A security finding of high severity in a workflow                                                                                |
| `npm run lint:actionlint` | actionlint, an outside party's linter for the same workflows                                                                                                                              | Any mistake in a workflow                                                                                                        |

| Practice            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install scripts     | npm 12 and newer run no package's install script unless told that they may. The README's install command allows two, and no other package's: `--allow-scripts=gofurs-del-sol-staking-fun,esbuild`. The first is this app's own, which fetches the logos and makes the icon. The second is that of esbuild, a tool that the app needs: the server runs from its TypeScript with tsx, and tsx needs esbuild. For an install from source or from a GitHub release, npm runs the app's own script alone, as `allowScripts` in `package.json` says ([Install Scripts and npm's Warnings](infra.md#install-scripts-and-npms-warnings))                                                                                                                                                                                                                        |
| GitHub Actions      | A workflow is a file in `.github/workflows/` that tells GitHub what to run, and when. Each of the five names every action by the full commit of one of its releases, since a tag can be moved. Each has `permissions: {}` at its top, and grants a job only what that job uses. Each checks out with `persist-credentials: false`, and installs with `npm ci --ignore-scripts`, so no dependency's install script runs on GitHub's machines. The install test is the one exception: it installs the app as a person would, inside containers of its own                                                                                                                                                                                                                                                                                                 |
| Exact versions      | A person's install takes every package in the exact version that the app was tested with. The npm package names them in its own `package.json`, which `prepublishOnly` writes from `package-lock.json`. The download on GitHub has `package-lock.json` in it, for `npm ci`. So a new version of a dependency that an attacker put out reaches no one who installs a release made before it                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A verified download | Each GitHub release has a tarball, and a file with its SHA-256 hash. The README's steps check the one by the other before anything of it runs. That shows that the file arrived whole and unaltered. Both files come from the same release, so the check is no proof against someone who can change the release itself                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Releases            | `publish.yml` never publishes by itself. On a published GitHub release it checks that the tag is the version in `package.json`, runs `npm run check:ci`, and stages the package with `npm stage publish --provenance --access public`. The owner approves the staged version on npm, with two-factor authentication. No npm token is stored in the repository: the job that stages proves who it is with an OpenID Connect token that GitHub issues for that workflow. The gate runs in a job of its own, before it, which can ask for no such token. Nothing it writes reaches the job that stages, which checks the release's commit out anew and runs none of the gate's tools. One more job adds the download to the release. It alone may write to the repository's releases, and gives its token to its last step alone, which runs GitHub's `gh` |

**Kept by:** the `audit` stage of the gate, which runs the four audits in
order, and `npm run lint:github-actions`, which runs the two linters. The
workflow `security-audit.yml` runs each audit again as a job of its own, on
every pull request to `main`. `tests/workflows.test.ts` and
`tests/workflows-each.test.ts` hold the five workflows to the rules above, read
as text.

## Runtime Hardening

| Control                      | What the app does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Where                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Graceful shutdown            | The first Ctrl+C, a SIGTERM, or a closed window starts an orderly shutdown. The app stops listening, and answers the page's waits for news. It ends its waits on the rpc endpoints, on the providers of the past, and on the services for prices and updates. Then it waits until the requests in flight are answered, and logs each step. A second Ctrl+C quits at once. A transaction that was sent is still settled by the chain. One that was signed, and was still being checked, is not sent, and the log says so         | `lib/shutdown.ts`                                                                        |
| Request deadlines            | A request that reads the chain waits `readDeadlineSeconds` at most. What asks the history providers waits `historyDeadlineSeconds`: the read of a wallet's past stakes or of the pool's past, a calendar file, and a check of a person's own list. They are 30 and 600 seconds as shipped, in `config/defaults/page.json`. Past its deadline a request is answered 503 with a sentence the page shows. A transaction still being prepared then is not registered, so none is left waiting for a signature that nobody asked for | `lib/http/deadline.ts`                                                                   |
| Body size limits             | 56 KiB for a request's body, with what the person set in it, and 1,232 bytes for a signed transaction. A body that can bring along what the browser kept of the past may take 56 KiB more than the page may keep: 2,000,000 characters as shipped, `browser.characters` in `history.json`. An answer of an rpc endpoint is read up to `maxAnswerBytes` of `rpc.json`, 32,000,000 as shipped                                                                                                                                     | `lib/http/body.ts`, `lib/chain/signed.ts`, `lib/rpc/endpoint-transport.ts`               |
| One copy at a time           | A start looks for a copy that runs, by its record and by the port. When there is one, the start says so in the log and ends, and leaves that copy as it is. So two copies never write into one log, or ask the same endpoints twice over. The port is taken before the chain is asked for anything. Until the app is ready it serves its page, and answers a request of the API 503, `The app is still starting. It goes on by itself once it is ready.`                                                                        | `lib/launcher/one-copy.ts`, `lib/http/node-adapter.ts`, `app/staking/server/starting.ts` |
| Uncaught errors              | An error that nothing caught is written to the log and to the error log with its stack, and then ends the app with exit code 1. One in the page goes to the browser's console, and the page tells the person                                                                                                                                                                                                                                                                                                                    | `lib/log/crash-watch.ts`, `lib/ui/uncaught.ts`                                           |
| Endpoint names, never URLs   | An rpc endpoint's URL can carry an api key. The log, every error, the page and the route `/api/rpc-endpoints` name an endpoint by its `name`. `redact` replaces the URL, and a key in it, by the name in every failure the Rpc Decider logs, and in what an endpoint's own answer says is wrong, which is also cut at 300 characters. The decider's maps are keyed by a SHA-256 hash of the URL                                                                                                                                 | `lib/rpc/endpoint-transport.ts`, `lib/rpc/endpoint.ts`                                   |
| What an error tells the page | An error written for a person reaches the page as its own sentence. Any other is logged with its stack, and answered 500, `Something went wrong in the app. Its error log says what: the User Manual, under Troubleshooting, says where that is.` So no stack trace reaches the page                                                                                                                                                                                                                                            | `lib/http/respond.ts`                                                                    |
| One retry                    | The Rpc Decider is the only code that asks a failed rpc call again. It paces requests under each endpoint's limits, and holds every request for a pause when all endpoints fail                                                                                                                                                                                                                                                                                                                                                 | `lib/rpc/rpc-decider.ts`                                                                 |

**Kept by:** `tests/shutdown.test.ts`, `tests/server-routes-deadlines.test.ts`,
`tests/http-body.test.ts`, `tests/http-node-adapter.test.ts`,
`tests/rpc-endpoint-transport.test.ts`, `tests/rpc-decider-http.test.ts` and
`tests/http-respond.test.ts`. `tests/one-copy.test.ts` and
`tests/server-one-copy.test.ts` cover the one copy, and
`tests/server-logs.test.ts` an uncaught error. `spec/rpc-failover.pml` checks
the Rpc Decider's failover in every order of events.

## Code Review Controls

| Control                                  | What it does                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every change goes through a pull request | Work is done on a feature branch, and the merge to `main` happens on GitHub. `.githooks/pre-push` refuses a push to `main`, and runs the gate before any other push                                                                                                                                                           |
| GitHub runs the checks again             | On each pull request to `main`, `ci.yml` runs `npm run check:ci`, the gate without the Spin models, and installs the app in a new container of Ubuntu, as the README says. `security-audit.yml` runs the four audits. Whether a merge must wait for them is a setting of the repository on GitHub, which no file here records |
| No silent exception                      | No comment switches a lint rule off, and no project file is left out of a lint pass: `tests/lint-config.test.ts` fails both. An exception to a security lint rule is an override for named files in `eslint-security.config.ts`, with its reason, listed under [Exempt files](claude/CLAUDE-SECURITY.md#exempt-files)         |
| A change to a model is the owner's       | A change to a Spin model, to a mutant or to a size waits for the owner's yes ([docs/claude/CLAUDE-SPIN.md](claude/CLAUDE-SPIN.md))                                                                                                                                                                                            |

**Kept by:** the gate itself, the pre-push hook and the two workflows.
`tests/lint-config.test.ts` fails a file left out of an ESLint pass and a rule
switched off in a comment, and `tests/lint-config-security.test.ts` an
exemption that the table lacks.

## Test-Time State Protection

A test never writes a file of the project or of the person. It gives the code a
reader of its own for settings (`tests/helpers/config.ts`), which never sees
this computer's overrides, and a folder of its own under the system's temp
directory for anything else. A test that starts the app hands it such a folder
for its data and its logs, so the person's own are left alone.

The gate runs the tests through `npm run test:folders-kept`
(`scripts/folders-kept/`). That command records the size and the modification
time of each file under `config/`, and each folder's own time, runs
`npm run test:coverage`, and compares. A file made, removed or written is
named, even one that was put back. The last line is
`[folders-kept] config/ holds what it held before the tests`, or it names the
breach: the command then exits with code 3 when the tests themselves passed. It
exits with 2 when a test failed, or when the tests ran too little of the code.

**Kept by:** `npm run test:folders-kept`, which is the gate's test stage, and
`tests/folders-kept.test.ts`.

## What the App Does Not Protect Against

| What                                                           | Why the app cannot stop it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | What still holds                                                                                                                                                                                                                           |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A compromised wallet extension or browser                      | The wallet holds the keys, and the browser shows the page. An extension that signs something other than what it shows, or a browser that alters the page, is outside what the app can check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The server refuses signed bytes that lack what the app planned. It cannot refuse instructions that a wallet added                                                                                                                          |
| A malicious rpc endpoint, such as one a person adds themselves | An endpoint in an override of `rpc.json`, and a provider added under Settings, History Providers, must have an https address, and must answer the configured genesis hash, a healthy state and a recent slot. A provider of the past must hold the pool's first transaction too. One that sends the app on to another address is not followed there. Nothing more is checked: the app does not verify an endpoint's answers, and it relies on the shipped endpoints, which are outside parties' services, in the same way. A dishonest endpoint can show false balances, stakes and rewards, can say that a trial run passed when the transaction would fail, and can drop a transaction. A dishonest provider of the past can show false past stakes and false counts of the pool's transactions, and no more | It cannot alter a signed transaction: a changed byte makes the signature false, and the chain refuses it                                                                                                                                   |
| The staking program itself                                     | The app calls the SPL Token Staking program of Mithraic Labs, and does not own it. The program's upgrade authority can replace its code, and the replacement could do anything with what the pool's vaults hold. No public record proves that the deployed program was built from the published source ([Who Controls What](blockchain-contract-info.md#who-controls-what))                                                                                                                                                                                                                                                                                                                                                                                                                                    | Nothing the app can add: every staker relies on that authority                                                                                                                                                                             |
| The linked buy site                                            | The site behind the Buy button is another party's, and the app has no part in what happens there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The app warns before it opens the site                                                                                                                                                                                                     |
| A changed value in the browser's storage                       | Anyone who can use the browser's profile can change what the page stored there. So can a page that another program serves at the app's address while the app is not running. The server checks each value's shape, and of the past that it is of this network, pool and wallet. It does not check the past against the chain again, and a provider that someone put into the list passes if it answers as one                                                                                                                                                                                                                                                                                                                                                                                                  | None of them reaches a transaction, a balance, an open stake or a reward. The past, and a provider of it, only draw the past, and a logo's copy is only a picture. Settings, Stored History and Settings, Clear Local Settings remove them |
| Other programs on the same computer                            | The checks of `Host`, `Origin` and `x-gofurs` hold a browser's pages. A program running under the person's own account can send the server any request with any header: it can have a transaction prepared, or have one that waits for its signature replaced or declined. It can also read and change the files of the person's browser, a key to a history provider among them                                                                                                                                                                                                                                                                                                                                                                                                                               | It cannot sign a transaction                                                                                                                                                                                                               |

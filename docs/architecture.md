# Gofurs del Sol Staking — System Architecture

Gofurs del Sol Staking is a web app that a person runs on their own
computer. With it they stake GOFURS, the token of Gofurs del Sol, in its
staking pool on Solana's main network, claim the pool's rewards, and
unstake. This document says what the system is made of, which outside
services it reaches, and how a request and a transaction pass through
it.

The system is one process and one page. A server written in TypeScript
runs on Node.js, the JavaScript runtime. It listens on the computer's
loopback address, which only programs on the same computer can reach,
and serves one page to a browser there. The page connects a browser
wallet, which holds the person's keys and signs. The server reads the
chain and sends each signed transaction. The app never takes, holds or
stores a private key, and it keeps nothing on disk between runs. The
page keeps a copy of the chain's final past in the browser, to spare a
read at the next visit.

How the code is built is in [docs/engineering.md](engineering.md). The
defenses are in [docs/security.md](security.md). What runs where, and
what leaves the computer, is in [docs/infra.md](infra.md). The programs
on the chain are in
[docs/blockchain-contract-info.md](blockchain-contract-info.md).

---

## Table of Contents

- [The Parts](#the-parts)
  - [The Server](#the-server)
  - [The Page](#the-page)
  - [The Shared Modules](#the-shared-modules)
  - [The Installed Command](#the-installed-command)
  - [The Build](#the-build)
  - [The Staking Program on the Chain](#the-staking-program-on-the-chain)
- [The Outside Services](#the-outside-services)
- [The API Layer](#the-api-layer)
  - [What Every Request Must Pass](#what-every-request-must-pass)
  - [The Paths](#the-paths)
  - [The Files the Server Serves](#the-files-the-server-serves)
- [Data Flow](#data-flow)
  - [Page to Server](#page-to-server)
  - [Server to Chain](#server-to-chain)
  - [A Stake, From the Form to Final](#a-stake-from-the-form-to-final)
  - [The Kept Past](#the-kept-past)
  - [Where Each Fact Lives](#where-each-fact-lives)
- [Concurrency](#concurrency)
  - [The Page's Latest-Wins Reads](#the-pages-latest-wins-reads)
  - [The Transaction Tracker](#the-transaction-tracker)
  - [The Kept Reads](#the-kept-reads)
  - [One Decision at a Time in the Rpc Decider](#one-decision-at-a-time-in-the-rpc-decider)
  - [The Four Spin Models](#the-four-spin-models)
- [Shutdown](#shutdown)
- [Security Model](#security-model)
- [Technology Choices](#technology-choices)

---

## The Parts

The project has six parts. Five are code in this repository. The sixth,
the staking program, belongs to another party and runs on the chain.

```text
 browser wallet <----> the page <---- http, loopback ----> the server
 (an extension)        (a browser tab)                     (Node.js)
                                                               |
                                      +------------------------+
                                      |                        |
                               the Rpc Decider           the price reads
                                      |                        |
                               rpc endpoints             GeckoTerminal
                                      |
                               Solana's main network: the staking
                               program, the stake pool, the tokens

 the build ---- once, at build time ----> the logo's host
```

### The Server

The server is the code in `app/staking/server/`. It is the one process
of the app.

- **`index.ts`** is the entry point: the only file of the app whose code
  runs when it is loaded. Every other module only declares. It reads the
  command's options and the settings, takes its port, connects to the
  chain, reads the stake pool once, and then serves the page and its
  API.
- **`cli.ts`** declares the command's options and help.
- **`routes.ts`** holds the API: each request the page makes, checked
  and handed to the staking service (`lib/staking/service.ts`).
- **`app-files.ts`** is the fixed map of the page's files: where each
  one is, and the address the browser asks for it by.

Node.js runs no TypeScript from an installed package by itself. So the
server is started with tsx loaded first. tsx is an outside party's npm
package that loads TypeScript files into Node.js. From a checkout,
`npm start` runs `node --import tsx app/staking/server/index.ts`.

### The Page

The page is the code in `app/staking/ui/`: one HTML file, one
stylesheet, and TypeScript modules with no framework. `main.ts` is the
page's entry. The build bundles it, with everything it imports, into one
script.

The page shows five cards: "Your stakes", "Your transaction", "Stake
GOFURS", "The staking pool" and "Stats". Its header has three menus:
Help, Settings and the connected wallet's. The page opens behind its
Disclosure. Until the person acknowledges it, the page reads nothing
from the server and asks no wallet for anything. In Safari a second
notice follows, about what the page stores in the browser
([The Kept Past](#the-kept-past)).

Everything the page shows is an answer of the server, and after each
action it reads the state back from the server. The page holds one
thing of its own: a copy of the final part of the chain's past, in the
browser's local storage, which it hands back to the server at the next
visit. The same folder holds two pages that are served as written: the
User Manual (`user-manual.html`) and the Disclosure
(`disclosure.html`).

### The Shared Modules

`lib/` holds the code that is not tied to the server or the page. Each
folder is one concern:

| Folder            | What it holds                                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/chain/`      | The chain client, the building of a transaction, the check of signed bytes, the follower of a sent transaction, and the transaction tracker.          |
| `lib/config/`     | The reading of the settings files: defaults, overrides merged over them, and the JSON Schema each file is checked against.                            |
| `lib/http/`       | The server's HTTP layer: Node's server as `Request` and `Response`, the check of who sent a request, bodies, answers, deadlines and the page's files. |
| `lib/launcher/`   | The decisions of the installed command.                                                                                                               |
| `lib/log/`        | Log lines: the time in UTC, a color pair for each category, and control characters made safe to print.                                                |
| `lib/prices/`     | Prices in US dollars, and the Sea Creature sizes.                                                                                                     |
| `lib/rpc/`        | The Rpc Decider: the one way the project reaches the chain.                                                                                           |
| `lib/staking/`    | The staking program as the app knows it: account layouts, arithmetic, instructions, plans, reads, views, stats, the past, calendar files and the API. |
| `lib/storage/`    | The files the build writes, and the repository's files as the gate's checks read them.                                                                |
| `lib/token-logo/` | The coin's logo: its fetch, the check that it is a PNG image, and the look for the saved file.                                                        |
| `lib/ui/`         | Page code that is not this page's alone: the one way to the server, typed lookups of elements, latest-wins reads and templates.                       |
| `lib/` itself     | Six modules: kept reads (`cached.ts`), shutdown (`shutdown.ts`), token amounts as text (`format-amount.ts`), base64, and the two error helpers.       |

[docs/engineering.md](engineering.md#the-shared-modules) lists every
module, with what it exports and who calls it.

### The Installed Command

npm installs the app as the command `gofurs-del-sol-staking-fun`. The
command is `app/staking/dist/launcher.js`, which the build bundles from
`app/staking/launcher/index.ts`. Its decisions are in
`lib/launcher/launch.ts`. It starts the server in a second Node.js
process, with tsx loaded first, and hands it the options the person
gave. It passes a stop signal on to the server, and it ends with the
server's exit code. From a checkout, `npm start` runs the server
directly, and the launcher is not used.

### The Build

The build is `scripts/build-page/`, run by `npm run build`, by npm when
it installs the app, and by npm before it packs the app. First it
checks every JSON file under `config/` against its JSON Schema, a
description of what the file's values must look like. It builds nothing
when a file breaks its schema. Then it bundles
`app/staking/ui/main.ts` into `app/staking/dist/main.js` with esbuild,
an outside party's bundler for JavaScript and TypeScript. It assembles
`app/staking/dist/index.html` from `app/staking/ui/index.html`. Three
parts of the page are each written once, in the Disclosure and the User
Manual, and the build copies them into the app's page: the Disclosure's
text, the manual's help topics, and the manual's accuracy notice, "A
best effort, not an audit". Last, it fetches the coin's logo and saves
it beside the page. A logo that cannot be fetched does not fail the
build.
[The Build and the Package](engineering.md#the-build-and-the-package)
has the options and the detail.

### The Staking Program on the Chain

The staking program is not this project's. It is Mithraic Labs'
`spl-token-staking`, a shared program on Solana at
`STAKEGztX7S1MUHxcQHieZhELCntb9Ys9BgUbeEtMu1`. The Gofurs del Sol stake
pool is an account of that program, at
`3RW79ZnKub3CNHpnqtCBJVD3oxUU8gpstdXvhbq7QpqP`. Both addresses are
settings, in `config/defaults/staking.json`.

The app uses three of the program's instructions: `deposit` for a
stake, `claim_all` for a claim, and `withdraw` for an unstake. It reads
the program's accounts by their byte layout (`lib/staking/layouts.ts`),
and repeats the program's arithmetic step for step
(`lib/staking/math.ts`), so that a figure shown before a transaction is
worked out as the program works it out. It copies none of the program's
code. [docs/blockchain-contract-info.md](blockchain-contract-info.md)
explains the program, its accounts and its license. How far to rely on
this project's account of staking is said once, in the User Manual's
notice,
[A best effort, not an audit](https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/user-manual.html#accuracy).

## The Outside Services

The app reaches five kinds of outside service. Three are asked by the
project's code. Two are links that the person follows in the browser.

| Service                              | Who asks it                                    | When                                | What for                                                    |
| ------------------------------------ | ---------------------------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| The rpc endpoints                    | The server, through the Rpc Decider            | While the app runs                  | Every read of the chain, and every send of a transaction    |
| GeckoTerminal                        | The server, through `crypto-price-fetchers`    | While the app runs                  | The prices of GOFURS and of SOL in US dollars               |
| The logo's host                      | The build                                      | At build time only                  | The coin's logo, a PNG image                                |
| The block explorer, and the buy link | Nobody in the app: the page only links to them | When the person follows a link      | Showing an account or a transaction; buying the token       |
| The browser wallet                   | The page, through the Wallet Standard          | When the person connects, and signs | The wallet's address, and the signature of each transaction |

- **The rpc endpoints.** An rpc endpoint is a server of an outside
  party that answers questions about Solana and takes transactions for
  it, over https. `config/defaults/rpc.json` lists two, in failover
  order. [docs/infra.md](infra.md#the-rpc-endpoints) names them and
  their limits.
- **GeckoTerminal** is an outside party's price service for tokens that
  trade in pools on a chain. The server asks it without an API key,
  through `crypto-price-fetchers`. That npm package is another of the
  owner's projects: it holds the price services' clients, and it names
  the Sea Creature sizes, from "Silent Shell" to "Wide Ocean", that the
  page gives a holding by its share of a whole.
- **The logo's host** is the address in
  `config/defaults/token-logo.json`. The running app serves the saved
  file, and never fetches an image.
- **The block explorer** is Solscan, as shipped
  (`config/defaults/explorers.json`). **The buy link** leads to Raydium,
  as shipped (`buy` in `config/defaults/staking.json`). The page asks
  before it follows the buy link, and opens it in a new browser tab.
- **The browser wallet** is an extension the person has installed, such
  as Phantom, Solflare or Backpack. The Wallet Standard is the
  convention by which a wallet announces itself to a page. The page
  offers each wallet that can connect and can sign a Solana transaction
  without sending it.

## The API Layer

The API is the set of paths under `/api/` that the page calls on its own
server. `lib/staking/api-paths.ts` names each path and the shape of each
request's body. The page and the server both import it. The module
imports nothing, so the page's bundle carries none of the server's code.

### What Every Request Must Pass

`lib/http/guard.ts` checks each request before it is routed:

1. Its `Host` header must name the server: the configured host and port,
   `127.0.0.1` with the port, or `localhost` with the port. Any other
   gets status 421.
2. Its method must be GET, which reads, or POST, which changes. Any
   other gets status 405.
3. A POST must come from the app's own page: its `Origin` header must be
   the server's address, and it must carry the header `X-Gofurs: 1`.
   Otherwise it gets status 403.

Two kinds of request never reach the guard, since
`lib/http/node-adapter.ts` cannot hand either on as a `Request`, the
web-standard object every handler takes:

- A TRACE: a `Request` cannot hold that method.
- A request whose target is no path on this server. One that starts
  with two slashes, or is a whole address of its own, would be read as
  another server's address. A lone `*` names no path at all.

The adapter answers each with status 400 and
`That request could not be read.`, and logs it.

A POST body is JSON of at most 16 KiB (`MAX_JSON_BYTES` in
`lib/http/body.ts`). The server checks it against its JSON Schema before
it acts on it ([JSON Schema](engineering.md#json-schema)). Every answer
is JSON. An error is `{"error": "…"}` with its status, and the sentence
is one the page can show.

### The Paths

`{id}` stands for a transaction's id: 1 to 64 letters, digits and
hyphens.

| Method | Path                    | What it takes                                                                                                   | What it answers                                                                                                                                                           |
| ------ | ----------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/app`              | Nothing                                                                                                         | What the page needs once: the app's name and version, the network, the block explorer's links, the token's mark, the buy link, the lock-up choices and the page's timings |
| GET    | `/api/overview`         | `?wallet=`, optional; `?fresh=1` to read the chain again                                                        | The pool, the accounts it names, the wallet's balances and stakes, the wallet's latest transaction, and the prices                                                        |
| POST   | `/api/preview`          | `amount`, `lockupSeconds`, and `wallet` when one is connected                                                   | What that stake would be: its weight, its shares, the staking tokens it mints, and when it unlocks                                                                        |
| POST   | `/api/stake`            | `wallet`, `amount`, `lockupSeconds`, `nonce`                                                                    | A transaction prepared for the wallet to sign                                                                                                                             |
| POST   | `/api/claim`            | `wallet`, `nonce`, `unwrap`                                                                                     | A transaction prepared for the wallet to sign                                                                                                                             |
| POST   | `/api/unstake`          | `wallet`, `nonce`, `unwrap`                                                                                     | A transaction prepared for the wallet to sign                                                                                                                             |
| GET    | `/api/tx/{id}`          | `?after=`, the version the page has; 0 when omitted                                                             | The transaction's state: at once when it is newer than that version, and otherwise held until it changes                                                                  |
| POST   | `/api/tx/{id}/signed`   | `transaction`, the signed bytes in base64                                                                       | The transaction's state, after the check of the signed bytes                                                                                                              |
| POST   | `/api/tx/{id}/declined` | Nothing                                                                                                         | The transaction's state, after the refusal is recorded                                                                                                                    |
| GET    | `/api/stats`            | `?wallet=`, a holder to find in the heat maps, optional; `?fresh=1`                                             | The Stats section's figures                                                                                                                                               |
| GET    | `/api/history`          | `?wallet=`; `?fresh=1`                                                                                          | The wallet's stakes, past and present, for the timeline                                                                                                                   |
| GET    | `/api/history/progress` | `?wallet=`                                                                                                      | How far the read of that wallet's past has got: whether one runs, the stake numbers looked at, and the transactions read                                                  |
| POST   | `/api/kept`             | `pool`, `wallet` and `walletPast`, each optional: what the browser kept of the pool's past and of that wallet's | That wallet's stakes over time as the server holds them now, with no read of its past; `null` when it holds none                                                          |
| GET    | `/api/kept`             | `?wallet=`, optional                                                                                            | The final part of the pool's past, and of that wallet's, for the browser to keep; `null` for each that has not been read                                                  |
| GET    | `/api/calendar`         | `?wallet=`; `?format=`, one of `ics`, `google-csv`, `outlook-csv`; `?zone=`, a time zone                        | A calendar file of the wallet's unlock dates: its name, its media type and its text                                                                                       |
| GET    | `/api/rpc-endpoints`    | Nothing                                                                                                         | The rpc endpoints by name, the state of each, which one is in use, and how long a hold has left                                                                           |

- **Amounts and numbers.** `amount` is a string of digits, in the
  token's smallest unit. `nonce` is a stake's number among the wallet's
  stakes. `unwrap` says whether rewards in wrapped SOL are turned into
  SOL.
- **The wait.** `/api/tx/{id}` answers at once when the transaction's
  version is higher than `?after=`, when it will not change again, or
  when the app is stopping. Otherwise the server holds the answer until
  the transaction changes, for at most `waitSeconds`: 20 seconds as
  shipped, in `config/defaults/transactions.json`.
- **The deadlines.** A request that reads the chain waits for it for at
  most `readDeadlineSeconds`, 30 seconds as shipped
  (`config/defaults/page.json`). A read of a wallet's past has
  `historyDeadlineSeconds`, 600 seconds as shipped. Past the deadline
  the answer is status 503 with a sentence that says the network is
  slow. A request that was to prepare a transaction prepares none then.

### The Files the Server Serves

Besides the API, the server answers seven addresses with files: the
page at `/`, its script `/app.js`, `/styles.css`, `/user-manual.html`,
`/disclosure.html`, `/favicon.svg` and `/token-logo.png`. The map is
fixed in `app/staking/server/app-files.ts`, so no path comes from a
request. [The App](engineering.md#the-app) lists the file behind each
address.

The three pages carry a Content Security Policy, a header that tells the
browser what a page may load. This one admits scripts, styles, images
and requests from the page's own origin only. Every response forbids
framing, content sniffing and caching.

## Data Flow

### Page to Server

Every request of the page goes through one module, `lib/ui/api.ts`. It
adds the `X-Gofurs` header to each POST, and turns every failure into a
sentence for the person. A lint rule forbids any other page code from
sending a request.

One read keeps the page current: the overview. The page asks for it when
it starts, when the wallet changes, when the person presses "Read again
now", after every action, and otherwise once in every `refreshSeconds`
while the page is in view: 30 seconds as shipped, in
`config/defaults/page.json`. The Stats section has a read of its own,
once in every `cacheSeconds` of `config/defaults/stats.json`: 300
seconds as shipped.

### Server to Chain

The routes call the staking service (`lib/staking/service.ts`) and
nothing else. The service reads the chain through the chain client
(`lib/chain/chain-client.ts`), and the chain client makes every call
through the Rpc Decider. No other module calls the chain, and a lint
rule forbids building an rpc client anywhere else.

A read of the pool with one wallet asks for everything in one request:
the pool, its vaults, the token's supply, the chain's clock, and the
wallet's balances and the receipts of its first stakes. One request
gives one moment of the chain, so the figures agree with each other. A
request names at most 100 accounts (`MAX_ACCOUNTS_PER_READ` in
`lib/chain/chain-client.ts`), and a longer list is read in as many
requests as it needs. Every read asks for the `confirmed` state, and for
an answer at least as new as any the app has seen. So a read never goes
back in time when the Rpc Decider moves to another endpoint.

### A Stake, From the Form to Final

A claim and an unstake take the same path from step 2 on, with
`/api/claim` or `/api/unstake`.

1. **The form.** The person types an amount and chooses a lock-up
   (`app/staking/ui/stake-form.ts`). The amount is read digit for digit,
   never through a floating-point number
   (`app/staking/ui/stake-input.ts`). The form asks `/api/preview` what
   the stake would be, `previewDelayMs` after the last change: 250
   milliseconds as shipped, in `config/defaults/page.json`.
2. **The question.** The person presses Stake. The page states the
   stake in plain facts and asks them to confirm
   (`app/staking/ui/actions.ts`, `confirm.ts`).
3. **The request.** The page posts to `/api/stake`
   (`app/staking/ui/tx-flow.ts`). While the request runs, the page
   sends no other action. The server checks who sent it, and checks its
   body against its schema (`lib/http/guard.ts`,
   `lib/staking/api-schema.ts`).
4. **The fresh read.** The staking service refuses when the wallet has
   a transaction on its way. Otherwise it reads the pool and the wallet
   from the chain again (`lib/staking/pool-reader.ts`).
5. **The plan.** `lib/staking/plan.ts` checks what would make the
   program refuse the stake, and says so in the person's terms: a
   refusal here costs nothing. Then it lists the instructions
   (`lib/staking/instructions.ts`).
6. **The build and the trial.** `lib/chain/build.ts` adds a recent
   blockhash and the fee settings, and runs the transaction on an rpc
   endpoint without sending it. A trial that fails stops here, with the
   reason (`lib/staking/program-errors.ts`).
7. **The record.** The transaction tracker (`lib/chain/tx-tracker.ts`)
   registers it as `awaiting-signature`, and answers with its id and
   its unsigned bytes.
8. **The signature.** The page hands the bytes to the wallet
   (`app/staking/ui/wallets.ts`). The wallet shows the transaction and
   signs it, and the page posts the signed bytes to
   `/api/tx/{id}/signed`. When the person declines instead, the page
   posts to `/api/tx/{id}/declined`, and nothing is sent.
9. **The check of the signed bytes.** `lib/chain/signed.ts` checks that
   the wallet signed the transaction the server built: the same fee
   payer, and each planned instruction, unchanged and in order. Anything
   else is refused, and nothing is sent.
10. **The send.** The follower (`lib/chain/follow.ts`) runs the signed
    transaction once more without sending it. Then it sends it, and
    sends the same bytes again every `resendSeconds` until the chain
    settles it: 3 seconds as shipped.
11. **The end.** The follower reads the transaction's status every
    `statusSeconds`, 2 seconds as shipped. The transaction ends as
    `landed`, `failed` or `expired`. A landed one is watched until its
    block is final, for at most `finalitySeconds`: 45 seconds as
    shipped. As it settles, the service forgets what it had read of
    that wallet and of the pool, so the page's next read comes from the
    chain.
12. **The news.** The page waits on `/api/tx/{id}`, and each overview
    carries the transaction too. The card "Your transaction" shows five
    steps: Prepared, Signed, Sent, Confirmed, Final
    (`app/staking/ui/tx-panel.ts`).

The settings in steps 10 and 11 are in
`config/defaults/transactions.json`.
[Transactions](engineering.md#transactions) describes each step in
full.

### The Kept Past

Reading the chain's past is slow, and what the network has made final
never changes. So the final part is read once, and kept in two places:
in the server's memory while it runs, and in the browser's local
storage between runs.

1. **The page hands over what its browser kept**, before it asks for
   the Stats figures or for a wallet's stakes over time
   (`POST /api/kept`, from `app/staking/ui/kept-past.ts`).
2. **The server takes it where it holds nothing**: the pool's past
   before anything of it was read, and a wallet's when none is held
   for that wallet (`lib/staking/kept-exchange.ts`). It checks the
   shape, the network, the pool, the wallet and the pool's reward
   vaults first, and passes over what does not fit. The answer is the
   wallet's stakes over time as held, which the timeline shows at once.
3. **The server reads what is newer.** It notes how far each list of
   transactions was taken with an edge: the newest final slot, and the
   transactions taken in it (`lib/chain/edge.ts`). It asks the chain for
   the newest final slot before each read, and lists back to the edge.
4. **The page keeps the result**, once the read is over
   (`GET /api/kept`). It reads its storage again in the same step, so
   what another tab wrote meanwhile stays, and of two readings of one
   past the later one stays.

Only what is final is kept, and only what the app worked out from it:
the pool's transactions counted by day, and each stake of a wallet's
past. A transaction itself is never kept. A stored value of any other
shape counts as nothing kept: no code upgrades one. The page's one way
to the storage is `lib/ui/browser-store.ts`. In Safari the page stores
nothing until the person has chosen Continue in a notice, at each
visit: Safari deletes what a site stored once seven days of use pass
without a click, a tap or a key press on the site, and that choice is
one.

### Where Each Fact Lives

| Fact                                                | Where it lives                                                                                                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Balances, stakes, the pool's totals, rewards        | On the chain. The server keeps a read for `overviewCacheSeconds`: 5 seconds as shipped, in `config/defaults/page.json`                                                                                                            |
| A wallet's past stakes, and what each was paid      | In the chain's past transactions. The server keeps a read for `cacheMinutes`: 10 minutes as shipped, in `config/defaults/history.json`. The final part is also in the browser's local storage, for the wallets seen most recently |
| The pool's transactions by day, and when it opened  | In the chain's past transactions. The server reads what is new with each read of Stats. The final part is also in the browser's local storage                                                                                     |
| A transaction the app prepared, until it is settled | In the server's memory: the transaction tracker. It remembers `remembered` of them: 50 as shipped, in `config/defaults/transactions.json`                                                                                         |
| Prices                                              | At GeckoTerminal. The server keeps what it was told for `cacheSeconds`: 600 seconds as shipped, in `config/defaults/prices.json`                                                                                                  |
| The private key                                     | In the wallet. The app never sees it                                                                                                                                                                                              |
| Which wallet is connected                           | In the page, for one visit. The person picks a wallet at every visit                                                                                                                                                              |
| Settings                                            | In JSON files: `config/defaults/`, and the person's overrides                                                                                                                                                                     |
| The coin's logo                                     | In `app/staking/dist/token-logo.png`, which the build writes                                                                                                                                                                      |

The app stores nothing. It has no database and writes no file while it
runs, so everything in the server's memory is gone when it stops. The
one thing that outlasts a run is the copy of the final past in the
browser's local storage ([The Kept Past](#the-kept-past)), which only
spares a read. The chain is the truth: a transaction on its way when the app stops still
lands or expires on the chain, and after a restart the list under "Your
stakes" shows what the network holds. And the server is the page's
source of truth: the page shows what the server says, and after each
action it reads the state back from the server.

## Concurrency

Node.js runs the server's code on one thread, so no two pieces of code
run at the same moment. But the work overlaps: a request waits for the
chain while another arrives, and answers come back in any order. Four
places in the app have rules for that. Each rule set is also written as
a model, which a model checker tries in every order of events.

### The Page's Latest-Wins Reads

The page asks its server again whenever what it shows may have changed:
a timer fires, the wallet is switched, a key is pressed. The answers can
come back in any order. `lib/ui/latest.ts` numbers each ask, and draws
an answer only when its number is the latest one asked. An older answer
is dropped, whatever it says, and its request is ended. Six reads work
this way: the overview, the Stats section, the stake form's preview, the
wallet's past, the calendar file and the Network Connection dialog.

The page's handling of a transaction has rules of its own, in
`app/staking/ui/tx-flow.ts`: one request for one click; a state of the
transaction is taken only when its version is higher than the one shown;
news of a transaction the page has stopped following is dropped; only
the page that prepared a transaction asks the wallet to sign it unasked;
and a wallet signs only a transaction prepared for it.

### The Transaction Tracker

`lib/chain/tx-tracker.ts` is the server's record of each transaction the
app prepares. Its rules:

- **One at a time for a wallet.** While a wallet's transaction is
  `sending`, no other is prepared for it. The refusal is decided in the
  same step that would register the next one, since the reads of the
  chain before it take time.
- **Only a waiting transaction is signed, declined or replaced.** So a
  late "declined" cannot undo a transaction that is on its way, and a
  replaced one can never be sent.
- **One follower.** The same signed bytes arriving a second time start
  nothing, and get the same answer.
- **A settled state stays.** Nothing changes `landed`, `failed`,
  `expired`, `declined` or `replaced`.

### The Kept Reads

A read of the chain is slow, and several parts of the page want the same
one. `lib/cached.ts` keeps a read's answer for a set time. Its rules:
one read runs at a time; a request that asks for a fresh answer gets one
whose read began after the ask; a forgotten answer is never served
again; and a failed read is forgotten, so the next request reads again.
The staking service forgets a wallet's reads in the same step in which
that wallet's transaction settles. So no page is told that a transaction
settled beside figures from before it.

The past that a browser hands over has rules of the same kind
([The Kept Past](#the-kept-past)). The server takes it in one step with
no wait in it, and only where it holds nothing: never while a reading of
the pool's past is under way, since that reading would count its first
page on top of what was taken. The server starts no reading of the
pool's past by itself. The first one starts with the first read of the
Stats figures, which a page asks for after it has handed its copy over.
In the browser, each write reads the storage again in the same step and
keeps the later of two readings. Every stored value is whole by itself,
so two tabs that write in any order leave a past that holds.

### One Decision at a Time in the Rpc Decider

The Rpc Decider chooses which endpoint answers. Many requests can fail
at once, and each failure is a report. The move to another endpoint is
one shared decision, so ten failures at once move the choice once. The
return to the first endpoint is a decision too, and the two never
overlap: while the return checks the first endpoint, a failure starts no
move; while a move runs, no return starts.
[The Rpc Decider](engineering.md#the-rpc-decider) has the rules in full.

### The Four Spin Models

Spin is an outside party's model checker: a program that takes a model
of concurrent work and tries every order in which its steps can happen.
The models are in `spec/`, written in Promela, Spin's language.
`npm run spec` is this project's command that checks them.

| Model                   | The code it follows                                                                               | What it proves                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `spec/transaction.pml`  | `lib/chain/tx-tracker.ts`, and `prepare` in `lib/staking/service.ts`                              | One transaction on its way for a wallet; an ended state stays; a late "declined" spares a sent one; one follower; the wallet's latest transaction knows it was sent                                          |
| `spec/cache.pml`        | `lib/cached.ts`, and the forgetting in `lib/staking/service.ts`                                   | One read at a time; a fresh answer was read after its ask; a forgotten answer is not served; a failure is forgotten; a settled transaction comes with its own figures                                        |
| `spec/pages.pml`        | `lib/ui/latest.ts`, `app/staking/ui/tx-flow.ts`, `wait` in the tracker, `overview` in the service | The latest ask is the one drawn; one request for one click; no older news over newer; no change missed; the page follows the newest transaction; one unasked prompt; a wallet signs only its own transaction |
| `spec/rpc-failover.pml` | `lib/rpc/selection.ts`, `lib/rpc/rpc-decider.ts`                                                  | One decision at a time; every request is held only when every endpoint is down                                                                                                                               |

Each model also has mutants: the model with one design rule switched
off. A mutant must break the properties its rule guards. One that breaks
nothing means the model cannot see the race the rule closes, and the
check fails. [spec/README.md](../spec/README.md) explains each model, and
[The Concurrency Models](project-commands.md#the-concurrency-models-npm-run-spec)
says how to run them.

## Shutdown

The app stops in order (`lib/shutdown.ts`). The first Ctrl+C, or a
SIGTERM from another program, starts the shutdown. The app logs
`[staking] Ctrl+C: shutting down. Press Ctrl+C again to quit at once.`
Its server stops listening at once, and closes each connection that has
no request in flight (`startClosing` in `lib/http/node-adapter.ts`). So
no new request arrives while the rest stops. The app then logs
`[staking] taking no new requests; finishing those in flight`, and runs
five steps, each awaited before the next:

1. **The page's waits for news.** Every wait on `/api/tx/{id}` is
   answered, and the followers of transactions stop.
2. **The rpc waits.** The Rpc Decider ends its holds and retries.
3. **The price requests.** The round of price reads ends, and any
   request to GeckoTerminal under way is aborted.
4. **The server.** The app waits until each request in flight is
   answered. Such an answer is the last on its connection, which closes
   with it.
5. **The Sea Creature sizes.** The worker thread that names them stops.

A step that fails is logged, and the rest still run. The last line is
`[staking] shut down`. The exit code is 130 after Ctrl+C and 143 after
SIGTERM: 128 plus the signal's number, the code a shell reports for a
program a signal stopped. It is 1 when a step failed. A second signal
quits at once.

A transaction that is on its way when the app stops is not lost. The
network already has it, and it lands or expires there by itself.

Two details keep one Ctrl+C from counting as two. npm runs every script
through `dash` (`script-shell` in `.npmrc`), which stays between npm and
the script's program. And the installed command does not pass on a
Ctrl+C that came from a terminal
([The Installed Command](#the-installed-command)).

## Security Model

[docs/security.md](security.md) is the full account. In brief:

- **No key.** The app holds no private key and no seed phrase. The
  browser wallet signs, and shows the person what it signs.
- **This computer only.** The server binds a loopback address, and the
  settings file accepts no other host. It refuses a request whose `Host`
  header does not name it, and a change that did not come from its own
  page.
- **A strict page.** The Content Security Policy admits scripts, styles,
  images and requests from the page's own origin only. Page code writes
  no HTML strings: it clones templates and fills in text.
- **Checked input.** Every request body is limited in size and checked
  against a JSON Schema. Every settings file is checked against one too.
- **A checked copy in the browser.** What the page keeps in the
  browser's local storage is public, final data of the chain. The server
  checks it each time it is handed back, and uses it only to show the
  past. No transaction is built from it.
- **The transaction the server built.** The server sends signed bytes
  only when they are the transaction it built and ran without sending.
- **One way to the chain.** Every rpc call goes through the Rpc Decider.
  An endpoint's URL can carry an API key, so logs, errors and the page
  name an endpoint by its name, never by its URL.

## Technology Choices

Each package below is an outside party's, from npm, unless the row says
otherwise. [Dependencies](engineering.md#dependencies) lists every
runtime dependency with its version range.

| Package                                                                                                          | Where it is used                                                      | Why                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@solana/kit`, the Solana JavaScript SDK                                                                         | `lib/chain/`, `lib/rpc/`, `lib/staking/`                              | Addresses, the encoding of accounts and instructions, and transaction messages. Its rpc client is built over a transport the caller supplies, so the Rpc Decider's transport stands under every call |
| `@solana/rpc-transport-http`                                                                                     | `lib/rpc/endpoint-transport.ts`                                       | Sends one request to one rpc endpoint. The Rpc Decider decides which endpoint, and what happens when it does not answer                                                                              |
| `@solana-program/compute-budget`, `@solana-program/token`, `@solana-program/system`, `@solana/sysvars`           | `lib/chain/build.ts`, `lib/staking/`                                  | The instructions and account layouts of Solana's own programs: the fee settings, token accounts and mints, and the chain's clock                                                                     |
| `@wallet-standard/app`, `@wallet-standard/base`, `@wallet-standard/features`, `@solana/wallet-standard-features` | `app/staking/ui/wallets.ts`                                           | The Wallet Standard's own library lists the wallets in the browser, and names the features to ask for. So the page has no code for any one wallet                                                    |
| Chart.js (`chart.js`)                                                                                            | The charts and timelines in `app/staking/ui/`                         | Draws the Stats section's charts and the two timelines of stakes on a canvas                                                                                                                         |
| `chartjs-chart-matrix`                                                                                           | `app/staking/ui/heatmaps.ts`, the timelines                           | A Chart.js chart of rectangles: the heat maps' squares, and the timelines' bars, which span their days exactly                                                                                       |
| `chartjs-plugin-annotation`                                                                                      | `app/staking/ui/charts.ts`, `timeline-chart.ts`                       | Draws the line of today on the timelines                                                                                                                                                             |
| `ical-generator`                                                                                                 | `lib/staking/calendar.ts`                                             | Writes the iCalendar file of unlock dates, each entry with an alarm                                                                                                                                  |
| `csv-stringify`                                                                                                  | `lib/staking/calendar.ts`                                             | Writes the same dates as the tables Google Calendar and Outlook import                                                                                                                               |
| Ajv (`ajv`)                                                                                                      | `lib/config/`, `lib/http/schema-body.ts`, `lib/staking/api-schema.ts` | Checks each settings file and each request body against its JSON Schema, draft 2020-12, in strict mode                                                                                               |
| `commander`                                                                                                      | `app/staking/server/cli.ts`, each `cli.ts` in `scripts/`              | Declares each command's options, and prints its help for `--help`                                                                                                                                    |
| esbuild (`esbuild`)                                                                                              | `scripts/build-page/index.ts`                                         | Bundles the page's script and the installed command. It is a runtime dependency, since the build runs on the person's computer at install                                                            |
| `tsx`                                                                                                            | `npm start`, the installed command, the scripts                       | Loads TypeScript into Node.js, so the server runs from its source with no compile step. It is a runtime dependency, since the installed command starts the server with it                            |
| `crypto-price-fetchers`, another of the owner's projects                                                         | `lib/prices/`                                                         | Holds the GeckoTerminal client and the Sea Creature sizes. It ships no type declarations, so `types/crypto-price-fetchers.d.ts` declares the parts the app uses                                      |

The page uses no framework, and the server uses Node's own `http`
module with no web framework: `lib/http/` is the whole layer between
them.

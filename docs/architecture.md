# Gofurs del Sol Staking Fun — System Architecture

Gofurs del Sol Staking Fun is a web app for the staking pool of GOFURS,
the token of Gofurs del Sol, on Solana's main network. It is easily
either self-hosted, or alternatively, hosted on the Internet as a public
app. With it a person stakes GOFURS, claims the pool's rewards, and
unstakes. This document says what the system is made of, which outside
services it reaches, and how a request and a transaction pass through
it.

The system is one server, and a client in each web browser that opens the
app. The server is one process, written in TypeScript, on Node.js, the
JavaScript runtime. It listens on its computer's loopback address, which
only programs on the same computer can reach. It merely serves the same
exact content to each client, however many there are
([One Server, Any Number of Clients](#one-server-any-number-of-clients)).
So nobody needs an account with it: the chain knows a person by their
wallet, and what is theirs alone stays in their browser.

The client connects a browser wallet, which holds the person's keys and
signs. The server reads the chain and sends each signed transaction. The
app never takes, holds or stores a private key. What a person sets in the
app is kept in their own browser. So are a copy of the chain's final
past, which spares a read at the next visit, and one of each token's
logo. On disk the server keeps its logs, and a note that it runs.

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
  - [The Installed Command and the Icon](#the-installed-command-and-the-icon)
  - [One Copy at a Time](#one-copy-at-a-time)
  - [The Build](#the-build)
  - [The Staking Program on the Chain](#the-staking-program-on-the-chain)
- [One Server, Any Number of Clients](#one-server-any-number-of-clients)
  - [How the Settings Reach a Client](#how-the-settings-reach-a-client)
  - [What the Clients Share](#what-the-clients-share)
  - [What a Public Host Adds](#what-a-public-host-adds)
- [The Outside Services](#the-outside-services)
- [Why the Rpc Requests Do Not Come From the Browser](#why-the-rpc-requests-do-not-come-from-the-browser)
  - [What Turns a Web Page Away](#what-turns-a-web-page-away)
  - [What a Web Page Could Read](#what-a-web-page-could-read)
  - [What Follows From It](#what-follows-from-it)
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
  - [The Logs](#the-logs)
- [Concurrency](#concurrency)
  - [The Page's Latest-Wins Reads](#the-pages-latest-wins-reads)
  - [The Transaction Tracker](#the-transaction-tracker)
  - [The Kept Reads](#the-kept-reads)
  - [The Settings of the Rpc Services](#the-settings-of-the-rpc-services)
  - [One Decision at a Time in the Rpc Decider](#one-decision-at-a-time-in-the-rpc-decider)
  - [The Six Spin Models](#the-six-spin-models)
- [Shutdown](#shutdown)
- [Security Model](#security-model)
- [The Operating Systems](#the-operating-systems)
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
                               two Rpc Deciders          the price reads
                               |              |                |
                         rpc endpoints   providers of    GeckoTerminal
                               |         the past
                               |              |
                               Solana's main network: the staking
                               program, the stake pool, the tokens

 an install ---- once, at its end ---------------> the logos' hosts
 Check for Updates ---- when a person opens it --> npm, or GitHub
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
- **`settings.ts`** loads every setting that the app needs, in one place.
- **`one-place.ts`** knows where a copy that runs leaves its note, and by
  which address it is found ([One Copy at a Time](#one-copy-at-a-time)).
- **`starting.ts`** answers while the app starts. The page and its files
  are served from the moment the port is taken. The API then answers 503
  with the app's name, and the page says that the app is starting and
  goes on by itself.
- **`routes.ts`** holds the API: each request the client makes, checked
  and handed to the staking service (`lib/staking/service.ts`).
- **`settings-routes.ts`** holds the part of the API for the rpc services
  that a person can rank in the Settings menu: how the endpoints stand, and
  how the providers of the chain's past stand and are changed.
- **`app-files.ts`** is the fixed list of the client's files, each with the
  address that a page's source names it by. It reads them as the app starts,
  from the folder that the build writes, and puts the client's settings into
  the HTML
  ([The Files the Server Serves](#the-files-the-server-serves)).

Node.js runs no TypeScript from an installed package by itself. So the
server is started with tsx loaded first. tsx is an outside party's npm
package that loads TypeScript files into Node.js. From a checkout,
`npm start` runs `node --import tsx app/staking/server/index.ts`, in the
process that npm made for it.

### The Page

The page is the code in `app/staking/ui/`: one HTML file, one
stylesheet, and TypeScript modules with no framework. `main.ts` is the
page's entry. The build bundles it, with everything it imports, into one
script.

The page shows five cards, one below the other: "Your Stakes", "Stake
Gofurs del Sol", "Your Transaction", "The Staking Pool" and "Stats". Its
header has three menus: Help, behind a question mark, Settings, behind a
gear, and the connected wallet's. The color wheel and the app's name in
the header return the page to its own address and to the top, and load
nothing again. The coin's logo, in the middle, is a link to a page about
the token's liquidity pool. Under Settings a person sets the order of the
rpc endpoints, the providers of the chain's past and how often prices are
updated. There they also delete what the browser stores: what they set,
and the past. Under Help they find the User Manual, the way to give
feedback, the address for donations, a check for a newer version, the
Disclosure, and what the app is. The page opens behind its Disclosure.
Until the person acknowledges it, the page reads nothing from the server
and asks no wallet for anything. In Safari a second notice follows, about
what the page stores in the browser ([The Kept Past](#the-kept-past)).

What the page shows of the chain is an answer of the server, and after
each action it reads the state back from the server. The page keeps four
things of its own, all in the browser's local storage: what the person
set in the Settings menu
([How the Settings Reach a Client](#how-the-settings-reach-a-client)); a
copy of the final part of the chain's past, which it hands back to the
server at the next visit; and a copy of the logo of each of the two
tokens, for when the server has none to give. The same folder holds two
pages that are served as written: the User Manual (`user-manual.html`)
and the Disclosure (`disclosure.html`).

### The Shared Modules

`lib/` holds the code that is not tied to the server or the page. Each
folder is one concern:

| Folder              | What it holds                                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/chain/`        | The chain client, the building of a transaction, the check of signed bytes, the follower of a sent transaction, and the transaction tracker.                                                                         |
| `lib/config/`       | The reading of the settings files: defaults, overrides merged over them, and the JSON Schema each file is checked against. Also the settings the client starts with, and the shape of what a person sets in the app. |
| `lib/desktop-icon/` | What the icon on the desktop starts, whose desktop it goes on, and the making of it on each system.                                                                                                                  |
| `lib/http/`         | The server's HTTP layer: Node's server as `Request` and `Response`, the check of who sent a request, bodies, answers, deadlines and the page's files.                                                                |
| `lib/launcher/`     | The decisions of the installed command, the opening of the page in the browser, and the rule of one copy at a time.                                                                                                  |
| `lib/log/`          | The log: its levels, its lines and their colors, the two files it is kept in, and what is written when a program fails outright.                                                                                     |
| `lib/prices/`       | Prices in US dollars, and the Sea Creature sizes.                                                                                                                                                                    |
| `lib/rpc/`          | The Rpc Decider: the one way the project reaches the chain.                                                                                                                                                          |
| `lib/staking/`      | The staking program as the app knows it: account layouts, arithmetic, instructions, plans, reads, views, stats, the past, calendar files and the API.                                                                |
| `lib/storage/`      | Where the app writes and who may read it, the note of the copy that runs, the files the build writes, and the repository's files as the gate's checks read them.                                                     |
| `lib/token-logo/`   | The tokens' logos: their fetch, the check that each is a PNG image, and the look for the saved files.                                                                                                                |
| `lib/ui/`           | Page code that is not this page's alone: the one way to the server, to the browser's storage and to its console, typed lookups of elements, latest-wins reads and templates.                                         |
| `lib/updates/`      | The question whether a newer version of the app is out, and the commands that install it.                                                                                                                            |
| `lib/` itself       | Modules of one job each, such as kept reads (`cached.ts`), shutdown (`shutdown.ts`) and token amounts as text (`format-amount.ts`).                                                                                  |

[docs/engineering.md](engineering.md#the-shared-modules) lists every
module, with what it exports and who calls it.

### The Installed Command and the Icon

npm installs the app as the command `gofurs-del-sol-staking-fun`. The
command is `app/staking/dist/launcher.js`, which the build bundles from
`app/staking/launcher/index.ts`. Its decisions are in
`lib/launcher/launch.ts`. It starts the server in a second Node.js
process, with tsx loaded first, and hands it the options the person
gave. It passes each stop signal on to the server, and it ends with the
server's exit code. From a checkout, `npm start` runs the server
directly, and the launcher is not used.

A global install also puts an icon on the person's desktop
(`scripts/desktop-icon/`, `lib/desktop-icon/`). The icon runs the same
command with `--open`, in a window of its own. That option opens the
app's page in the default browser (`lib/launcher/open-page.ts`), whether
or not a copy of the app was running already. The window closes when the
app has stopped, but on macOS where Terminal is set to keep a window whose
program has ended. When the app ends with a problem, the launcher keeps
the window open until Enter is pressed (`lib/launcher/enter-key.ts`).

### One Copy at a Time

One copy serves every tab of every browser on its computer. A second one
would ask the same endpoints for the same things, and write to the same
logs. So a start that finds a copy running says so in its window and in
the log, opens that copy's page when it was started by the icon, and ends
(`lib/launcher/one-copy.ts`).

1. **The record.** A copy that runs keeps a small file, `running.json`,
   with its process, its address and since when
   (`lib/storage/run-record.ts`). It is in one folder for every copy of
   the account, an installed one or a checkout. A start reads it before
   it does anything else, so it finds a copy on any port.
2. **The question.** A record alone proves nothing, since a killed copy
   leaves its own behind. So the start asks the address in the record for
   the app's name.
3. **The port.** Then the start takes its port. When something has it
   already, that is asked for its name too. So a copy that left no record
   there, such as one of another account, is found as well.
4. **The record is made**, in one step, and only where there is none. Of
   two starts at one moment one makes it, and the other finds it and
   gives its port back.

A copy that is there and gives no answer, as when it was paused, is not
passed over: the start names its process, and ends. A copy that was asked
to stop gives its port up at once, and may need a while for the answers
that it still owes. A start in that time says so, and waits until that
copy has ended, 30 seconds at most.

`--data` gives a copy a folder of its own, for its record and its logs
too. With a port of its own as well, such a copy can run beside another. A
trial or a test does that.

### The Build

The build is `scripts/build-page/`. `npm run build` runs it, npm does
before it packs the app, and `npm run build-and-start` does before it
starts the app. npm also runs it at the end of an install, just before it
makes the icon. There it builds the page in a checkout alone. The package
on npm and the download of a release come with the page built, so it only
fetches the logos. First it checks every JSON file under `config/`
against its JSON Schema, a description of what the file's values must
look like. It builds nothing when a file breaks its schema. Then it
bundles `app/staking/ui/main.ts` with esbuild, an outside party's bundler
for JavaScript and TypeScript. It assembles the app's page from
`app/staking/ui/index.html`, and puts the client's settings into it
([How the Settings Reach a Client](#how-the-settings-reach-a-client)).
Three parts of the page are each written once, in the Disclosure and the
User Manual, and the build copies them into the app's page: the
Disclosure's text, the manual's help topics, and the manual's accuracy
notice, "A Best Effort, Not an Audit". All that the client is made of goes
into `app/staking/dist/`: the script, the stylesheet and the icon's files,
each under a name with a fingerprint of its content, and the three pages,
which name them so. Last, the build fetches the logos of the coin and of the
staking token, and saves them there too, under plain names. A logo that
cannot be fetched does not fail the build.
[The Build and the Package](engineering.md#the-build-and-the-package) has
the options and the detail.

Whoever works on the client can have it built at each change. The client, here,
is all that a browser loads: the app's page, the User Manual and the Disclosure,
with their files. `npm run build:watch` builds it, watches its source, and
builds it again whenever a file of that source changes. `npm run build-and-start`
always does the same while the app runs, and tells the app of each new build.
Neither one starts the app again: a change to the server's code or to a setting
shows from the next start on.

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
[A Best Effort, Not an Audit](https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/user-manual.html#accuracy).

## One Server, Any Number of Clients

One single server merely serves the same exact content to any number of
clients. It has no accounts, no log-in, no sessions and no cookies. What a
person sets comes along with each request that needs it, and the server
writes none of it down. So the app is the same for one person on their own
computer as for the public on the Internet, and hosting it is easy, as long
as the host can handle the traffic.

### How the Settings Reach a Client

The initial settings are the server's: the JSON files in `config/`, each
default with its override laid over it. The defaults work as they are.
[docs/configuration.md](configuration.md) describes every setting. What a
person sets in their own browser takes precedence.

1. **The build** puts the settings that the client uses into its HTML, as
   a block of JSON that the browser reads and never runs
   (`lib/config/client-settings.ts`, `lib/config/settings-block.ts`).
2. **The server** writes that block again each time it serves the HTML,
   with the settings it loaded when it started
   (`app/staking/server/app-files.ts`). So an override that the build did
   not know, such as one in a folder named with `--overrides`, holds
   without another build. Every client gets the same block.
3. **The person** can set three things otherwise, in the Settings menu: how
   often prices are updated, the order of the rpc endpoints, and the list of
   history providers, in their own order and with their own keys. The client
   keeps that in the browser's `localStorage`
   (`app/staking/ui/local-settings.ts`), and reads it there as a tab opens.
   Each open tab runs by itself, so what is set in one holds in another
   once that one is reloaded. _Settings_, then _Clear Local Settings_,
   removes it, and the initial settings hold again.
4. **A request brings it along.** Where an answer goes by what the person
   set, the client sends that in the request's body (`own` in
   `lib/staking/api-paths.ts`). The server checks it
   (`lib/staking/api-schema.ts`), answers by it, and writes none of it
   down. So the server asks the rpc services in the order that the request
   brought, and with the keys that it brought. A request that needs no key is
   sent none.
5. **The server has a list of history providers for that request alone.**
   Once the request is over, the list is gone from the server's memory, with
   its addresses, its keys and what its providers told
   (`lib/chain/past-lists.ts`). They could be anyone's, and could say
   anything. A request that brings no list goes by the one in `rpc.json`,
   `historyEndpoints`. That is also the list that the app shows until the
   person sets another.

Whoever opens the app can read the block. So each setting in it is picked
by name, and the address of an rpc endpoint or of a history provider is
never one of them: in an override, an address can hold the host's own
key.

### What the Clients Share

An answer goes by the request alone, that is by the wallet and the
settings it names, and by the chain. What one read can tell every client
is read once:

| What                                          | How it is shared                                                                                                                                                                                                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The client's files                            | The same for everyone                                                                                                                                                                                                                                                                                |
| The figures of the Stats section              | One read for everyone, kept for `cacheSeconds` of `stats.json`                                                                                                                                                                                                                                       |
| The prices                                    | One read for everyone, as often as the client that wants them newest asks for them                                                                                                                                                                                                                   |
| The pool, with one wallet's balances          | A read for each wallet, kept for `overviewCacheSeconds` of `page.json`. Everyone with no wallet connected shares one. It is the same read whatever order of the rpc endpoints a person set, since each endpoint tells the same. It goes in the order of whoever began it                             |
| The rpc endpoints' limits                     | One pace for each endpoint, for everyone's requests together, whatever order they are asked in                                                                                                                                                                                                       |
| The chain's past, through the list as shipped | One reading of the pool's past for everyone, and one of each wallet's                                                                                                                                                                                                                                |
| The chain's past, through a person's own list | With no one. It is read for the request that brought the list, and is gone from the server once that request is over (`lib/staking/pasts.ts`). So what a provider of one person's choosing says is no part of what the others are shown. Requests that bring the very same list at one time share it |

What grows with the number of clients is the traffic: the requests, the
reads of each wallet, and with them the use of the rpc endpoints' limits.
Memory does not grow without end. How many wallets' figures and ended
transactions the server holds is a setting (`walletsKept` in `page.json`,
`remembered` in `transactions.json`), and what was used longest ago goes
first. So it is with the orders of the rpc endpoints: beside its own, the
server holds the eight that were used last, each a list of names from
`rpc.json`. Beside those, it holds at most one transaction for each wallet
that still waits for its signature or is on its way.

### What a Public Host Adds

As shipped, the server can be reached from its own computer only, and it
takes a change only from its own page
([What Every Request Must Pass](#what-every-request-must-pass)). To host
the app on the Internet, a web server of the host's own goes in front,
with HTTPS. It passes each request on under the app's own address. The
README's [Hosting](../README.md#hosting) has our best idea of it.

One thing can pass from one client to the others: the past that a browser
hands over with a request that goes by the list as shipped
([The Kept Past](#the-kept-past)). The server checks that it fits, and
cannot tell a made-up one that fits from a true one. On a person's own
computer the browser is their own. A public host sets `characters` to 0,
under `browser` in `history.json`: then no browser stores the past, and the
server takes none.

A transaction that waits for its signature is found by its wallet's
address, since the server knows no visitor. So someone else who names
that wallet sees that it waits, and can cancel it or have another
prepared in its place. Nothing is sent without the wallet's own
signature.

## The Outside Services

The app reaches seven kinds of outside service. Five are asked by the
project's code. The other two are links that a person follows, and the
wallet.

| Service                                           | Who asks it                                                              | When                                  | What for                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------- |
| The rpc endpoints                                 | The server, through an Rpc Decider for each order of them that is in use | While the app runs                    | Every read of the chain but its past, and every send of a transaction                  |
| The providers of the past                         | The server, through an Rpc Decider for each list of them that is in use  | While the app runs                    | The chain's past: lists of an account's transactions, and the transactions             |
| npm, or GitHub                                    | The server                                                               | When a person opens Check for Updates | The latest version of the app                                                          |
| GeckoTerminal                                     | The server, through `crypto-price-fetchers`                              | While the app runs                    | The prices of GOFURS and of SOL in US dollars                                          |
| The logos' hosts                                  | The app's install script, and `npm run build`                            | At an install, and at each build      | The logos of the coin and of the staking token, each a PNG image                       |
| The block explorer, and the links about the token | Nobody in the app: the page only links to them                           | When the person follows a link        | Showing an account or a transaction; buying the token; a page about its liquidity pool |
| The browser wallet                                | The page, through the Wallet Standard                                    | When the person connects, and signs   | The wallet's address, and the signature of each transaction                            |

- **The rpc endpoints.** An rpc endpoint is a server of an outside
  party that answers questions about Solana and takes transactions for
  it, over https. `config/defaults/rpc.json` lists three, in failover
  order. [docs/infra.md](infra.md#the-rpc-endpoints) names them and
  their limits. A person can set another order, under _Settings_, then
  _Network Connection_. The next section says
  [why the browser does not ask them itself](#why-the-rpc-requests-do-not-come-from-the-browser).
- **The providers of the past** are rpc endpoints too, in a list of their
  own (`historyEndpoints` in the same file). Few endpoints keep the whole
  past, and one that keeps only its last days would give a wallet too few
  stakes. So the app checks that a provider has the pool's first
  transactions before it is used. The person can add providers, set their
  own key to one, and choose the order, under _Settings_, then _History
  Providers_. The same rules of failover hold as for the other list.
- **npm, or GitHub,** is asked for the app's latest version, and only
  when a person opens _Help_, then _Check for Updates_ (`lib/updates/`).
  A copy that npm installed asks npm's registry. A copy that came from
  GitHub, as source or as a release's download, asks GitHub for the
  project's latest release. The app compares the version. Where a newer
  one is out, it shows the steps that install it, for the way the copy
  was installed and the system it runs on. It never updates itself.
- **GeckoTerminal** is an outside party's price service for tokens that
  trade in pools on a chain. The server asks it without an API key,
  through `crypto-price-fetchers`. That npm package is another of the
  owner's projects: it holds the price services' clients, and it names
  the Sea Creature sizes, from "Silent Shell" to "Wide Ocean", that the
  page gives a holding by its share of a whole.
- **The logos' hosts** are DEX Screener, for the coin's, and wsrv.nl, for
  the staking token's, as shipped (`config/defaults/token-logo.json`).
  wsrv.nl is a public service that sends an image in another size. The
  running app serves the saved files, and never fetches an image from
  anyone. Each browser keeps a copy of them.
- **The block explorer** is Solscan, as shipped
  (`config/defaults/explorers.json`). **The buy link** leads to Raydium,
  as shipped (`buy` in `config/defaults/staking.json`). The page asks
  before it follows the buy link, and opens it in a new browser tab.
  **The logo in the top row** leads to the token's liquidity pool on
  DEXTools, as shipped (`liquidityPool` in the same file), in a new tab
  too.
- **The browser wallet** is an extension the person has installed, such
  as Phantom, Solflare or Backpack. The Wallet Standard is the
  convention by which a wallet announces itself to a page. The page
  offers each wallet that can connect and can sign a Solana transaction
  without sending it.

## Why the Rpc Requests Do Not Come From the Browser

The app's server makes every rpc request. The client, in the person's web
browser, makes none. A web page can ask an rpc endpoint by itself, but only an
endpoint that lets web pages in. Of those that need no key, the only one that
has everything the app needs does not.

### What Turns a Web Page Away

To each request that a page sends to another website, the browser adds a line
that names the page's own address, such as `Origin: http://127.0.0.1:4747`. A
page's script cannot change that line. The Solana Foundation's public rpc looks
at it, and turns away every website that it does not know. Here is one question
(`getSlot`), asked again with only that line changed:

| The request to `https://api.mainnet.solana.com`             | The answer              |
| ----------------------------------------------------------- | ----------------------- |
| As the app's server sends it, with no `Origin` line         | 200, answered           |
| With `Origin: http://127.0.0.1:4747`, the app's own address | 403, "Access forbidden" |
| With the `Origin` of some other website                     | 403, "Access forbidden" |
| With `Origin: https://solana.com`                           | 200, answered           |

So the 403 is a rule of that endpoint, and no fault of the app or of the
browser. The server is a program and not a web page. Its requests have no such
line, and are answered.

### What a Web Page Could Read

These are the reads that the app needs, asked without a key by a page in
Chrome. The calls that take a transaction were made with none in them, so that
nothing was sent:

| What the app needs                                                                           | Solana Foundation public rpc | PublicNode               | Pocket Network                |
| -------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------ | ----------------------------- |
| The live figures: the pool, a wallet's accounts, the recent fees                             | Refused, 403                 | Answered                 | Answered                      |
| Trying out a transaction, and sending it                                                     | Refused, 403                 | Takes the call           | Takes the call                |
| The list of all the pool's stakes (`getProgramAccounts`), which the Stats section is made of | Refused, 403                 | Refused: only with a key | Refused: not for this program |
| The pool's past, from its first transaction on                                               | Refused, 403                 | Does not have it         | Does not have it              |

Both tables were made on 2026-12-26.

### What Follows From It

- **The Stats section and the chain's past need the server.** Without a key,
  only the Solana Foundation's endpoint gives them, and it answers programs
  alone.
- **A key in `rpc.json` stays on the server.** Whoever runs the app can put an
  endpoint of their own there, whose address holds their key. If the browser
  did the asking, every visitor of a hosted copy could read that key.
- **What a person chose is used all the same.** Their own list of history
  providers, with their keys, is kept in their browser. It comes along with
  each request that needs it. The server has it until that request is over,
  and writes it down nowhere: see
  [How the Settings Reach a Client](#how-the-settings-reach-a-client).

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
2. Its method must be GET, or POST, which changes something or brings
   along what the person set. Any other gets status 405.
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

A POST body is JSON of at most 56 KiB: 16 KiB for the request itself, and
40 KiB for what the person set (`WITH_OWN_BYTES` in
`lib/staking/api-schema.ts`). One that can bring the stored past along may
be longer, by as much as the page may store
([The Kept Past](#the-kept-past)). The server checks a body against its
JSON Schema before it acts on it
([JSON Schema](engineering.md#json-schema)). Every answer is JSON. An
error is `{"error": "…"}` with its status, and the sentence is one the
page can show. An address that the server does not know gets status 404
(`lib/http/unknown-address.ts`). The page asks for none such, so it takes
that for a server of another version, and says so.

### The Paths

`{id}` stands for a transaction's id: 1 to 64 letters, digits and
hyphens.

| Method | Path                            | What it takes                                                                                                               | What it answers                                                                                                                                                 |
| ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/app`                      | Nothing                                                                                                                     | What the page needs once, beside its settings: the app's name and version, and the token's mark                                                                 |
| POST   | `/api/overview`                 | `wallet`, optional; `fresh` to read the chain again; `own`                                                                  | The pool, the accounts it names, the wallet's balances and stakes, the wallet's latest transaction, and the prices                                              |
| POST   | `/api/preview`                  | `amount`, `lockupSeconds`, and `wallet` when one is connected; `own`                                                        | What that stake would be: its weight, its shares, the staking tokens it mints, and when it unlocks                                                              |
| POST   | `/api/stake`                    | `wallet`, `amount`, `lockupSeconds`, `nonce`; `own`                                                                         | A transaction prepared for the wallet to sign                                                                                                                   |
| POST   | `/api/claim`                    | `wallet`, `nonce`, `unwrap`; `own`                                                                                          | A transaction prepared for the wallet to sign                                                                                                                   |
| POST   | `/api/unstake`                  | `wallet`, `nonce`, `unwrap`; `own`                                                                                          | A transaction prepared for the wallet to sign                                                                                                                   |
| GET    | `/api/tx/{id}`                  | `?after=`, the version the page has; 0 when omitted                                                                         | The transaction's state: at once when it is newer than that version, and otherwise held until it changes                                                        |
| POST   | `/api/tx/{id}/signed`           | `transaction`, the signed bytes in base64; `own`                                                                            | The transaction's state, after the check of the signed bytes                                                                                                    |
| POST   | `/api/tx/{id}/declined`         | Nothing                                                                                                                     | The transaction's state, after the refusal is recorded                                                                                                          |
| POST   | `/api/stats`                    | `wallet`, a holder to find in the heat maps, optional; `fresh`; `own`                                                       | The Stats section's figures                                                                                                                                     |
| POST   | `/api/activity`                 | `pool`, optional: what the browser kept of the pool's past; `fresh`; `own`                                                  | When the pool opened, its transactions by day, up to when they were counted, and why what is new is missing, if it is; and `keep`, for the browser to keep      |
| POST   | `/api/history`                  | `wallet`; `walletPast`, optional: what the browser kept of that wallet's past; `fresh`; `own`                               | `history`, the wallet's stakes, past and present, for the timeline; and `keep`, for the browser to keep                                                         |
| POST   | `/api/history/progress`         | `wallet`; `own`                                                                                                             | How far the read of that wallet's past has got: whether one runs, the stake numbers looked at, and the transactions read                                        |
| POST   | `/api/kept/hand`                | `wallet`; `walletPast`, optional, as above; `own`                                                                           | That wallet's stakes over time as the server then has them, with no read of its past; `null` when it has none                                                   |
| POST   | `/api/calendar`                 | `wallet`; `walletPast`, optional, as above; `format`, one of `ics`, `google-csv`, `outlook-csv`; `zone`, a time zone; `own` | A calendar file of the wallet's unlock dates: its name, its media type and its text                                                                             |
| POST   | `/api/rpc-endpoints`            | `own`                                                                                                                       | The rpc endpoints by name, in the order they are asked, the state of each, which one is in use, and how long a hold has left                                    |
| POST   | `/api/history-providers`        | `check`, to have the providers of the person's own list checked first; `own`                                                | The providers of the chain's past by name, in the order they are asked, the state of each, and which still needs the person's key                               |
| POST   | `/api/history-providers/add`    | `address`, an https address; `own`                                                                                          | `own`, the person's list as it now stands, for the browser to keep, with the new provider in front, once it has passed its check; and `view`, the same as above |
| POST   | `/api/history-providers/key`    | `name`, and `key`, the person's key to that provider; `own`                                                                 | The same two, once the key has passed its check                                                                                                                 |
| POST   | `/api/history-providers/order`  | `names`, the providers in their new order; `own`                                                                            | The same two, with the providers in that order                                                                                                                  |
| POST   | `/api/history-providers/remove` | `name`; `own`                                                                                                               | The same two, without a provider the person added, or without a shipped one's key                                                                               |
| GET    | `/api/updates`                  | Nothing                                                                                                                     | The version that runs, the latest one, whether that is newer, how the app was installed, and the commands that update it                                        |

- **Amounts and numbers.** `amount` is a string of digits, in the
  token's smallest unit. `nonce` is a stake's number among the wallet's
  stakes. `unwrap` says whether rewards in wrapped SOL are turned into
  SOL.
- **The wait.** `/api/tx/{id}` answers at once when the transaction's
  version is higher than `?after=`, when it will not change again, or
  when the app is stopping. Otherwise the server holds the answer until
  the transaction changes, for at most `waitSeconds`: 20 seconds as
  shipped, in `config/defaults/transactions.json`.
- **`own`.** What the person set in the app's Settings menu, as their
  browser keeps it. It is left out where nothing is set. A request that
  brings it along is a POST, also where it only reads: it can hold a key,
  and a request's address can end up in a log on the way.
- **No address and no key.** An answer names a provider or an endpoint by
  its name, since an address can hold a key. One answer has more: a
  change of the providers gives the person's own list back to the browser
  that sent it, for it to keep.
- **The deadlines.** A request that reads the chain waits for it for at
  most `readDeadlineSeconds`, 30 seconds as shipped
  (`config/defaults/page.json`). A read of a wallet's past, or of the
  pool's, has `historyDeadlineSeconds`, 600 seconds as shipped. So has a
  calendar file, which names transactions found in that past, and a check
  of a person's own list of providers. Past the deadline the answer is
  status 503 with a sentence that says what took too long. A request that
  was to prepare a transaction prepares none then.

### The Files the Server Serves

Besides the API, the server answers with ten files: the page at `/`, its
script `/app.js`, `/styles.css`, `/user-manual.html`, `/disclosure.html`,
`/token-logo.png`, `/staking-token-logo.png`, and the page's icon in
three forms: `/favicon.svg`, `/favicon.ico` and `/apple-touch-icon.png`.
The list is fixed in `app/staking/server/app-files.ts`, so no path comes
from a request. The build writes them all into `app/staking/dist/`, and the
server reads each once, as it starts. So a running app keeps the page it
started with, whatever a build writes meanwhile, and shows a new one after a
restart. There is one exception, for whoever works on the app: an app that
`npm run build-and-start` started is told of each new build that this command
makes, and reads the files again.
[The App](engineering.md#the-app) lists what each is made from.

**A browser keeps all of them but the three pages**, for up to a year,
and does not ask for them again. That is safe, since the name of such a
file has a fingerprint, a short hash of its content: `styles.css` is built
as `styles-3f2a9c1de4b5a697.css`. The build writes the file under that
name, and has the pages name it so (`scripts/build-page/write-client.ts`).
The server gives it out under the same name. So a file has one name, on the
disk and in its address, and a changed file has another. No cache can take
it for the old one: not a browser's, not one in front of a hosted copy, and
not that of a web server that takes the file from the disk.

The two logos are not the app's own files: an install fetches them from
elsewhere. Their names on the disk are plain, `token-logo.png` and
`staking-token-logo.png`. The server works out their fingerprints as it
starts, and puts them into the addresses alone (`lib/http/page-files.ts`).

A file that an update leaves alone keeps its name, and is not loaded again.
The pages keep their plain names, which people open and link to. So a
browser keeps no copy of a page. It asks for the page at each visit, and the
page names the files as they are now.

The three pages carry a Content Security Policy, a header that tells the
browser what a page may load. This one admits scripts, styles, images and
requests from the page's own origin only, and images that the page itself
holds, as it does the stored logos. Every response forbids framing and
content sniffing.

## Data Flow

### Page to Server

Every request of the page goes through one module, `lib/ui/api.ts`. It
adds the `X-Gofurs` header to each POST, and turns every failure into a
sentence for the person. A lint rule forbids any other page code from
sending a request.

While the app is starting, the API answers 503 with a sentence that says
so. The page shows it, and asks again every three seconds until the app is
ready. So the page can be opened as soon as the app has its port, as the
icon does.

One read keeps the page current: the overview. The page asks for it when
it starts, when the wallet changes, when the person presses "Read Again Now", after every action, and otherwise once in every `refreshSeconds`
while the page is in view: 30 seconds as shipped, in
`config/defaults/page.json`. The Stats section has two reads of its own,
its figures and the pool's past for the activity map, each once in every
`cacheSeconds` of `config/defaults/stats.json`: 300 seconds as shipped. The
figures do not wait for the past, which takes longer.

### Server to Chain

The routes hand each read of the pool, each read of the past and each
transaction to be prepared to the staking service
(`lib/staking/service.ts`). What became of a transaction they ask the
tracker, and how the endpoints and the providers stand, the lists of
those. The service reads the chain through the chain client
(`lib/chain/chain-client.ts`), and the chain client makes every call
through the Rpc Decider. There is a chain client for each order of the
rpc endpoints that is in use (`lib/chain/chain-orders.ts`), and a request
is answered through the one for the order it brought. The chain's past is
read through a client of its own (`lib/chain/past-chain.ts`), with an Rpc
Decider for one list of providers. The list as shipped is always open. A
person's own list comes along with a request, is opened for it, and is let
go once the request is over: answered, out of time, or left by its browser
(`lib/chain/past-lists.ts`). Then a read that still goes on through it is
ended. No other module calls the chain, and a lint rule forbids building an
rpc client anywhere else.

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
   milliseconds as shipped, in `config/defaults/page.json`. It asks for
   any amount, also one the wallet does not hold. Only the stake itself
   is held to the balance.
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
   `/api/tx/{id}/signed`. When the person says no instead, in the wallet
   or with the card's Cancel button, the page posts to
   `/api/tx/{id}/declined`, and nothing is sent. A transaction that
   nobody signs is given up after `signatureMinutes`: 60 minutes as
   shipped.
9. **The check of the signed bytes.** `lib/chain/signed.ts` checks that
   the wallet signed the transaction the server built: a valid signature,
   the same fee payer, and each planned instruction, unchanged and in
   order. Anything else is refused, and nothing is sent.
10. **The send.** The follower (`lib/chain/follow.ts`) runs the signed
    transaction once more without sending it. Then it sends it, and sends
    the same bytes again every `resendSeconds` until the chain settles
    it: 4 seconds as shipped.
11. **The end.** The follower reads the transaction's status every
    `statusSeconds`, 2 seconds as shipped. A call that no endpoint
    answers within `answerSeconds`, 20 as shipped, is given up and made
    again, and the page says that the network cannot be reached. The
    transaction ends as `landed`, `failed` or `expired`. A landed one is
    watched until its block is final, for at most `finalitySeconds`: 45
    seconds as shipped. As it settles, the service forgets what it had
    read of that wallet and of the pool, so the page's next read comes
    from the chain.
12. **The news.** The page waits on `/api/tx/{id}`, and each overview
    carries the transaction too. The card "Your Transaction" shows five
    steps: Prepared, Signed, Sent, Confirmed, Final
    (`app/staking/ui/tx-panel.ts`).

The settings in steps 10 and 11 are in
`config/defaults/transactions.json`.
[Transactions](engineering.md#transactions) describes each step in
full.

### The Kept Past

Reading the chain's past is slow, and what the network has made final
never changes. So the final part is read once, and kept in the browser's
local storage. What was read through the list as shipped is also in the
server's memory while it runs.

1. **What the browser kept goes along with a request** for the pool's
   past, for a wallet's stakes over time or for a calendar file
   (`app/staking/ui/kept-past.ts`). To have the timeline there at once, the
   page first hands the wallet's part over by itself
   (`POST /api/kept/hand`), and is answered with no read of the past.
2. **The server takes what reaches further than what it holds**, as
   after it was started again (`lib/staking/kept-exchange.ts`). It checks
   the shape, the network, the pool, the wallet and the pool's reward
   vaults first, and passes over what does not fit. For a list that the
   request brought, it holds nothing yet, and what it takes goes with the
   request.
3. **The server reads what is newer.** It notes how far each list of
   transactions was taken with an edge: the newest final slot, and the
   transactions taken in it (`lib/chain/edge.ts`). It asks the chain for
   the newest final slot before each read, and lists back to the edge.
   So it asks for no transaction again whose slot was final at an earlier
   visit. One that was seen before it was final is read once more.
4. **The page keeps what the answer gives it to keep** (`keep`). It reads
   its storage again in the same step, and joins the two: what another tab
   wrote meanwhile stays, and of two readings of the pool, or of one stake
   number, the one that reaches further stays
   (`lib/staking/kept-join.ts`).

Only what is final is kept, and only what the app worked out from it:
the pool's transactions counted by day, and each stake of a wallet's
past. A transaction itself is never kept. A stored value of any other
shape counts as nothing kept: no code upgrades one. Where `characters`
is 0, under `browser` in `history.json`, no browser keeps any of it, and
the server takes none. The page's one way
to the storage is `lib/ui/browser-store.ts`. In Safari the page stores
nothing until the person has chosen Continue in a notice, at each
visit: Safari deletes what a site stored once seven days of use pass
without a click, a tap or a key press on the site, and that choice is
one.

### Where Each Fact Lives

| Fact                                                | Where it lives                                                                                                                                                                                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Balances, stakes, the pool's totals, rewards        | On the chain. The server keeps a read for `overviewCacheSeconds`: 5 seconds as shipped, in `config/defaults/page.json`                                                                                                                                              |
| A wallet's past stakes, and what each was paid      | In the chain's past transactions. The final part is also in the browser's local storage, for the wallets seen most recently. The server keeps a read through the list as shipped for `cacheMinutes`: 10 minutes as shipped, in `config/defaults/history.json`       |
| The pool's transactions by day, and when it opened  | In the chain's past transactions. The final part is also in the browser's local storage. The server holds what it read through the list as shipped, and reads what is new after `cacheSeconds` of `config/defaults/stats.json`                                      |
| A transaction the app prepared, until it is settled | In the server's memory: the transaction tracker. Of those that have ended it remembers `remembered`: 50 as shipped, in `config/defaults/transactions.json`                                                                                                          |
| Prices                                              | At GeckoTerminal. The server asks again after the minutes the person set in the Settings menu, or after `updateMinutes`: 10 as shipped, in `config/defaults/prices.json`                                                                                            |
| What the person set in the Settings menu            | In the browser's local storage: the order of the rpc endpoints, the providers of the past, with the person's keys to them, and how often prices are updated. The server has the list of providers, with its keys, only while a request that brought it is under way |
| That a copy of the app runs                         | In `running.json`, in the account's data folder, from the start until the app stops ([One Copy at a Time](#one-copy-at-a-time))                                                                                                                                     |
| The private key                                     | In the wallet. The app never sees it                                                                                                                                                                                                                                |
| Which wallet is connected                           | In the page, for one visit. The person picks a wallet at every visit                                                                                                                                                                                                |
| The initial settings                                | In JSON files: `config/defaults/`, and the overrides of whoever runs the app. Those the client uses are in its HTML                                                                                                                                                 |
| The tokens' logos                                   | In `app/staking/dist/`, as `token-logo.png` and `staking-token-logo.png`, which the build writes, and copies in the browser's local storage                                                                                                                         |

The app has no database. What the server knows of the chain is in its
memory, and is gone when it stops. So are the orders of the endpoints that it
holds. A person's own list of providers, and what was read through it, is gone
sooner: as the request that brought it is over. Of the chain, one thing
outlasts a run: the copy of the final past in the browser's local storage
([The Kept Past](#the-kept-past)), which only spares a read. The chain is
the truth: a transaction on its way when the app stops still lands or
expires on the chain, and after a restart the list under "Your Stakes"
shows what the network holds. And the server is the page's source of
truth: the page shows what the server says, and after each action it reads
the state back from the server.

### The Logs

The app has two logs, and the page has a third.

- **The app's log** has each line that the server writes in its window:
  what it found, what it decided, and what went wrong, each with the time
  and the part of the app that says it. The same lines go to a file
  (`lib/log/app-logs.ts`, `log-file.ts`).
- **The error log** has only what the app was not made for, with the place
  in the code. An uncaught error is written there before the process ends
  (`lib/log/crash-watch.ts`).
- **The page's log** is in the browser's console (`lib/ui/page-log.ts`). It
  is kept nowhere and sent nowhere. The page's own uncaught errors are
  heard too, and the person is told (`lib/ui/uncaught.ts`).

The app only writes its logs, and never reads one. No log holds a key, a
provider's address, or what a person typed.
[The Log Modules](engineering.md#the-log-modules) has the detail, and
[What the App Writes While It Runs](installation-notes.md#what-the-app-writes-while-it-runs)
says where the files are.

## Concurrency

Node.js runs the server's code on one thread, so no two pieces of code
run at the same moment. But the work overlaps: a request waits for the
chain while another arrives, and answers come back in any order. Five
places in the app have rules for that. Each set of rules is also written
as a model, the kept reads' as two, and a model checker tries each model
in every order of events.

### The Page's Latest-Wins Reads

The page asks its server again whenever what it shows may have changed:
a timer fires, the wallet is switched, a key is pressed. The answers can
come back in any order. `lib/ui/latest.ts` numbers each ask, and draws
an answer only when its number is the latest one asked. An older answer
is dropped, whatever it says, and its request is ended. Each read of the
page works this way, such as the overview, the Stats section, the stake
form's preview, the wallet's past, and what a dialog asks for as it opens.

The page's handling of a transaction has rules of its own, in
`app/staking/ui/tx-flow.ts`: one request for one click; a state of the
transaction is taken only when its version is higher than the one shown;
news of a transaction the page has stopped following is dropped; only
the page that prepared a transaction asks the wallet to sign it unasked;
and a wallet signs only a transaction prepared for it, so an action
confirmed for a wallet that is no longer connected is not prepared.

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
- **None waits without end.** One that nobody signs becomes `expired`
  after `signatureMinutes`.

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
no wait in it, and only where it reaches further than what the server
holds. It takes none of the pool's while a reading of the pool's past is
under way, since that reading would be counted on top of what was taken.
The server starts no reading of the pool's past by itself. The first one
starts with the first request for the activity map, which brings the
browser's copy along. In the browser, each write reads the storage again in
the same step and joins the two readings, part by part.
Every stored value is whole by itself, so two tabs that write in any order
leave a past that holds. After a press on _Delete Stored History_, that tab
stores nothing more until it is reloaded or opened again. Another open tab
runs by itself, and can store the history again.

### The Settings of the Rpc Services

The server makes each change of the list of history providers, and may check a
provider for seconds first. The person can clear the settings meanwhile. A
change that the same tab asked for before the clearing is then not stored. The
person can also move a row again while the server still works on the move
before it, and the later move holds. A change that could not be made is undone
in the dialog, and said. The server keeps nothing of it: each request is
answered by what it brought. Two requests can bring the very same list at one
time, and share it on the server. It goes with the last of them, so that no
request ends the reads of another. A person can also set another order of the
endpoints between the preparing of a transaction and its signature. So the
signature holds every later read, in any order, to the newest slot that the app
has seen, and so does the settling of a transaction.
[Settings, From the Files to a
Request](engineering.md#settings-from-the-files-to-a-request) has the rules in
full.

### One Decision at a Time in the Rpc Decider

The Rpc Decider chooses which endpoint answers. Many requests can fail
at once, and each failure is a report. The move to another endpoint is
one shared decision, so ten failures at once move the choice once. The
return to the first endpoint is a decision too, and the two never
overlap: while the return checks the first endpoint, a failure starts no
move; while a move runs, no return starts.
[The Rpc Decider](engineering.md#the-rpc-decider) has the rules in full.

### The Six Spin Models

Spin is an outside party's model checker: a program that takes a model
of concurrent work and tries every order in which its steps can happen.
The models are in `spec/`, written in Promela, Spin's language.
`npm run spec` is this project's command that checks them.

| Model                     | The code it follows                                                                                                                                                                      | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spec/transaction.pml`    | `lib/chain/tx-tracker.ts`, and `prepare` in `lib/staking/service.ts`                                                                                                                     | One transaction on its way for a wallet; an ended state stays; a late "declined" spares a sent one; one follower; the wallet's latest transaction knows it was sent                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `spec/cache.pml`          | `lib/cached.ts`, and the forgetting in `lib/staking/service.ts`                                                                                                                          | One read at a time; a fresh answer was read after its ask; a forgotten answer is not served; a failure is forgotten; a settled transaction comes with its own figures                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `spec/pages.pml`          | `lib/ui/latest.ts`, `app/staking/ui/tx-flow.ts`, `wait` in the tracker, `overview` in the service                                                                                        | The latest ask is the one drawn; one request for one click; no older news over newer; no change missed; the page follows the newest transaction; one unasked prompt; a wallet signs only its own transaction                                                                                                                                                                                                                                                                                                                                                                            |
| `spec/stored-history.pml` | `app/staking/ui/kept-past.ts`, `lib/ui/browser-store.ts`                                                                                                                                 | Nothing is stored before the person allows it; a page in which the person deleted the history stores nothing more; no older reading over a newer one that the page can see                                                                                                                                                                                                                                                                                                                                                                                                              |
| `spec/settings.pml`       | `local-settings.ts`, `change-turns.ts`, `provider-changes.ts` and `rpc-dialog.ts` in `app/staking/ui/`, `lib/chain/chain-orders.ts`, `lib/chain/past-lists.ts`, `lib/rpc/answer-slot.ts` | Once the settings are cleared in a tab, no change of the list of providers that it asked for before is stored; the later of two moves holds, and a row whose move failed goes back; each change is made or refused with a word; an answer is drawn only in the order that the person set last; a list that requests bring is gone from the server with the last of them, and none of them ends the reads of another; the app's stop ends whatever goes on; a signed transaction is checked by an endpoint that knows its block, and no later read shows the chain from before it landed |
| `spec/rpc-failover.pml`   | `lib/rpc/selection.ts`, `lib/rpc/rpc-decider.ts`                                                                                                                                         | One decision at a time; every request is held only when every endpoint is down; no endpoint is put in use during the hold                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Each model also has mutants: the model with one design rule switched
off. A mutant must break the properties its rule guards. One that breaks
nothing means the model cannot see the race the rule closes, and the
check fails. [spec/README.md](../spec/README.md) explains each model, and
[The Concurrency Models](project-commands.md#the-concurrency-models-npm-run-spec)
says how to run them.

## Shutdown

The app stops in order (`lib/shutdown.ts`). The first Ctrl+C, the closing
of its window, or a SIGTERM from another program, starts the shutdown.
After a Ctrl+C the app logs
`[staking] Ctrl+C: shutting down. Press Ctrl+C again to quit at once.`
Its server stops listening at once, and closes each connection that has
no request in flight (`startClosing` in `lib/http/node-adapter.ts`). So
no new request arrives while the rest stops. The app then logs
`[staking] taking no new requests; finishing those in flight`, and runs
six steps, each awaited before the next:

1. **The page's waits for news.** Every wait on `/api/tx/{id}` is
   answered, and the followers of transactions stop.
2. **The rpc waits.** The Rpc Decider ends its holds and retries.
3. **The reads of the chain's past.** The Rpc Decider of each open list
   does the same.
4. **The requests for prices and updates.** The round of price reads
   ends, and a request to GeckoTerminal, npm or GitHub under way is
   aborted.
5. **The server.** The app waits until each request in flight is
   answered. Such an answer is the last on its connection, which closes
   with it.
6. **The Sea Creature sizes.** The worker thread that names them stops.

A step that fails is logged, and the rest still run. The last line is
`[staking] shut down`, and the last thing the process does is to remove
its record ([One Copy at a Time](#one-copy-at-a-time)). The exit code is
130 after Ctrl+C, 143 after SIGTERM, and 129 after a closed window: 128
plus the signal's number, the code a shell reports for a program a signal
stopped. It is 1 when a step failed. A second signal quits at once.

One request to stop can arrive as several signals. npm and the installed
command each pass a Ctrl+C on to the app, which has it from the terminal
already. A log-out sends a SIGTERM and a SIGHUP at once. So the app takes
whatever arrives within half a second of the first signal for the same
request. A SIGHUP never counts as a second request, however late it comes.

A closed window takes the terminal away, and each line written after that
fails. The app takes the first such failure for the closing itself, and
passes over the rest. So the shutdown runs to its end, and its lines are
still in the log's file. A line that is lost for another reason, as when
the output goes to a file on a full disk, stops nothing: the app warns once
in its log, and goes on.

A transaction that was sent when the app stops is not lost: the network
has it, and it lands or expires there by itself. One that was signed and
still being checked is not sent. The log says which of the two holds, for
each transaction on its way.

A signal that is sent to npm alone, as by `kill`, reaches the app too. The
script of `npm start` begins with `exec`, so the shell that npm starts
hands its own process to the app, and none is left between them. The
installed command passes each signal on by itself
([The Installed Command and the Icon](#the-installed-command-and-the-icon)).

## Security Model

[docs/security.md](security.md) is the full account. In brief:

- **No key.** The app holds no private key and no seed phrase. The
  browser wallet signs, and shows the person what it signs.
- **Its own computer only.** The server binds a loopback address, and the
  settings file accepts no other host. It refuses a request whose `Host`
  header does not name it, and a change that did not come from its own
  page. A public host puts a web server of its own in front
  ([What a Public Host Adds](#what-a-public-host-adds)).
- **Nothing of a person's on the server.** What a person sets is in their
  own browser. A key to a history provider goes to the server in the body
  of a request, never in its address, and is never written down.
- **A strict page.** The Content Security Policy admits scripts, styles,
  images and requests from the page's own origin only, and images that
  the page itself holds. Page code writes no HTML strings: it clones
  templates and fills in text.
- **Checked input.** Every request body is limited in size and checked
  against a JSON Schema. Every settings file is checked against one too.
- **A checked copy in the browser.** What the page keeps in the
  browser's local storage is public, final data of the chain. The server
  checks it each time it is handed back, and uses it only to show the
  past. No transaction is built from it.
- **The transaction the server built.** The server sends signed bytes
  only when they are the transaction it built and ran without sending.
- **One way to the chain.** Every rpc call goes through an Rpc Decider.
  An endpoint's address can carry an API key, so logs, errors and the
  page name an endpoint by its name, never by its URL.
- **Files for the account alone.** A log names wallets. So only the
  account that runs the app may read the files it writes.

## The Operating Systems

The app is one program for Linux, macOS and Windows, and runs wherever
Node.js does. What differs from system to system is how a person gets
Node.js, and what the icon is. So the install and the icon are tried on
these:

| System           | What it stands for                                                                                               | How it is tried                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Ubuntu 24.04     | Debian's family of Linux, which installs its packages with `apt`                                                 | By the install test                                                 |
| AlmaLinux 9      | Red Hat's released system, Red Hat Enterprise Linux 9. AlmaLinux is free, and made to run whatever that one runs | By the install test                                                 |
| CentOS Stream 10 | Red Hat's own system of what comes next. It goes just ahead of Red Hat Enterprise Linux 10                       | By the install test                                                 |
| macOS            | Itself                                                                                                           | By hand, on a Mac. Its license allows it on Apple's computers alone |
| Windows          | Itself                                                                                                           | By hand                                                             |

AlmaLinux and CentOS Stream stand for the two systems that Red Hat offers.
Both install their packages with `dnf`, and are of Red Hat's two versions in
use, 9 and 10.

[The install test](test-details.md#the-install-test) installs the app on
each of the three Linux systems, from npm, from a release's download and
from source, in a brand-new container of LXD, and opens its icon. Its
list is `scripts/test-install/systems.ts`, and a test holds this table to
that. On GitHub the test on Ubuntu is required for each pull request. The
other two run there when someone starts them. Two rules decide what is on
the list:

- **It is quick.** It is there and has booted within seconds. Fedora is not
  on the list, since its list of packages alone takes minutes to fetch.
- **It is downloaded once.** LXD keeps each system on the computer, in its own
  storage, until a newer image of it is out or it was not used for ten days.
  Nothing of it goes into the repository. A machine of GitHub's starts empty,
  and downloads its system each time, in a few seconds.

macOS and Windows are checked
[by hand](test-details.md#checking-the-real-page-by-hand).

## Technology Choices

Each package below is an outside party's, from npm, unless the row says
otherwise. [Dependencies](engineering.md#dependencies) lists every
runtime dependency with its version range.

| Package                                                                                                          | Where it is used                                                      | Why                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@solana/kit`, the Solana JavaScript SDK                                                                         | `lib/chain/`, `lib/rpc/`, `lib/staking/`                              | Addresses, the encoding of accounts and instructions, and transaction messages. Its rpc client is built over a transport the caller supplies, so the Rpc Decider's transport stands under every call |
| `@solana/rpc-spec-types`, a part of `@solana/kit`                                                                | `lib/rpc/endpoint-transport.ts`                                       | Reads and writes the JSON of one request to one rpc endpoint, with every digit of a large integer kept                                                                                               |
| `@solana-program/compute-budget`, `@solana-program/token`, `@solana-program/system`, `@solana/sysvars`           | `lib/chain/build.ts`, `lib/staking/`                                  | The instructions and account layouts of Solana's own programs: the fee settings, token accounts and mints, and the chain's clock                                                                     |
| `@wallet-standard/app`, `@wallet-standard/base`, `@wallet-standard/features`, `@solana/wallet-standard-features` | `app/staking/ui/wallets.ts`                                           | The Wallet Standard's own library lists the wallets in the browser, and names the features to ask for. So the page has no code for any one wallet                                                    |
| Chart.js (`chart.js`)                                                                                            | The charts and timelines in `app/staking/ui/`                         | Draws the Stats section's charts and the two timelines of stakes on a canvas                                                                                                                         |
| `chartjs-chart-matrix`                                                                                           | `app/staking/ui/heatmaps.ts`, the timelines                           | A Chart.js chart of rectangles: the heat maps' squares, and the timelines' bars, which span their days exactly                                                                                       |
| `chartjs-plugin-annotation`                                                                                      | `app/staking/ui/charts.ts`, `timeline-chart.ts`                       | Draws the line of today on the timelines                                                                                                                                                             |
| `ical-generator`                                                                                                 | `lib/staking/calendar.ts`                                             | Writes the iCalendar file of unlock dates, each entry with an alarm                                                                                                                                  |
| `csv-stringify`                                                                                                  | `lib/staking/calendar.ts`                                             | Writes the same dates as the tables Google Calendar and Outlook import                                                                                                                               |
| Ajv (`ajv`)                                                                                                      | `lib/config/`, `lib/http/schema-body.ts`, `lib/staking/api-schema.ts` | Checks each settings file and each request body against its JSON Schema, draft 2020-12, in strict mode                                                                                               |
| `commander`                                                                                                      | `app/staking/server/cli.ts`, each `cli.ts` in `scripts/`              | Declares each command's options, and prints its help for `--help`                                                                                                                                    |
| `create-desktop-shortcuts`                                                                                       | `scripts/desktop-icon/index.ts`                                       | Makes the icon on the desktop, on Linux, macOS and Windows                                                                                                                                           |
| `open`                                                                                                           | `app/staking/server/index.ts`                                         | Opens the page in the default browser of each system                                                                                                                                                 |
| `env-paths`                                                                                                      | `lib/storage/app-folders.ts`                                          | Knows the folders that each system gives an account for a program's data and logs                                                                                                                    |
| `semver`                                                                                                         | `lib/updates/release-check.ts`                                        | Compares two versions as npm does                                                                                                                                                                    |
| esbuild (`esbuild`)                                                                                              | `scripts/build-page/`                                                 | Bundles the page's script and the installed command, and watches the page's source for a change. It is a runtime dependency, since tsx needs it, and since an install from source runs the build     |
| `tsx`                                                                                                            | `npm start`, the installed command, the scripts                       | Loads TypeScript into Node.js, so the server runs from its source with no compile step. It is a runtime dependency, since the installed command starts the server with it                            |
| `crypto-price-fetchers`, another of the owner's projects                                                         | `lib/prices/`                                                         | Holds the GeckoTerminal client and the Sea Creature sizes. It ships no type declarations, so `types/crypto-price-fetchers.d.ts` declares the parts the app uses                                      |

The page uses no framework, and the server uses Node's own `http`
module with no web framework: `lib/http/` is the whole layer between
them.

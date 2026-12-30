# gofurs-del-sol-staking-fun — Project Summary

## Table of Contents

- [Purpose](#purpose)
- [Stack](#stack)
- [The Network and the Pool](#the-network-and-the-pool)
- [Directory Structure](#directory-structure)
- [Constraints to Maintain](#constraints-to-maintain)
  - [The Code](#the-code)
  - [Chain and Funds](#chain-and-funds)
  - [The Server](#the-server)
  - [The Page](#the-page)
  - [Documents](#documents)
  - [Git and Releases](#git-and-releases)
  - [Spin](#spin)

---

## Purpose

**Gofurs del Sol Staking Fun** is a web app for the staking pool of the
token Gofurs del Sol (GOFURS), on Solana mainnet. It is the project's one
user-facing app. It is easily either self-hosted, or alternatively, hosted
on the Internet as a public app. One single server merely serves the same
exact content to any number of clients. A client is the part of the app
that runs in a person's web browser. The project itself hosts no copy.

With it a person connects a browser wallet, sees the wallet's stakes,
stakes for a lock-up they choose, claims rewards, and unstakes. A Stats
section shows the pool's key figures. The app only helps with staking. It
makes no trade, and holds no funds.

**The app never takes or stores a private key.** A browser-extension
wallet signs each transaction. The app's server prepares the unsigned
transaction, and sends the signed one.

The npm package and the repository are named `gofurs-del-sol-staking-fun`.
The app's name, on its page and in its log, is "Gofurs del Sol Staking Fun".

Engineering and architecture rules:

- Best practices: [docs/claude/CLAUDE-BEST-PRACTICES.md](docs/claude/CLAUDE-BEST-PRACTICES.md)
- CI and merge protocol: [docs/claude/CLAUDE-CI.md](docs/claude/CLAUDE-CI.md)
- Code style and formatting: [docs/claude/CLAUDE-CODE-STYLE.md](docs/claude/CLAUDE-CODE-STYLE.md)
- Security: [docs/claude/CLAUDE-SECURITY.md](docs/claude/CLAUDE-SECURITY.md)
- Spin and Promela: [docs/claude/CLAUDE-SPIN.md](docs/claude/CLAUDE-SPIN.md) — economize on state, prove each model can still fail, report every run in full, ask before changing a model, and run Spin as the work goes
- Testing: [docs/claude/CLAUDE-TESTING.md](docs/claude/CLAUDE-TESTING.md)
- Auditing the English of docs, help and doc comments: [docs/claude/CLAUDE-ENGLISH-AUDIT.md](docs/claude/CLAUDE-ENGLISH-AUDIT.md)

Reference documents:

- Architecture: [docs/architecture.md](docs/architecture.md) — the parts, and how a page's request and a transaction flow through them
- Engineering reference: [docs/engineering.md](docs/engineering.md) — how the code is built and fits together
- Security reference: [docs/security.md](docs/security.md) — what is at stake, each control, and the check in the gate that keeps it
- What runs where: [docs/infra.md](docs/infra.md)
- Installation notes for a development machine: [docs/installation-notes.md](docs/installation-notes.md)
- Commands: [docs/project-commands.md](docs/project-commands.md) — every `npm run` script, with flags and examples. A new script gets its row in the same commit
- Tests: [docs/test-details.md](docs/test-details.md)
- The staking contracts, their license and how they work: [docs/blockchain-contract-info.md](docs/blockchain-contract-info.md)
- Settings: [docs/configuration.md](docs/configuration.md) — how a setting is changed, and what every setting means. A new setting gets its row in the same commit
- The concurrency models: [spec/README.md](spec/README.md)

**Modern Web Guidance.** Before any work on the page's HTML or CSS, or
on script that runs in the browser, search the guidance and retrieve the
guides that fit, then follow them:
`npm run -s web-guidance -- search "<query>"` and
`npm run -s web-guidance -- retrieve "<id>"`. The package is a
devDependency, so it never runs through `npx`.

---

## Stack

- **Runtime:** Node.js 26 or newer (`engines` in `package.json`), with npm. The code is TypeScript, run by `tsx`. `tsc` only checks types (`noEmit`)
- **Chain:** Solana mainnet. The staking program is the SPL Token Staking program of Mithraic Labs, an Anchor program that this project calls and does not own. See [The Network and the Pool](#the-network-and-the-pool)
- **Client SDK:** `@solana/kit` v8, with the kit-native program clients `@solana-program/compute-budget`, `@solana-program/system` and `@solana-program/token`, and `@solana/sysvars`. The staking program's accounts and instructions are read and built in `lib/staking/` (`layouts.ts`, `instructions.ts`)
- **Wallets:** the Wallet Standard, through `@wallet-standard/app`. The page lists each wallet the browser announces that can sign a Solana transaction (`solana:signTransaction`), and the person picks one. No wallet is named in the code
- **The page:** one page of plain TypeScript, bundled by esbuild into one ES module, its shared parts in `lib/ui/`. Its HTML is assembled at build from `index.html` and the parts it names. The charts are Chart.js, with `chartjs-chart-matrix` for the heat maps and `chartjs-plugin-annotation` for the timelines' marks
- **Prices and Sea Creature sizes:** `crypto-price-fetchers`. Nothing it offers is written again here. What it lacks is reported to the project's owner as an addition to that package
- **Calendar files:** `ical-generator` for iCalendar, and `csv-stringify` for the Google Calendar and Outlook CSV files
- **Settings:** JSON files in `config/defaults/`, one for each concern, each checked against a JSON Schema (draft 2020-12) by Ajv in strict mode. They are the initial settings of every client: the build puts those that the client uses into it, and the server puts its own in their place as it serves it (`lib/config/client-settings.ts`, `lib/config/settings-block.ts`). What a person sets in the app's own menu is kept in their browser's `localStorage`, and takes precedence (`lib/config/own-settings.ts`)
- **rpc:** every call goes through the Rpc Decider in `lib/rpc/`. It fails over between the endpoints in `config/defaults/rpc.json` once 50% or more of an endpoint's requests fail within 5 minutes. It paces requests under each endpoint's limits, and it holds every request for a pause when all endpoints fail. A person ranks the endpoints in the app, and each request brings their order along. The app runs one decider for each order in use, that of `rpc.json` and each that a person set (`lib/chain/chain-orders.ts`), and all of them share one pace for each endpoint. It runs one more for the list of providers of the chain's past in `rpc.json` (`historyEndpoints`), and one for each such list that a request brings, for that request alone (`lib/rpc/history-providers.ts`, `lib/chain/past-lists.ts`)
- **The icon and the browser:** `create-desktop-shortcuts` makes the icon on the desktop, `open` opens the page in the default browser, and `env-paths` names the folders each system keeps a program's data and logs in
- **The check for a newer version:** npm's registry for a copy that npm installed, and GitHub's API for one that runs from source, asked by the server only when the person opens _Check for Updates_; and `semver` to compare the versions (`lib/updates/`). The dialog shows the commands that update the copy, for the way it was installed and the system it runs on. The app installs nothing itself
- **Logs:** the project's own, `lib/log/`, with the levels, the colors and the error log of LP Ranger's
- **Command lines:** `commander`
- **Tests:** `node:test`, run by `tsx`, in a flat `tests/`. The gate measures how much of the code they run (`scripts/test-coverage/`)
- **Install test:** LXD, on the development machine and on GitHub. It installs the app as the README says in new containers of three stock Linux systems, which [docs/architecture.md](docs/architecture.md#the-operating-systems) names (`scripts/test-install/`). A system that is not ready within seconds is not used
- **Linters and formatters:** ESLint, stylelint, html-validate, markdownlint-cli2, knip, Prettier and secretlint, from npm. zizmor and actionlint, from Homebrew, check the GitHub Actions workflows
- **Model checker:** Spin, with `gcc`, on the development machine only. The models are in `spec/`
- **Themes:** one dark theme, from `app/staking/ui/styles.css` alone. See [Constraints to Maintain](#constraints-to-maintain)
- **Browser support:** the current Chrome, Edge, Brave, Firefox and Safari, in a window 750 CSS pixels wide or wider. A feature that is Baseline Widely available is used freely. A newer feature is used only where the page works without it, by a stand-in in this project's own code, never by a polyfill package. `menus.ts` and `dialogs.ts` each say which pieces they stand in for

---

## The Network and the Pool

Every value below is a setting. The files in `config/defaults/` are the
source of truth, and where this table and a file differ, the file wins.

| What                          | Value                                                                                 | File              |
| ----------------------------- | ------------------------------------------------------------------------------------- | ----------------- |
| Network                       | Solana Mainnet (`solana-mainnet`)                                                     | `chains.json`     |
| Genesis hash                  | `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`                                        | `chains.json`     |
| Staking program               | `STAKEGztX7S1MUHxcQHieZhELCntb9Ys9BgUbeEtMu1`                                         | `staking.json`    |
| Stake pool                    | `3RW79ZnKub3CNHpnqtCBJVD3oxUU8gpstdXvhbq7QpqP`                                        | `staking.json`    |
| Staked token (GOFURS)         | `4xnxNjLkeVoJEAUFjj5xTvkdTLGYHtrdyyXThGDFhwmr`                                        | `staking.json`    |
| Staking token (sGOFURS)       | `DgUqT2QwShdoxHCq46A4mfdiRQDZzTk353mrkLjCKXkS`                                        | `staking.json`    |
| Block explorer                | Solscan                                                                               | `explorers.json`  |
| rpc endpoints                 | Solana Foundation public rpc, then PublicNode, then Pocket Network                    | `rpc.json`        |
| Providers of the chain's past | Solana Foundation public rpc, then Helius and Alchemy, each with the person's own key | `rpc.json`        |
| The app's address             | `http://127.0.0.1:4747`, this computer only                                           | `server.json`     |
| The logos of the two tokens   | Fetched at each install from the addresses in the file, never kept                    | `token-logo.json` |

The app checks the network's genesis hash when it starts, and reads the
pool's vaults, reward pools and lock-up range from the stake pool's own
account. So the settings name the pool, and the chain says the rest.

How the pool works, in plain words, is in the User Manual
(`app/staking/ui/user-manual.html`, "Staking Mechanics") and in
[docs/blockchain-contract-info.md](docs/blockchain-contract-info.md).

---

## Directory Structure

```text
gofurs-del-sol-staking-fun/
├── package.json                  # Dependencies and scripts; `bin`, `files`, `prepack` and `postinstall` for the npm package
├── tsconfig.json                 # Type-check only: tsc --strict, noEmit (npm run typecheck)
├── eslint.config.ts              # ESLint flat config (complexity 17, max-lines 500, the bans)
├── eslint-security.config.ts     # Security-focused ESLint pass, with its files-scoped exemptions
├── knip.json                     # Entry points knip cannot trace, which lint:unused-modules walks from too
├── .stylelintrc.json             # CSS lint: every class starts with gofurs-
├── .htmlvalidate.json            # HTML lint
├── .markdownlint-cli2.jsonc      # Markdown lint
├── .prettierrc                   # Empty: Prettier's defaults
├── .secretlintrc.json            # secretlint's recommended preset
├── .githooks/pre-push            # Refuses a push to main, then runs the gate
├── .github/
│   ├── FUNDING.yml               # The Sponsor button on GitHub, which leads to the README's Donations
│   ├── workflows/                # ci.yml, install-test.yml, security-audit.yml, pages.yml, publish.yml
│   └── actions/install-workflow-linters/   # zizmor and actionlint for a CI runner
├── README.md                     # Overview, prerequisites, install, run, configure, develop
├── CLAUDE.md                     # This file
├── LICENSE                       # Apache-2.0
├── app/staking/                  # The one app
│   ├── server/                   # index.ts (entry point), cli.ts, settings.ts, starting.ts, one-place.ts, routes.ts, settings-routes.ts, app-files.ts
│   ├── launcher/index.ts         # Entry point of the installed command, and of the icon; starts the server
│   ├── ui/                       # The page: index.html, user-manual.html, disclosure.html,
│   │                             #   styles.css, the icon's files, main.ts (entry point) and its modules
│   └── dist/                     # Built: the pages, the files they name, launcher.js, the two logos (gitignored)
├── lib/                          # Everything reusable, one functionality per module
│   ├── chain/                    # The chain client, the endpoints in each person's order, building, sending and following a transaction, the tracker, the list of an address's past
│   ├── config/                   # Reading, merging and checking settings; one loader per concern; what a client starts with, and what a person set
│   ├── desktop-icon/             # The icon on the desktop: what it starts, its file on each system, whose it is
│   ├── http/                     # The page handler, the page's files, the guard, bodies, deadlines, responses, route paths
│   ├── launcher/                 # What the installed command decides, the one copy that runs, opening the page, word of a new build to a running app
│   ├── log/                      # The log's levels, lines, colors, files, and the watch for a crash
│   ├── prices/                   # USD prices, how often they are asked for, and Sea Creature sizes, over crypto-price-fetchers
│   ├── rpc/                      # The Rpc Decider: endpoints, pacing, failure rate, failover; the providers of the chain's past
│   ├── staking/                  # The pool: layouts, math, instructions, plans, views, history, the kept past, stats, calendar, the API's paths and schemas
│   ├── storage/                  # The app's folders, the note of the copy that runs, the build's files and their names, the repository's files for the gate's checks
│   ├── token-logo/               # Fetching, checking and finding the tokens' logos
│   ├── ui/                       # The page's shared parts: api.ts, browser-store.ts, browser.ts, dom.ts, latest.ts, next-read.ts, page-log.ts, rank-geometry.ts, rank-list.ts, template.ts, uncaught.ts
│   ├── updates/                  # Whether a newer version is out, and the commands that install it
│   └── *.ts                      # app-name, base64, cached, error-message, format-amount, is-record, recent, settled-within, shutdown, steady-clock, user-error, weekday
├── scripts/                      # Tools an npm script runs, each with index.ts (entry point) and cli.ts
│   ├── build-and-start/          # npm run build-and-start: the build, and then the app, beside the watch of build-watch/
│   ├── build-page/               # npm run build: the pages and the files they name, the logos, the installed command
│   ├── build-pages-site/         # npm run build:pages: the GitHub Pages site, into _site/; and the site's own page, gallery.html
│   ├── build-release/            # npm run build:release: a GitHub release's two files: the tarball, and the file with its hash
│   ├── build-watch/              # npm run build:watch: the client, built again at each change to its source
│   ├── desktop-icon/             # npm run desktop-icon, and the last step of an install: the icon
│   ├── spec/                     # npm run spec: the Spin models and their mutants
│   ├── pin-dependencies/         # prepublishOnly: the exact versions of package-lock.json, into the package that npm publishes
│   ├── test-install/             # npm run test-install: the README's install in new LXD containers
│   ├── test-coverage/            # npm run test:coverage
│   ├── folders-kept/             # npm run test:folders-kept
│   ├── unused-modules/           # npm run lint:unused-modules
│   ├── solana-key-scan/          # npm run audit:keys
│   └── eslint-rules/             # This project's own ESLint rules
├── spec/                         # The Promela models: cache, pages, rpc-failover, settings, stored-history, transaction
├── config/
│   ├── README.md                 # What the folder holds; the rest is in docs/configuration.md
│   ├── defaults/                 # Shipped settings, one JSON file per concern
│   └── overrides/                # This machine's overrides (gitignored but its README.md)
├── tests/                        # *.test.ts, flat; helpers/; fixtures/
├── types/                        # Declarations for dependencies that ship no types
├── assets/images/                # The README's banner, the social preview; gallery/, the screenshots of the README and of the Gallery
├── docs/                         # The reference documents, and docs/claude/ for the rules
├── logs/                         # Gitignored: the app's log and its error log, the last report of npm run spec
├── coverage/                     # Gitignored: the last report of what the tests ran
└── _site/                        # Gitignored: the GitHub Pages site, when built
```

---

## Constraints to Maintain

These apply from day one. Violations are treated as build failures, not
style preferences. They govern what this project's own code and commands
do, not the internals of third-party tools it runs.

### The Code

- Every TypeScript file ≤ **500 non-comment lines**, blank lines not counted either: `tests/**/*.ts`, `lib/**/*.ts`, `scripts/**/*.ts` and `app/**/*.ts`. ESLint's `max-lines` enforces it
- No function with cyclomatic complexity > **17** (ESLint's `complexity`)
- **Type-check with `--strict`, always**, plus `noUncheckedIndexedAccess`: `npm run typecheck` runs `tsc` over every TypeScript file, in the gate. No `any`, written or implicit, and no `x!` non-null assertion: guard instead
- **TypeScript, never plain JavaScript**, for everything this project writes: utilities, scripts, tests, the app, and tool configs. Run it with `tsx`, through an npm script. The one JavaScript file that ships, `app/staking/dist/launcher.js`, is built from `app/staking/launcher/index.ts` when the package is packed. The one shell script is `.githooks/pre-push`. Any other text for a shell is written by TypeScript, as the icon's program file on macOS is (`lib/desktop-icon/shortcut.ts`)
- No `eslint-disable` for a main lint rule, and never `// prettier-ignore`. A security lint's exception is a files-scoped override in `eslint-security.config.ts` with its reason, listed in [CLAUDE-SECURITY.md](docs/claude/CLAUDE-SECURITY.md#exempt-files)
- Never exclude a project-authored file from any lint pass
- **Never pin a dependency.** `package.json` names ranges, with no `overrides` entry. The rule is for the project's dependencies. It is not for how its workflows reference the GitHub Actions they run: each action is named by the exact commit of one of its releases, with the release in a comment beside it, since a tag can be moved. Two exceptions alone: the project does not build or work without the pin, and the pin says why; or a pin keeps `npm audit` free of a high or critical finding, and is removed once a release clears it
- **What a person installs is pinned**, since the app deals with cryptocurrency. Whoever installs a release, from npm or from its download on GitHub, gets the exact version of every package in `package-lock.json`, and no newer one. The download carries that file, for `npm ci`. For npm, `prepublishOnly` (`scripts/pin-dependencies/`) writes the versions into the `package.json` that is published, and never into the one that is committed
- Never `npx`: run every tool through an `npm run` script or an explicit `node_modules/.bin/<tool>` path
- Full TSDoc on every module and every export
- All new code covered by tests. The gate fails when they run under **80%** of the lines of `app/`, `lib/` and `scripts/`, and a run on this machine is to stay at 81% or above. Never invoke a test runner directly: the tests run through `npm run check`
- `npm run test-install` passes on this machine before a push that changes what an install does: the README's commands, `files` or the install scripts in `package.json`, the build, the launcher, the icon, or the app's start
- The gate, `npm run check`, must pass clean on this machine before any commit (see [CLAUDE-CI.md](docs/claude/CLAUDE-CI.md))
- **Only a program's entry point runs anything when it is loaded.** The entry point is the file the program starts from: the app's `server/index.ts`, the installed command's `launcher/index.ts`, a `scripts/` tool's `index.ts`, or the page's `main.ts`. Every other module's top level only declares: imports, constants, functions, classes and exports. A constant is worked out at load only from literals, other constants and the language's built-ins. A value a module needs from `config/` is read by a function the entry point calls, as each `lib/config/` loader takes its reader. It is never copied into a constant at load. Code that breaks this rule changes only when the user asks, one case at a time
- **Never implement backwards compatibility without the user's explicit approval, one approval for each case (1:1).** Backwards compatibility is code that reads, upgrades or accepts what an older version wrote: upgrading old records, reading a file from its old place, accepting an old format or a missing field. An approval covers its one case, never another. Without one, change the stored shape, and tell the user what older data would need
- **All code but the app's own page is reusable.** It lives in `lib/`, one functionality per module, with a sub-directory for any functionality of more than one module. The app under `app/` keeps only its page, its route table, and its startup wiring. An operation takes its dependencies as a parameter, never from module state
- Never attach ad-hoc properties to objects not built to carry them. Declare the field on a typed object, or key a `Map` by it
- Imports stand at the top of a file: no `import()`. No barrel re-exports. No assigning to `window`. No `Math.random()`. `??`, never `||`, for a default
- **Use a reputable, widely used npm library** for charts, calendar files, blockchain access and the like, rather than writing one. Use `crypto-price-fetchers` wherever it serves
- **One user-facing app.** Anything else a person runs is a development command

### Chain and Funds

- **The app never takes, holds or stores a private key or a seed phrase.** Nothing in the page or the server asks for one. Wallets are browser extensions, found through the Wallet Standard
- A token amount is a `bigint` in the token's smallest unit, from the chain to the page. It is never a `number`. `lib/format-amount.ts` writes it for a person, with no digit lost to rounding
- Solana addresses are base58 in code and logs
- All dollar amounts are in USD, and say so. A label that names the unit writes it `$usd`, as it writes the token `$gofurs` and SOL `$sol`: "Staked, in $usd". A column of amounts names the unit in its heading, and its cells hold numbers alone: "Tokens ($gofurs)"
- Never hard-code an endpoint, chain fact or service address. It goes in `config/defaults/*.json`, one file per concern, with its JSON Schema listed in `lib/config/file-schemas.ts`, and code reads it through `lib/config/`. A key that starts with `_` is a comment. A value for one machine only, such as a private rpc URL, goes in a gitignored override
- **Every rpc call goes through the Rpc Decider** (`lib/rpc/rpc-decider.ts`). Never build a kit rpc anywhere else: `no-restricted-imports` in `eslint.config.ts` fails the lint. The decider is also the one retry for every rpc call: no other code retries one. A caller may poll for the chain to change, and bounds a call with an abort signal, but a call the decider hands back failed is final. An endpoint appears in logs, errors and the page by its name, never its URL. The URL can carry an api key. A key that a person enters in the app is kept in their own browser, and goes to that provider alone. The server writes it down nowhere. The one answer that holds it is the person's own list, changed, for the browser that sent it
- Final validation of what a person types never happens in the page. The server checks every request again, and the staking program is the only authority. A check in the page is a help to the person, never a control
- Every transaction the app prepares sets its compute-unit limit and its compute-unit price explicitly, from a simulation and from recent fees, within the bounds in `config/defaults/transactions.json`
- A transaction is tried out on the network before the wallet is asked to sign it, and followed until it lands, fails or expires. The page says which, each step of the way

### The Server

- **The server listens on this computer only**: `127.0.0.1`, never another address. It refuses a request whose `Host` does not name it, allows GET and POST only, and takes a POST only from its own page (`Origin`, and the `x-gofurs: 1` header). Whoever hosts the app for others puts a web server of their own in front of it (README, "Hosting"). Every page carries the strict Content Security Policy in `lib/http/respond.ts`
- **One server serves the same exact content to every client.** It has no account, no session and no cookie. What one person set, typed or read is never kept on the server for them, nor shown to another. What an answer needs of it comes along in the body of the request, and is checked there. Each setting that goes into the client is picked by name, and an address of `rpc.json` is never one: it can hold the host's own key
- **The server never holds a person's list of history providers after the request that brought it.** Its providers could be malicious. So the list goes from the server's memory as that request is over, with its addresses, its keys and what its providers told (`lib/chain/past-lists.ts`). A request that brings no list goes by the server's own, `historyEndpoints` in `rpc.json`, which is the same list that a client shows when it loads for the first time
- **A watch builds the client, and never starts the app again.** Each change to the client's source, the User Manual and the Disclosure included, builds the client again. `npm run build:watch` does so by itself, and `npm run build-and-start` always does so beside the app, which then shows the new build at the next load of the page. A change to the server's code or to a setting takes a stop and a new start. See [docs/engineering.md](docs/engineering.md#the-watch)
- **A browser keeps every file that a page names, for a year, and nothing else that the server answers.** Such a file has a fingerprint of its content in its name, on the disk and in its address alike. The build writes it under that name, and has the pages name it so (`scripts/build-page/write-client.ts`, `lib/storage/fingerprints.ts`). That is for the app's own files. The two tokens' logos, which an install fetches from elsewhere, have plain names on the disk, and the fingerprint in their addresses alone. In a page's source, a file has its plain address, such as `/styles.css`. See [CLAUDE-BEST-PRACTICES.md § HTTP Caching](docs/claude/CLAUDE-BEST-PRACTICES.md#http-caching)
- **The app writes three files while it runs, and no other**: `running.json`, the note of the copy that runs; its log; and its error log. Each lets only the account that runs the app read it (`lib/storage/owner-only.ts`). `running.json` is in the account's data folder. The logs are where the system keeps a program's logs, or in gitignored `logs/` for a checkout (`lib/storage/app-folders.ts`). Never put runtime data in a configuration file: `config/` holds only what the project or whoever runs the app chooses. Data and logs never share a folder. The app never reads its logs, and `tmp/` holds nothing worth keeping. What a person set, and the chain's past, are kept in the browser: see [The Page](#the-page)
- **One copy of the app runs at a time.** A start that finds a copy running, on any port, says so in its window and in the main log, and ends with exit code 0 (`lib/launcher/one-copy.ts`). The one exception is a copy that is given a `--data` folder and a port of its own
- **The icon always opens the page.** The icon on the desktop starts the app with `--open`. The page then opens in the default browser, whether or not a copy ran already
- **Nothing ends silently.** Every error, also one that nothing caught, is in the window, the log and the error log, with its stack. How to log is in [CLAUDE-BEST-PRACTICES.md § Logging](docs/claude/CLAUDE-BEST-PRACTICES.md#logging)
- The server is the source of truth for every value the page shows, but for what the person set in the app
- A failure a person can put right is a `UserError` or an `HttpError`, whose message is a sentence the page can show. Every error is handled, and each reaches the person as a gentle notice that says what happened and what to do
- **Graceful shutdown on Ctrl+C.** The first Ctrl+C, a SIGTERM, or the closing of the app's window starts an orderly shutdown: take no new work, let the work in flight finish, release what is held, log each step, and exit. A second Ctrl+C quits at once. Use `lib/shutdown.ts`, and start the program as one process, `exec node --import tsx <file>` in its npm script, never through the `tsx` command. A command that runs to completion may keep Node's default only when an interrupted run leaves nothing that a rerun cannot redo; see [CLAUDE-BEST-PRACTICES.md § Graceful Shutdown](docs/claude/CLAUDE-BEST-PRACTICES.md#graceful-shutdown)
- A command-line tool declares its command with `commander`, in a `cli.ts` whose `buildCommand` a test can call

### The Page

- **Page code reaches its server through `lib/ui/api.ts` alone.** That module sets the action header every change needs, and reads every answer's error. `no-restricted-globals` in `eslint.config.ts` fails a `fetch` anywhere else in page code
- **Page code never draws HTML from a string.** A row is a `<template>` cloned through `lib/ui/template.ts`, filled with `textContent`. No `innerHTML`, and no other HTML-string sink
- **Page code keeps data in the browser through `lib/ui/browser-store.ts` alone.** `no-restricted-globals` in `eslint.config.ts` fails `localStorage`, and every other store of a browser, anywhere else in page code. The page keeps four values there, and no code upgrades one: a stored value of another shape counts as nothing kept
- **Every setting a person makes in the app is one of those four values** (`app/staking/ui/local-settings.ts`), and takes precedence over what the server sent. _Settings_, _Clear Local Settings_ removes it. It reaches the server only in the body of a request, never in an address, and no log line has a key or an address of it. Never a cookie: a browser sends the cookies of `127.0.0.1` to every program that listens on the computer
- **The second is the final part of the chain's past**, so that the next visit reads only what is new. `app/staking/ui/kept-past.ts` decides what is kept:
  - Only what the network has made final, and only what the app worked out from it: never a transaction itself, and nothing that can be worked out again
  - Never a key, a setting, a price, or anything that is not public on the chain
  - Within the limits in `config/defaults/history.json`: a browser gives one site about five million characters
  - Written only once a read is over
- **The third and the fourth are copies of the two tokens' logos** (`app/staking/ui/token-logos.ts`), so that the app has each also when the server has none to give. An image is shown only once the browser has decoded it
- **Each open tab runs by itself, and all of them use the same stored data.** No tab reacts to what another one does, and no code brings one up to date with another. To see in one tab what was changed in another, the person reloads it
- **Page code logs through `lib/ui/page-log.ts` alone**, into the browser's console. `no-restricted-globals` in `eslint.config.ts` fails `console` anywhere else in page code. The page sends its log nowhere
- **The browser's copy of the past spares a read, and is never a source.** The server checks it each time the page hands it back, uses it only to show the past, and builds no transaction from it
- **In Safari only, a notice opens at each page load before anything is stored**, and the page stores nothing until the person chooses Continue. Safari deletes what a site stored once seven days of use pass without a click, a tap or a key press on the site, and that choice is one. No other browser shows the notice. `isSafari` in `lib/ui/browser.ts` is the page's one question about a browser's name: everything else is found by testing for the feature
- **Never read the rendered page to decide state.** State lives in the module that owns it, and the page is drawn from it
- Every CSS class starts with `gofurs-`. No inline `style`, no `<style>` element, never `!important`. Each color code is written once, in a custom property named for the color
- **Responsive, from 750 CSS pixels up.** The app is never narrower (`min-width: 750px`), and no rule is written for less. A phone counts fewer pixels than that across its screen, so the app's `viewport` says `width=750`: a phone lays the app out that wide, and scales it to its screen. On a tablet, whose screen is wider, `main.ts` lets the app take the screen's width (`viewportFor` in `lib/ui/browser.ts`). From 1,040 pixels on, what is inside a card stands in two columns
- **Every title, button and label is in title case**, in the app and in its documents: "Amount to Stake", "Read Again Now". A small word, such as "a", "of", "to" or "up", has a capital only at the start or at the end of a title, so it is "Lock-up" everywhere. A question, a hint and a message are sentences. `tests/docs-titles.test.ts` holds each one to it
- **The theme is dark, in Gofurs del Sol's treatment of Solana's colors.** Buttons are green. Status messages are an azure blue. Warnings are lighter shades of purple. The background is a purple so dark it is almost black. A USD figure is a Solana green. A scrollbar is a bright purple, and a lighter one while it is in use. The app's own name, and every title of a card, a part of one or a dialog, is a tawny brown
- **Nothing is left unexplained.** Every control, figure and term of the app and of Gofurs del Sol staking has a circle-i help topic, and a place in the User Manual. A new control arrives with both
- **Status is complete and current.** The page says what it is doing while it does it, and what happened when it is done
- A date is shown in UTC and in the person's own time zone. The two lines that say when figures were read, in _Your Stakes_ and in _Stats_, show local time alone. A time at which a stake will unlock has the day of the week in front, by its full name, wherever it is shown: it prepares the person for the unstaking. Missing data is `---`
- The Disclosure opens when the page does, and must be acknowledged before anything else. The Buy button opens its own notice first
- The logos of the coin and of the staking token are fetched on the person's own computer when the app is installed, and are never redistributed: never commit one, and never add one to `files` in `package.json`. A screenshot of the app may show them. The coin's, in the top row, is a link to the page of the token's liquidity pool (`liquidityPool` in `config/defaults/staking.json`). Where there is no logo of the coin, the top row has nothing in its place, and an amount shows `$gofurs`. An amount of the staking token has `$sGOFURS` after it, with its logo or without: the two logos look much alike

### Documents

- A document describes the system as it is: no history, and no mention of what it used to be
- Every user-facing Markdown document with more than one section opens with a `## Table of Contents`
- American spelling, in every document, message and comment. "License" is spelled so everywhere
- **Link out wherever possible, instead of duplicating.** Where another project's website has the instructions, such as how to install Homebrew, a document leads there and copies none of them. The README's steps for `apt` and `dnf` are written out, since the install test types them
- **Never ask a person to use `sudo` unless it is necessary.** So the README recommends Homebrew for Node.js on macOS and Linux, and says that `apt` and `dnf` are not preferred, since they require `sudo` for some operations
- **The app's name is "Gofurs del Sol Staking Fun", always whole**, in the page, the log, the documents and the comments. Without its last word it reads like an official app of Gofurs, which this is not. `tests/docs-app-name.test.ts` holds every file to it
- **The accuracy notice is written once.** The User Manual's "A Best Effort, Not an Audit" (`#accuracy`) says that the app's account of how staking works, and the figures it shows, are a best effort, have not been audited, and cannot be guaranteed. Every description of the mechanics or the dynamics of staking refers to it by a link, and never repeats it: the manual's Staking Mechanics and Fees and Costs, its Frequently Asked Questions, and each help topic that states a rule of staking. A new such description gets the link in the same change. The circle-i of the page's Stats section shows the notice itself, and still without a second copy: the manual marks the notice as the region `accuracy-notice`, the build copies it into the page, and a help topic marks the place for it with `data-notice`
- **What sGOFURS is, said one way everywhere:** "$sGOFURS is the Liquid Staking Token for $gofurs. It is not a Staking Reward." Below an amount of it: "Keep these: They are the Liquid Staking Token for $gofurs, and you need them to unstake. They are not a Staking Reward."
- **The fees, said one way everywhere:** the only fees are those of the blockchain and of the on-chain staking program, and this front-end charges none. The Frequently Asked Questions' group on fees opens with that entry
- An X handle is written in backticks, never as a bare `@name`. The third-party staking site and the staking token's metadata host are never linked. Only an install and `npm run build` ask that host for something, the staking token's logo, and do so through wsrv.nl, which sends the picture smaller
- No real person's wallet address goes into the repository, with one exception by the owner's order: the address for donations. It is in `config/defaults/donation.json`, in the README's "Donations", where GitHub's Sponsor button leads (`.github/FUNDING.yml`), and in the fixture that a test holds both to. A test's real chain data lives in `tests/fixtures/*.json`, and is the pool's own. Test code makes its addresses up (`tests/helpers/addresses.ts`). In a screenshot, every address of a person's wallet is blurred, also one that the app shortens

### Git and Releases

- Work on a feature branch. Never commit to `main`, and never push `main`: the merge happens on GitHub through a pull request. Never bypass a hook
- **Never publish to npm, and never make a release on GitHub.** The owner cuts each release. `.github/workflows/publish.yml` stages it on npm, where the owner approves it, and adds the tarball and the file with its hash to the release on GitHub
- `handoff/` lists every order and what became of it, is brought up to date before work is called done, and is never committed

### Spin

- **Spin models economize on state, and prove they can still fail.** See [docs/claude/CLAUDE-SPIN.md](docs/claude/CLAUDE-SPIN.md). Its rules:
  - Every variable, value, process and step serves a property. Each size is the smallest that still shows its race
  - Each design rule is a `-D` flag. The gate requires that flag's mutant, in `scripts/spec/mutants.ts`, to fail
  - Every run is reported in full. A search that ran out of RAM or depth is never called a pass
  - A change to a model, a mutant or a size waits for the user's yes. So does a change to a RAM limit or a gate flag
- **Run Spin as the work goes**, to keep concurrency bugs out of the code: after each change to code a model follows, and before the work is called done. Keep the total time Spin runs to approximately 34% of the development time, and keep count of both. Spin may use up to 48 GB of RAM (`config/defaults/spin.json`)

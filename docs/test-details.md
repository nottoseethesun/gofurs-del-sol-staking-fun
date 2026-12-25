# Test Details

Gofurs del Sol Staking is a web front-end for the staking pool of the token
Gofurs del Sol (GOFURS), on Solana mainnet. A person runs it on their own
computer: a server written in TypeScript serves one page to that person's
browser, and a browser wallet signs each transaction. This document describes
how the project checks its own code: the gate, the linters and the formatter,
the tests, the concurrency models, and what a person still checks by hand.

Four names recur. The chain is Solana mainnet. An rpc endpoint is an outside
party's server that answers questions about the chain and takes transactions
for it, and the Rpc Decider is this project's module that every call to one
goes through (`lib/rpc/`). GeckoTerminal is the outside party's service that
the app's prices come from. Spin is an outside party's model checker, which
tries a small model of the code in every order of events.

The rules that a test must keep are in
[docs/claude/CLAUDE-TESTING.md](claude/CLAUDE-TESTING.md). The options and the
exit codes of each command named here are in
[docs/project-commands.md](project-commands.md).

---

## Table of Contents

- [The Gate](#the-gate)
- [Lint and Format](#lint-and-format)
- [Test Runs](#test-runs)
- [The Concurrency Models](#the-concurrency-models)
- [Checking the Real Page by Hand](#checking-the-real-page-by-hand)

---

## The Gate

The gate is one command, `npm run check`. It runs every automated check of the
project, and the project's rule is that it passes on the developer's computer
before any commit ([docs/claude/CLAUDE-CI.md](claude/CLAUDE-CI.md)). It runs
six stages in order, each of them a script in `package.json`, and stops at the
first that fails:

| Stage                   | What it runs                                                                                                                                                                                                   | What fails it                                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lint`                  | Five groups of linters at once: `lint:js`, `lint:apps`, `lint:md`, `lint:unused` and `lint:github-actions`                                                                                                     | A finding of any linter                                                                                                                                      |
| `typecheck`             | `tsc -p tsconfig.json`: TypeScript's compiler checks the types of every TypeScript file, with `strict` and `noUncheckedIndexedAccess`, and writes nothing                                                      | A type error                                                                                                                                                 |
| `format:check`          | `prettier --check "**/*.{ts,js,json,md,yaml,yml}"`                                                                                                                                                             | A file that is not formatted                                                                                                                                 |
| `test:folders-kept`     | `npm run test`, between two records of what `config/` holds                                                                                                                                                    | A test that fails, or a change under `config/`                                                                                                               |
| `audit`                 | Four audits in order: `audit:npm`, `audit:secrets`, `audit:keys` and `audit:security` ([docs/security.md](security.md)). `audit:npm` asks npm's advisory database: it is the one stage that needs the internet | A known vulnerability of high severity or above in a dependency that ships, a credential, a Solana keypair or seed phrase, or a finding of the security lint |
| `spec -- --no-spin-run` | No model, as the gate starts it: one line says so                                                                                                                                                              | Nothing, unless the models are asked for                                                                                                                     |

Three other commands run the gate, or a part of it:

| Command                                           | What it runs                                                                                                                                                                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:ci`                                | The first five stages: the gate without the models. The GitHub Actions workflow `.github/workflows/ci.yml` runs it on Node.js 26, within 30 minutes, for each pull request to `main` and each push to `main`, and when it is started by hand |
| `npm run check -- --spin-run`                     | All six stages, the last of which then checks every model ([The Concurrency Models](#the-concurrency-models)). Without that option the stage logs a line that begins `[spec] SPIN NOT RUN, an optional check (--no-spin-run)`                |
| `git push`, through the hook `.githooks/pre-push` | `npm run check` before the push, or `npm run check -- --spin-run` for `SPIN_RUN=1 git push`                                                                                                                                                  |

## Lint and Format

A linter is a tool that reads files and reports what breaks a rule. Each linter
below but one is an outside party's tool. ESLint, stylelint, html-validate,
markdownlint-cli2 and knip are npm packages, installed with the project. zizmor
and actionlint are not: a development computer installs both with Homebrew,
`brew install zizmor actionlint`, and `npm run lint` fails without them.

| Script                | The linter                                    | What it reads, and what fails                                                                                     | Its configuration                              |
| --------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `lint:js`             | ESLint                                        | Every TypeScript and JavaScript file. A warning fails as an error does                                            | `eslint.config.ts`                             |
| `lint:css`            | stylelint                                     | Every `.css` file                                                                                                 | `.stylelintrc.json`                            |
| `lint:html`           | html-validate                                 | The HTML under `app/`. The script first builds the page, with `npm run build:page`, so the built page is read too | `.htmlvalidate.json`                           |
| `lint:md`             | markdownlint-cli2                             | Every `.md` file                                                                                                  | `.markdownlint-cli2.jsonc`                     |
| `lint:knip`           | knip                                          | The imports, from the entry points: a file that none reaches fails                                                | `knip.json`                                    |
| `lint:unused-modules` | This project's own, `scripts/unused-modules/` | The same imports, the tests left out: a module that only tests load fails                                         | `knip.json`, and the scripts in `package.json` |
| `lint:zizmor`         | zizmor                                        | The GitHub Actions workflows under `.github/`: a security finding of high severity fails                          | None                                           |
| `lint:actionlint`     | actionlint                                    | The same workflows: any mistake fails                                                                             | None                                           |

ESLint has a second pass, the security lint of `audit:security`. No TypeScript
file that the project wrote is left out of either pass, and no comment in one
switches a rule off: `tests/lint-config.test.ts` fails both. The
`tests/lint-config-*.test.ts` files lint a few lines as if they were a file at
a path, which shows that each ban holds where it should.

Prettier is an outside party's formatter, an npm package.
`npm run format:check` fails when a `.ts`, `.js`, `.json`, `.md`, `.yaml` or
`.yml` file is not written as Prettier writes it, and changes nothing.
`npm run format` rewrites those files in place. `.prettierrc` is empty, so the
format is Prettier's defaults.

## Test Runs

`npm test` runs `tsx --test --test-timeout=60000 "tests/**/*.test.ts"`. The
runner is `node:test`, the test runner that is part of Node.js, and tsx is an
outside party's npm package with which Node.js runs TypeScript files as they
are written. The runner gives each test file a process of its own, and runs
several at once. A test states what it expects with `node:assert/strict`, also
part of Node.js.

| Rule of a run           | What it means                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The one-minute limit    | A test or a hook still running after 60 seconds fails, by name, and the rest of its file runs. The limit is for one test. It cannot end a test file that leaves a timer running, whose process never exits: on GitHub, the job's limit of 30 minutes ends such a run                                                                                                                                                                   |
| The folders-kept check  | The gate runs the tests through `npm run test:folders-kept` (`scripts/folders-kept/`). That script records the size and the modification time of each file under `config/`, runs `npm run test`, and compares. Its last line is `[folders-kept] config/ holds what it held before the tests`, or it names each file made, removed or written. Its exit code is 2 when a test failed, and 3 when the tests passed and changed `config/` |
| Through the gate only   | The project's rule is that the tests run through `npm run check`, and never through a test runner alone, which makes no such comparison                                                                                                                                                                                                                                                                                                |
| No network              | A test asks no service outside the computer. Fakes stand in for the chain, the rpc endpoints, GeckoTerminal and Spin                                                                                                                                                                                                                                                                                                                   |
| Port 0                  | A test that listens starts its server on `127.0.0.1` at port 0, so the system picks a free port (`tests/helpers/http-listening.ts`)                                                                                                                                                                                                                                                                                                    |
| Temp folders            | A test that needs files makes a folder of its own under the system's temp directory, named `gofurs-<purpose>-` with an ending the system adds, and removes it when its work ends, whether it passed or failed. No test writes under the repository                                                                                                                                                                                     |
| Settings off what ships | A test of a configured value runs on a value other than the shipped one, so code with the shipped figure typed in fails. The settings come from a reader of the test's own, which never sees this computer's overrides                                                                                                                                                                                                                 |
| No coverage figure      | No stage of the gate measures how much of the code the tests run                                                                                                                                                                                                                                                                                                                                                                       |

Every test file is in `tests/`, in one flat folder, and is named for what it
tests, its area first: `rpc-decider.test.ts`, `staking-plan-stake.test.ts`,
`server-security.test.ts`. A test of a module calls the real module, with fakes
for what the module reaches. The `server-` tests start the app's whole server.
Other tests hold the repository to its own rules: the documents' links and
tables of contents (`docs-`), the page's markup, ids and styles (`page-`), the
lint configurations (`lint-config`), the GitHub Actions workflows
(`workflows`), and the tables of `npm run spec` against the models
(`spec-models`). The tests share the helpers in `tests/helpers/`, each named
for the area it serves:

| Helpers                        | What they give a test                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addresses.ts`                 | Made-up addresses, which pass every address check and are no one's                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `config.ts`                    | Readers of the settings: `memory` serves files from a map, `shipped` reads the shipped defaults, and `overriding` puts one override of the test's own on top of them                                                                                                                                                                                                                                                                                                                           |
| `fake-clock.ts`                | A clock and timers that move only when the test moves them                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `fake-chain.ts`                | A chain held in memory, behind the app's own `ChainClient`                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pool-fixture.ts`              | The saved pool, from the one file of `tests/fixtures/`, `mainnet-stake-pool.json`: eight accounts of the GOFURS stake pool and one stake receipt, as Solana mainnet held them at the slot the file names. It is public chain data, read once and saved so that no test asks the network. The receipt's owner and payer are a made-up address, and the receipt is at the address the staking program derives for that owner's first stake: no real person's wallet address is in the repository |
| `base-*.ts`                    | For the top-level modules of `lib/` and the config loaders: a slow read held open, a stand-in for the process that stop signals reach, a few lines run in a Node.js process of their own, a temp folder, and the checks every loader's tests share                                                                                                                                                                                                                                             |
| `chain-*.ts`                   | One fake rpc endpoint behind the real Rpc Decider, a wallet whose key is made while the test runs, and what the follower and the tracker of a transaction run on                                                                                                                                                                                                                                                                                                                               |
| `rpc-*.ts`                     | Fake rpc endpoints, which answer JSON-RPC as a healthy Solana node would, or as the test says                                                                                                                                                                                                                                                                                                                                                                                                  |
| `http-*.ts`, `server-*.ts`     | A server on a free port, requests as a browser and the page send them, a request written byte for byte, a small built page in a temp folder, a fake staking service and tracker, and the first bytes of a PNG image                                                                                                                                                                                                                                                                            |
| `staking-*.ts`, `service-*.ts` | Chain accounts, a small pool with round figures, the saved pool with wallets and stakes of a test's own, past transactions, answers in the words of GeckoTerminal's api, and readers of calendar files                                                                                                                                                                                                                                                                                         |
| `page-*.ts`, `timeline-*.ts`   | An HTML file's elements and a stylesheet's rules, read without a browser, the page as the build makes it, made-up answers of the server, a stand-in for the server that notes each request of the page, what a browser keeps of the chain's past with a store on no page, and made-up stakes and chart colors                                                                                                                                                                                  |
| `kept-*.ts`, `past-*.ts`       | A made-up past of the chain, as the app holds it and as a browser keeps it, the staking service with the past of a wallet and of the pool on its chain, and transactions in slots a test states on a chain held in memory, which notes each read                                                                                                                                                                                                                                               |
| `ui-*.ts`                      | A browser that says something of itself: a stand-in for `navigator`, and one for `window`, each for the length of one call                                                                                                                                                                                                                                                                                                                                                                     |
| `docs-*.ts`                    | The repository's own files, and a Markdown document's headings, table of contents and links                                                                                                                                                                                                                                                                                                                                                                                                    |
| `scripts-*.ts`, `spec-*.ts`    | The project's linters with their own configurations, ESLint's `RuleTester`, a command run without ending the test run, the workflows read as text, a temp folder, and fakes of Spin, the C compiler and the verifier                                                                                                                                                                                                                                                                           |

## The Concurrency Models

Some of the app's rules are about the order of events: two requests that cross,
or a wallet that changes while a transaction is prepared. A test tries the
orders its author thought of, and Spin tries every order. The four models in
`spec/` are written in Spin's language, Promela: `transaction.pml`,
`cache.pml`, `pages.pml` and `rpc-failover.pml`. `npm run spec` checks them.
For each model it first runs the mutants: a mutant is the model with one design
rule switched off, and it must break the property that the rule guards, which
shows that the model can still fail.

The models are an optional stage of the gate. `npm run check -- --spin-run`
runs them, on a development computer that has Spin and a C compiler, and no
GitHub Actions workflow does. No test starts Spin: the tests of `scripts/spec/`
run on fakes of it, and `tests/spec-models.test.ts` holds the command's tables
to the models as they are written. [spec/README.md](../spec/README.md) explains
each model, and how to read a run.

## Checking the Real Page by Hand

No automated test opens the page in a browser, and none has a wallet. The tests
read the page's HTML and CSS as text, and call the modules of the page that
work on plain values: the writing of an amount, the layout of a timeline, the
decision that a wallet's error is the person's own "no"
(`tests/page-wallets.test.ts`). The rest is checked by hand, by a person, and
by no command:

| What                             | What a person looks at                                                                                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The page as a browser draws it   | The layout from 390 CSS pixels wide upward, the dialogs, the menus, the charts and the help topics, in the current Chrome, Edge, Brave, Firefox and Safari                                                                                          |
| The wallet                       | The list of the wallets that the browser announces, connecting, the wallet's own window, a signature, a "no", and a change of wallet or of account while a transaction is being prepared (`app/staking/ui/wallets.ts`, `app/staking/ui/tx-flow.ts`) |
| A transaction on the chain       | A stake, a claim and an unstake, from the click to the final block. The tests follow each one on a chain held in memory only                                                                                                                        |
| The outside services as they are | The rpc endpoints, GeckoTerminal, and the host of the coin's logo                                                                                                                                                                                   |

The check is made in a checkout: `npm run build`, then `npm start`, then the
address the app prints, `http://127.0.0.1:4747` as shipped, in a browser that
has a wallet extension. Two of its steps cost nothing: the Disclosure, which
opens with the page and must be acknowledged before anything else, and a stake
that is prepared and then turned down in the wallet, after which the page says
`You declined the transaction in your wallet. Nothing was sent.` A transaction
that is signed is real: it pays the chain's fee, and a stake locks its tokens
until its lock-up ends, 60 days at the least in this pool
([docs/blockchain-contract-info.md](blockchain-contract-info.md)). The
project's rule is that the owner tests the app by hand before a merge to `main`
([docs/claude/CLAUDE-BEST-PRACTICES.md](claude/CLAUDE-BEST-PRACTICES.md)).

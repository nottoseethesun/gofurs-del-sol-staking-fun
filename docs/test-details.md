# Test Details

Gofurs del Sol Staking Fun is a web app for the staking pool of the token
Gofurs del Sol (GOFURS), on Solana mainnet. It is easily either self-hosted, or
alternatively, hosted on the Internet as a public app. A server written in
TypeScript merely serves the same exact content to each web browser that opens
the app, and a browser wallet signs each transaction. This document describes
how the project checks its own code: the gate, the linters and the formatter,
the tests, the concurrency models, the install test, and what a person still
checks by hand.

Five names recur. The chain is Solana mainnet. An rpc endpoint is an outside
party's server that answers questions about the chain and takes transactions
for it, and the Rpc Decider is this project's module that every call to one
goes through (`lib/rpc/`). GeckoTerminal is the outside party's service that
the app's prices come from. Spin is an outside party's model checker, which
tries a small model of the code in every order of events. LXD is an outside
party's program, which runs containers that act like whole computers.

The rules that a test must keep are in
[docs/claude/CLAUDE-TESTING.md](claude/CLAUDE-TESTING.md). The options and the
exit codes of each command named here are in
[docs/project-commands.md](project-commands.md).

---

## Table of Contents

- [The Gate](#the-gate)
- [Lint and Format](#lint-and-format)
- [Test Runs](#test-runs)
  - [How Much the Tests Run](#how-much-the-tests-run)
  - [The Test Files and Their Helpers](#the-test-files-and-their-helpers)
- [The Concurrency Models](#the-concurrency-models)
- [The Install Test](#the-install-test)
  - [What Stands In for What](#what-stands-in-for-what)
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
| `test:folders-kept`     | `npm run test:coverage`, which runs the tests and measures what they run, between two records of what `config/` holds                                                                                          | A test that fails, tests that run under 80% of the code's lines, or a change under `config/`                                                                 |
| `audit`                 | Four audits in order: `audit:npm`, `audit:secrets`, `audit:keys` and `audit:security` ([docs/security.md](security.md)). `audit:npm` asks npm's advisory database: it is the one stage that needs the internet | A known vulnerability of high severity or above in a dependency that ships, a credential, a Solana keypair or seed phrase, or a finding of the security lint |
| `spec -- --no-spin-run` | No model, as the gate starts it: one line says so                                                                                                                                                              | Nothing, unless the models are asked for                                                                                                                     |

Three other commands run the gate, or a part of it:

| Command                                           | What it runs                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:ci`                                | The first five stages: the gate without the models. A job of the GitHub Actions workflow `.github/workflows/ci.yml` runs it on Node.js 26, within 30 minutes, for each pull request to `main` and each push to `main`, and when it is started by hand. The workflow's other job runs [the install test](#the-install-test) |
| `npm run check -- --spin-run`                     | All six stages, the last of which then checks every model ([The Concurrency Models](#the-concurrency-models)). Without that option the stage logs a line that begins `[spec] SPIN NOT RUN, an optional check (--no-spin-run)`                                                                                              |
| `git push`, through the hook `.githooks/pre-push` | `npm run check` before the push, or `npm run check -- --spin-run` for `SPIN_RUN=1 git push`                                                                                                                                                                                                                                |

## Lint and Format

A linter is a tool that reads files and reports what breaks a rule. Each linter
below but one is an outside party's tool. ESLint, stylelint, html-validate,
markdownlint-cli2 and knip are npm packages, installed with the project. zizmor
and actionlint are not: a development computer installs both with Homebrew,
`brew install zizmor actionlint`, and `npm run lint` fails without them.

| Script                | The linter                                    | What it reads, and what fails                                                                                                                                                                                                                                                                                                                                              | Its configuration                              |
| --------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `lint:js`             | ESLint                                        | Every TypeScript and JavaScript file. A warning fails as an error does                                                                                                                                                                                                                                                                                                     | `eslint.config.ts`                             |
| `lint:css`            | stylelint                                     | Every `.css` file                                                                                                                                                                                                                                                                                                                                                          | `.stylelintrc.json`                            |
| `lint:html`           | html-validate                                 | The HTML under `app/` and `scripts/`. The script first builds the page, with `npm run build:page`, so the built page is read too. Every check in html-validate's own accessibility set is on, and so is its check of heading levels. Three templates of the app's page are left out of the check for a button's words, each by a comment: the page code writes those words | `.htmlvalidate.json`                           |
| `lint:md`             | markdownlint-cli2                             | Every `.md` file                                                                                                                                                                                                                                                                                                                                                           | `.markdownlint-cli2.jsonc`                     |
| `lint:knip`           | knip                                          | The imports, from the entry points: a file that none reaches fails                                                                                                                                                                                                                                                                                                         | `knip.json`                                    |
| `lint:unused-modules` | This project's own, `scripts/unused-modules/` | The same imports, the tests left out: a module that only tests load fails                                                                                                                                                                                                                                                                                                  | `knip.json`, and the scripts in `package.json` |
| `lint:zizmor`         | zizmor                                        | The GitHub Actions workflows under `.github/`: a security finding of high severity fails                                                                                                                                                                                                                                                                                   | None                                           |
| `lint:actionlint`     | actionlint                                    | The same workflows: any mistake fails                                                                                                                                                                                                                                                                                                                                      | None                                           |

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

| Rule of a run           | What it means                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The one-minute limit    | A test or a hook still running after 60 seconds fails, by name, and the rest of its file runs. The limit is for one test. It cannot end a test file that leaves a timer running, whose process never exits: on GitHub, the job's limit of 30 minutes ends such a run                                                                                                                                                                                                                    |
| The folders-kept check  | The gate runs the tests through `npm run test:folders-kept` (`scripts/folders-kept/`). That script records the size and the modification time of each file under `config/`, runs `npm run test:coverage`, and compares. Its last line is `[folders-kept] config/ holds what it held before the tests`, or it names each file made, removed or written. Its exit code is 2 when a test failed or the tests ran too little of the code, and 3 when the tests passed and changed `config/` |
| Through the gate only   | The project's rule is that the tests run through `npm run check`, and never through a test runner alone, which makes no such comparison                                                                                                                                                                                                                                                                                                                                                 |
| No network              | A test asks no service outside the computer. Fakes stand in for the chain, the rpc endpoints, GeckoTerminal, npm's registry, GitHub's list of releases, LXD and Spin                                                                                                                                                                                                                                                                                                                    |
| Port 0                  | A test that listens starts its server on `127.0.0.1` at port 0, so the system picks a free port (`tests/helpers/http-listening.ts`)                                                                                                                                                                                                                                                                                                                                                     |
| Temp folders            | A test that needs files makes a folder of its own under the system's temp directory, named `gofurs-<purpose>-` with an ending the system adds, and removes it when its work ends, whether it passed or failed. No test writes under the repository. A test that starts the app hands it such a folder by `--data` and `--log-file`: without them the app would write into the folders of the person who runs the tests                                                                  |
| Settings off what ships | A test of a configured value runs on a value other than the shipped one, so code with the shipped figure typed in fails. The settings come from a reader of the test's own, which never sees this computer's overrides                                                                                                                                                                                                                                                                  |
| No built page           | No test needs `npm run build` to have run, since GitHub's run of the gate installs without it                                                                                                                                                                                                                                                                                                                                                                                           |

### How Much the Tests Run

`npm run test:coverage` (`scripts/test-coverage/`) runs `npm run test`, and
measures how much of the code the tests ran. The gate runs it. It counts the
lines of every TypeScript file in `app/`, `lib/` and `scripts/`.

- **The floor.** Under 80% of the lines, the command fails, with exit code 3.
  A run on a developer's computer is to stay a point above that, at 81%
  ([Coverage](claude/CLAUDE-BEST-PRACTICES.md#coverage)). A region of the code
  can be held to 95%, each file on its own
  ([95% Coverage Regions](claude/CLAUDE-TESTING.md#95-coverage-regions)).
- **What counts as run.** V8, the engine in Node.js, notes what each process
  ran: the test files, and every program they start. A file that no test loads
  counts, with none of its lines run. Two files are not counted, since they
  hold types alone and nothing in them can run
  (`TYPES_ALONE` in `scripts/test-coverage/cli.ts`).
- **Every line counts**, also one that holds no code to run: a comment, a
  blank line, a type. Such a line counts as run once its file is loaded, unless
  it is inside a function that never ran. The coverage tool `c8` counts the
  same way. So the share is higher than that of the lines of code alone, some
  eight points when it is near the floor.
- **Two lines end a run** that passed: `[coverage] the tests ran …% of the
lines (…), the least is 80%; and took …% of the branches`, and where the
  report is.
- **The report**, `coverage/report.txt`, names each file with something left,
  the one with the most lines that never ran first. It gives the lines that
  never ran, and the lines that hold a branch no test took.

Most of the lines that never run draw the page into a browser's document, or
are a program's entry point. No test has a browser
([Checking the Real Page by Hand](#checking-the-real-page-by-hand)).

### The Test Files and Their Helpers

Every test file is in `tests/`, in one flat folder, and is named for what it
tests, its area first: `rpc-decider.test.ts`, `staking-plan-stake.test.ts`,
`server-security.test.ts`. A test of a module calls the real module, with fakes
for what the module reaches. The `server-` tests serve all the app's routes and
pages on a free port, put together as the app does it
(`helpers/server-app.ts`), over fakes. No test of the gate runs the app's own
start and stop: [the install test](#the-install-test) does. Three areas are
easy to take for others:

- `icon-` tests the icon on the desktop: what is written, for which system, and
  whose it is. No icon is made: each test has a stand-in for the desktop.
- `install-` tests the steps of [the install test](#the-install-test), on a
  computer made up in memory. No container is made.
- `log-` tests the app's log, its error log, and its lines about a crash.

Other tests hold the repository to its own rules: the documents' links, tables
of contents and addresses, the app's whole name in every file, the capitals of
each title, button and label, the document of the settings against the settings
files, and the User Manual's names for the parts of the app, and its quotes of
what the app says (`docs-`), the page's markup, ids and styles, and what goes
along with each of its requests (`page-`), the lint configurations
(`lint-config`), the GitHub Actions workflows (`workflows`), the README's
commands as the install test reads them (`install-readme`), and the tables of
`npm run spec` against the models (`spec-models`). The tests share the helpers
in `tests/helpers/`, each named for the area it serves:

| Helpers                            | What they give a test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addresses.ts`                     | Made-up addresses, which pass every address check and are no one's                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `config.ts`                        | Readers of the settings: `memory` serves files from a map, `shipped` reads the shipped defaults, and `overriding` puts one override of the test's own on top of them. `rpcSettingsWith` loads the rpc settings so                                                                                                                                                                                                                                                                                                                                                                  |
| `fake-clock.ts`                    | A clock and timers that move only when the test moves them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fake-chain.ts`                    | A chain held in memory, behind the app's own `ChainClient`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fake-orders.ts`                   | The chain with its rpc endpoints in any order, where every order reaches one chain held in memory. It notes each order that a request brought                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pool-fixture.ts`                  | The saved pool, from `tests/fixtures/mainnet-stake-pool.json`: eight accounts of the GOFURS stake pool and one stake receipt, as Solana mainnet held them at the slot the file names. It is public chain data, read once and saved so that no test asks the network. The receipt's owner and payer are a made-up address, and the receipt is at the address the staking program derives for that owner's first stake: no real person's wallet address is in the repository                                                                                                         |
| `base-*.ts`                        | For the top-level modules of `lib/`, the logs and the config loaders: a slow read held open, a stand-in for the process that stop signals reach, a few lines or one of the project's own programs run in a Node.js process of their own, a log that keeps its lines, a look at what a module left on the disk, a temp folder, and the checks every loader's tests share                                                                                                                                                                                                            |
| `chain-*.ts`                       | One fake rpc endpoint behind the real Rpc Decider, a wallet whose key is made while the test runs, and what the follower and the tracker of a transaction run on                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `rpc-*.ts`, `history-providers.ts` | Fake rpc endpoints, which answer JSON-RPC as a healthy Solana node would, or as the test says; and made-up providers of the chain's past, one without a key and two with                                                                                                                                                                                                                                                                                                                                                                                                           |
| `http-*.ts`, `server-*.ts`         | A server on a free port, requests as a browser and the page send them, a request written byte for byte, a small built page in a temp folder, a fake staking service and tracker, and the first bytes of a PNG image                                                                                                                                                                                                                                                                                                                                                                |
| `staking-*.ts`, `service-*.ts`     | Chain accounts, a small pool with round figures, the saved pool with wallets and stakes of a test's own, past transactions, answers in the words of GeckoTerminal's api, and readers of calendar files                                                                                                                                                                                                                                                                                                                                                                             |
| `page-*.ts`, `timeline-*.ts`       | An HTML file's elements and a stylesheet's rules, read without a browser, the page as the build makes it, made-up answers of the server, a stand-in for the server that notes each request of the page, the page's transaction with an app, a wallet and a clock that move only when the test moves them, the steps of a change of the history providers with what the dialog would show, what the page logs, what a browser keeps of the chain's past with a store on no page, and made-up stakes and chart colors                                                                |
| `kept-*.ts`, `past-*.ts`           | A made-up past of the chain, as the app holds it and as a browser keeps it. A browser's visits to the app, one after another, over a chain that goes on between them and endpoints that give short pages, late times and missing records, with what must be true after each visit. The staking service with the past of a wallet and of the pool on its chain. The keepers of the pool's and of the wallets' pasts, over transactions in slots a test states on a chain held in memory, which notes each read. And the lists of providers that requests bring, over fake providers |
| `ui-*.ts`                          | A browser that says something of itself: a stand-in for `navigator`, for `window` and for `location`, each for the length of one call, and one for `window` until work that waits is over                                                                                                                                                                                                                                                                                                                                                                                          |
| `docs-*.ts`                        | The documents of a folder, what a path of the repository names, the project's own addresses, a Markdown document's headings, table of contents and links, and the titles, buttons and labels of the app, with the rule for their capitals                                                                                                                                                                                                                                                                                                                                          |
| `launcher-place.ts`                | What the one place for a running copy of the app is tested with: the record of a copy held in memory, answers at made-up addresses, and real ports of this computer                                                                                                                                                                                                                                                                                                                                                                                                                |
| `install-fakes.ts`                 | A new computer for the install test, without LXD: it answers each typed text as a computer does on which all is as the README promises, or as the test says                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `scripts-*.ts`, `spec-*.ts`        | The repository's own files, the project's linters with their own configurations, ESLint's `RuleTester`, a command run without ending the test run, the workflows read as text, a temp folder, and fakes of Spin, the C compiler and the verifier                                                                                                                                                                                                                                                                                                                                   |

## The Concurrency Models

Some of the app's rules are about the order of events: two requests that cross,
or a wallet that changes while a transaction is prepared. A test tries the
orders its author thought of, and Spin tries every order. The six models in
`spec/` are written in Spin's language, Promela: `transaction.pml`,
`cache.pml`, `pages.pml`, `stored-history.pml`, `settings.pml` and
`rpc-failover.pml`. `npm run spec` checks them.
For each model it first runs the mutants: a mutant is the model with one design
rule switched off, and it must break the property that the rule guards, which
shows that the model can still fail.

The models are an optional stage of the gate. `npm run check -- --spin-run`
runs them, on a development computer that has Spin and a C compiler, and no
GitHub Actions workflow does. No test starts Spin: the tests of `scripts/spec/`
run on fakes of it, and `tests/spec-models.test.ts` holds the command's tables
to the models as they are written. [spec/README.md](../spec/README.md) explains
each model, and how to read a run.

## The Install Test

`npm run test-install` answers one question: does the app work for a person who
has nothing but a new computer and the README? It creates nine brand-new LXD
containers: on each of three Linux systems, one for each way to install the
app. It types the README's own commands for that system there, word for word.
The commands are read from `README.md` when the test runs, so there is no
second copy of them. A README that the test cannot follow fails the gate first
(`tests/install-readme.test.ts`).

The README has two lists of steps for Linux, by how a system installs its
packages: with `apt`, or with `dnf`. The test has a system for the first, and
two of Red Hat's kind for the second. Which they are, what each stands for, and
what decides that a system is used, is in
[The Operating Systems](architecture.md#the-operating-systems).

| Step                                                                  | The containers for npm                             | The containers for a release's download                            | The containers for `git clone`                                     |
| --------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| The computer has no Node.js yet                                       | Checked                                            | Checked                                                            | Checked                                                            |
| Node.js and npm, by the README's steps                                | Installed, and new enough                          | Installed, and new enough                                          | Installed, and new enough                                          |
| The download, by the README's command for that                        | None                                               | Verified by its hash                                               | None                                                               |
| The app, by the README's steps                                        | Installed                                          | Unpacked, installed and built                                      | Cloned, installed and built                                        |
| The packages that the app uses                                        | Each in the version that `package-lock.json` has   | The same, which `npm ci` itself sees to                            | Not looked at                                                      |
| The icon                                                              | There by itself, and the person's own              | Not there until the README's command for it, then the person's own | Not there until the README's command for it, then the person's own |
| The app, started by its command                                       | Tried as below                                     | Tried as below                                                     | Tried as below                                                     |
| The same command once more, and with another port, while the app runs | Each ends by itself, and says where the app runs   | Each ends by itself, and says where the app runs                   | Each ends by itself, and says where the app runs                   |
| The app, started by its icon                                          | Tried as below, and its page opened                | Tried as below, and its page opened                                | Tried as below, and its page opened                                |
| The icon opened once more, while the app runs                         | It opens the page again, and starts no second copy | It opens the page again, and starts no second copy                 | It opens the page again, and starts no second copy                 |
| The update                                                            | It puts back an icon that was deleted              | None: the README says to install the new download the same way     | It runs to its end                                                 |
| The uninstall                                                         | The command is gone                                | None: the README says to delete the folder                         | None: the README says to delete the folder                         |

Each time the app runs, the test asks it what a browser would ask, from the
same computer. It must be this app, in this version. The page must be served,
with each file it names. The pool's figures must come from the chain. Then
Ctrl+C is pressed. The app must stop in order, with exit code 130, and answer
no more. Its log must be where the README says, and hold the run down to its
end and a line for each other start. There must be no error log.

A step that fails is told by its name, with the last lines it wrote, and the
other installs are tried all the same. Every container is deleted at the end,
unless `--keep` is given
([The Install Test: npm run test-install](project-commands.md#the-install-test-npm-run-test-install)).
One that cannot be deleted fails the test, which then says how to delete it by
hand.

The test is no part of the gate. It needs LXD, and it asks the makers of the
three systems, NodeSource, npm and the rpc endpoints, and with `--published`
GitHub too. So it can also fail when one of them does not answer. The app it
installs also asks the logos' hosts and the price service, and the test passes
without them. The message then names the step, such as
`typing the README's steps for Node.js and npm`.

On GitHub the test on Ubuntu is a job of `.github/workflows/ci.yml`, which runs
beside the gate for each pull request to `main` and each push to `main`. The
other two systems are optional there: `.github/workflows/install-test.yml` tries
them side by side, when someone
[starts it](project-commands.md#the-install-test-npm-run-test-install). The test
tries Linux alone: macOS and Windows are
[checked by hand](#checking-the-real-page-by-hand).

### What Stands In for What

A new computer has neither this working copy of the app nor a screen. Five
stand-ins make up for that, and the README's commands stay as they are:

| In the place of            | Stands                                                                                                                                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app's package on npm   | This copy's own package, made as for a release, with the exact versions of `package-lock.json` in it, and handed out by a small registry that the test runs (`scripts/test-install/registry.ts`). It sends npm on to the real one for everything else |
| The two files of a release | Those that `npm run build:release` makes of this copy, which `publish.yml` runs for a release. They are put into the folder that a person downloads them to                                                                                           |
| The app's source on GitHub | A git repository in the container that holds this copy. git is told to clone it in the place of GitHub's                                                                                                                                              |
| A window on a screen       | A program of three lines, under the name of the terminal that the system's own desktop comes with. `gio` looks for it by that name. It is the tool of the GNOME desktop that opens an icon as a double-click does                                     |
| The default browser        | `curl`, which keeps the page that it is told to open in a file. The test looks for the page's title there                                                                                                                                             |

`--published` leaves out the first three, and so tries what npm and GitHub hand
out at that moment.

## Checking the Real Page by Hand

No automated test opens the page in a browser, and none has a wallet. The tests
read the page's HTML and CSS as text, and call the modules of the page that
work on plain values or on what they are handed: the writing of an amount, the
layout of a timeline, the decision that a wallet's error is the person's own
"no" (`tests/page-wallets.test.ts`), or a transaction's way from the click to
the wallet and back (`tests/page-tx-flow.test.ts`). The rest is checked by
hand, by a person, and by no command:

| What                             | What a person looks at                                                                                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The page as a browser draws it   | The layout from 750 CSS pixels wide upward, the dialogs, the menus, the charts and the help topics, in the current Chrome, Edge, Brave, Firefox and Safari                                                                                          |
| The wallet                       | The list of the wallets that the browser announces, connecting, the wallet's own window, a signature, a "no", and a change of wallet or of account while a transaction is being prepared (`app/staking/ui/wallets.ts`, `app/staking/ui/tx-flow.ts`) |
| A transaction on the chain       | A stake, a claim and an unstake, from the click to the final block. The tests follow each one on a chain held in memory only                                                                                                                        |
| The outside services as they are | The rpc endpoints, GeckoTerminal, the hosts of the tokens' logos, and the answers of npm and of GitHub to the question for a newer version. The two providers of the chain's past that need a key, Helius and Alchemy, each with a real key         |
| The icon on macOS and Windows    | That an install from npm puts it on the desktop, and that a double-click opens the app's window and then its page, whether or not the app runs already                                                                                              |
| A window that is closed          | That closing the app's window stops the app in order: its log then ends with `[staking] shut down`                                                                                                                                                  |
| Two tabs                         | That each runs by itself: a setting made in one tab changes nothing in another that is open, and holds there once that one is reloaded                                                                                                              |

The check is made in a checkout: `npm run build-and-start`, then the address
the app prints, `http://127.0.0.1:4747` as shipped, in a browser that has a
wallet extension. Two of its steps cost nothing: the Disclosure, which opens
with the page and must be acknowledged before anything else, and a stake that
is prepared and then turned down in the wallet, after which the page says
`You declined the transaction in your wallet. Nothing was sent.` A transaction
that is signed is real: it pays the chain's fee, and a stake locks its tokens
until its lock-up ends, 60 days at the least in this pool
([docs/blockchain-contract-info.md](blockchain-contract-info.md)). The
project's rule is that the owner tests the app by hand before a merge to `main`
([docs/claude/CLAUDE-BEST-PRACTICES.md](claude/CLAUDE-BEST-PRACTICES.md)).

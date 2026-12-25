# Project Commands

This document lists every command of Gofurs del Sol Staking: each npm
script in `package.json`, and the command that an install from npm puts
on a computer. It says what each one does, which options it takes, which
ones need the internet, and which ones write files.

The scripts are run in a checkout of the project, a copy of its
repository, after `npm install`. A person who installed the app from npm
has one command only, `gofurs-del-sol-staking-fun`
([The Installed Command](#the-installed-command)).

---

## Table of Contents

- [Every Script](#every-script)
- [Passing Options and Getting Help](#passing-options-and-getting-help)
- [Run and Build](#run-and-build)
  - [Starting the App: npm start](#starting-the-app-npm-start)
  - [Building the Page: npm run build](#building-the-page-npm-run-build)
  - [Building the Site: npm run build:pages](#building-the-site-npm-run-buildpages)
- [The Gate and Its Parts](#the-gate-and-its-parts)
- [Lint](#lint)
- [Format](#format)
- [Tests](#tests)
- [Audits](#audits)
- [The Models](#the-models)
  - [The Concurrency Models: npm run spec](#the-concurrency-models-npm-run-spec)
- [Other Scripts](#other-scripts)
- [The Installed Command](#the-installed-command)
- [What Needs the Internet](#what-needs-the-internet)
- [What Writes Files](#what-writes-files)

---

## Every Script

Each script is run as `npm run <name>`. `npm start` and `npm test` also
work without `run`.

| Script                | Group         | What it does                                                                        |
| --------------------- | ------------- | ----------------------------------------------------------------------------------- |
| `start`               | Run and build | Starts the app's server                                                             |
| `build`               | Run and build | Checks the settings, builds the page, and fetches the coin's logo                   |
| `build:page`          | Run and build | The same without the logo                                                           |
| `build:pages`         | Run and build | Assembles the site that GitHub Pages serves, in `_site/`                            |
| `check`               | The gate      | The whole gate: `check:ci`, then the models when asked for                          |
| `check:ci`            | The gate      | `lint`, `typecheck`, `format:check`, `test:folders-kept` and `audit`, in that order |
| `typecheck`           | The gate      | Checks the types of every TypeScript file                                           |
| `lint`                | Lint          | Every linter, in parallel                                                           |
| `lint:fix`            | Lint          | `lint:js:fix`, `lint:css:fix` and `format`, in that order                           |
| `lint:js`             | Lint          | ESLint over the TypeScript and JavaScript                                           |
| `lint:js:fix`         | Lint          | The same, and applies the fixes ESLint can make                                     |
| `lint:css`            | Lint          | stylelint over every CSS file                                                       |
| `lint:css:fix`        | Lint          | The same, and applies the fixes stylelint can make                                  |
| `lint:html`           | Lint          | `build:page`, then `lint:html:validate`                                             |
| `lint:html:validate`  | Lint          | html-validate over the HTML in `app/`, as written and as built                      |
| `lint:apps`           | Lint          | `lint:css` and `lint:html`, in parallel                                             |
| `lint:md`             | Lint          | markdownlint-cli2 over every Markdown file                                          |
| `lint:knip`           | Lint          | knip: names each file that no entry point reaches                                   |
| `lint:unused-modules` | Lint          | Names each module of the app's code that no entry point reaches, the tests left out |
| `lint:unused`         | Lint          | `lint:knip` and `lint:unused-modules`, in parallel                                  |
| `lint:zizmor`         | Lint          | zizmor over `.github`: a security finding of high severity fails                    |
| `lint:actionlint`     | Lint          | actionlint over the GitHub Actions workflows: any mistake fails                     |
| `lint:github-actions` | Lint          | `lint:zizmor` and `lint:actionlint`, in parallel                                    |
| `format`              | Format        | Prettier rewrites every TypeScript, JavaScript, JSON, Markdown and YAML file        |
| `format:check`        | Format        | Prettier names each file that is not formatted, and changes none                    |
| `test`                | Tests         | Runs every test in `tests/`                                                         |
| `test:folders-kept`   | Tests         | Runs the tests, and fails when they changed `config/`                               |
| `audit`               | Audits        | `audit:npm`, `audit:secrets`, `audit:keys` and `audit:security`, in that order      |
| `audit:npm`           | Audits        | Checks the dependencies that ship against the advisory database                     |
| `audit:secrets`       | Audits        | secretlint: no token of an outside service, and no private key, in any file         |
| `audit:keys`          | Audits        | Names each Solana keypair and seed phrase written in the repository                 |
| `audit:security`      | Audits        | ESLint's security pass, `eslint-security.config.ts`                                 |
| `spec`                | The models    | Checks the four concurrency models with Spin                                        |
| `postinstall`         | Other         | The build. npm runs it at the end of an install                                     |
| `prepack`             | Other         | The build without the logo, with the installed command. npm runs it before it packs |
| `prepare`             | Other         | Points git at the hooks in `.githooks/`. npm runs it at the end of `npm install`    |
| `web-guidance`        | Other         | Runs the `modern-web-guidance` tool                                                 |

## Passing Options and Getting Help

Options for a script go after `--`, so npm hands them to the script and
does not read them itself:

```bash
npm start -- --port 5050
npm run spec -- --model transaction
```

`-s` keeps npm's own lines out of the output. Each of the project's own
tools prints its options, examples and exit codes with `--help`:

```bash
npm run -s start -- --help
npm run -s build -- --help
npm run -s spec -- --help
```

The project's own tools are the server (`app/staking/server/`) and the
folders in `scripts/`. Each has a `cli.ts` that declares its options.
The other scripts run tools that `npm install` put in
`node_modules/.bin`, with two exceptions that [Lint](#lint) names. A
tool is never run through `npx`.

## Run and Build

### Starting the App: npm start

`npm start` runs `node --import tsx app/staking/server/index.ts`. tsx is
an outside party's package that loads TypeScript into Node.js. The
server serves the page on this computer only, at
<http://127.0.0.1:4747> as shipped, and prints that address. Ctrl+C
stops it.

| Option                 | What it does                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `--port <number>`      | Listens on this port, a whole number from 1024 to 65535, in place of `port` in `server.json` |
| `--overrides <folder>` | Reads setting overrides from this folder, in place of `config/overrides/`                    |
| `-V`, `--version`      | Prints the version                                                                           |
| `-h`, `--help`         | Prints the help                                                                              |

```bash
npm start -- --overrides ~/gofurs-settings
```

The exit code is 130 after Ctrl+C and 143 after SIGTERM. It is 1 when
the app could not start: a settings file that breaks its schema, a page
that is not built, a port that is taken, or no healthy rpc endpoint.
[docs/installation-notes.md](installation-notes.md#when-the-page-does-not-open)
quotes each message.

### Building the Page: npm run build

`npm run build` runs `scripts/build-page/index.ts`. It checks every JSON
file under `config/` against its JSON Schema, bundles the page's script
into `app/staking/dist/main.js`, assembles `app/staking/dist/index.html`,
and fetches the coin's logo into `app/staking/dist/token-logo.png`.

| Option         | What it does                                      |
| -------------- | ------------------------------------------------- |
| `--no-logo`    | Does not fetch the coin's logo; needs no internet |
| `--launcher`   | Also builds the command that npm installs         |
| `-h`, `--help` | Prints the help                                   |

`npm run build:page` is the build with `--no-logo`. The two scripts npm
runs by itself are builds too: `postinstall` is the build as it is, and
`prepack` is the build with `--no-logo --launcher`.

```bash
npm run build:page
```

The exit code is 0 when the page was built. It is 1 for bad arguments,
for a file under `config/` that breaks its JSON Schema, and when the
page could not be built. A logo that cannot be fetched is said in the
log, and the exit code is still 0.

### Building the Site: npm run build:pages

`npm run build:pages` runs `scripts/build-pages-site/index.ts`. It
assembles the site that GitHub Pages serves: the User Manual and the
Disclosure. It copies `user-manual.html`, also as `index.html`,
`disclosure.html`, `styles.css` and `favicon.svg` from
`app/staking/ui/` into `_site/` at the top of the project, which git
ignores. First it checks that every local link of the two pages names a
file the site holds. It takes no option but `--help`.

```bash
npm run build:pages
```

The exit code is 0 when the site was built, and 1 for bad arguments, a
missing file or a broken link.

## The Gate and Its Parts

The gate is one command. The project's rule is that it passes on the
developer's computer before any commit:

```bash
npm run check
```

It runs `check:ci`, and then `spec` with `--no-spin-run`, which checks
no model and says so. It stops at the first step that fails.
`check:ci` runs five steps in order: `lint`, `typecheck`,
`format:check`, `test:folders-kept` and `audit`. Each step is a script
of its own, described below.

| Command                       | What it runs                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `npm run check`               | `check:ci`. The models are named as not run                                        |
| `npm run check -- --spin-run` | `check:ci`, then every model                                                       |
| `npm run check:ci`            | The gate without the models. The GitHub Actions workflow `ci.yml` runs this        |
| `npm run typecheck`           | `tsc -p tsconfig.json`: strict types over every TypeScript file. It writes nothing |

The hook `.githooks/pre-push` runs `npm run check` before every push,
and refuses a push to `main`. `SPIN_RUN=1 git push` makes it run
`npm run check -- --spin-run`.
[docs/claude/CLAUDE-CI.md](claude/CLAUDE-CI.md) describes the gate in
full.

## Lint

A linter is a tool that reads files and names what breaks a rule. Each
one here is an outside party's: ESLint for TypeScript and JavaScript,
stylelint for CSS, html-validate for HTML, markdownlint-cli2 for
Markdown, knip for files that nothing uses, and zizmor and actionlint
for GitHub Actions workflows.

`npm run lint` runs five groups in parallel: `lint:js`, `lint:apps`,
`lint:md`, `lint:unused` and `lint:github-actions`. Any finding fails
it.

- **`lint:js`** is `eslint --max-warnings 0 .`, so a warning fails as an
  error does. `eslint.config.ts` holds the rules.
- **`lint:css`** is stylelint over every `.css` file
  (`.stylelintrc.json`).
- **`lint:html`** builds the page first, with `build:page`, so
  html-validate reads the built page as well as the written one
  (`.htmlvalidate.json`).
- **`lint:md`** is markdownlint-cli2 over every `.md` file
  (`.markdownlint-cli2.jsonc`).
- **`lint:knip`** is `knip --include files --no-progress`: a file that
  no entry point reaches fails. `knip.json` names the entry points that
  knip cannot find by itself.
- **`lint:unused-modules`** is the project's own tool,
  `scripts/unused-modules/`. knip counts the tests as entry points, so a
  module that only its own tests load passes knip. This tool walks the
  imports from the app's entry points, the tests left out, and names
  each module under `lib/`, `app/` or `scripts/` that the walk does not
  reach. Its exit code is 0 when every module is reached, 1 for bad
  arguments or an unreadable `knip.json` or `package.json`, and 2 when a
  module is not reached.
- **`lint:zizmor`** is `zizmor --offline --min-severity high .github`.
  **`lint:actionlint`** is `actionlint`, which also runs ShellCheck over
  each `run:` script of a workflow.

zizmor and actionlint are not npm packages. A development computer
installs both with Homebrew, and `npm run lint` fails without them:

```bash
brew install zizmor actionlint
```

`npm run lint:fix` applies the fixes that ESLint and stylelint can make,
and then formats. It rewrites source files in place.

## Format

Prettier is an outside party's formatter. It formats every `.ts`, `.js`,
`.json`, `.md`, `.yaml` and `.yml` file that `.prettierignore` does not
leave out.

```bash
npm run format
npm run format:check
```

`format` rewrites the files in place. `format:check` changes nothing,
and fails when a file is not formatted. The gate runs `format:check`.

## Tests

`npm test` runs `tsx --test --test-timeout=60000 "tests/**/*.test.ts"`:
every test file, on Node's own test runner. A test or hook still running
after 60 seconds fails, by name.

`npm run test:folders-kept` is the project's own tool,
`scripts/folders-kept/`. It runs `npm run test`, and then compares what
`config/` held before the tests with what it holds after. It takes no
option but `--help`. Its exit code is 0 when the tests passed and
changed nothing kept, 1 for bad arguments, 2 when a test failed, and 3
when the tests passed but changed what is kept.

The project's rule is that the tests are run through the gate, never by
a test runner directly:

```bash
npm run check
```

[docs/test-details.md](test-details.md) describes the tests.

## Audits

`npm run audit` runs four checks in order. Each is also a job of its
own in the GitHub Actions workflow `security-audit.yml`. secretlint is
an outside party's scanner for secrets, and the key scan is the
project's own.

| Script           | What it runs                                      | What fails it                                                                                     |
| ---------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `audit:npm`      | `npm audit --audit-level=high --omit=dev`         | A known vulnerability of high severity or above in a dependency that ships                        |
| `audit:secrets`  | `secretlint "**/*" --secretlintignore .gitignore` | A token of an outside service, or a PEM private key, in a file git does not ignore                |
| `audit:keys`     | `scripts/solana-key-scan/index.ts`                | A Solana keypair, as a JSON array of bytes or a base58 string, or a seed phrase of 12 or 24 words |
| `audit:security` | ESLint with `eslint-security.config.ts`           | A finding of the security rules. A warning fails as an error does                                 |

```bash
npm run audit:keys
```

`audit:keys` reads every file that git tracks or would track. Its exit
code is 0 when it found none, 1 for bad arguments, and 2 when it found a
keypair or a seed phrase. It takes no option but `--help`.
[Audits and Their Exceptions](engineering.md#audits-and-their-exceptions)
says how an advisory is handled.

## The Models

### The Concurrency Models: npm run spec

`npm run spec` runs `scripts/spec/index.ts`. It checks the four models
in `spec/` with Spin, an outside party's model checker: every order of
events of the page's requests, the wallet, the chain and the clock.
It takes the models one at a time. For each, it first runs the model's
mutants (`scripts/spec/mutants.ts`): a mutant is the model with one
design rule switched off, and it must break the properties that the rule
guards. Then it makes a full search of each of the model's
configurations in `scripts/spec/runs.ts`. One search runs at a time.

| Option              | What it does                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| `--model <name>`    | Checks only this model: `transaction`, `cache`, `pages` or `rpc-failover`                        |
| `--property <name>` | Checks only this property                                                                        |
| `--spin-run`        | Checks the models, also after `--no-spin-run`                                                    |
| `--no-spin-run`     | Checks nothing and says so. `npm run check` passes it, since the models are optional in the gate |
| `-h`, `--help`      | Prints the help                                                                                  |

```bash
npm run spec
npm run spec -- --model transaction
npm run spec -- --model cache --property freshReadAfterAsk
```

- **What it needs.** Spin and a C compiler: `brew install spin`, or
  `apt install spin`.
- **Memory.** A search may use its configuration's RAM limit, and never
  more than 50 percent of the computer's RAM, nor `memoryCapGb` in
  `config/defaults/spin.json`: 48 GB as shipped. The first line of the
  log says how much that is on this computer.
- **What it writes.** A summary of the run in plain English, at most
  1,000 words, in `logs/spec-report.txt`. Each run that checks writes it
  afresh. Spin builds each verifier in a folder under the system's temp
  directory, and removes it afterward. The folder is kept when a
  property failed that is not a known failure, or when one asked for
  with `--property` failed.
- **With the gate.** `--model` and `--property` cannot follow
  `--no-spin-run` alone. So `npm run check -- --model cache` is refused,
  and `npm run check -- --spin-run --model cache` checks that model.
- **Stopping.** Ctrl+C starts no new search, and a second one quits at
  once.

| Exit code | What it means                                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0         | Every property is as expected                                                                                                      |
| 1         | Bad arguments, or a `--property` that no model checked declares: nothing was checked                                               |
| 2         | A property fails that is not a known failure, a known failure holds, or a property holds with the rule that guards it switched off |
| 3         | A search did not settle, or Spin or the C compiler failed                                                                          |

[spec/README.md](../spec/README.md) explains each model, and
[The Concurrency Models](engineering.md#the-concurrency-models) how they
fit the code.

## Other Scripts

- **`postinstall`** and **`prepack`** are the build, run by npm itself
  ([Building the Page](#building-the-page-npm-run-build)). npm 12 and
  newer run the `postinstall` of an installed package only when told
  that they may ([docs/installation-notes.md](installation-notes.md)).
- **`prepare`** runs `git config core.hooksPath .githooks`, so git uses
  the project's `pre-push` hook. npm runs it at the end of
  `npm install` in a checkout. When git cannot set the value, as outside
  a git repository, the script prints nothing and still succeeds.
- **`web-guidance`** runs `modern-web-guidance`, an outside party's
  tool that the project keeps as a development dependency. The
  project's rules use two of its commands before any work on the page:

  ```bash
  npm run -s web-guidance -- search "<query>"
  npm run -s web-guidance -- retrieve "<id>"
  ```

## The Installed Command

An install from npm gives a computer one command,
`gofurs-del-sol-staking-fun`. It is the launcher,
`app/staking/dist/launcher.js`, which starts the same server as
`npm start`. It takes the same options, with no `--` before them.

| Option                 | What it does                                            |
| ---------------------- | ------------------------------------------------------- |
| `--port <number>`      | Listens on this port, a whole number from 1024 to 65535 |
| `--overrides <folder>` | Reads setting overrides from this folder                |
| `-V`, `--version`      | Prints the version                                      |
| `-h`, `--help`         | Prints the help                                         |

```bash
gofurs-del-sol-staking-fun
gofurs-del-sol-staking-fun --port 5050
gofurs-del-sol-staking-fun --overrides ~/gofurs-settings
```

The command ends with the server's exit code: 130 after Ctrl+C, 143
after SIGTERM, and 1 when the app could not start. An installed app's
setting overrides go in a folder of the person's own, which
`--overrides` names. An update leaves that folder alone.

## What Needs the Internet

| Command                                   | What it reaches                                  | Without the internet                   |
| ----------------------------------------- | ------------------------------------------------ | -------------------------------------- |
| `npm start`, `gofurs-del-sol-staking-fun` | The rpc endpoints, and GeckoTerminal for prices  | The app does not start                 |
| `npm run build`, `postinstall`            | The host of the coin's logo                      | The build succeeds, without a new logo |
| `npm run audit:npm`                       | The advisory database                            | The audit cannot be made               |
| `npm run audit`, `check:ci`, `check`      | The same, through `audit:npm`                    | The gate cannot pass its audit step    |
| `npm install`                             | npm, for the packages, and then the build's logo | No install                             |

The other steps of the gate work without the internet, and so do
`build:page`, `build:pages` and `spec`. zizmor runs with `--offline`.
The project's rule for the tests is that a test asks no service outside
the computer: fakes stand in for the chain and the rpc endpoints
(`tests/helpers/`), and chain data is saved in `tests/fixtures/`.

## What Writes Files

| Command                                               | What it writes                                                                               |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `build`, `postinstall`                                | `app/staking/dist/main.js`, `app/staking/dist/index.html`, `app/staking/dist/token-logo.png` |
| `build:page`                                          | `app/staking/dist/main.js`, `app/staking/dist/index.html`                                    |
| `prepack`                                             | The same two, and `app/staking/dist/launcher.js`                                             |
| `lint:html`, `lint:apps`, `lint`, `check:ci`, `check` | The same two as `build:page`, which `lint:html` runs first                                   |
| `build:pages`                                         | `_site/`                                                                                     |
| `format`, `lint:fix`, `lint:js:fix`, `lint:css:fix`   | Source files, rewritten in place                                                             |
| `spec`                                                | `logs/spec-report.txt`, and folders under the system's temp directory                        |
| `test`, `test:folders-kept`                           | Folders of the tests' own under the system's temp directory                                  |
| `prepare`                                             | The checkout's git configuration: `core.hooksPath`                                           |

The other steps of the gate only read. `npm start` and the installed
command write no file. Git ignores `app/staking/dist/`, `_site/` and
`logs/`.

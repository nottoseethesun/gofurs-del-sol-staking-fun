# Project Commands

This document lists every command of Gofurs del Sol Staking Fun: each npm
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
  - [Building the Page at Each Change: npm run build:watch](#building-the-page-at-each-change-npm-run-buildwatch)
  - [Making the Icon: npm run desktop-icon](#making-the-icon-npm-run-desktop-icon)
  - [Building the Site: npm run build:pages](#building-the-site-npm-run-buildpages)
  - [Building a Release's Files: npm run build:release](#building-a-releases-files-npm-run-buildrelease)
- [The Gate and Its Parts](#the-gate-and-its-parts)
- [Lint](#lint)
- [Format](#format)
- [Tests](#tests)
  - [The Install Test: npm run test-install](#the-install-test-npm-run-test-install)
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

| Script                | Group         | What it does                                                                                                                            |
| --------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `start`               | Run and build | Starts the app's server                                                                                                                 |
| `build-and-start`     | Run and build | Builds the app, starts it, and builds the page again at each change to its source. It takes the options of the build and of the app     |
| `build`               | Run and build | Checks the settings, builds the page, and fetches the tokens' logos                                                                     |
| `build:page`          | Run and build | The same without the logos                                                                                                              |
| `build:watch`         | Run and build | Builds the page, and builds it again at each change to its source, until it is stopped                                                  |
| `desktop-icon`        | Run and build | Puts an icon on your desktop that starts the app from this checkout                                                                     |
| `build:pages`         | Run and build | Assembles the site that GitHub Pages serves, in `_site/`                                                                                |
| `build:release`       | Run and build | Makes the two files of a GitHub release: a tarball, and the file with its hash                                                          |
| `check`               | The gate      | The whole gate: `check:ci`, then the models when asked for                                                                              |
| `check:ci`            | The gate      | `lint`, `typecheck`, `format:check`, `test:folders-kept` and `audit`, in that order                                                     |
| `typecheck`           | The gate      | Checks the types of every TypeScript file                                                                                               |
| `lint`                | Lint          | Every linter, in parallel                                                                                                               |
| `lint:fix`            | Lint          | `lint:js:fix`, `lint:css:fix` and `format`, in that order                                                                               |
| `lint:js`             | Lint          | ESLint over the TypeScript and JavaScript                                                                                               |
| `lint:js:fix`         | Lint          | The same, and applies the fixes ESLint can make                                                                                         |
| `lint:css`            | Lint          | stylelint over every CSS file                                                                                                           |
| `lint:css:fix`        | Lint          | The same, and applies the fixes stylelint can make                                                                                      |
| `lint:html`           | Lint          | `build:page`, then `lint:html:validate`                                                                                                 |
| `lint:html:validate`  | Lint          | html-validate over the HTML in `app/`, as written and as built, and in `scripts/`                                                       |
| `lint:apps`           | Lint          | `lint:css` and `lint:html`, in parallel                                                                                                 |
| `lint:md`             | Lint          | markdownlint-cli2 over every Markdown file                                                                                              |
| `lint:knip`           | Lint          | knip: names each file that no entry point reaches                                                                                       |
| `lint:unused-modules` | Lint          | Names each module of the app's code that no entry point reaches, the tests left out                                                     |
| `lint:unused`         | Lint          | `lint:knip` and `lint:unused-modules`, in parallel                                                                                      |
| `lint:zizmor`         | Lint          | zizmor over `.github`: a security finding of high severity fails                                                                        |
| `lint:actionlint`     | Lint          | actionlint over the GitHub Actions workflows: any mistake fails                                                                         |
| `lint:github-actions` | Lint          | `lint:zizmor` and `lint:actionlint`, in parallel                                                                                        |
| `format`              | Format        | Prettier rewrites every TypeScript, JavaScript, JSON, Markdown and YAML file                                                            |
| `format:check`        | Format        | Prettier names each file that is not formatted, and changes none                                                                        |
| `test`                | Tests         | Runs every test in `tests/`                                                                                                             |
| `test:coverage`       | Tests         | Runs the tests, and fails when they run under 80% of the code's lines                                                                   |
| `test:folders-kept`   | Tests         | The same, and fails when the tests changed `config/`                                                                                    |
| `test-install`        | Tests         | Installs the app in new LXD containers, as the README says, and checks that it works                                                    |
| `audit`               | Audits        | `audit:npm`, `audit:secrets`, `audit:keys` and `audit:security`, in that order                                                          |
| `audit:npm`           | Audits        | Checks the dependencies that ship against the advisory database                                                                         |
| `audit:secrets`       | Audits        | secretlint: no token of an outside service, and no private key, in any file                                                             |
| `audit:keys`          | Audits        | Names each Solana keypair and seed phrase written in the repository                                                                     |
| `audit:security`      | Audits        | ESLint's security pass, `eslint-security.config.ts`                                                                                     |
| `spec`                | The models    | Checks the six concurrency models with Spin                                                                                             |
| `postinstall`         | Other         | Fetches the logos, then makes the icon of an installed app. In a checkout it also builds the page. npm runs it at the end of an install |
| `prepack`             | Other         | The build without the logos, with the installed command. npm runs it before it packs                                                    |
| `prepublishOnly`      | Other         | Names the exact version of every package. npm runs it before it packs to publish                                                        |
| `prepare`             | Other         | Points git at the hooks in `.githooks/`. npm runs it at the end of `npm install`                                                        |
| `web-guidance`        | Other         | Runs the `modern-web-guidance` tool                                                                                                     |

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

`npm install` builds the app, so `npm start` is all it takes to run it.
The app serves what was built. To change the app's code, a page, the
stylesheet or an icon's file, use one command that builds the app and then
starts it:

```bash
npm run build-and-start
npm run build-and-start -- --port 5050 --no-logo
```

`npm run build-and-start` runs `scripts/build-and-start/index.ts`. It takes
every option of [the start](#starting-the-app-npm-start) and of
[the build](#building-the-page-npm-run-build), and hands each one to the
program that has it, as it was typed: `--port` to the app, `--no-logo` to
the build, and `--overrides` to both.

- **It watches the source of the page while the app runs**, always, as
  [`npm run build:watch`](#building-the-page-at-each-change-npm-run-buildwatch)
  does by itself. Each change builds the page again, and the app serves the
  new build at once, without a new start. Reload the page in the browser to
  see it.
- **A change to the server's code or to a setting needs a new start.** Stop
  the app with Ctrl+C, and run the command again.
- **A wrong option stops it** before anything is built.
- **When the build fails, the app is not started.**
- **When a copy of the app runs already, nothing is built,** since that copy
  would serve the new page with its old server. The command says at which
  address the copy runs. Stop it first.

Its exit codes are those of `npm start`. It is also 1 when a copy runs
already, and when the build failed.

### Starting the App: npm start

`npm start` runs `exec node --import tsx app/staking/server/index.ts`.
tsx is an outside party's package that loads TypeScript into Node.js. With
`exec`, the shell that npm starts hands its own process to the server. The
server serves the page on this computer only, at
<http://127.0.0.1:4747> as shipped, and prints that address. Ctrl+C
stops it, and so does closing its window, or a SIGTERM to npm.

| Option                           | What it does                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| `--open`                         | Opens the page in the default browser, whether or not a copy of the app was running already  |
| `--port <number>`                | Listens on this port, a whole number from 1024 to 65535, in place of `port` in `server.json` |
| `--overrides <folder>`           | Reads setting overrides from this folder, in place of `config/overrides/`                    |
| `--data <folder>`                | Keeps `running.json` in this folder, and the logs in its folder `logs`                       |
| `--log-file [path]`              | Keeps the log in this file, and the error log beside it, in place of `logs/`                 |
| `--delete-pre-existing-log-file` | Deletes the log of the earlier runs, once the app runs                                       |
| `-v`, `--verbose`                | Logs each small step too: each request of the page, and each to an rpc endpoint              |
| `-V`, `--version`                | Prints the version                                                                           |
| `-h`, `--help`                   | Prints the help                                                                              |

```bash
npm start -- --overrides ~/gofurs-settings
npm start -- --data /tmp/gofurs-trial --port 5050
```

The second example is a copy for a trial: it writes nothing into the
usual folders, and can run beside another copy. Without a folder and a
port of its own, one copy of the app runs at a time: a start that finds
one running says so in its window and in the log, and ends
([docs/installation-notes.md](installation-notes.md#one-copy-at-a-time)).

| Exit code | What it means                                                                                                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | A copy of the app was running already, so this start ended                                                                                                                                                                             |
| 1         | The app could not start: a settings file that breaks its schema, a page that is not built, a port that is taken, or no healthy rpc endpoint. Or a running copy gives no answer, or `--open` found a running copy and no browser opened |
| 129       | Its window was closed                                                                                                                                                                                                                  |
| 130       | Ctrl+C                                                                                                                                                                                                                                 |
| 143       | SIGTERM                                                                                                                                                                                                                                |

[docs/installation-notes.md](installation-notes.md#when-the-page-does-not-open)
quotes each message.

### Building the Page: npm run build

`npm run build` runs `scripts/build-page/index.ts`. It checks every JSON
file under `config/` against its JSON Schema. Then it writes the client
into `app/staking/dist/`: the pages, and the script, the stylesheet and the
icon's files that they name. Each of these but the pages has a fingerprint
of its content in its name
([The Files the Server Serves](architecture.md#the-files-the-server-serves)).
Last, it fetches the logos of the coin and of the staking token into the same
folder, as `token-logo.png` and `staking-token-logo.png`.

| Option                 | What it does                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `--no-logo`            | Does not fetch the tokens' logos; needs no internet                                   |
| `--overrides <folder>` | Checks and reads the setting overrides in this folder, and not `config/overrides/`    |
| `--launcher`           | Also builds the command that npm installs                                             |
| `--install`            | Keeps a page that came built, from npm or in a release's download; `postinstall` only |
| `-h`, `--help`         | Prints the help                                                                       |

`npm run build:page` is the build with `--no-logo`. npm itself runs the
build in two more scripts. `prepack` is the build with
`--no-logo --launcher`. `postinstall`, at the end of an install, runs it
with `--install`, and then makes
[the icon](#making-the-icon-npm-run-desktop-icon). With that option the
page is built in a checkout alone. The package on npm and a release's
download come with it built, so there only the logos are fetched.

```bash
npm run build:page
```

The exit code is 0 when the page was built. It is 1 for bad arguments,
for a file under `config/` that breaks its JSON Schema, and when the
page could not be built. A logo that cannot be fetched is said in the
log, and the exit code is still 0.

### Building the Page at Each Change: npm run build:watch

`npm run build:watch` runs `scripts/build-watch/index.ts`. It is for whoever
changes the page. It builds the page once, as `npm run build:page` does. Then
it watches every file that the page is made of, and builds the page again each
time one of them changes, until it is stopped with Ctrl+C:

- the script `app/staking/ui/main.ts`, and all the code that it imports;
- the app's page, the User Manual and the Disclosure;
- the stylesheet and the icon's files.

A saved change is built within a second or two. The terminal names each file
that is new in `app/staking/dist/`. When a build fails, it says why, and the folder
keeps the build before it. The next change builds again.

It starts no app, and an app that `npm start` started goes on with the page
that it started with. `npm run build-and-start` has the same watch, and an app
that serves each new build. Neither one builds for a change to the server's
code or to a setting: the app reads both as it starts. Of `config/`,
`npm run build:watch` reads only the settings that the page starts with. The
check of every file there is a part of the other builds.

| Option                 | What it does                                                            |
| ---------------------- | ----------------------------------------------------------------------- |
| `--overrides <folder>` | Reads the setting overrides in this folder, and not `config/overrides/` |
| `-h`, `--help`         | Prints the help                                                         |

```bash
npm run build:watch
```

The exit code is 130 after Ctrl+C, 143 after a SIGTERM, and 129 when its
window was closed. It is 1 for bad arguments.

### Making the Icon: npm run desktop-icon

`npm run desktop-icon` runs `scripts/desktop-icon/index.ts`. It puts an
icon on the desktop of the account that runs it, and on Linux in the
applications menu too. The icon starts the app from this checkout with
`--open`. An icon made before is replaced.

| Option         | What it does                                                            |
| -------------- | ----------------------------------------------------------------------- |
| `--install`    | Makes the icon of an app that npm installs globally; `postinstall` only |
| `-h`, `--help` | Prints the help                                                         |

```bash
npm run desktop-icon
```

The exit code is 0 when the icon was made, and 1 for bad arguments or an
account with no desktop folder. With `--install` it is 0 in each of the
other cases, so that no install fails for want of an icon. With it,
`npm install` in a checkout makes none.
[The Icon](installation-notes.md#the-icon) says what is made on each
system.

### Building the Site: npm run build:pages

`npm run build:pages` runs `scripts/build-pages-site/index.ts`. It
assembles the site that GitHub Pages serves, in `_site/` at the top of
the project, which git ignores: the User Manual, the Disclosure and the
Gallery, a page of screenshots that the site alone has. From
`app/staking/ui/` it copies `user-manual.html`, also as `index.html`,
`disclosure.html`, `styles.css` and the icon's three files.
`gallery.html` is beside the script, and its screenshots are in
`assets/images/gallery/`. First it checks that every local link of the
three pages names a file the site holds. It takes no option but `--help`.

A new screenshot for the Gallery goes into that folder, onto the page,
and into the list `SCREENSHOTS` in `scripts/build-pages-site/site.ts`.
First blur every address of a person's wallet in it, also one that the
app shortens. Its file's name says what it shows, and ends in its place
on the page, counted from 0: `_0`, `_1` and so on.

```bash
npm run build:pages
```

The exit code is 0 when the site was built, and 1 for bad arguments, a
missing file or a broken link.

### Building a Release's Files: npm run build:release

`npm run build:release` makes the two files that a GitHub release has, in
the folder that it is given:

- **The tarball**, `gofurs-del-sol-staking-fun-<version>.tar.gz`. It
  holds every file of the repository, `package-lock.json` among them, and
  what `prepack` built. It holds no logo of a token.
- **The file with its hash**, which has the same name with `.sha256`
  added. `sha256sum -c` reads it.

```bash
npm run build:release -- ~/a-new-folder
```

It runs `prepack`, and then `scripts/build-release/index.ts`. It takes no
option but `--help`, and publishes nothing: `publish.yml` runs it for
each release, and adds both files there. It needs GNU tar, which every
Linux has. The exit code is 0 when both files are made, 1 for bad
arguments, and 2 when the tarball could not be made.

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

`npm run test:coverage` is the project's own tool,
`scripts/test-coverage/`. It runs `npm run test`, and measures how many
of the lines of `app/`, `lib/` and `scripts/` the tests ran, in every
program they start. It writes `coverage/report.txt`, which names the
lines that never ran, file by file. While it runs, `coverage/raw/` holds
some hundreds of megabytes, which it removes at its end. It takes no
option but `--help`. Its exit code is 0 when the tests passed and ran at
least 80% of the lines, 1 for bad arguments, 2 when a test failed, and 3
when the tests passed and ran too little
([How Much the Tests Run](test-details.md#how-much-the-tests-run)).

`npm run test:folders-kept` is the project's own tool too,
`scripts/folders-kept/`, and is what the gate runs. It runs
`npm run test:coverage`, and then compares what `config/` held before the
tests with what it holds after. It takes no option but `--help`. Its exit
code is 0 when the tests passed and changed nothing kept, 1 for bad
arguments, 2 when a test failed or the tests ran too little of the code,
and 3 when the tests passed but changed what is kept.

The project's rule is that the tests are run through the gate, never by
a test runner directly:

```bash
npm run check
```

[docs/test-details.md](test-details.md) describes the tests.

### The Install Test: npm run test-install

`npm run test-install` runs `scripts/test-install/index.ts`. It installs
the app on each of three stock Linux systems
([The Operating Systems](architecture.md#the-operating-systems)), in each
of the three ways to install it, each time in a brand-new LXD container.
It types the README's own commands for that system there, and checks that
the app works. It is no part of the gate.

| Argument or option        | What it does                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm`, `release` or `git` | Tries this way only: from npm, from a release's download, or from source; without it, each, one after the other |
| `--system <name>`         | Installs on this system only: `ubuntu`, `almalinux` or `centos`; without it, on each, one after the other       |
| `--keep`                  | Keeps each container until the next run, to look into it                                                        |
| `--published`             | Installs what npm and GitHub hand out now, in place of this working copy                                        |
| `-h`, `--help`            | Prints the help                                                                                                 |

```bash
npm run test-install
npm run test-install -- npm --keep
npm run test-install -- release --system ubuntu
npm run test-install -- --system centos
```

It needs LXD, set up, and an account in the group `lxd`
([Trying an Install in a New Container](installation-notes.md#trying-an-install-in-a-new-container)).
It takes about a minute for each install, and more the first time, when LXD
fetches the systems. The exit code is 0 when every check held, 1 for bad
arguments or a computer without LXD, and 2 when a step or a check failed,
or a container could not be deleted. Ctrl+C deletes the container and
stops: the exit code is then 130. One run at a time: a run begins by
deleting any container of its own names, also one that `--keep` kept.
[The Install Test](test-details.md#the-install-test) says what it checks.

On GitHub the test runs on Ubuntu for every pull request, as a job of
`ci.yml`. On the other systems it runs when someone starts it. There are two
ways to do that:

- **On GitHub's page of the project:** _Actions_, then _Install Test_, then
  _Run workflow_, where the branch is chosen.
- **With GitHub's `gh`:**

  ```bash
  gh workflow run install-test.yml                  # on main
  gh workflow run install-test.yml --ref <branch>   # on another branch
  gh run watch                                      # follow it
  ```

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

`npm run spec` runs `scripts/spec/index.ts`. It checks the six models
in `spec/` with Spin, an outside party's model checker: every order of
events of the page's requests, the wallet, the chain and the clock.
It takes the models one at a time. For each, it first runs the model's
mutants (`scripts/spec/mutants.ts`): a mutant is the model with one
design rule switched off, and it must break the properties that the rule
guards. Then it makes a full search of each of the model's
configurations in `scripts/spec/runs.ts`. One search runs at a time.

| Option              | What it does                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `--model <name>`    | Checks only this model: `transaction`, `cache`, `pages`, `stored-history`, `settings` or `rpc-failover` |
| `--property <name>` | Checks only this property                                                                               |
| `--spin-run`        | Checks the models, also after `--no-spin-run`                                                           |
| `--no-spin-run`     | Checks nothing and says so. `npm run check` passes it, since the models are optional in the gate        |
| `-h`, `--help`      | Prints the help                                                                                         |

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

- **`postinstall`** and **`prepack`** are run by npm itself
  ([Building the Page](#building-the-page-npm-run-build)). `prepack`
  builds the app before npm packs it. `postinstall` fetches the logos at
  the end of an install, and makes the icon of a globally installed app
  ([Making the Icon](#making-the-icon-npm-run-desktop-icon)). npm 12 and
  newer run the `postinstall` of an installed package only when told that
  they may ([docs/installation-notes.md](installation-notes.md)).
- **`prepublishOnly`** runs `scripts/pin-dependencies/index.ts`. It
  writes the exact versions of `package-lock.json` into `package.json`,
  so that an install from npm brings the packages that the app was tested
  with ([Dependencies](engineering.md#dependencies)). npm runs it before
  `npm publish` and `npm stage publish`, and `npm pack` alone does not.
  `package.json` stays changed, for publishing alone:
  `git checkout package.json` brings the ranges back. It ends with exit
  code 2, and changes nothing, when `node_modules/` holds other versions
  than `package-lock.json` has: `npm ci` puts that right.
- **`prepare`** runs `git config core.hooksPath .githooks` in a checkout,
  so git uses the project's `pre-push` hook. npm runs it at the end of
  `npm install` and `npm ci`. In the unpacked download of a release,
  which is no checkout, it does nothing.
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
`npm start`. It takes [the same options](#starting-the-app-npm-start),
with no `--` before them. The icon on the desktop is this command with
`--open`.

```bash
gofurs-del-sol-staking-fun
gofurs-del-sol-staking-fun --open
gofurs-del-sol-staking-fun --port 5050
gofurs-del-sol-staking-fun --overrides ~/gofurs-settings
```

The command ends with the server's exit code. An installed app's setting
overrides go in a folder of the person's own, which `--overrides` names.
An update leaves that folder alone. Without `--data` and `--log-file`, an
installed app writes into the account's own folders
([What the App Writes While It Runs](installation-notes.md#what-the-app-writes-while-it-runs)).

When the app ends with a problem, the launcher keeps an icon's window
open, until Enter is pressed. So the reason can be read there.

## What Needs the Internet

| Command                                   | What it reaches                                                                                                                                                                                                                | Without the internet                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `npm start`, `gofurs-del-sol-staking-fun` | The rpc endpoints; GeckoTerminal for prices; GitHub for `npm start`, and npm for the installed command, when a person opens _Check for Updates_                                                                                | The app does not start                                            |
| `npm run build-and-start`                 | What `npm run build` reaches, and then what `npm start` does                                                                                                                                                                   | The build succeeds, without new logos, and the app does not start |
| `npm run test-install`                    | The images and the packages of the three Linux systems, NodeSource, npm and the rpc endpoints, and with `--published` GitHub too. The app it installs also asks the logos' hosts and the price service, and works without them | The test cannot be made                                           |
| `npm run build`, `postinstall`            | The hosts of the tokens' logos                                                                                                                                                                                                 | The build succeeds, without new logos                             |
| `npm run audit:npm`                       | The advisory database                                                                                                                                                                                                          | The audit cannot be made                                          |
| `npm run audit`, `check:ci`, `check`      | The same, through `audit:npm`                                                                                                                                                                                                  | The gate cannot pass its audit step                               |
| `npm install`                             | npm, for the packages, and then the build's logos                                                                                                                                                                              | No install                                                        |

The other steps of the gate work without the internet, and so do
`build:page`, `build:watch`, `build:pages` and `spec`. zizmor runs with `--offline`.
The project's rule for the tests is that a test asks no service outside
the computer: fakes stand in for the chain, the rpc endpoints, the price service and npm's registry (`tests/helpers/`), and chain data is saved in `tests/fixtures/`.

## What Writes Files

| Command                                               | What it writes                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`, `postinstall` in a checkout                  | In `app/staking/dist/`: `index.html`, `user-manual.html`, `disclosure.html`, `token-logo.png` and `staking-token-logo.png`; and with a fingerprint in the name, `app.js`, `styles.css` and the icon's three files. What an earlier build wrote of these last is removed |
| `postinstall` of any other install                    | The two logos there                                                                                                                                                                                                                                                     |
| `build:page`, `build:watch`                           | The same as `build`, but for the two logos                                                                                                                                                                                                                              |
| `prepack`                                             | The same as `build:page`, and `app/staking/dist/launcher.js`                                                                                                                                                                                                            |
| `build:release`                                       | What `prepack` writes, and the two files of a release, in the folder it is given                                                                                                                                                                                        |
| `prepublishOnly`                                      | `package.json`, with the exact versions, for publishing alone                                                                                                                                                                                                           |
| `lint:html`, `lint:apps`, `lint`, `check:ci`, `check` | The same as `build:page`, which `lint:html` runs first                                                                                                                                                                                                                  |
| `build:pages`                                         | `_site/`                                                                                                                                                                                                                                                                |
| `format`, `lint:fix`, `lint:js:fix`, `lint:css:fix`   | Source files, rewritten in place                                                                                                                                                                                                                                        |
| `spec`                                                | `logs/spec-report.txt`, and folders under the system's temp directory                                                                                                                                                                                                   |
| `test`                                                | Folders of the tests' own under the system's temp directory                                                                                                                                                                                                             |
| `test:coverage`, `test:folders-kept`                  | The same, and `coverage/report.txt`                                                                                                                                                                                                                                     |
| `npm start`                                           | `logs/`, and a note that it runs, in the account's data folder                                                                                                                                                                                                          |
| `build-and-start`                                     | What `build` writes, then what `npm start` does, and what `build:watch` writes at each change                                                                                                                                                                           |
| `gofurs-del-sol-staking-fun`                          | The same files, in the account's own folders                                                                                                                                                                                                                            |
| `desktop-icon`, `postinstall` of a global install     | The icon, on the person's desktop, and on Linux in the applications menu                                                                                                                                                                                                |
| `test-install`                                        | The same as `prepack`, since it packs the app. Also `package.json`, which it puts back as it was. And a folder under the system's temp directory, and LXD containers, which are all removed at the end; `--keep` keeps the containers                                   |
| `prepare`                                             | The checkout's git configuration: `core.hooksPath`                                                                                                                                                                                                                      |

The other steps of the gate only read. Git ignores `app/staking/dist/`,
`_site/`, `coverage/` and `logs/`.

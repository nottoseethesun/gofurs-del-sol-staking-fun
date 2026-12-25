# Installation Notes

Gofurs del Sol Staking is a web app that a person installs from npm and
runs on their own computer. The Install section of
[README.md](../README.md) gives the commands. This document holds what
that section has no room for: what an install puts where, what the build
step does and when npm runs it, and what to check when the page does not
open.

Two words are used throughout. An install **from npm** is the command
`npm install --global`, which gives the computer the command
`gofurs-del-sol-staking-fun`. A **checkout** is a copy of the project's
repository, made with `git clone`, where the app runs through
`npm start`.

---

## Table of Contents

- [What the Install Puts Where](#what-the-install-puts-where)
- [The Build Step and npm 12](#the-build-step-and-npm-12)
- [Installing With sudo on Linux](#installing-with-sudo-on-linux)
- [Node.js 26 or Newer](#nodejs-26-or-newer)
- [Running From a Checkout](#running-from-a-checkout)
- [Where Setting Overrides Go](#where-setting-overrides-go)
- [Updating and Uninstalling](#updating-and-uninstalling)
- [What Needs the Internet](#what-needs-the-internet)
- [The Port](#the-port)
- [When the Page Does Not Open](#when-the-page-does-not-open)

---

## What the Install Puts Where

npm is the package manager that comes with Node.js, the JavaScript
runtime the app runs on. `npm install --global` does three things:

1. **The package.** npm downloads the package
   `gofurs-del-sol-staking-fun` and its dependencies into npm's folder
   for global packages. The package holds the page as built, the
   server's source, the settings in `config/defaults/`, and the build
   itself ([What the npm Package Holds](engineering.md#what-the-npm-package-holds)).
2. **The command.** npm makes one command,
   `gofurs-del-sol-staking-fun`. It is the package's file
   `app/staking/dist/launcher.js`, as `bin` in `package.json` says.
3. **The build step.** When npm is allowed to, it runs the package's
   build. The build writes three files inside the installed package, in
   `app/staking/dist/`: `main.js`, `index.html` and `token-logo.png`.

The app's own code writes nowhere else. It makes no settings folder, and
it registers no service that starts with the computer. The running app
writes no file at all.

## The Build Step and npm 12

The package's `postinstall` script is the build:
`node --import tsx scripts/build-page/index.ts`. It bundles the page and
fetches the coin's logo from the address in
`config/defaults/token-logo.json`.

npm 12 and newer run no package's build step unless told that they may.
The option `--allow-scripts=gofurs-del-sol-staking-fun` tells npm so,
and it names this app alone. The README's install command carries it:

```bash
npm install --global --allow-scripts=gofurs-del-sol-staking-fun gofurs-del-sol-staking-fun
```

What happens in each case:

| Case                                     | What npm does                                                                       | What the app does                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| npm 12 or newer, with the option         | Runs the build                                                                      | Shows the coin's logo in front of each amount                                        |
| npm 12 or newer, without the option      | Installs the app, and runs no build                                                 | Runs: the page comes built in the package. It has no logo, so amounts show `$gofurs` |
| An older npm                             | Runs the build without being asked, and only warns that it does not know the option | Shows the coin's logo                                                                |
| Any npm, when the logo cannot be fetched | Finishes the install: the build says why, and still succeeds                        | Runs without a logo, so amounts show `$gofurs`                                       |

An app without a saved logo says so once, when it starts:
`[staking] no coin logo is saved: amounts show $gofurs. npm run build fetches it.`
To fetch the logo afterward, run the install command again with the
option, or `npm run build` in a checkout. The app looks for the logo
once, when it starts, so start it again after that.

`$gofurs` is `text` in `config/defaults/token-logo.json`. In a checkout,
`allowScripts` in `package.json` records one more decision: the install
script of esbuild, the bundler the build uses, does not run.

## Installing With sudo on Linux

On Linux the folder for global packages belongs to the system, so the
README's install command starts with `sudo`. Three things follow:

- **The build runs as the administrator.** The files it writes must
  still be usable by an ordinary account. So the build sets each file's
  mode itself (`lib/storage/build-file.ts`): 644, which lets everyone
  read the file. The command comes in the package, built with mode 755,
  which lets everyone run it.
- **The app runs without `sudo`.** Start it as yourself:
  `gofurs-del-sol-staking-fun`. It needs no right to write in its own
  folder, since it writes no file.
- **An update and an uninstall take `sudo` too,** since they change the
  same folder.

Setting overrides do not go into the installed package, which belongs to
the system and is replaced by every update. They go into a folder of
your own ([Where Setting Overrides Go](#where-setting-overrides-go)).

## Node.js 26 or Newer

The app needs Node.js 26 or newer: `engines` in `package.json` says
`"node": ">=26"`. The installed command is built for Node.js 26, and the
project's checks on GitHub run on that version. npm comes with Node.js.

To see which version a computer has, the README gives two commands:

```bash
node --version
npm --version
```

The first prints `v26` or higher, followed by more numbers. The
Prerequisites section of [README.md](../README.md) has the steps to
install Node.js on Linux, macOS and Windows.

## Running From a Checkout

A checkout suits anyone who wants to read or change the code. It needs
`git`, and Linux or macOS. On Windows, use WSL. npm runs each of the
project's scripts through the shell `/bin/dash`, which `.npmrc` names.

```bash
git clone https://github.com/nottoseethesun/gofurs-del-sol-staking-fun.git
cd gofurs-del-sol-staking-fun
npm install
npm run build
npm start
```

- **`npm install`** installs the dependencies and then runs the build,
  with the logo. It also points git at the project's hooks in
  `.githooks/` (the `prepare` script).
- **`npm run build`** is the build by itself. Run it after a change to
  the page's code or to a setting, or to fetch the logo again. A running
  app serves a rebuilt page at the next reload. A changed setting takes
  effect at the next start.
- **`npm start`** runs `node --import tsx app/staking/server/index.ts`.
  The installed command's launcher is not used. Options go after `--`,
  as in `npm start -- --port 5050`.

[docs/project-commands.md](project-commands.md) lists every script.

## Where Setting Overrides Go

Every setting has a default in `config/defaults/`. A default is never
edited. An override is a file of the same name that holds only what it
changes. Where it goes depends on the install:

- **Installed from npm:** in a folder of your own, named when the app
  starts: `gofurs-del-sol-staking-fun --overrides ~/gofurs-settings`. An
  update replaces the installed app whole, so overrides belong in a
  folder outside it.
- **In a checkout:** in `config/overrides/`. Git ignores every file
  there but its README, so an override cannot reach a commit.

With `--overrides`, overrides come from that folder only, and
`config/overrides/` is not read. A folder that does not exist, or a
folder with no file of a default's name, changes nothing, and the app
says nothing of it. So check the folder's name when a setting seems not
to take. An override that breaks its JSON Schema stops the start, with a
line that names the file and the key.

[config/README.md](../config/README.md) describes every setting and has
the rules for merging.
[config/overrides/README.md](../config/overrides/README.md) says how to
override a default.

## Updating and Uninstalling

| What      | Installed from npm                                                                                  | In a checkout                  |
| --------- | --------------------------------------------------------------------------------------------------- | ------------------------------ |
| Update    | `npm install --global --allow-scripts=gofurs-del-sol-staking-fun gofurs-del-sol-staking-fun@latest` | `git pull`, then `npm install` |
| Uninstall | `npm uninstall --global gofurs-del-sol-staking-fun`                                                 | Delete the project's folder    |

An update from npm replaces the app and builds it anew, so it fetches
the logo again. The app keeps nothing on disk between runs but the
setting overrides, and an update leaves those alone. An uninstall
removes the package and the command. It does not touch the folder of
overrides, which is yours to delete.

The page keeps one thing in the browser: a copy of the final part of
the chain's past, in the browser's local storage, for faster loading.
An update that stores it in another form passes over the older copy,
and reads the past from the network once more. An uninstall leaves the
copy in the browser. Delete it under _Settings_, then _Stored History_,
before you uninstall, or afterward in the browser's own settings,
under the data of the site `127.0.0.1`.

`gofurs-del-sol-staking-fun --version` prints the version that is
installed.

## What Needs the Internet

| Step                               | What it reaches                                      | Without it                                                                           |
| ---------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Installing or updating             | npm, for the packages; the logo's host, for the logo | No install. Without the logo's host alone, amounts show `$gofurs`                    |
| `npm run build`                    | The logo's host                                      | The build succeeds, and keeps a logo saved earlier                                   |
| `npm run build:page`               | Nothing                                              | It builds the page only                                                              |
| Starting and running the app       | An rpc endpoint for Solana                           | The app does not start. While it runs, the page says what it cannot read             |
| Showing amounts in US dollars      | GeckoTerminal                                        | The page shows no dollars, or the last prices with their time. Everything else works |
| Reading the User Manual in the app | Nothing: the app serves it                           | Not applicable                                                                       |

The page itself comes from the app on the same computer, so opening it
needs no internet. [docs/infra.md](infra.md) names each outside service
and what it receives.

## The Port

The app listens on port 4747 of this computer, as shipped
(`port` in `config/defaults/server.json`), so the page is at
<http://127.0.0.1:4747>. There are two ways to change the port:

- **For one run:** the option `--port`, as in
  `gofurs-del-sol-staking-fun --port 5050`. It takes a whole number from
  1024 to 65535. Anything else is refused with
  `a port is a number from 1024 to 65535`.
- **For every run:** an override of `server.json` that holds
  `{ "port": 5050 }`.

Only one program can listen on a port. A second copy of the app on the
same port stops at once, before it asks the network for anything.

## When the Page Does Not Open

Look at the terminal window the app was started in. Every line the app
prints starts with the time in UTC and then a tag, such as `[staking]`.
A start that worked ends with this line, as shipped, with the app's
version in place of `…`:

`[staking] Gofurs del Sol Staking …: open http://127.0.0.1:4747 in your browser. Ctrl+C stops the app.`

Open exactly the address in that line. When the line is missing, one of
these stands in its place:

| What the terminal says                                                                                                                                                               | What it means                                                                                                              | What to do                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `[staking] the page is not built; run npm run build, then start again`                                                                                                               | `app/staking/dist/main.js` is missing                                                                                      | In a checkout, run `npm run build`. Installed from npm, install again                                     |
| `[staking] Cannot listen on http://127.0.0.1:4747: … .`                                                                                                                              | The port is taken, most often by a copy of the app that still runs                                                         | Stop the other copy, or start with `--port` and another number                                            |
| `[staking] config …: …`, or `[staking] the override of … is not JSON: …`                                                                                                             | A settings file breaks its JSON Schema, or an override is not JSON. The line names the file, and the key when one is wrong | Correct that file in your folder of overrides                                                             |
| `[staking] No rpc endpoint for solana-mainnet answered as a healthy node of that network: tried 2. Check this machine's connection, then the endpoints in config/defaults/rpc.json.` | No rpc endpoint could be reached, or none was healthy                                                                      | Check the internet connection, and start again. The `[rpc]` lines above it say how each endpoint answered |
| A line that ends `Check program, stakePool and mint in config/defaults/staking.json, and any override of them.`                                                                      | The chain does not hold the stake pool that the settings name                                                              | Check those three settings in your override of `staking.json`                                             |
| `[launcher] the app could not be started: …`                                                                                                                                         | The installed command could not start Node.js for the server                                                               | Install again                                                                                             |

When the terminal shows the line of a start that worked, and the browser
still shows no page, check these:

- **The address.** The app answers to `127.0.0.1` and `localhost` with
  its port, on the computer it runs on. Under any other name it answers
  `This server answers only on this machine.` A browser on another
  computer cannot reach it.
- **The moment.** While the app is starting, it answers every request
  with `This app is still starting: try again in a moment.` Reload the
  page after the line above has appeared.
- **A stopped app.** A page that was open when the app stopped says:
  "The app on this computer is not answering. Check that it is still
  running in its terminal window, then try again." Start the app again,
  and reload the page.
- **The wallet.** The page opens without a wallet. To connect one, the
  browser needs a wallet extension that follows the Wallet Standard.

The User Manual has a Troubleshooting section for what the page itself
reports. In the app it is under **Help**.

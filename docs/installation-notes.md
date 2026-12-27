# Installation Notes

Gofurs del Sol Staking Fun is a web app that is easily either self-hosted,
or alternatively, hosted on the Internet as a public app. The Install
section of [README.md](../README.md) gives the commands, and its
[Hosting](../README.md#hosting) says how a public copy could be set up.
This document holds what that section has no room for: what an install puts
where, what the build step does and when npm runs it, and what to check
when the app does not open.

Three words are used throughout. An install **from npm** is the command
`npm install --global`, which gives the computer the command
`gofurs-del-sol-staking-fun`. The **download** is the tarball of a GitHub
release, unpacked in a folder of the person's own. A **checkout** is a
copy of the project's repository, made with `git clone`. In those two the
app runs through `npm start`, and what is said here of a checkout holds
for the download as well, unless it says otherwise. Each way asks for no
account and no sign-up: a person's wallet is all they connect.

---

## Table of Contents

- [What the Install Puts Where](#what-the-install-puts-where)
- [The Icon](#the-icon)
- [What the App Writes While It Runs](#what-the-app-writes-while-it-runs)
- [The Build Step and npm 12](#the-build-step-and-npm-12)
- [When the Install Needs sudo](#when-the-install-needs-sudo)
- [Node.js 26 or Newer](#nodejs-26-or-newer)
- [Installing From a GitHub Release](#installing-from-a-github-release)
- [Running From a Checkout](#running-from-a-checkout)
- [Where Setting Overrides Go](#where-setting-overrides-go)
- [Updating and Uninstalling](#updating-and-uninstalling)
- [What Needs the Internet](#what-needs-the-internet)
- [The Port](#the-port)
- [One Copy at a Time](#one-copy-at-a-time)
- [When the Page Does Not Open](#when-the-page-does-not-open)
- [Trying an Install in a New Container](#trying-an-install-in-a-new-container)

---

## What the Install Puts Where

npm is the package manager that comes with Node.js, the JavaScript
runtime the app runs on. `npm install --global` does three things:

1. **The package.** npm downloads the package `gofurs-del-sol-staking-fun`
   and its dependencies into npm's folder for global packages. It takes
   each dependency in the exact version that the app was tested with
   ([Dependencies](engineering.md#dependencies)). The package holds the
   page as built, the server's source, the settings in `config/defaults/`,
   and the build itself
   ([What the npm Package Holds](engineering.md#what-the-npm-package-holds)).
2. **The command.** npm makes one command,
   `gofurs-del-sol-staking-fun`. It is the package's file
   `app/staking/dist/launcher.js`, as `bin` in `package.json` says.
3. **The build step.** When npm is allowed to, it runs the package's
   build. The build writes four files inside the installed package, in
   `app/staking/dist/`: `main.js`, `index.html`, `token-logo.png` and
   `staking-token-logo.png`. Then it makes [the icon](#the-icon).

The install registers no service that starts with the computer.

## The Icon

A global install from npm puts an icon on the desktop. It is named
"Gofurs del Sol Staking Fun", and starts the app with `--open`, in a
window of its own. The app's page then opens in the default browser,
whether or not a copy of the app was running already.

| System  | On the desktop                                         | Elsewhere                                                                                                       |
| ------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Linux   | A desktop entry, `….desktop`, marked as trusted        | The same entry in `~/.local/share/applications/`, for the applications menu                                     |
| macOS   | A link to a program file, which macOS runs in Terminal | The program file, `~/Library/Application Support/gofurs-del-sol-staking-fun/Gofurs del Sol Staking Fun.command` |
| Windows | A shortcut, `….lnk`                                    | Nothing                                                                                                         |

- **Where the desktop is.** The system is asked: its name can be in the
  person's language, and Windows can keep it in OneDrive. An account
  with no desktop folder gets no icon.
- **With `sudo`.** The install then runs as the administrator, but the
  icon is made by a second process that runs as the person who typed the
  command. So the icon is on that person's desktop, and is theirs.
- **An update** makes the icon again, over the one before. So an icon
  that was deleted comes back.
- **An uninstall leaves the icon.** npm runs no step of a package's when
  it removes the package. Delete the icon by hand.
- **An install never fails for want of an icon.** A line that begins
  `[icon]` says where the icon went, or why there is none. npm shows what
  a package's steps write only when the install command has
  `--foreground-scripts`.
- **A checkout** gets its icon by `npm run desktop-icon`, and never by
  `npm install`. That icon is named "Gofurs del Sol Staking Fun
  (checkout)". It starts the app from the checkout, and can stand beside
  an installed app's.

The window that the icon opens closes when the app has stopped. On macOS,
Terminal's own settings decide that: as it comes, it can keep the window
of a program that has ended, for you to close. When the app could not do
what was asked, the window stays, with the reason in its last lines, until
Enter is pressed.

## What the App Writes While It Runs

The app writes three files, and only the account that runs it may read
them:

| File                             | What it holds                                                                                       | When                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `gofurs-del-sol-staking-fun.log` | Every line that the app writes in its window                                                        | At every start, and as it runs. At 5 MB it is renamed `….old.log`    |
| `error.log`                      | The errors alone: why a start failed, and what the app was not made for, with the place in the code | Only then. A start that succeeds takes out those of the earlier runs |
| `running.json`                   | That a copy of the app runs: its process, its address, and since when                               | From the start until the app stops                                   |

Where they are:

| The app                     | The two logs                                     | `running.json`                                              |
| --------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| Installed from npm, Linux   | `~/.local/state/gofurs-del-sol-staking-fun/`     | `~/.local/share/gofurs-del-sol-staking-fun/`                |
| Installed from npm, macOS   | `~/Library/Logs/gofurs-del-sol-staking-fun/`     | `~/Library/Application Support/gofurs-del-sol-staking-fun/` |
| Installed from npm, Windows | `%LOCALAPPDATA%\gofurs-del-sol-staking-fun\Log\` | `%LOCALAPPDATA%\gofurs-del-sol-staking-fun\Data\`           |
| A checkout, or the download | `logs/`                                          | As for an installed app                                     |

On Linux, `XDG_STATE_HOME` and `XDG_DATA_HOME` take the place of
`~/.local/state` and `~/.local/share` when they are set. `--data` names
another folder for all three, with the two logs in its folder `logs`, and
`--log-file` another place for the two logs alone.

What a person sets in the app's **Settings** menu is in none of these files.
Their browser keeps it
([What a Person Sets in the App](configuration.md#what-a-person-sets-in-the-app)).

## The Build Step and npm 12

The package's `postinstall` script runs two tools: the build,
`scripts/build-page/index.ts`, then the maker of the icon,
`scripts/desktop-icon/index.ts --install`. The build bundles the page and
fetches the logos of the coin and of the staking token from the addresses
in `config/defaults/token-logo.json`.

npm 12 and newer run no package's build step unless told that they may.
The option `--allow-scripts` tells npm so, and names each package that
may. The README's install command carries it, with two names: this app,
and `esbuild`, the bundler the build uses:

```bash
npm install --global --allow-scripts=gofurs-del-sol-staking-fun,esbuild gofurs-del-sol-staking-fun
```

What happens in each case:

| Case                                      | What npm does                                                | What the app does                                                                                |
| ----------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| npm 12 or newer, with the option          | Runs the build                                               | Has its icon, and shows the coin's logo in its top row, and a token's in front of its amounts    |
| npm 12 or newer, without the option       | Installs the app, and runs no build                          | Runs: the page comes built in the package. It has no icon and no logo, so amounts show `$gofurs` |
| npm 11, as some builds of Node.js 26 have | Runs the build either way                                    | The same as in the first case                                                                    |
| Any npm, when a logo cannot be fetched    | Finishes the install: the build says why, and still succeeds | Runs without it. Without the coin's, amounts show `$gofurs`                                      |

The app would do without the script of `esbuild`. It is named since npm
warns of each script that it did not run, and the option has no way to
say that one is not needed. The script puts esbuild's program for the
system in the place of a small starter, and checks that it runs. That
lets in nothing new: the app's own build runs the same program in the
same install.

On macOS npm may still warn of one more package, `fsevents`, which tsx
names as optional. That is a false alarm. npm's registry says that the
package has an install script, and it has none: it holds its program
already built. The command leaves it out on purpose. npm would otherwise
try to build it: it would download Node.js's header files, leave them on
the disk, and fail. The app does not use the package.

An app without a saved logo says so once, when it starts:
`[staking] the coin's logo is not saved: a browser that stores no copy of it shows $gofurs. npm run build fetches it.`
A second such line is about the staking token's logo. To fetch the logos
afterward, run the install command again with the option, or
`npm run build` in a checkout. The app looks for them once, when it
starts, so start it again after that.

`$gofurs` is `text` in `config/defaults/token-logo.json`. In a checkout,
`allowScripts` in `package.json` says no to the install script of
esbuild, the bundler the build uses, and to the one that npm takes
`fsevents` to have. So npm runs neither there, and warns of neither. The
download of a GitHub release has the same field. npm does not read it for
a global install, and `--allow-scripts` cannot say no.

## When the Install Needs sudo

npm puts a global package into one folder. Whose folder that is follows
from where Node.js came from:

- **The system's**, when it came from `apt` or `dnf`, as in the README's
  steps for Linux. The install command then needs `sudo` in front.
- **The person's own**, when it came from Homebrew or nvm. The command
  then needs no `sudo`. On Linux it fails with it:
  `sudo: npm: command not found`. There the administrator's commands are
  not looked for in a person's folders. With nvm, the folder belongs to
  one version of Node.js. So after a change to another version, the app is
  installed again.

With `sudo`, four things follow:

- **The build runs as the administrator.** The files it writes must
  still be usable by an ordinary account. So the build sets each file's
  mode itself (`lib/storage/build-file.ts`): 644, which lets everyone
  read the file. The command comes in the package, built with mode 755,
  which lets everyone run it.
- **The app runs without `sudo`.** Start it as yourself, by its icon or
  by `gofurs-del-sol-staking-fun`. It needs no right to write in its own
  folder: what it writes goes into your account's folders
  ([What the App Writes While It Runs](#what-the-app-writes-while-it-runs)).
- **The icon is yours,** though the administrator installs the app
  ([The Icon](#the-icon)).
- **An update and an uninstall take `sudo` too,** since they change the
  same folder. Without it npm stops for want of rights, and changes
  nothing. The app's _Check for Updates_ puts `sudo` in front of its
  command only where the app may not write into that folder.

Setting overrides do not go into the installed package, which belongs to
the system and is replaced by every update. They go into a folder of
your own ([Where Setting Overrides Go](#where-setting-overrides-go)).

## Node.js 26 or Newer

The app needs Node.js 26 or newer: `engines` in `package.json` says
`"node": ">=26"`. The installed command is built for Node.js 26, and the
project's checks on GitHub run on that version. npm comes with Node.js.
With an older one, npm warns `EBADENGINE` at the install, and installs the
app all the same. The app is not tested there, and may not start.

To see which version a computer has, the README gives two commands:

```bash
node --version
npm --version
```

The first prints `v26` or higher, followed by more numbers. The
Prerequisites section of [README.md](../README.md) has the steps to
install Node.js on Linux, macOS and Windows.

## Installing From a GitHub Release

Each release on GitHub has a tarball, `….tar.gz`, and a file with its
SHA-256 hash, `….tar.gz.sha256`. A person downloads both into one new
folder. The README has the commands
([From a GitHub Release](../README.md#from-a-github-release)):

- **`sha256sum -c`,** or `shasum -a 256 -c` on macOS, works the tarball's
  hash out again, and compares it with the one in the file. `OK` means
  that the tarball arrived whole and unaltered.
- **`npm ci --omit=dev`** installs the packages, each in the exact version
  that `package-lock.json` has, and then builds the app, with the logos.
  `npm install` could take others. `--omit=dev` leaves out the packages
  that only the project's developers need: about five of six.
- **`npm start`** starts the app. `npm run desktop-icon` makes an icon.

It needs Linux or macOS, as a checkout does, and no `git`. The archives
named _Source code_ on the release's page are GitHub's own. They have no
hash to verify them by.

## Running From a Checkout

A checkout suits anyone who wants to read or change the code. It needs
`git`, and Linux or macOS. On Windows, use WSL: the script of `npm start`
is written for the shell that Linux and macOS have.

```bash
git clone https://github.com/nottoseethesun/gofurs-del-sol-staking-fun.git
cd gofurs-del-sol-staking-fun
npm install
npm run build
npm start
```

- **`npm install`** installs the dependencies and then runs the build,
  with the logos. It also points git at the project's hooks in
  `.githooks/` (the `prepare` script).
- **`npm run build-and-start`** builds the app and then starts it. It is
  the one to use after a change to the code. It takes the options of both,
  as in `npm run build-and-start -- --port 5050`.
- **`npm run build`** is the build by itself, for a change to the page's
  code or to fetch the logos again. A running app goes on with the page it
  started with, so start it again after a build. A changed setting needs
  no build, and holds from the next start. The one exception is a logo's
  address in `token-logo.json`, which only the build reads.
- **`npm start`** runs `node --import tsx app/staking/server/index.ts`.
  The installed command's launcher is not used. Options go after `--`,
  as in `npm start -- --port 5050`.
- **`npm run desktop-icon`** makes an icon that starts the app from this
  folder ([The Icon](#the-icon)).

[docs/project-commands.md](project-commands.md) lists every script.

## Where Setting Overrides Go

Every setting has a default in `config/defaults/`. A default is never
edited. An override is a file of the same name that holds only what it
changes. It holds for the server, and for every client the server serves.
A person can then change some settings for their own browser, in the app's
**Settings** menu. Where the file goes depends on the install:

- **Installed from npm:** in a folder of your own, named when the app
  starts: `gofurs-del-sol-staking-fun --overrides ~/gofurs-settings`. An
  update replaces the installed app whole, so overrides belong in a
  folder outside it. The icon names no folder.
- **In a checkout:** in `config/overrides/`. Git ignores every file there
  but its README, so an override cannot reach a commit. In the download
  too, and an update there is a new folder: copy the file over.

With `--overrides`, overrides come from that folder only, and
`config/overrides/` is not read. In a checkout, `npm start`,
`npm run build` and `npm run build-and-start` take the option too. A
folder that does not exist, or a folder with no file of a default's name,
changes nothing, and the app says nothing of it. So check the folder's
name when a setting seems not to take. An override that breaks its JSON
Schema stops the start, with a line that names the file and the key.

[docs/configuration.md](configuration.md) describes every setting and has
the rules for merging.
[config/overrides/README.md](../config/overrides/README.md) says how to
override a default.

## Updating and Uninstalling

| What      | Installed from npm (with `sudo` if installed so)                                                            | In a checkout                  | From a GitHub release                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Update    | `npm install --global --allow-scripts=gofurs-del-sol-staking-fun,esbuild gofurs-del-sol-staking-fun@latest` | `git pull`, then `npm install` | Download, verify and install the new version in a new folder. Copy what you need from the old one: `config/overrides/`, `logs/` |
| Uninstall | `npm uninstall --global gofurs-del-sol-staking-fun`                                                         | Delete the project's folder    | Delete the folder                                                                                                               |

An update from npm replaces the app and builds it anew. So it fetches the
logos again, and makes the icon again. It leaves alone what is yours: the
setting overrides, and
[what the app writes](#what-the-app-writes-while-it-runs). An uninstall
removes the package and the command. The icon, those files and the folder
of overrides are yours to delete.

The page keeps four things in the browser's local storage: what you set in
its **Settings** menu, a copy of the final part of the chain's past, for
faster loading, and a copy of the logo of each of the two tokens. An
update that stores one of them in another form passes over the older one.
What you set is then set again, and the past is read from the network once
more. An uninstall leaves all four in the browser. The browser's own
settings remove them, under the data of the site `127.0.0.1`. Before you
uninstall, you can also remove the first two in the app, under _Settings_,
_Clear Local Settings_ and _Settings_, _Stored History_.

`gofurs-del-sol-staking-fun --version` prints the version that is
installed.

## What Needs the Internet

| Step                               | What it reaches                                        | Without it                                                                                             |
| ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Installing or updating             | npm, for the packages; the logos' hosts, for the logos | No install. Without the logos' hosts alone, the app runs without the logos, and amounts show `$gofurs` |
| `npm run build`                    | The logos' hosts                                       | The build succeeds, and keeps a logo saved earlier                                                     |
| `npm run build:page`               | Nothing                                                | It builds the page only                                                                                |
| Starting and running the app       | An rpc endpoint for Solana                             | The app does not start. While it runs, the page says what it cannot read                               |
| Showing amounts in US dollars      | GeckoTerminal                                          | The page shows no dollars, or the last prices with their time. Everything else works                   |
| _Help_, _Check for Updates_        | npm, or GitHub for a copy that runs from source        | The dialog says which of them could not be asked, and why. Everything else works                       |
| Reading the User Manual in the app | Nothing: the app serves it                             | Not applicable                                                                                         |

The page itself comes from the app's server, so opening it on the computer
that runs the server needs no internet. [docs/infra.md](infra.md) names each
outside service and what it receives.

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

## One Copy at a Time

One copy of the app runs at a time, for each account of a computer. A
start that finds a copy running says so, in its window and in the log,
and ends:

`[staking] Gofurs del Sol Staking Fun runs already, at http://127.0.0.1:4747, as process … since …. One copy runs at a time, so this start, process …, ends here.`

- **By the icon,** or with `--open`, the start opens the running copy's
  page before it ends.
- **A copy is found on any port.** The running copy's `running.json` says
  which it has. A start with another `--port` finds it too.
- **A copy that was killed** leaves its `running.json` behind. That stops
  no later start: a start asks whether the app answers at the address.
- **A copy that is still stopping** has given its port up, and works off
  what the page asked it before. A start in that time says so, and waits
  until that copy has ended, 30 seconds at most.
- **A second copy on purpose** needs a folder of its own, by `--data`, and
  a port of its own, by `--port`.

The exit code is 0, since the app runs. It is 1 when the start was to open
the page and no browser opened, and when the running copy gives no answer.
The line then names the process to end.

## When the Page Does Not Open

Look at the window the app was started in, or at
[its log](#what-the-app-writes-while-it-runs). Every line starts with the
time in UTC and then a tag, such as `[staking]`. A start that worked ends
with this line, as shipped, with the app's version in place of `…`:

`[staking] Gofurs del Sol Staking Fun …: open http://127.0.0.1:4747 in your browser. Ctrl+C, or closing this window, stops the app.`

Open exactly the address in that line. When the line is missing, one of
these stands in its place:

| What the line says                                                                                                                                                                   | What it means                                                                                                                                                                     | What to do                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `[staking] the app is not built; run npm run build, then start again`                                                                                                                | `app/staking/dist/main.js` is missing                                                                                                                                             | In a checkout, run `npm run build`. Installed from npm, install again                                     |
| `[staking] Gofurs del Sol Staking Fun runs already, at …`                                                                                                                            | A copy of the app runs                                                                                                                                                            | Open the address in the line                                                                              |
| `[staking] Gofurs del Sol Staking Fun runs already, as process …, but gives no answer at …`                                                                                          | A copy of the app is stuck, or paused                                                                                                                                             | End that process, then start the app again                                                                |
| `[staking] the browser did not open by itself (…). Open … in it yourself.`                                                                                                           | The app runs, and the system opened no browser                                                                                                                                    | Open the address in the line                                                                              |
| `[staking] Cannot listen on http://127.0.0.1:4747: … .`                                                                                                                              | Another program has the port, and it is no copy of the app                                                                                                                        | Stop that program, or start with `--port` and another number                                              |
| `[staking] config …: …`, or `[staking] the override of … is not JSON: …`                                                                                                             | A settings file breaks its JSON Schema, or an override is not JSON. The line names the file, and the key that is wrong or the line and the column where the file stops being JSON | Correct that file in your folder of overrides                                                             |
| `[staking] No rpc endpoint for solana-mainnet answered as a healthy node of that network: tried 3. Check this machine's connection, then the endpoints in config/defaults/rpc.json.` | No rpc endpoint could be reached, or none was healthy                                                                                                                             | Check the internet connection, and start again. The `[rpc]` lines above it say how each endpoint answered |
| A line that ends `Check program, stakePool and mint in config/defaults/staking.json, and any override of them.`                                                                      | The chain does not hold the stake pool that the settings name                                                                                                                     | Check those three settings in your override of `staking.json`                                             |
| `[launcher] the app could not be started: …`                                                                                                                                         | The installed command could not start Node.js for the server                                                                                                                      | Install again                                                                                             |

When the line of a start that worked is there, and the browser still shows
no page, check these:

- **The address.** The app answers to `127.0.0.1` and `localhost` with
  its port, on the computer it runs on. Under any other name it answers
  `This server answers only on this machine.` A browser on another
  computer cannot reach it.
- **The moment.** The page opens while the app is still starting. It then
  says: "The app is still starting. It goes on by itself once it is ready."
- **A stopped app.** A page that was open when the app stopped says: "The
  app's server is not answering. If you run it on this computer, check
  that the terminal window it runs in is still open, and start the app
  again if it is not. Then try again." Reload the page once the app runs.
- **The wallet.** The page opens without a wallet. To connect one, the
  browser needs a wallet extension that follows the Wallet Standard.

The User Manual has a Troubleshooting section for what the page itself
reports. In the app it is under **Help**.

## Trying an Install in a New Container

`npm run test-install` installs the app as the README says, from npm, from
a release's download and from source, on three stock Linux systems, each
time in a brand-new container, and checks that it works there. It is for
this project's developers, and is described in
[docs/test-details.md](test-details.md#the-install-test).

It needs LXD, which runs containers that act like whole computers. On
Ubuntu and its relatives:

```bash
sudo snap install lxd
sudo lxd init --auto
sudo usermod --append --groups lxd "$USER"
```

Then sign out and in again, so that the group counts. An account in the
group `lxd` can make itself the computer's administrator, so add only one
that you would trust with `sudo`. `lxc list` then answers without an
error.

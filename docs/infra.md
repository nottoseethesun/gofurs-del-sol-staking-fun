# What Runs Where

Gofurs del Sol Staking Fun is a web app for the GOFURS staking pool on
Solana's main network, easily either self-hosted, or alternatively,
hosted on the Internet as a public app. This document says what runs,
where it runs, which outside services it reaches, and what leaves the
computer.

The project has no server of its own on the internet. The app is one
process on the computer of whoever runs it, and a client in each web
browser that opens it. The process merely serves the same exact content to
each client. It reaches these kinds of outside service while it runs: rpc
endpoints, the providers of the chain's past, a price service, and npm or
GitHub when a person asks for updates. An install reaches one more kind,
once: the hosts of the tokens' logos. GitHub also holds the project's
code, checks it, and publishes its documents and its releases.

[docs/architecture.md](architecture.md) describes the parts of the app,
and [docs/security.md](security.md) its defenses.

---

## Table of Contents

- [The One Local Process](#the-one-local-process)
- [The Rpc Endpoints](#the-rpc-endpoints)
  - [The Limits and the Pacing](#the-limits-and-the-pacing)
  - [The Failover Rule](#the-failover-rule)
  - [Adding a Private Endpoint](#adding-a-private-endpoint)
- [The Providers of the Chain's Past](#the-providers-of-the-chains-past)
- [The Price Source](#the-price-source)
- [The Question for Updates](#the-question-for-updates)
- [The Logos' Hosts](#the-logos-hosts)
- [Installation Infrastructure](#installation-infrastructure)
  - [Install Scripts and npm's Warnings](#install-scripts-and-npms-warnings)
  - [PowerShell Scripts on Windows](#powershell-scripts-on-windows)
- [What GitHub Does](#what-github-does)
- [What Leaves the Computer](#what-leaves-the-computer)

---

## The One Local Process

The app is one Node.js process: the server, `app/staking/server/index.ts`.
Started through the installed command, `gofurs-del-sol-staking-fun`, through
the icon on the desktop, or in a checkout by `npm run build-and-start`, it is
two: the program that starts the server waits for it. In the last case that
program also watches the source of the page, and builds the page again at each
change ([The Watch](engineering.md#the-watch)). One copy of the app runs at a
time. A second start finds the first, says so in the log, and ends
([One Copy at a Time](architecture.md#one-copy-at-a-time)).

- **What it listens on.** The server listens on `127.0.0.1`, port 4747,
  as shipped (`config/defaults/server.json`). `127.0.0.1` is the
  loopback address, which only programs on the same computer can reach.
  The option `--port` replaces the port for one run. The settings file
  accepts three hosts and no other: `127.0.0.1`, `::1` and `localhost`.
  So no setting can put the app on a network.
- **What it serves.** One page, its script and stylesheet, the User
  Manual, the Disclosure, and the page's API
  ([The API Layer](architecture.md#the-api-layer)).
- **What it keeps.** The app has no database. What it has read of the
  chain is in memory, and is gone when the process stops. It keeps three
  files, which only the account that runs it can read: the record of the
  copy that runs (`running.json`), the log, and the error log.
  [The installation notes](installation-notes.md#what-the-app-writes-while-it-runs)
  say where each one is.
- **What the browser keeps.** The app has no account of anyone, so what it
  keeps for a person is in their own browser. The page stores four things
  in the browser's local storage: what the person set in the Settings menu
  ([How the Settings Reach a Client](architecture.md#how-the-settings-reach-a-client)),
  a copy of the final part of the chain's past, so that the next visit
  reads only what is new ([The Kept Past](architecture.md#the-kept-past)),
  and a copy of the logo of each of the two tokens. All four stay in the
  browser's own files on the person's computer, under the app's address,
  until the person or the browser deletes them. The browser's cache also
  keeps the app's script, stylesheet and images, as it does for any
  website.
- **What it starts.** One worker thread, which names the Sea Creature
  sizes. Started by the icon, or with `--open`, it has the system open the
  app's page in the default browser. It leaves no other process behind, no
  timer that outlives it, and no service that starts with the computer.
- **How it stops.** Ctrl+C in its window, closing that window, or a
  SIGTERM from another program ([Shutdown](architecture.md#shutdown)).
- **Hosted on the Internet,** it is the same process, on a server, with a
  web server of the host's own in front of it
  ([What a Public Host Adds](architecture.md#what-a-public-host-adds)).
  One process serves everyone. What grows with the visitors is the
  traffic, the app's own and that of the rpc endpoints. A browser loads
  the app's script, stylesheet and images once for each version of them
  ([The Files the Server Serves](architecture.md#the-files-the-server-serves)).
  The README's [Hosting](../README.md#hosting) says how to set it up.

## The Rpc Endpoints

An rpc endpoint is a server of an outside party that answers questions
about Solana and takes transactions for it, over https. The app reads
the chain and sends every transaction through one. Which one answers is
decided by the Rpc Decider (`lib/rpc/`), this project's module that
every rpc call passes through.

`endpoints` in `config/defaults/rpc.json` ships three for Solana's main
network, in failover order. A person can set another order in the app, under
_Settings_, then _Network Connection_, which holds for their browser alone:

| Order | Name                         | Address                             | What it does not serve                          |
| ----- | ---------------------------- | ----------------------------------- | ----------------------------------------------- |
| 1     | Solana Foundation public rpc | `https://api.mainnet.solana.com`    | Nothing is listed                               |
| 2     | PublicNode                   | `https://solana-rpc.publicnode.com` | `getProgramAccounts`, `getTokenLargestAccounts` |
| 3     | Pocket Network               | `https://solana.api.pocket.network` | `getProgramAccounts`, `getTokenLargestAccounts` |

None of these addresses carries an API key. The methods listed for the
second and the third are their `unservedMethods`: a request for one of them
goes to the first endpoint in the list that serves it, whichever endpoint
is in use. The Stats section needs `getProgramAccounts`. So as shipped,
that part of the page is always read from the first endpoint. While it does
not answer, the Stats section cannot be read, and the rest of the app works
from the next one.

The chain's past is not asked of these. It has a list of its own:
[The Providers of the Chain's Past](#the-providers-of-the-chains-past).

### The Limits and the Pacing

The Rpc Decider keeps under each endpoint's published limits by pacing
its own requests. The limits as shipped, under `solana-mainnet` and
`rateLimits` in `rpc.json`:

| Limit                   | As shipped                | What it bounds                              |
| ----------------------- | ------------------------- | ------------------------------------------- |
| `shortBurst`            | 40 requests in 10 seconds | Every request to one endpoint               |
| `heavyMethods`          | 8 requests in 10 seconds  | The requests for a method in `heavyMethods` |
| `concurrentConnections` | 8                         | The requests under way at once              |

The heavy methods as shipped are `sendTransaction`, `simulateTransaction`,
`getProgramAccounts`, `getSignaturesForAddress` and `getTransaction`. The
decider stays `pacingMarginPercent` under each limit: 10 as shipped. So it
leaves about 278 milliseconds between two requests to an endpoint, about
1,389 milliseconds between two heavy ones, and has at most 7 under way at
once. The requests of a transaction go ahead of the others that wait
(`urgentMethods`), since it can land for about a minute only. One request
may take `timeoutMs`: 20,000 milliseconds as shipped.

An endpoint may carry `rateLimits` of its own in `rpc.json`. Without
them it is paced by the network's.

### The Failover Rule

The first endpoint in the list is the one preferred. When the app starts,
it checks every endpoint and uses the first healthy one, and it does not
start when none is healthy. It leaves an endpoint when at least
`ratePercentage` of the requests to it failed within
`rateDurationMinutes`: 50 percent within 5 minutes as shipped. It also
leaves one that asks to be left alone for longer than
`maxRateLimitPenaltyMs`: a minute as shipped. It checks the next
endpoint's health before it moves, stays there for `stickyMinutes` (60 as
shipped), and then returns to the first endpoint once that one passes its
health check. When every endpoint fails, it holds every request for
`allEndpointsDownPauseMinutes` (1 as shipped) and starts over from the
first endpoint.

An endpoint is healthy when it serves the right network, says it is
healthy, and is within `maxSlotLag` slots of the newest slot the app has
seen: 150 as shipped. One whose slot has stood still for a minute is not.
These settings are under `failover` and `health` in `rpc.json`, and
[The Rpc Decider](engineering.md#the-rpc-decider) has the rules in full.
The page shows the endpoints and their state under **Settings**, then
**Network Connection**.

### Adding a Private Endpoint

A private endpoint is one a person rents or runs, and its URL usually
carries an API key. Such a URL never goes into `config/defaults/`, which
git tracks. It goes into an override: a file named `rpc.json` that
holds only what it changes.

1. **Choose the folder.** With the app installed from npm, the folder is
   one of the person's own, named when the app starts:
   `gofurs-del-sol-staking-fun --overrides ~/gofurs-settings`. In a
   checkout, or in the download of a release, the folder is
   `config/overrides/`. Git ignores every file there but its README, so
   the key cannot reach a commit.
2. **List every endpoint.** A list in an override replaces the default's
   list whole. So the file names every endpoint to use under
   `solana-mainnet`, in failover order, the private one first. The
   network's `rateLimits` may be left out, and the shipped limits then
   stay. [docs/configuration.md](configuration.md) has such a file in
   full.
3. **List what it does not serve.** An endpoint that refuses a method
   names it under `unservedMethods`.
4. **Start the app.** A file that breaks its JSON Schema is named with
   its key, and the app does not start. `rpc.json` takes at most 10
   endpoints for a network, and each address must start with `https://`.

The icon on the desktop starts the app without options. So an installed app
finds the folder of step 1 only when it is started from a terminal.

The key stays on the computer. The log, every error and the page name an
endpoint by its `name`, never by its address.
[config/overrides/README.md](../config/overrides/README.md) has the
rules for overrides.

## The Providers of the Chain's Past

What a stake was paid, which stakes are over, and what happened in the pool
each day is only in past transactions. Few rpc endpoints keep them all, and
of those that need no key, Solana's own is the only one. So the reads of the
past have a list of their own, `historyEndpoints` in
`config/defaults/rpc.json`:

| Order | Name                         | What it needs                                            |
| ----- | ---------------------------- | -------------------------------------------------------- |
| 1     | Solana Foundation public rpc | Nothing                                                  |
| 2     | Helius                       | The person's own key, which its website gives at no cost |
| 3     | Alchemy                      | The person's own key, which its website gives at no cost |

- **A person changes the list in the app,** under **Settings**, then
  **History Providers**: they set a key, add a provider by its address,
  remove one, and choose which comes first. Their browser keeps that list,
  and sends it along with each request that reads the past. It holds for
  them alone, the app's server has it only until that request is over, and it
  is never in `config/`.
- **A provider without its key is passed over.** So until a key is set, the
  list as shipped has one provider in use.
- **It fails over by the same rule** as [the rpc endpoints](#the-failover-rule).
  Beside the checks there, a provider must hold the pool's first
  transaction. One that keeps only the last days of the chain fails that
  check, and is never used.
- **It is paced apart from the rpc endpoints.** Helius is asked at most 10
  times a second, and Alchemy 7 times, less the same margin. Those are the
  rates that their free plans allow. A plan goes with its key, so each person's
  list has that pace to itself. The first provider in the table needs no key,
  and has one pace for all lists together.

## The Price Source

Prices in US dollars come from GeckoTerminal, an outside party's price
service for tokens that trade in pools on a chain. The server asks it
through `crypto-price-fetchers`, an npm package that is another of the
owner's projects, and it uses no API key.

The server asks for the pools of two tokens, the staked token and
wrapped SOL, and for the newest one-minute candle of up to `poolsTried`
pools for each: 3 as shipped. It keeps what it was told for as long as the
person set under **Settings**, then **USD Price Updates**: 5 minutes, 10
minutes or an hour. Where nothing is set, it is `updateMinutes` in
`config/defaults/prices.json`: 10 as shipped. It asks again only when a page
asks for figures and the kept prices are older than that. All clients share
the prices. A token that could not
be priced keeps the price it had, with the time that price is from, and
no other part of the app waits for a price.

## The Question for Updates

The app asks for its latest version when a person opens **Help**, then
**Check for Updates**, and at no other time. The question is one request,
to an address in `config/defaults/updates.json`. A copy that npm installed
asks npm's registry (`latestPackage`). A copy that came from GitHub, as
source or as a release's download, asks GitHub (`latestRelease`). The
request says nothing of the person, and does not name the version that
runs. The app compares the version it is told with its own, and shows how
to install a newer one. It never downloads or installs one. An answer is
kept for `cacheMinutes`: 5 as shipped.

## The Logos' Hosts

Each install of the app fetches two PNG images, from the addresses in
`config/defaults/token-logo.json`:

- **The coin's logo** (`url`). As shipped the address is
  `https://cdn.dexscreener.com/tokens/solana/{address}.png?size=lg&format=png`,
  with the token's mint in place of `{address}`: a picture of 256 by 256
  pixels from DEX Screener, an outside party's website of prices.
- **The staking token's logo** (`stakingTokenUrl`). It is the picture that
  the token's own metadata on the chain leads to. Its file has over a
  megabyte. So the app asks [wsrv.nl](https://wsrv.nl/) for it, a public
  service that sends an image in another size: 128 by 128 pixels, as
  shipped. wsrv.nl gets the picture from its own host, which so learns
  nothing of the person's computer.

Two commands alone ask those hosts: the app's install script, and
`npm run build`. Each makes one request for each logo, and saves the
images in `app/staking/dist/`, as `token-logo.png` and
`staking-token-logo.png`. The running app serves the saved files and never
fetches an image, and each browser stores a copy of them. The files are
not in git and not in the npm package: each computer fetches its own. When
a logo cannot be fetched, the command says why and still succeeds. A
browser that stored a copy earlier shows that one. Any other shows no logo
in the top row, and writes `$gofurs` (`text` in the same file) in front of
each amount of the coin. An amount of the staking token has `$sGOFURS`
after it, with the logo or without.

## Installation Infrastructure

The app has two sides:

- **The client side** runs in the browser. It is built: its source files
  become one script and one page.
- **The server side** runs on the computer where the app is installed. It
  is not built. It runs straight from its TypeScript, with a tool named
  `tsx`, and `tsx` needs another tool, `esbuild`. So every install of the
  app has both tools.

Who builds the client side depends on the way to install the app:

- **From npm, or from a GitHub release: GitHub builds it,** once, when the
  release is published. The package on npm and the release's download both
  hold the built files.
- **From source: the person's own computer builds it,** at the end of the
  install.

Every install ends with the app's own install script. It fetches the logos
of the two tokens from [their hosts](#the-logos-hosts), since the project
does not redistribute them. For an install from npm it also makes the
icon.

The README's [Install](../README.md#install) has the commands, and
[docs/installation-notes.md](installation-notes.md) explains what they do.

### Install Scripts and npm's Warnings

An install script is a command that npm runs when it installs a package.
npm 12 and newer run one only if it is allowed, and warn of each one that
is not. For an install from npm, that concerns three packages:

| Package                                      | Its install script                                                                                      | What npm does                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `gofurs-del-sol-staking-fun`, the app itself | Fetches the logos, and makes the icon                                                                   | Runs it, since the install command allows it                                   |
| `esbuild`, which the server side needs       | Sets up `esbuild`                                                                                       | Runs it, since the install command allows it                                   |
| `fsevents`, which comes with `tsx` on macOS  | It has none, but npm's registry [says that it has one](https://github.com/fsevents/fsevents/issues/410) | Warns of it, on macOS alone. That is a false alarm, and there is nothing to do |

The install command allows the first two with
`--allow-scripts=gofurs-del-sol-staking-fun,esbuild`.

An install from a GitHub release, or from source, shows no such warning.
There npm goes by the field `allowScripts` in the app's `package.json`.

`tests/update-commands.test.ts` fails when the app gets another package
that has an install script.

### PowerShell Scripts on Windows

npm starts each command through a small file in a folder on `PATH`. For
`npm` itself, Node.js's installer puts them in `C:\Program Files\nodejs\`.
For the app, a global install puts them in `%APPDATA%\npm\`. Each command
has three:

| File                                        | What runs it                               |
| ------------------------------------------- | ------------------------------------------ |
| `npm`, `gofurs-del-sol-staking-fun`         | A Unix shell for Windows, such as Git Bash |
| `npm.cmd`, `gofurs-del-sol-staking-fun.cmd` | Command Prompt                             |
| `npm.ps1`, `gofurs-del-sol-staking-fun.ps1` | PowerShell                                 |

When a person types the bare name in PowerShell, PowerShell runs the
`.ps1` one. Whether it may is up to its execution policy:

- **Windows PowerShell 5.1**, which Terminal opens as Windows comes, has the
  policy `Restricted` on a Windows that is not a server. It runs no script
  at all. A computer that an organization manages may have `AllSigned`
  instead, which runs only a script with a digital signature. npm's `.ps1`
  files have none. Either way the command fails, and PowerShell says
  `npm.ps1 cannot be loaded`, then why.
- **PowerShell 7** (`pwsh`) keeps a policy of its own, apart from that of
  Windows PowerShell 5.1. On Windows it is `RemoteSigned`, which runs a
  script made on the computer, as npm's are.

`Get-ExecutionPolicy -List`, in each, shows the policy at each scope. The
first scope that is not `Undefined` holds.

A `.cmd` file is no script of PowerShell's, so no execution policy covers
it, and it runs in every shell of Windows. That is why the README gives
each Windows command with `npm.cmd`, and starts the app from a terminal
with `gofurs-del-sol-staking-fun.cmd`. The icon on the desktop runs no
script either: it starts `node.exe` with the app's `launcher.js`. So it
starts the app under any policy. _Check for Updates_ in the app shows its
commands for the system that the app runs on: on Windows, with `npm.cmd`.

A person who wants to type the bare names has three other ways:

- **Command Prompt.** It runs the `.cmd` file for a bare name, and knows no
  execution policy.
- **PowerShell 7 as Terminal's shell.** Install it, then choose it as the
  default profile in Terminal's settings.
- **The policy `RemoteSigned` for one's own account, in Windows PowerShell
  5.1.** `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` sets it. It
  runs a script made on the computer, and one that came from the internet
  only if it has a signature. It changes nothing for another account. A
  policy that an organization sets through Group Policy, at the scope
  `MachinePolicy` or `UserPolicy`, takes precedence over it. Where the
  organization chose `AllSigned` on purpose, the `.cmd` files are the way
  that keeps to its choice.

## What GitHub Does

The project's repository is on GitHub. A GitHub Actions workflow is a
file that tells GitHub what to run, and when. Five of them run there,
each a file in `.github/workflows/`:

| Workflow             | When it runs                                                                                                                     | What it does                                                                                                                                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`             | On a pull request to `main`, on a push to `main`, and when started by hand                                                       | Two jobs, side by side, on Node 26. One installs zizmor and actionlint, then runs `npm run check:ci`, the gate without the optional Spin models. The other installs LXD, then runs [the install test](test-details.md#the-install-test) on Ubuntu                                                                    |
| `install-test.yml`   | When started by hand                                                                                                             | Runs [the install test](test-details.md#the-install-test) on Red Hat's two systems, side by side, each on a runner of its own                                                                                                                                                                                        |
| `security-audit.yml` | On a pull request to `main`, on a push to `main`, and when started by hand                                                       | Runs the dependency audit, the security lint, the secret scan and the Solana key scan, each as a job of its own                                                                                                                                                                                                      |
| `pages.yml`          | When one of the site's files, the script that builds the site or the workflow itself changes on `main`, and when started by hand | Builds the site with `npm run build:pages` and publishes it on GitHub Pages: the User Manual and the Disclosure, from the same files the app serves, and the Gallery                                                                                                                                                 |
| `publish.yml`        | When a GitHub release is published                                                                                               | Three jobs. The first checks that the release's tag is the version in `package.json`, and runs `npm run check:ci`. After it, one stages the package on npm with provenance, and the owner approves the staged release. The other adds the download to the release on GitHub: the tarball, and the file with its hash |

- **Every workflow** installs with `npm ci --ignore-scripts`. So on the
  runner itself no dependency's install script runs, and no logo is
  fetched.
- **The install test** also installs the app as a person would, inside
  containers of its own on the runner. It asks the Snap Store for LXD, and
  in the containers the system's makers, NodeSource, npm and the rpc
  endpoints. So it can also fail when one of them does not answer. The
  installed app asks the logos' hosts and the price service too, and works
  without them. Ubuntu is tried for each pull request, and Red Hat's two
  systems on request
  ([The Operating Systems](architecture.md#the-operating-systems)).
- **The Spin models,** the project's checks of concurrent work
  ([spec/README.md](../spec/README.md)), run on the developer's computer
  only. No workflow runs them, since a free runner has too little RAM.
- **GitHub Pages** serves the User Manual at
  <https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/user-manual.html>,
  the Disclosure at
  <https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/disclosure.html>,
  and the Gallery, a page of screenshots of the app, at
  <https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/gallery.html>.
  A running app serves the first two itself, so it does not need the site.
- **The Sponsor button** on the project's page leads to the README's
  [Donations](../README.md#donations), which shows the project's address on
  Solana. `.github/FUNDING.yml` holds that link, since GitHub takes the
  addresses of web pages there, and no address of a wallet.
- **npm** holds the released package, `gofurs-del-sol-staking-fun`, and
  each **GitHub release** the same version as a tarball, with the file of
  its hash.

[docs/claude/CLAUDE-CI.md](claude/CLAUDE-CI.md) describes the gate and
the workflows.

## What Leaves the Computer

The app sends nothing about the person to the project or its owner. The
project runs no server that an app could report to. The page itself can
send requests to its own server only: its Content Security Policy admits
no other address. Where someone else hosts the app, that server is theirs,
and it sees what the page sends: the person's IP address, their wallet's
address, their transactions, and the keys to history providers that they
set.

What leaves the computer that the server runs on goes to the outside
services, and each sees that computer's IP address, as any server sees the
address of what asks it.

| Who receives it                                                                                                                                                          | What they receive                                                                                                                                                       | When                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The rpc endpoint in use                                                                                                                                                  | The IP address. The addresses the app reads: the stake pool's accounts and, once a wallet is connected, that wallet's address and its accounts. Each signed transaction | While the app runs                                                                          |
| The provider of the chain's past in use                                                                                                                                  | The IP address. The address of the stake pool, the accounts of a connected wallet's stakes, and the transactions read. The person's key, where the provider needs one   | When the Stats section or a wallet's past stakes are read, or a calendar file is made       |
| GeckoTerminal                                                                                                                                                            | The IP address, and the addresses of the two tokens priced. No wallet's address                                                                                         | While the app runs: a round of requests when the kept prices are older than the time chosen |
| npm, or GitHub for a copy that came from there                                                                                                                           | The IP address                                                                                                                                                          | When the person opens **Check for Updates**                                                 |
| The coin logo's host                                                                                                                                                     | The IP address, and the token's mint in the address asked for                                                                                                           | Once, at an install, and at each `npm run build`                                            |
| wsrv.nl, for the staking token's logo                                                                                                                                    | The IP address, and the address of the picture                                                                                                                          | Once, at an install, and at each `npm run build`                                            |
| The block explorer, the site of the Buy link, that of the logo's link, the page where a provider gives its keys, and GitHub, for **Feedback** and the links of **About** | What a browser sends to any site, and the address or the transaction that an explorer's link names                                                                      | Only when the person follows a link                                                         |

- **A private key never leaves the wallet.** The app has none to send.
- **What the browser keeps goes to the app's server alone.** The page sends
  it what the person set, and its stored copy of the chain's past. The
  server writes neither down.
- **The logs stay on the server's computer.** The app sends them to no one.
- **A connected wallet's address** reaches the rpc endpoint, because
  reading a wallet's balances and stakes means asking for its accounts.
  The provider of the past learns the accounts of its stakes, whose
  transactions name the wallet.
  Before a wallet is connected, nothing the app asks for names the
  person's wallet.
- **A signed transaction** is public once it is sent: the chain records
  it.
- **Installing the app** downloads its packages from npm, as any install
  from npm does ([docs/installation-notes.md](installation-notes.md)).

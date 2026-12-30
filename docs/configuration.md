# Configuration

Nothing needs to be configured: Gofurs del Sol Staking Fun works as it is
installed. This document is for whoever runs the app and wants to change
something. It says where a setting is changed, what happens when a file is
wrong, and what every setting means. The README's
[Configure](../README.md#configure) shows the most common changes in short.

A setting's value can come from three places. Each takes precedence over the one
before it:

1. **The shipped default**, a value in a JSON file under `config/defaults/`, one
   file for each concern.
2. **An override by whoever runs the app**: a file of the same name, in a folder
   of their own, that holds only what changes
   ([Overriding a Default](#overriding-a-default)). It holds for every client
   that the server serves.
3. **What a person sets in the app itself**, in its **Settings** menu: how often
   the prices in US dollars are updated, the order of the rpc endpoints, and the
   providers of the chain's past. Their own browser keeps it, and it holds for
   them alone ([What a Person Sets in the App](#what-a-person-sets-in-the-app)).

Three programs read the files. The app reads them once, when it starts, so a
change takes effect at the next start. The build (`npm run build`) checks every
file before it builds the client, and fetches the tokens' logos as
[token-logo.json](#token-logojson) says. So a new address for a logo takes a
build to have an effect. Nothing else does. `npm run spec`, the check of the
concurrency models ([spec/README.md](../spec/README.md)), reads `spin.json`
alone.

Each file has a JSON Schema, a description of the keys a file takes and of the
values each key takes. Ajv, a JSON Schema validator from the npm registry,
checks each file against its schema as the file is read. The schemas are this
project's code, in `lib/config/`.

---

## Table of Contents

- [Layout](#layout)
- [Overriding a Default](#overriding-a-default)
- [Merge Rules](#merge-rules)
- [When a File Is Wrong](#when-a-file-is-wrong)
- [How a Setting Reaches a Client](#how-a-setting-reaches-a-client)
- [What a Person Sets in the App](#what-a-person-sets-in-the-app)
- [Files](#files)
  - [calendar.json](#calendarjson)
  - [chains.json](#chainsjson)
  - [donation.json](#donationjson)
  - [explorers.json](#explorersjson)
  - [history.json](#historyjson)
  - [logging.json](#loggingjson)
  - [page.json](#pagejson)
  - [prices.json](#pricesjson)
  - [rpc.json](#rpcjson)
  - [server.json](#serverjson)
  - [spin.json](#spinjson)
  - [staking.json](#stakingjson)
  - [stats.json](#statsjson)
  - [token-logo.json](#token-logojson)
  - [transactions.json](#transactionsjson)
  - [updates.json](#updatesjson)

---

## Layout

```text
config/
  README.md       what the folder holds
  defaults/       the shipped settings: 16 JSON files, which git tracks
  overrides/      one machine's overrides, in a checkout: git ignores them
    README.md     the one file there that git tracks
```

A default is never edited: an update of the app replaces `defaults/`. A key that
begins with `_`, such as `_about`, is a comment, and each default documents its
own settings there. `.gitignore` leaves out everything in `config/` but
`defaults/` and the two documents, since an override may hold an rpc endpoint's
URL with an api key in it. A file's name is small letters, digits, `-` and `_`,
then `.json`. `lib/config/read-config.ts` refuses any other name, so no path
leaves the two folders.

## Overriding a Default

An override is a file with the name of a default, holding only the keys that
change. The app reads it at its next start, and it then holds for every client.
Where it goes depends on how the app was installed:

- **Installed from npm:** in a folder of the person's own, named when the app
  starts: `gofurs-del-sol-staking-fun --overrides ~/gofurs-settings`. An update
  replaces the installed package whole, so an override kept inside it would be
  lost. The icon on the desktop starts the app without options, so start the app
  from a terminal to use such a folder.
- **A checkout of the source, or the download of a release:** in
  `config/overrides/`, which the app reads when `--overrides` is not given.

With `--overrides <folder>`, that folder takes the place of `config/overrides/`:
the app reads overrides from one folder. A folder that is not there, or that
holds no file of a default's name, changes nothing, and the app starts with the
shipped settings without a word. The build takes the option too, as
`npm run build -- --overrides <folder>`, and `npm run build-and-start` hands it
to both. `npm run spec` reads `config/overrides/` only.

**To change the port**, write `server.json` in the overrides folder:

```json
{ "port": 5050 }
```

The app then listens at `http://127.0.0.1:5050`. The `host` is not in the
override, so it keeps its shipped value. For one run, `--port 5050` does the
same without a file, and replaces what the files say. It takes a number from
1024 to 65535.

**To add a private rpc endpoint**, write `rpc.json` there, with that endpoint
first and a public one behind it:

```json
{
  "solana-mainnet": {
    "endpoints": [
      { "name": "My endpoint", "http": "https://example.invalid/my-api-key" },
      {
        "name": "Solana Foundation public rpc",
        "http": "https://api.mainnet.solana.com"
      }
    ]
  }
}
```

`endpoints` is an array, so it replaces the shipped list whole: list every
endpoint the app may use, in failover order. A person can set another order in
the app, under **Settings**, then **Network Connection**. An endpoint that their
order does not name yet comes after the others in it. `rateLimits` is not in the
override, so the network's shipped limits stay, and each endpoint is paced by
them. An endpoint with limits of its own takes a `rateLimits` beside its `name`.
The log and the app call an endpoint by its `name`, which has 300 characters at
most. Its URL can hold your key, so it is never shown, and no client is ever
sent it.

These endpoints answer everything but the chain's past. A provider of the past
needs no override: it is added in the app, under **Settings**, then **History
Providers**.

## Merge Rules

`loadConfigFile` in [lib/config/load.ts](../lib/config/load.ts) reads a
default, then its override, and merges the two with `deepMerge`:

1. **Keys that begin with `_` are comments.** `stripDocKeys` drops them from
   both files, at every depth, before the merge. So an override may carry a
   note of its own, such as `"_why": "…"`.
2. **Objects merge key by key**, at every depth. The override's keys win, and
   every key it leaves out keeps the default's value.
3. **An array replaces the default's array whole.** Nothing is added to a list,
   and nothing is taken out of one.
4. **A plain value replaces the default's**: a number, a text, `true` or
   `false`. So does `null`, where the file's schema takes it. That is in an rpc
   `rateLimits` alone, where `null` for `sustained`, `heavyMethods` or
   `concurrentConnections` means no such cap.

The merged file is then checked against its schema, and frozen, so no part of
the app can change a setting under another. For example, the override
`{ "failover": { "stickyMinutes": 30 } }` of `rpc.json` changes that one value.
The three other keys of `failover`, and the rest of the file, stay as shipped.

## When a File Is Wrong

A wrong file stops the program that reads it. No program falls back to the
default: a silent fallback could send requests to a public rpc endpoint where
the person meant a private one. The schemas are strict. A file must hold every
key its schema names, but those marked optional under [Files](#files), and no
other key. Each value must be of its type and within its range. The first
problem found is the one reported:

| What is wrong                         | The message                                                                             |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| A value outside its range or type     | `config server.json: "port" must be a whole number from 1 to 65535`                     |
| A key the file does not take          | `config server.json: the file has a key it does not take: prot`                         |
| An override that is not JSON          | `the override of server.json is not JSON: look at line 3, column 14, or just before it` |
| An override that is not a JSON object | `the override of server.json must hold a JSON object`                                   |
| A default that is not there           | `config/defaults/server.json is missing`                                                |

A message names a default by its path, and an override as
`the override of <file>`, since its folder is the person's own choice. A
value's message names the file and the key, whichever of the two files the
value came from.

- **The app** loads every file but `spin.json` as it starts. At the first
  problem it writes one line to its window and to its logs, such as
  `[staking] ERROR config server.json: "port" must be a whole number from 1 to 65535`.
  It opens no port, asks the network nothing, and exits with code 1. A wrong
  `logging.json` is told in the window alone, since that file says where the
  logs are.
- **The build** checks every JSON file under `config/`, at any depth
  (`checkConfigTree` in `lib/config/file-schemas.ts`), each default with the
  override in `config/overrides/` merged. It logs each problem as
  `[build] <message>`, then
  `[build] nothing is built: fix the config above, then build again`, and exits
  with code 1. A JSON file that no program reads is a
  problem too:
  `config/<path> overrides no file in config/defaults/, so nothing reads it`,
  or `config/<path> has no JSON Schema`.

## How a Setting Reaches a Client

The server serves the app to a client: the part of the app that runs in a web
browser. One server serves any number of them, and each gets the same initial
settings:

1. **The build** puts the settings that the client uses into the client, from
   the files here.
2. **The server** puts its own in their place as it serves the client. So an
   override that the build did not know needs no other build.
3. **The browser** has the last word. What a person set in the app takes
   precedence over what the server sent.

The client is sent only the settings that `lib/config/client-settings.ts`
names, since whoever opens the app can read them. The addresses in `rpc.json`
are never among them: one in an override can hold a key.

## What a Person Sets in the App

The app's **Settings** menu sets three things:

- **USD Price Updates**: how often the prices in US dollars are updated.
- **Network Connection**: the order in which the app asks the network's rpc
  endpoints.
- **History Providers**: the providers of the chain's past, in the person's
  order, with their keys and with those that they added.

The browser keeps them, in its `localStorage`, under the app's address. So they
hold for that person in that browser alone, and take effect at once.

- **They come before the files here.** What was never set in the app is taken
  from `prices.json` and `rpc.json`. What the files no longer offer is passed
  over: a frequency that is no longer among `updateChoices`, or an endpoint or a
  provider that `rpc.json` no longer lists.
- **They are checked as the files here are,** by the client as it reads them,
  and by the server in each request that brings them along. What does not fit
  counts as nothing set.
- **Settings, Clear Local Settings removes them,** and the settings that the
  server sends hold again.
- **The server writes none of them down.** A key goes to its own provider alone.

## Files

`LAYERED_FILE_SCHEMAS` in `lib/config/file-schemas.ts` names the schema of each
of the 16 files. In the tables below, **Shipped** is the value in
`config/defaults/`, and **Allowed** is what the schema takes. A range includes
both of its ends, and its numbers are whole. Every key is required in the merged
file unless its row says optional.

| File                                   | What it sets                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| [calendar.json](#calendarjson)         | When a calendar's reminder is set before a stake unlocks                              |
| [chains.json](#chainsjson)             | The networks, and how a wallet and the price service name them                        |
| [donation.json](#donationjson)         | The address that the Donate dialog shows                                              |
| [explorers.json](#explorersjson)       | The block explorer the app links to                                                   |
| [history.json](#historyjson)           | How far back the past is read, and how much of it a browser keeps                     |
| [logging.json](#loggingjson)           | Whether the log is kept in a file, the two logs' names, and how large each may grow   |
| [page.json](#pagejson)                 | How often the pool is read again, the lock-ups offered, and how long the app waits    |
| [prices.json](#pricesjson)             | How the prices in US dollars are asked for, and how old a price may be                |
| [rpc.json](#rpcjson)                   | The rpc endpoints and the providers of the chain's past, their order and their pacing |
| [server.json](#serverjson)             | The port the app listens on                                                           |
| [spin.json](#spinjson)                 | How much memory the concurrency checks may use                                        |
| [staking.json](#stakingjson)           | The staking pool, its tokens, and the links to buy the token and to its pool          |
| [stats.json](#statsjson)               | How the Stats section is cut, how much it lists, and how long it is kept              |
| [token-logo.json](#token-logojson)     | Where the tokens' logos are fetched from, and the text used without the coin's        |
| [transactions.json](#transactionsjson) | How a transaction is budgeted, sent and followed                                      |
| [updates.json](#updatesjson)           | Where the app looks for a newer version of itself                                     |

### calendar.json

The calendar files of a wallet's unlock dates, which the app offers below the
stakes.

| Setting               | Meaning                                                       | Shipped | Allowed    |
| --------------------- | ------------------------------------------------------------- | ------- | ---------- |
| `reminderHoursBefore` | How long before a stake unlocks its reminder is set, in hours | `24`    | 1 to 720   |
| `eventMinutes`        | How long each calendar entry lasts, in minutes                | `30`    | 5 to 1,440 |

### chains.json

The networks, by the name every other file calls them. Each key is a network,
and the shipped one is `solana-mainnet`.

| Setting                | Meaning                                                                                     | Shipped                                        | Allowed                           |
| ---------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------- |
| `label`                | What the app calls the network                                                              | `Solana Mainnet`                               | Text, not empty                   |
| `blockchain`           | The blockchain's own name, as a calendar note gives it                                      | `Solana`                                       | Text, not empty                   |
| `genesisHash`          | The hash that tells the network apart. An rpc endpoint that answers with another is refused | `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` | base58, 32 bytes                  |
| `walletChain`          | What a browser wallet calls the network: the Wallet Standard's chain id                     | `solana:mainnet`                               | `solana:`, then small letters     |
| `geckoTerminalNetwork` | What the price service GeckoTerminal calls the network                                      | `solana`                                       | Small letters, digits and hyphens |

### donation.json

What the app's Donate dialog shows, under **Help**, then **Donate**.

| Setting   | Meaning                                                                                                      | Shipped                                 | Allowed          |
| --------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------- | ---------------- |
| `address` | The Solana address that a person can send a gift to. The app shows it and copies it, and sends nothing there | The project's own, which the file names | A Solana address |

### explorers.json

The block explorer the app links to. Each key is a network.

| Setting       | Meaning                             | Shipped                                | Allowed                                         |
| ------------- | ----------------------------------- | -------------------------------------- | ----------------------------------------------- |
| `name`        | What the app calls the explorer     | `Solscan`                              | Text, not empty                                 |
| `address`     | The address of an account's page    | `https://solscan.io/account/{address}` | An https URL holding `{address}` exactly once   |
| `transaction` | The address of a transaction's page | `https://solscan.io/tx/{signature}`    | An https URL holding `{signature}` exactly once |

### history.json

The reads of the chain's past. They tell when a stake was made, by which
transaction, and what it has paid.

| Setting               | Meaning                                                                                                                       | Shipped   | Allowed        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------- | -------------- |
| `pages`               | The most pages of one account's list of past transactions that are read. A page lists 1,000 transactions at most              | `20`      | 1 to 200       |
| `retrySeconds`        | How long after a read of the pool's past fails it is tried again, in seconds                                                  | `60`      | 5 to 3,600     |
| `unusedNumbersToStop` | A wallet's stakes are numbered from 0. The search for past stakes stops after this many numbers in a row that were never used | `2`       | 1 to 64        |
| `cacheMinutes`        | How long a wallet's past is kept before it is read again, in minutes                                                          | `10`      | 1 to 1,440     |
| `transactionsKept`    | How many past transactions are kept in memory, and the most that one read of a wallet takes                                   | `5000`    | 100 to 100,000 |
| `browser.wallets`     | How many wallets' pasts the app keeps in a browser's local storage: the wallets seen most recently                            | `20`      | 1 to 1,000     |
| `browser.characters`  | The most characters that all of it may take there. `0` keeps nothing, and removes what was kept                               | `2000000` | 0 to 4,000,000 |

What was read through a person's own list of history providers is held only while
a request that brings the list is under way. So what is kept in memory, by
`cacheMinutes` and `transactionsKept`, is what was read through the list of
`rpc.json`. The next request that brings such a list goes on from what the
person's browser kept. Where `browser.characters` is `0`, no browser keeps any,
so each of those requests reads the whole past.

`browser` is what the app keeps of the chain's past in a person's own browser,
so that the next visit reads only what is new. It keeps only what final
transactions tell: the pool's transactions counted by day, and each wallet's
past stakes. It never keeps a transaction itself. A browser gives one site about
five million characters, and a wallet's past takes a few thousand. What does not
fit is let go, the wallet seen longest ago first.

The app also takes the past that a browser kept. Where a person has set no
history providers of their own, it shows that past to others who ask for the
same wallet and have set none either. Whoever hosts the app for others sets
`browser.characters` to `0`: no browser then keeps the past, and the app takes
none ([docs/security.md](security.md#hosting-the-app-for-others)).

### logging.json

The app's two logs, which it writes while it runs. The folder they are in
depends on how the app was installed, and the first lines the app writes name
both. `--log-file [path]` replaces `enabled` and `file` for one run
([docs/project-commands.md](project-commands.md)).

| Setting        | Meaning                                                                                                                                                             | Shipped                          | Allowed                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------- |
| `enabled`      | Whether every line that the app writes in its window is also kept in a file                                                                                         | `true`                           | `true` or `false`                                                                     |
| `file`         | The name of that file                                                                                                                                               | `gofurs-del-sol-staking-fun.log` | A name without a folder, of at most 100 letters, digits, dots, dashes and underscores |
| `errorFile`    | The name of the file that holds the errors alone, each with its stack. It is always kept. A start of the app that succeeds takes out the errors of the earlier runs | `error.log`                      | As `file`, and another name                                                           |
| `maxMegabytes` | The most either file may take, in megabytes. A file that reaches it is renamed, with `.old` in its name, and a new one is begun                                     | `5`                              | 1 to 1,024                                                                            |

### page.json

How the app keeps what it shows current.

| Setting                  | Meaning                                                                                                                                                                   | Shipped               | Allowed                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------- |
| `refreshSeconds`         | How often an open client reads the pool and the connected wallet again, in seconds                                                                                        | `30`                  | 5 to 3,600                                          |
| `overviewCacheSeconds`   | How long the server keeps one read of them, for everyone who asks for the same, in seconds                                                                                | `5`                   | 0 to 300                                            |
| `previewDelayMs`         | How long the client waits after a keystroke, or a move of the lock-up slider, before it asks for the stake's preview, in milliseconds                                     | `250`                 | 0 to 5,000                                          |
| `walletsKept`            | How many wallets' reads the server keeps at once                                                                                                                          | `20`                  | 1 to 1,000                                          |
| `lockupPresetDays`       | The lock-ups the stake form offers at a press, in days. The form shows those the pool allows, and always the pool's shortest and longest                                  | `[90, 180, 365, 730]` | At most 8 numbers, each from 1 to 36,500, each once |
| `readDeadlineSeconds`    | How long a request of the client waits for the network, in seconds. Past it, the client is told that the network is slow, and asks again by itself                        | `30`                  | 5 to 600                                            |
| `historyDeadlineSeconds` | The same limit for what asks the history providers, which takes longer: the pool's past, a wallet's past stakes, a calendar file, and a check of a person's own providers | `600`                 | 30 to 3,600                                         |

### prices.json

How the app learns what a token is worth in US dollars. The server asks
GeckoTerminal, a price service, without a key, in the background. It asks for
the newest candle of the token's pools, a candle being a pool's price over one
span of time.

| Setting           | Meaning                                                                                        | Shipped       | Allowed                                         |
| ----------------- | ---------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------- |
| `updateMinutes`   | How often the prices are asked for, in minutes, unless a person sets another choice in the app | `10`          | 1 to 1,440, and one of `updateChoices`          |
| `updateChoices`   | The choices the app offers under **Settings**, then **USD Price Updates**, in minutes          | `[5, 10, 60]` | 1 to 6 numbers, each from 1 to 1,440, each once |
| `poolsConsidered` | How many of the pools GeckoTerminal lists first for a token are looked at                      | `5`           | 1 to 20                                         |
| `poolsTried`      | How many of those, deepest first, are asked for a candle                                       | `3`           | 1 to 5                                          |
| `minLiquidityUsd` | A pool that holds less than this, in US dollars, is left out                                   | `1000`        | 0 to 1,000,000,000                              |
| `freshMinutes`    | A candle younger than this is taken at once, in minutes                                        | `60`          | 1 to 10,080                                     |
| `maxAgeDays`      | Otherwise the newest candle of the pools tried is taken, unless it is older than this, in days | `30`          | 1 to 180                                        |
| `timeoutSeconds`  | How long one request may take, in seconds                                                      | `20`          | 1 to 120                                        |

### rpc.json

The rpc endpoints of each network, in failover order, and how they are asked.
Every request the app makes to the chain goes through these settings. Five keys
are shared by every network:

| Setting                                 | Meaning                                                                                                                                                                                               | Shipped                                                                                                                               | Allowed                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `heavyMethods`                          | The rpc methods counted against an endpoint's heavy cap too                                                                                                                                           | `sendTransaction`, `simulateTransaction`, `getProgramAccounts`, `getSignaturesForAddress`, `getTransaction`                           | At most 100 names, each once |
| `urgentMethods`                         | The rpc methods that go ahead of the others that wait for their turn at an endpoint: those of a transaction, which can land for about a minute only                                                   | `getLatestBlockhash`, `getRecentPrioritizationFees`, `simulateTransaction`, `sendTransaction`, `getSignatureStatuses`, `getEpochInfo` | At most 100 names, each once |
| `failover.ratePercentage`               | The share of failed requests that takes an endpoint out of service, in percent                                                                                                                        | `50`                                                                                                                                  | 1 to 100                     |
| `failover.rateDurationMinutes`          | The window that share is judged over, in minutes                                                                                                                                                      | `5`                                                                                                                                   | 1 to 60                      |
| `failover.stickyMinutes`                | How long a failover lasts before the first endpoint is tried again, in minutes                                                                                                                        | `60`                                                                                                                                  | 1 to 1,440                   |
| `failover.allEndpointsDownPauseMinutes` | How long every request waits when no endpoint is left, in minutes. 0 is no wait                                                                                                                       | `1`                                                                                                                                   | 0 to 2,880                   |
| `requests.timeoutMs`                    | The longest one attempt may take, in milliseconds                                                                                                                                                     | `20000`                                                                                                                               | 1,000 to 120,000             |
| `requests.maxAnswerBytes`               | The largest answer that is taken from an endpoint, in bytes. A larger one counts as a failure of that endpoint                                                                                        | `32000000`                                                                                                                            | 1,000,000 to 1,000,000,000   |
| `requests.retryDelayMs`                 | The wait before the endpoint that failed is asked again, in milliseconds                                                                                                                              | `500`                                                                                                                                 | 0 to 60,000                  |
| `requests.pacingMarginPercent`          | How far under each published limit requests are paced, in percent                                                                                                                                     | `10`                                                                                                                                  | 0 to 90                      |
| `requests.retryAfterFallbackSeconds`    | The wait after an endpoint answers 429, too many requests, and names no wait, in seconds                                                                                                              | `5`                                                                                                                                   | 1 to 3,600                   |
| `requests.maxRateLimitPenaltyMs`        | The longest that wait may grow to, as it doubles with each such answer in a row, in milliseconds. An endpoint that asks for a longer wait itself is passed over until it is over, for an hour at most | `60000`                                                                                                                               | 0 to 3,600,000               |
| `health.maxSlotLag`                     | How far, in slots, an endpoint may trail the highest slot seen                                                                                                                                        | `150`                                                                                                                                 | 1 to 1,000                   |

Every other key is a network. The shipped one is `solana-mainnet`. A cap below
is so many requests in so many seconds, written
`{ "windowSeconds": 10, "maxRequests": 40 }`:

| Setting                            | Meaning                                                                                                                                                            | Shipped                                                                                                       | Allowed                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `endpoints`                        | The network's endpoints, in failover order, unless a person sets another order in the app. They answer everything but the chain's past                             | `Solana Foundation public rpc`, then `PublicNode`, then `Pocket Network`                                      | 1 to 10 entries, no name or URL twice                                     |
| `endpoints[].name`                 | What the log and the app call the endpoint                                                                                                                         | As above                                                                                                      | Text, not empty                                                           |
| `endpoints[].http`                 | The endpoint's URL                                                                                                                                                 | `https://api.mainnet.solana.com`, `https://solana-rpc.publicnode.com` and `https://solana.api.pocket.network` | An https URL                                                              |
| `endpoints[].unservedMethods`      | Optional. The methods the endpoint does not serve. A request for one goes to an endpoint that does                                                                 | For the second and the third: `getProgramAccounts`, `getTokenLargestAccounts`                                 | At most 100 names, each once                                              |
| `endpoints[].rateLimits`           | Optional. The endpoint's own limits, in place of the network's                                                                                                     | None                                                                                                          | As `rateLimits`                                                           |
| `historyEndpoints`                 | The providers of the chain's past, in failover order, unless a person sets a list of their own in the app                                                          | `Solana Foundation public rpc`, then `Helius`, then `Alchemy`                                                 | 1 to 10 entries, no name or URL twice, and one at least that needs no key |
| `historyEndpoints[].name`          | What the log and the app call the provider                                                                                                                         | As above                                                                                                      | Text, not empty                                                           |
| `historyEndpoints[].http`          | The URL of a provider that needs no key                                                                                                                            | `https://api.mainnet.solana.com`                                                                              | An https URL                                                              |
| `historyEndpoints[].httpTemplate`  | In place of `http`: the URL of a provider that needs the person's own key, which goes where `{key}` stands. Until the key is set, the app passes over the provider | For `Helius` and `Alchemy`                                                                                    | An https URL holding `{key}` exactly once                                 |
| `historyEndpoints[].keyPage`       | With `httpTemplate`: the provider's page on its keys, to which the app links                                                                                       | For `Helius` and `Alchemy`                                                                                    | An https URL                                                              |
| `historyEndpoints[].rateLimits`    | Optional. The provider's own limits, in place of the network's                                                                                                     | `Helius`: 10 requests a second. `Alchemy`: 7 a second                                                         | As `rateLimits`                                                           |
| `rateLimits.shortBurst`            | The cap over a short window                                                                                                                                        | 40 requests in 10 seconds                                                                                     | `windowSeconds` 1 to 86,400, `maxRequests` 1 to 1,000,000,000             |
| `rateLimits.sustained`             | Optional. A cap over a long window                                                                                                                                 | None                                                                                                          | A cap, or `null`                                                          |
| `rateLimits.heavyMethods`          | Optional. The cap on the heavy methods                                                                                                                             | 8 requests in 10 seconds                                                                                      | A cap, or `null`                                                          |
| `rateLimits.concurrentConnections` | Optional. The most requests in flight at once                                                                                                                      | `8`                                                                                                           | 1 to 1,000, or `null`                                                     |

The Stats section reads every stake and every holder at once, which needs an
endpoint that serves `getProgramAccounts`.

A provider of the past is used only once it has shown that it keeps the pool's
whole past (`firstTransactions` in [staking.json](#stakingjson)), and lists 500
transactions or more of the 1,000 that the app asks for at a time. Whatever
orders and lists the people who use the app have set, their requests to one
endpoint of this file share its limits. The two lists here are paced apart: an
endpoint that is in both may be asked at twice the network's `rateLimits`. A
person's own list and their keys are not in this file: their browser keeps them.
A provider that a person added, or has a key of their own to, is paced for that
person's list alone.

### server.json

Where the app's server listens. Nothing outside this machine can reach it
([docs/security.md](security.md)).

| Setting | Meaning                                                           | Shipped     | Allowed                           |
| ------- | ----------------------------------------------------------------- | ----------- | --------------------------------- |
| `host`  | The address the server listens on, which is this machine's own    | `127.0.0.1` | `127.0.0.1`, `::1` or `localhost` |
| `port`  | The port it listens on. `--port <number>` replaces it for one run | `4747`      | 1 to 65,535                       |

### spin.json

How `npm run spec` runs Spin. The app does not read this file.

| Setting       | Meaning                                                                                                          | Shipped | Allowed    |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ------- | ---------- |
| `memoryCapGb` | The most RAM one search may use, in GB of 1,024 MB. A search never uses more than half this machine's RAM either | `48`    | 1 to 1,024 |

### staking.json

The staking pool the app serves, and how its tokens are shown.
[docs/blockchain-contract-info.md](blockchain-contract-info.md) says what each
program and account is.

| Setting               | Meaning                                                                                                                                                                                    | Shipped                                                       | Allowed                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------- |
| `network`             | The network's key in `chains.json`, `explorers.json` and `rpc.json`                                                                                                                        | `solana-mainnet`                                              | Text, not empty                                      |
| `program`             | The staking program                                                                                                                                                                        | `STAKEGztX7S1MUHxcQHieZhELCntb9Ys9BgUbeEtMu1`                 | A Solana address                                     |
| `stakePool`           | The pool's account. Every other account is read from the pool itself                                                                                                                       | `3RW79ZnKub3CNHpnqtCBJVD3oxUU8gpstdXvhbq7QpqP`                | A Solana address                                     |
| `mint`                | The token the pool must take. The app refuses a pool that takes another                                                                                                                    | `4xnxNjLkeVoJEAUFjj5xTvkdTLGYHtrdyyXThGDFhwmr`                | A Solana address                                     |
| `wrappedSolMint`      | The mint whose rewards can be unwrapped to SOL                                                                                                                                             | `So11111111111111111111111111111111111111112`                 | A Solana address                                     |
| `firstTransactions`   | The pool's first two transactions, oldest first. A provider of the chain's past must list the first with its time, and hold it with what it did. The reading of the pool's past ends there | The two signatures that the file names                        | Two transaction signatures                           |
| `buy.label`           | The text of the app's link for buying the token                                                                                                                                            | `Buy Gofurs del Sol`                                          | 1 to 40 characters                                   |
| `buy.url`             | Where that link leads. The token's mint goes where `{address}` stands                                                                                                                      | `https://raydium.io/swap/?inputMint=sol&outputMint={address}` | An https URL holding `{address}` exactly once        |
| `liquidityPool.label` | What the link to the token's liquidity pool is called. The coin's logo in the app's top row is that link, and shows the text when pointed at                                               | `DEX Liquidity Pool`                                          | 1 to 40 characters                                   |
| `liquidityPool.url`   | Where it leads: a page about the token's pool on a decentralized exchange                                                                                                                  | The pool's page on DEXTools, which the file names             | An https URL                                         |
| `tokens`              | Each mint's `symbol` and `name`, for display                                                                                                                                               | `GOFURS`, `sGOFURS` and `SOL`, each with its name             | By mint: `symbol` 1 to 12 characters, `name` 1 to 60 |
| `burnAddresses`       | Owners whose holdings of the token count as burned, and are taken out of the supply                                                                                                        | One address, which the file names                             | At most 5 Solana addresses, each once                |
| `receiptSlots`        | How many stake slots are looked up for a wallet                                                                                                                                            | `64`                                                          | 1 to 80                                              |
| `holderLabels`        | Names for well-known accounts in the holder charts                                                                                                                                         | Two accounts of Raydium, which the file names                 | By address: 1 to 80 characters                       |

### stats.json

The Stats section: how long its figures are kept, and how its charts are cut.

| Setting             | Meaning                                                                                                                               | Shipped               | Allowed                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------- |
| `cacheSeconds`      | How long the figures, and the pool's past that the activity map shows, are kept before they are read from the chain again, in seconds | `300`                 | 10 to 86,400                                   |
| `heatmap.top`       | How many holders the heat maps show                                                                                                   | `100`                 | 10 to 400                                      |
| `heatmap.neighbors` | How many holders above, and below, a wallet that is outside the top are shown around it                                               | `50`                  | 5 to 200                                       |
| `topStakers`        | How many of the largest stakers are charted                                                                                           | `10`                  | 3 to 25                                        |
| `stakerList`        | How many of the largest stakers are listed, each with the Sea Creature size of its share of the pool                                  | `100`                 | 10 to 500                                      |
| `lockupBucketDays`  | The upper ends of the lock-up groups, in days. The last group runs to the pool's longest lock-up                                      | `[90, 180, 365, 730]` | 1 to 8 numbers, each from 1 to 100,000, rising |

### token-logo.json

The logos of the coin and of the staking token. The app shows the coin's in the
middle of its top row, and in front of each amount of the staked token, which is
the coin. It shows the staking token's in front of each amount of that token.
Each install fetches both, and so does every `npm run build`. They are saved
beside the built client. Each browser keeps copies of its own. So a logo still
shows when the server has none.

| Setting           | Meaning                                                                                                                                                                                                                           | Shipped                                                                                           | Allowed                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `url`             | Where the coin's logo is fetched from. The token's mint goes where `{address}` stands. It must serve a PNG                                                                                                                        | `https://cdn.dexscreener.com/tokens/solana/{address}.png?size=lg&format=png`                      | An https URL holding `{address}` exactly once |
| `text`            | What the app writes in front of an amount when there is no logo of the coin. The top row then shows nothing                                                                                                                       | `$gofurs`                                                                                         | 1 to 16 characters, no spaces                 |
| `stakingTokenUrl` | Where the staking token's logo is fetched from. It must serve a PNG. That logo's own file has over a megabyte, so the shipped address is one of [wsrv.nl](https://wsrv.nl/), a public service that sends an image in another size | `https://wsrv.nl/?url=https://stakegofurs.anvil.app/_/api/gofurs/logo.png&w=128&h=128&output=png` | An https URL                                  |
| `maxKilobytes`    | The largest file accepted, in kilobytes                                                                                                                                                                                           | `256`                                                                                             | 1 to 4,096                                    |
| `maxPixels`       | The largest width or height accepted, in pixels                                                                                                                                                                                   | `1024`                                                                                            | 16 to 4,096                                   |
| `timeoutSeconds`  | How long the fetch of one logo may take, in seconds                                                                                                                                                                               | `20`                                                                                              | 1 to 120                                      |

### transactions.json

How a transaction is budgeted, sent and followed.

| Setting                        | Meaning                                                                                                     | Shipped  | Allowed                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------ |
| `unitMarginPercent`            | Added to the compute units a trial run used, in percent                                                     | `20`     | 0 to 100                                         |
| `unitHeadroom`                 | Compute units added on top of that, for the instructions some wallets add before they sign                  | `20000`  | 0 to 200,000                                     |
| `priorityFee.percentile`       | Which percentile of the fees recently paid on the same accounts prices a compute unit                       | `60`     | 0 to 100                                         |
| `priorityFee.minMicroLamports` | The least paid, in micro-lamports per compute unit                                                          | `1000`   | 0 to 100,000,000, and at most `maxMicroLamports` |
| `priorityFee.maxMicroLamports` | The most paid, in micro-lamports per compute unit                                                           | `250000` | 0 to 100,000,000                                 |
| `signatureMinutes`             | How long a transaction may wait for the wallet's signature before the app gives it up, in minutes           | `60`     | 2 to 1,440                                       |
| `resendSeconds`                | How often a signed transaction is sent again until the chain has it, in seconds                             | `4`      | 1 to 30                                          |
| `statusSeconds`                | How often its status is read, in seconds                                                                    | `2`      | 1 to 30                                          |
| `answerSeconds`                | How long each of these goes unanswered before the app says that the network cannot be reached, in seconds   | `20`     | 1 to 120                                         |
| `settleChecks`                 | How many reads must find no trace of a transaction, once it can no longer land, before it is called expired | `5`      | 1 to 100                                         |
| `validBlocks`                  | How many blocks a blockhash lasts, when the wallet replaced the one the app issued                          | `150`    | 50 to 300                                        |
| `finalitySeconds`              | How long a landed transaction is watched until its block is final, in seconds                               | `45`     | 0 to 300                                         |
| `waitSeconds`                  | How long the client's wait for news is held open, in seconds                                                | `20`     | 1 to 60                                          |
| `remembered`                   | How many transactions the app keeps in memory once they have ended                                          | `50`     | 1 to 1,000                                       |

### updates.json

Where the app looks for a newer version of itself. It looks only when a person
opens **Help**, then **Check for Updates**. It asks one of the two addresses:
`latestPackage` where npm installed the app, and `latestRelease` where the app
came from GitHub, as source or as a release's download.

| Setting          | Meaning                                                                                      | Shipped                                             | Allowed      |
| ---------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------ |
| `latestRelease`  | The address asked for the project's latest release. It must answer as GitHub's API does      | The project's, in GitHub's API                      | An https URL |
| `latestPackage`  | The address asked for the app's latest version at npm. It must answer as npm's registry does | The app's package, in npm's registry                | An https URL |
| `releasePage`    | The page the app links to when a newer version is out                                        | The project's page of its latest release, on GitHub | An https URL |
| `cacheMinutes`   | How long an answer is kept before the address is asked again, in minutes                     | `5`                                                 | 1 to 1,440   |
| `timeoutSeconds` | How long one question may take, in seconds                                                   | `10`                                                | 1 to 120     |

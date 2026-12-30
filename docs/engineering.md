# Engineering Reference

This document says how the code of Gofurs del Sol Staking Fun is built
and how its parts fit together, the most general first. The app is one
Node.js server, and a client in each web browser that opens it, for the
GOFURS staking pool on Solana's main network. The server merely serves
the same exact content to each client, however many there are.
[docs/architecture.md](architecture.md) gives the parts and the path of a
request. This document gives each module and each rule.

Every path here is relative to the top of the project. A figure that a
setting can change is given "as shipped", with its settings file. The
rules the code is written under are in [CLAUDE.md](../CLAUDE.md) and in
`docs/claude/`.

---

## Table of Contents

- [The Shared Modules](#the-shared-modules)
  - [The Top-Level Modules](#the-top-level-modules)
  - [The Chain Modules](#the-chain-modules)
  - [The Config Modules](#the-config-modules)
  - [The HTTP Modules](#the-http-modules)
  - [The Desktop Icon Modules](#the-desktop-icon-modules)
  - [The Launcher Modules](#the-launcher-modules)
  - [The Log Modules](#the-log-modules)
  - [The Price Modules](#the-price-modules)
  - [The Rpc Modules](#the-rpc-modules)
  - [The Staking Modules](#the-staking-modules)
  - [The Storage Modules](#the-storage-modules)
  - [The Token Logo Modules](#the-token-logo-modules)
  - [The Update Modules](#the-update-modules)
  - [The Page Helper Modules](#the-page-helper-modules)
- [The App](#the-app)
  - [The Server's Wiring](#the-servers-wiring)
  - [The Routes](#the-routes)
  - [The Files It Serves](#the-files-it-serves)
  - [The Page's Modules](#the-pages-modules)
  - [Settings, From the Files to a Request](#settings-from-the-files-to-a-request)
- [The Page's Rules in Practice](#the-pages-rules-in-practice)
- [The Rpc Decider](#the-rpc-decider)
  - [One Request's Path](#one-requests-path)
  - [How an Outcome Is Classified](#how-an-outcome-is-classified)
  - [Failover, Return and the Hold](#failover-return-and-the-hold)
  - [The Endpoints in Each Person's Order](#the-endpoints-in-each-persons-order)
  - [The Providers of the Past](#the-providers-of-the-past)
  - [Health Checks and the Slot Floor](#health-checks-and-the-slot-floor)
- [Transactions](#transactions)
  - [Plan](#plan)
  - [Build and Simulate](#build-and-simulate)
  - [Sign and Check](#sign-and-check)
  - [Send and Follow](#send-and-follow)
  - [The Tracker's States](#the-trackers-states)
- [Reading the Past](#reading-the-past)
  - [Where a List Ends](#where-a-list-ends)
  - [A Wallet's History](#a-wallets-history)
  - [The Pool's Activity](#the-pools-activity)
  - [What Is Kept, and Where](#what-is-kept-and-where)
  - [Why It Can Take a While](#why-it-can-take-a-while)
- [Stats and Prices](#stats-and-prices)
  - [The Stats Read](#the-stats-read)
  - [The Price Read](#the-price-read)
  - [A Stake in US Dollars on the Two Timelines](#a-stake-in-us-dollars-on-the-two-timelines)
  - [The Sea Creature Sizes](#the-sea-creature-sizes)
- [The Build and the Package](#the-build-and-the-package)
  - [What Each Build Script Makes](#what-each-build-script-makes)
  - [The Watch](#the-watch)
  - [What the npm Package Holds](#what-the-npm-package-holds)
  - [What a GitHub Release Holds](#what-a-github-release-holds)
  - [The Launcher](#the-launcher)
  - [The Icon on the Desktop](#the-icon-on-the-desktop)
- [How It Is Tested](#how-it-is-tested)
- [The Concurrency Models](#the-concurrency-models)
- [Dependencies](#dependencies)
  - [The Runtime Dependencies](#the-runtime-dependencies)
  - [Audits and Their Exceptions](#audits-and-their-exceptions)
- [JSON Schema](#json-schema)
  - [The Config Files' Schemas](#the-config-files-schemas)
  - [The Request Bodies' Schemas](#the-request-bodies-schemas)

---

## The Shared Modules

`lib/` holds the code that is not tied to the server or the page. Two
rules hold for every module in it. A module only declares: loading one
runs nothing, and only the server's entry and the page's entry act when
they are loaded. And a module is handed what it needs: a function takes
its settings, its clock and the modules it calls as arguments, so a test
hands it fakes.

The tables give each module's main exports, and who calls it outside
the tests.

### The Top-Level Modules

| Module                  | What it exports                                                                                                                                                     | Who calls it                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/app-name.ts`       | `APP_NAME`, `APP_PACKAGE`: the app's name, and its package's                                                                                                        | The server's entry and `cli.ts`, `lib/storage/app-folders.ts`, `lib/desktop-icon/`, `lib/updates/update-commands.ts`, the page's log, `scripts/build-and-start/`, `scripts/test-install/` |
| `lib/base64.ts`         | `bytesOfBase64`, `base64Of`: base64 text to bytes, and back                                                                                                         | The page's `tx-flow.ts` and `token-logos.ts`                                                                                                                                              |
| `lib/cached.ts`         | `cached`: a kept read, one at a time however many ask                                                                                                               | `lib/staking/pool-reads.ts`, `wallet-pasts.ts` and `history.ts`, `lib/updates/release-check.ts`                                                                                           |
| `lib/error-message.ts`  | `messageOf`, `reasonOf`, `traceOf`, `withCauses`, `hasCode`: what was thrown, as text; the same with its causes; its stack; it and its causes, one by one; its code | Most folders of `lib/`, the page, the server's entry, `scripts/`                                                                                                                          |
| `lib/recent.ts`         | `recentOf`: the few most recently used of many kept things                                                                                                          | `lib/staking/pool-reads.ts` and `wallet-pasts.ts`                                                                                                                                         |
| `lib/format-amount.ts`  | `formatAmount`, `typedDigits`, `formatShare`: token amounts as text, in whole numbers                                                                               | The page; `lib/staking/calendar.ts`, `log-lines.ts` and `plan.ts`                                                                                                                         |
| `lib/is-record.ts`      | `isRecord`: whether a value from outside is an object with keys                                                                                                     | `lib/config/load.ts` and `own-settings.ts`, `lib/http/body.ts`, the page's `kept-past.ts`, `scripts/unused-modules/`                                                                      |
| `lib/settled-within.ts` | `settledWithin`: a wait for work, but only so long                                                                                                                  | `lib/launcher/one-copy.ts`, `lib/chain/chain-orders.ts`                                                                                                                                   |
| `lib/shutdown.ts`       | `watchForShutdown`, `shutDownInOrder`, `exitCodeFor`, `STOP_SIGNALS`                                                                                                | The server's entry, `lib/launcher/launch.ts`, `scripts/spec/index.ts`, `scripts/test-install/index.ts`                                                                                    |
| `lib/steady-clock.ts`   | `steadyClock`: a clock that goes on when the computer's own is set back, for measuring how long something lasts                                                     | `lib/rpc/lanes.ts`                                                                                                                                                                        |
| `lib/user-error.ts`     | `UserError`: an error whose message is written for the person, with an HTTP status, 400 when none is given                                                          | Every layer that refuses something                                                                                                                                                        |
| `lib/weekday.ts`        | `weekdayOf`: the day of the week of a moment, by its full name, in one time zone                                                                                    | The page's `format.ts`; `lib/staking/calendar.ts` and `plan.ts`                                                                                                                           |

### The Chain Modules

| Module                | What it exports                                                                                                                                                                         | Who calls it                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `chain-client.ts`     | `connectChain`, `chainClientFromRpc`, the `ChainClient` type, `MAX_ACCOUNTS_PER_READ` (100), `SIGNATURES_PER_READ` (1000), `FEWEST_PER_READ` (500)                                      | `chain-orders.ts`, `past-chain.ts`; `build.ts` and `follow.ts`, for a type; the readers in `lib/staking/` |
| `chain-orders.ts`     | `createChainOrders`, `ORDERS_KEPT` (8), and the `ChainOrders` and `OwnOrder` types: the chain, with its rpc endpoints in the order that each person set                                 | The server's entry and `settings-routes.ts`; `tx-tracker.ts` and `lib/staking/service.ts`, for the types  |
| `build.ts`            | `buildTransaction`, `unitLimitFor`, `percentileOf`, `MAX_UNITS` (1,400,000)                                                                                                             | `lib/staking/service.ts`; `tx-tracker.ts`, for a type                                                     |
| `signed.ts`           | `readSigned`, `MAX_TRANSACTION_BYTES` (1232)                                                                                                                                            | `tx-tracker.ts`; `follow.ts`, for a type                                                                  |
| `follow.ts`           | `follow`, `NOT_CHECKED`                                                                                                                                                                 | `tx-tracker.ts`                                                                                           |
| `tx-tracker.ts`       | `createTxTracker`, `IN_FLIGHT`, the `TxView` and `TxState` types                                                                                                                        | The server's entry and routes; `lib/staking/service.ts`; the page's types                                 |
| `past-transaction.ts` | `pastTransaction`: a past transaction, as the app reads one                                                                                                                             | `chain-client.ts`; `lib/staking/past-calls.ts` and `wallet-history.ts`                                    |
| `edge.ts`             | `edgeAfter`, `isTaken`, `isBelow`, `nextPage`, the `Edge` type: how far an address's list of transactions has been taken, for good, and where a list's next page begins                 | `past-list.ts`; `lib/staking/history.ts`, `wallet-history.ts` and `kept-past.ts`                          |
| `past-list.ts`        | `listNewer`: an address's list of transactions, read page by page back to where an earlier reading stopped. It alone decides where a list ends                                          | `lib/staking/history.ts` and `wallet-history.ts`                                                          |
| `past-chain.ts`       | `createPastChain`, `whyUnusable`, `HISTORY_TAG`, and the `PastReads`, `EndingReads` and `PastChain` types: the reads of the chain's past through one list of providers                  | `past-lists.ts`; `lib/staking/service.ts`, `pasts.ts` and `wallet-pasts.ts`, for a type                   |
| `past-lists.ts`       | `createPastLists`: the shipped list of providers, which is always open, and each list that a request brought, for as long as such a request is under way; and the check of one provider | The server's entry; `lib/staking/pasts.ts` and `service.ts`, for a type                                   |

### The Config Modules

`lib/config/` reads the settings files. [JSON Schema](#json-schema) says
how a file is checked.

| Module                | What it exports                                                                                                                                                                                               | Who calls it                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `load.ts`             | `loadConfigFile`, `deepMerge`, `stripDocKeys`, `ConfigError`                                                                                                                                                  | The settings modules below; the server's entry                                                                      |
| `json-mistake.ts`     | `jsonMistake`: the line and the column at which a text stops being JSON                                                                                                                                       | `load.ts`                                                                                                           |
| `read-config.ts`      | `configReader`, `readConfigText`, `listConfigTree`: where the files are read from                                                                                                                             | The server's entry, the build, `scripts/spec/index.ts`, `scripts/test-install/index.ts`                             |
| `schema.ts`           | `loadChecked`, `checked`, and the pieces every schema shares, such as `ADDRESS`, `HTTPS_URL`, `PORT`, `BIND_HOSTS`, `whole`, `strictObject`                                                                   | The settings modules below; `lib/rpc/provider-list.ts`, `lib/storage/run-record.ts`                                 |
| `settings.ts`         | `loadServerSettings`, `loadNetwork`, `loadExplorer`, `loadTxSettings`, `loadPageSettings`                                                                                                                     | The server's `settings.ts`; `lib/http/` and `lib/launcher/`, for the types                                          |
| `staking-settings.ts` | `loadStakingSettings`, `loadStatsSettings`, `MAX_RECEIPT_SLOTS` (80)                                                                                                                                          | The server's `settings.ts` and routes; the build                                                                    |
| `rpc-settings.ts`     | `loadRpcSettings`, and the types of the endpoints and their limits                                                                                                                                            | The server's `settings.ts`; `lib/rpc/` and `lib/chain/`, for the types                                              |
| `provider-shape.ts`   | `isEndpointUrl`, `isHttpsUrl`, `isProviderKey`, `MAX_ENDPOINTS` (10), `LONGEST_ADDRESS`, `LONGEST_NAME`: what an address and a key to an rpc service look like. It imports nothing, so the client uses it too | `own-settings.ts`, `rpc-settings.ts`, `schema.ts`; `lib/rpc/provider-list.ts`, `lib/staking/api-schema.ts`          |
| `client-settings.ts`  | `loadClientSettings`, the `ClientSettings` type: the settings the client starts with, each picked by name                                                                                                     | The server's `settings.ts`; the build; `app-files.ts` and the client's `client-info.ts`, for the type               |
| `settings-block.ts`   | `withSettings`, `SETTINGS_BLOCK`: puts those settings into the client's HTML, as a block of JSON                                                                                                              | The build; `app-files.ts`; the client's `client-info.ts`                                                            |
| `own-settings.ts`     | `ownSettingsOf`, `priceMinutesOf`, `OWN_SETTINGS_BYTES`, `MOST_MINUTES`, and the `OwnSettings` and `OwnProvider` types: what a person sets in the app, as their browser keeps it                              | The client's `local-settings.ts`, `price-updates.ts` and dialogs; `lib/staking/`, `lib/rpc/`, `feature-settings.ts` |
| `feature-settings.ts` | `loadPriceSettings`, `loadCalendarSettings`, `loadHistorySettings`, `loadUpdateSettings`, `loadDonationAddress`                                                                                               | The server's `settings.ts`; `client-settings.ts`; `lib/updates/release-check.ts`, for a type                        |
| `logo-settings.ts`    | `loadLogoSettings`                                                                                                                                                                                            | The server's `settings.ts`; the build                                                                               |
| `log-settings.ts`     | `loadLogSettings`                                                                                                                                                                                             | The server's entry                                                                                                  |
| `spin-settings.ts`    | `loadSpinSettings`                                                                                                                                                                                            | `scripts/spec/index.ts`                                                                                             |
| `file-schemas.ts`     | `LAYERED_FILE_SCHEMAS`, `checkConfigFiles`, `checkConfigTree`: every settings file with its schema                                                                                                            | The build                                                                                                           |

### The HTTP Modules

| Module               | What it exports                                                                                                                                         | Who calls it                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `node-adapter.ts`    | `reserve`, `startClosing`, `closeServer`, `toRequest`, `writeResponse`, `AddressInUseError`                                                             | The server's entry; `lib/launcher/one-copy.ts`; `page-handler.ts`, for a type                   |
| `page-handler.ts`    | `createPageHandler`, and the `Route` and `PageFile` types                                                                                               | The server's entry, routes and file map                                                         |
| `guard.ts`           | `checkSender`, `ACTION_HEADER`, `ALLOWED_METHODS`                                                                                                       | `page-handler.ts`, the server's `starting.ts`; the install test                                 |
| `authority.ts`       | `authorityOf`: the server's host and port as a URL writes them, such as `[::1]:4747`                                                                    | `guard.ts`, `node-adapter.ts`, `lib/launcher/one-copy.ts`, the server's entry; the install test |
| `respond.ts`         | `json`, `failure`, `secured`, `HttpError`, `PAGE_CSP`, `UNEXPECTED`                                                                                     | The routes and the server's `starting.ts`; each module here that refuses a request              |
| `body.ts`            | `readJsonObject`, `readBody`: a request's body, up to the limit that the caller names                                                                   | The routes                                                                                      |
| `read-capped.ts`     | `readCapped`: what comes over the network, read up to a limit                                                                                           | `body.ts`, `lib/rpc/endpoint-transport.ts`, `lib/token-logo/fetch-logo.ts`                      |
| `schema-body.ts`     | `validBody`, `describeSchemaError`                                                                                                                      | `lib/staking/api-schema.ts`                                                                     |
| `deadline.ts`        | `withDeadline`: work bounded by a time limit, answered with status 503 past it; `untilOver`: the same, for work that must know when its request is over | The routes                                                                                      |
| `id-path.ts`         | `idPath`, which makes a route's path pattern, and `idOf`, which reads the id a path carries                                                             | The routes                                                                                      |
| `page-files.ts`      | `pageFiles`: the page's files, read as the app starts and again when it is told to, and where each is served; `requirePageBuilt`                        | `app/staking/server/app-files.ts`, the server's entry                                           |
| `unknown-address.ts` | `UNKNOWN_ADDRESS`: what the server says of an address it does not know                                                                                  | `page-handler.ts`; the page's `lib/ui/api.ts`                                                   |

### The Desktop Icon Modules

| Module         | What it exports                                                                                                             | Who calls it                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `starts.ts`    | `installedStart`, `checkoutStart`, `lastingNode`: what an icon starts, and the path to Node.js that stays through an update | `scripts/desktop-icon/index.ts`; `shortcut.ts`, for a type; the install test |
| `shortcut.ts`  | `linuxShortcut`, `macShortcut`, `windowsShortcut`, `commandFile`: the icon as each system takes it                          | `make-icon.ts`                                                               |
| `make-icon.ts` | `makeIcon`, `IconError`: finds the desktop, and makes the icon there                                                        | `scripts/desktop-icon/index.ts`                                              |
| `owner.ts`     | `iconOwner`, `personsEnvironment`: whose desktop the icon goes on, when the install runs through `sudo`                     | `scripts/desktop-icon/index.ts`                                              |

[The Icon on the Desktop](#the-icon-on-the-desktop) says how they work
together.

### The Launcher Modules

| Module            | What it exports                                                                                                                                                                   | Who calls it                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `launch.ts`       | `launch`, `nodeArguments`, `exitCodeOf`, `holdsWindow`, `NOT_STARTED`: the decisions of the installed command; `runToEnd`: a program run to its end before the next one           | `app/staking/launcher/index.ts`, `scripts/build-and-start/`             |
| `process-host.ts` | `processHost`: the process a launcher runs in, which starts Node beside itself and hears the signals; `startWithChannel`: the same start, of a program that can be told something | `app/staking/launcher/index.ts`, `scripts/build-and-start/index.ts`     |
| `client-built.ts` | `tellClientBuilt`, `onClientBuilt`: the word to a running app that its client was built again, and the app's ear for it                                                           | `scripts/build-and-start/start-watched.ts`; the server's entry          |
| `enter-key.ts`    | `waitForEnter`: a wait for Enter that passes over what was typed before it                                                                                                        | `process-host.ts`                                                       |
| `open-option.ts`  | `OPEN_OPTION`: `--open`, the option that opens the page                                                                                                                           | `launch.ts`, `lib/desktop-icon/starts.ts`                               |
| `one-copy.ts`     | `oneCopy`, `runsAlready`, `deferTo`: finds the copy of the app that runs, takes the one place there is, and ends a start that found one                                           | The server's entry and `one-place.ts`; `scripts/build-and-start/cli.ts` |
| `open-page.ts`    | `openPage`: opens the app's page in the default browser, and says so when it did not open                                                                                         | The server's entry, `one-copy.ts`                                       |

[The Launcher](#the-launcher) says what the first decides, and
[One Copy at a Time](architecture.md#one-copy-at-a-time) how a running
copy is found.

### The Log Modules

| Module           | What it exports                                                                                      | Who calls it                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `log.ts`         | `createLog`, `throughLog`, and the `Log`, `LogEntry` and `LogPlace` types                            | Every module that logs, for the `Log` type; `app-logs.ts`, `places.ts`, the page's log |
| `log-line.ts`    | `formatLine`, `formatEntry`, `plainEntry`, `writeLine`, `cleanLine`, `categoryOf`, `CATEGORY_COLORS` | `places.ts`, the page's log, each `index.ts` in `scripts/` that only prints            |
| `colors.ts`      | The logs' named colors                                                                               | `log-line.ts`, the page's log                                                          |
| `ansi.ts`        | `styleOf`, `RESET`: 24-bit colors for a terminal                                                     | `log-line.ts`; `colors.ts` and the page's log, for a type                              |
| `places.ts`      | `terminal`, `everyLineIn`, `errorsIn`, `terminalLog`: the places a log is kept                       | `app-logs.ts`, the server's and the launcher's entries, two tools in `scripts/`        |
| `log-file.ts`    | `logFile`: a log kept in a file, within a size                                                       | `app-logs.ts`; `places.ts`, for a type                                                 |
| `app-logs.ts`    | `planLogs`, `openLogs`: the app's window and its two files, as the settings and the options say      | The server's entry                                                                     |
| `crash-watch.ts` | `watchForCrash`: writes an uncaught error to the log, and then ends the program                      | The server's entry                                                                     |

A module logs through the `Log` it is handed, and never knows where the
lines end up. So a test hands it one that only collects them. A log has
four levels: `info`, `warn`, `error` and `verbose`. A line of the last is
written only with `--verbose`. An error takes what was thrown too, and the
log keeps its stack.

A line starts with the time in UTC, written as ISO 8601, and then a
category in square brackets, such as `[staking]`, `[rpc]`, `[tx]` or
`[http]`. The word `WARN` or `ERROR` follows the category where it
applies. In the window each category has the colors that LP Ranger gives
the lines of the same role. The files hold no colors.

What no log ever holds is kept out in two places. The code names an
endpoint and never its address, names a request's path and never its
query, and has no line for a key or for what a person typed. The project's
own lint rule `gofurs-del-sol/no-secret-logging` watches for the first
kind of slip. And `log.ts` cuts each web address in a line, or in a stack,
after its host, in case an error of someone else's making carries one.
`cleanLine` writes a control character as its code, such as `\x1b`, so
text from outside cannot send commands to a terminal, or start a line of
its own.

### The Price Modules

| Module            | What it exports                                                                          | Who calls it                                     |
| ----------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `usd-prices.ts`   | `createUsdPrices`, `poolSource`, `geckoTerminalClient`                                   | The server's entry                               |
| `sea-creature.ts` | `openSeaCreatures`, `seaCreaturesFrom`, `seaCreatureScript`, and the `SeaCreatures` type | The server's entry; `lib/staking/`, for the type |

### The Rpc Modules

`lib/rpc/` is the Rpc Decider. [The Rpc Decider](#the-rpc-decider) says
how the modules work together.

| Module                  | What it exports                                                                                                                                                                                                                                                                                       | Who calls it                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `rpc-decider.ts`        | `createRpcDecider`, and the `RpcDecider` and `RpcStatus` types                                                                                                                                                                                                                                        | The server's entry; `lib/chain/`, for the types; the page's `rpc-dialog.ts`, for a type                                     |
| `answer-slot.ts`        | `confirmedSlotOf`: how far an answer shows its endpoint to have got; `slotOf`: the slot an answer is                                                                                                                                                                                                  | `rpc-decider.ts`, `health.ts`                                                                                               |
| `endpoint-records.ts`   | `createEndpointRecords`, `newStanding`: what is known of the endpoints, whichever order they are asked in, with the turns at each and its rests; `recordsBeside`: records apart, for a list with endpoints of a person's own, which share no more than the turns and the rests at those of `rpc.json` | `rpc-decider.ts`, `selection.ts`, `lib/chain/chain-orders.ts` and `past-lists.ts`                                           |
| `rests.ts`              | `createRests`: how long each endpoint is asked nothing after a rate limit, and whether that is too long to be waited out                                                                                                                                                                              | `endpoint-records.ts`                                                                                                       |
| `ranked.ts`             | `ranked`: a list in a person's order. It imports nothing, so the client uses it too                                                                                                                                                                                                                   | `history-providers.ts`, `lib/chain/chain-orders.ts`; the page's `rpc-dialog.ts` and `provider-changes.ts`                   |
| `history-providers.ts`  | `createHistoryProviders`: a person's list of the providers of the chain's past, as they see it, and each change of it. It holds no list itself                                                                                                                                                        | The server's entry and `settings-routes.ts`; the page's History Providers dialog, for the types                             |
| `provider-list.ts`      | `composeProviders`, `endpointsOf`, `readAddress`, `readKey`, `withFirst`, `withKey`, `requireRoom`, `newProvider`, `without`: that list, worked out from the settings and from what the person set                                                                                                    | `history-providers.ts`, `lib/chain/past-lists.ts`                                                                           |
| `selection.ts`          | `createSelection`: which endpoint is in use; and the `EndpointStatus` type                                                                                                                                                                                                                            | `rpc-decider.ts`; `history-providers.ts` and `lib/chain/past-chain.ts`, for the type                                        |
| `request-queue.ts`      | `createRequestQueue`: the requests of one list of endpoints, each waiting its turn, and the hold                                                                                                                                                                                                      | `rpc-decider.ts`; `selection.ts`, for a type                                                                                |
| `lanes.ts`              | `createLanes`, `pacingFor`, `systemClock`: a lane for each endpoint, which sends its requests no faster than its limits allow                                                                                                                                                                         | `request-queue.ts`, `endpoint-records.ts`, `endpoint.ts`, `rpc-decider.ts`, `lib/chain/chain-orders.ts` and `past-lists.ts` |
| `classify.ts`           | `classifyResponse`, `classifyThrown`, `rpcErrorOf`, `thrownText`, `retryAfterMs`                                                                                                                                                                                                                      | `rpc-decider.ts`                                                                                                            |
| `health.ts`             | `checkHealth`, `describeHealth`, `RpcAnswerError`                                                                                                                                                                                                                                                     | `rpc-decider.ts`, `selection.ts`; `endpoint-records.ts`, for a type                                                         |
| `outcome-window.ts`     | `createOutcomeWindow`: an endpoint's failure rate                                                                                                                                                                                                                                                     | `rpc-decider.ts`, `selection.ts`                                                                                            |
| `endpoint.ts`           | `endpointFrom`, `endpointId` (a hash of its URL, so that no record holds a key), `HTTP_ATTEMPTS`                                                                                                                                                                                                      | `rpc-decider.ts`, `selection.ts`, `lib/chain/past-lists.ts`                                                                 |
| `endpoint-transport.ts` | `createEndpointTransport`, `redact`; and `keepNoAddresses`, so that Node holds no address of a request                                                                                                                                                                                                | `endpoint.ts`; `app/staking/server/index.ts`, for the last                                                                  |
| `rpc-errors.ts`         | `RpcUnavailableError`, `RpcStoppedError`, `PastListEndedError`, `RpcMethodUnservedError`, and `NOT_RPC`, the words for an answer that is no rpc service's                                                                                                                                             | The other modules of `lib/rpc/`; `lib/chain/past-chain.ts` and `past-lists.ts`, `lib/staking/history.ts`                    |

### The Staking Modules

| Module               | What it exports                                                                                                                              | Who calls it                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `service.ts`         | `createStakingService`, `walletAddress`                                                                                                      | The server's entry and routes; the page's `main.ts`, for a type                                                                              |
| `pool-reads.ts`      | `createPoolReads`: the kept reads of the pool with a wallet, and of the Stats figures, which everyone shares                                 | `service.ts`                                                                                                                                 |
| `pasts.ts`           | `createPasts`: what the app holds of the chain's past, apart for each list of providers it was read through                                  | `service.ts`                                                                                                                                 |
| `api-paths.ts`       | `API_PATHS`, `CALENDAR_FORMATS`, `txPath`, and the types of the request bodies, with `OwnBody` for one that brings a person's settings along | The routes, the page, `api-schema.ts`, `calendar.ts`, `service.ts`                                                                           |
| `api-schema.ts`      | `apiBodies`: the checker of each request body; `WITH_OWN_BYTES`, the largest body that brings a person's settings along                      | The server's entry and routes                                                                                                                |
| `layouts.ts`         | `decodeStakePool`, `decodeReceipt`, `usedRewardPools`, `STAKE_POOL_SIZE` (1120), `RECEIPT_SIZE` (304), `AccountShapeError`                   | `pool-reader.ts`, `stats.ts`, `views.ts`, `pool-timeline.ts`                                                                                 |
| `math.ts`            | `stakeWeight`, `effectiveStakeOf`, `stakeTokensOf`, `claimableOf`, `rewardsPerStakeNow`, `lockupRecorded`, `fractionOf`                      | `plan.ts`, `views.ts`, `stats.ts`, `holders.ts`, `history-view.ts`                                                                           |
| `addresses.ts`       | `receiptAddress`, `receiptAddresses`, `tokenAccountAddress`                                                                                  | `plan.ts`, `pool-reader.ts`, `wallet-history.ts`, `kept-past.ts`                                                                             |
| `instructions.ts`    | `depositInstruction`, `claimAllInstruction`, `withdrawInstruction`, and the eight bytes that name each                                       | `plan.ts`, `past-calls.ts`                                                                                                                   |
| `pool-reader.ts`     | `readShape`, `readSnapshot`, `ShapeChangedError`                                                                                             | `pool-reads.ts`, `stats.ts`; other modules, for the types                                                                                    |
| `plan.ts`            | `planStake`, `planClaim`, `planUnstake`, and the `TxKind` and `TxSummary` types                                                              | `service.ts`; the tracker and the page, for the types                                                                                        |
| `views.ts`           | `poolViewOf`, `walletViewOf`, `stakeViewsOf`, `previewOf`, `rewardsNow`, `claimablesOf`, `circulatingOf`                                     | `service.ts`, `stats.ts`, `plan.ts`, `pool-timeline.ts`, `wallet-calendar.ts`                                                                |
| `view-types.ts`      | Types only: the shape of each answer the server gives the page                                                                               | The page; `service.ts`, `views.ts`, `calendar.ts`, `history-view.ts`                                                                         |
| `flags.ts`           | `poolFlags`: the pool's switches                                                                                                             | `plan.ts`, `views.ts`, `view-types.ts`, the page's `pool-panel.ts`                                                                           |
| `named-accounts.ts`  | `namedAccounts`: every account the app reads or names, with a label                                                                          | `service.ts`; the page's `settings-dialogs.ts`, for a type                                                                                   |
| `program-errors.ts`  | `explainFailure`, `failureOf`, `raisedBy`: a failure on the chain, in the person's terms, and the program that raised it, from the run's log | `lib/chain/build.ts`, `follow.ts`, `tx-tracker.ts`; `explain.ts`                                                                             |
| `explain.ts`         | `failureExplainer`                                                                                                                           | The server's entry; `service.ts`, for a type                                                                                                 |
| `stats.ts`           | `readStats`, `statsViewOf`, `stakersOf`, `sizeCounts`, `monthsBetween`                                                                       | `pool-reads.ts`, `service.ts`; the page, for the types                                                                                       |
| `holders.ts`         | `rankHolders`, `searchHolder`, `heatmapWindow`, `heatCell`                                                                                   | `stats.ts`, the page's `heatmaps.ts`                                                                                                         |
| `pool-timeline.ts`   | `poolTimelineOf`                                                                                                                             | `stats.ts`; the page's `pool-timeline.ts`, for the types                                                                                     |
| `history.ts`         | `createPoolHistory`, `dayOf`, the `PoolPast` type                                                                                            | The server's entry; `service.ts`, `pasts.ts`, `kept-past.ts`, `kept-exchange.ts` and `view-types.ts`, for the types; the page's activity map |
| `wallet-history.ts`  | `readWalletPast`, `createTransactionKeeper`, `followStakeNumber`, `oldestFirst`                                                              | `wallet-pasts.ts`, `history-view.ts`, `kept-past.ts`; `kept-exchange.ts` and `service.ts`, for a type                                        |
| `wallet-pasts.ts`    | `createWalletPasts`, `pastOfKept`: each wallet's past, read once and then brought up to date                                                 | `service.ts`, `kept-exchange.ts`; `pasts.ts`, for a type                                                                                     |
| `kept-past.ts`       | The stored shapes of the past, and `keptPoolOf`, `poolPastOf`, `keptWalletOf`, `walletKeptOf`                                                | `kept-exchange.ts`, `kept-schema.ts`, `wallet-pasts.ts`, `view-types.ts`                                                                     |
| `kept-join.ts`       | `further`, `laterOf`, `LAST_MOMENT`: how two readings of one past are joined                                                                 | `history.ts`, `wallet-pasts.ts`, `kept-schema.ts`; the page's `kept-past.ts`                                                                 |
| `kept-schema.ts`     | `keptChecker`: the check of a kept past against its stored shape                                                                             | The server's entry; `kept-exchange.ts` and `service.ts`, for a type                                                                          |
| `kept-exchange.ts`   | `createKeptExchange`: takes a kept past from a browser, where the settings let it, and gives it one to keep                                  | `service.ts`; `pasts.ts`, for a type                                                                                                         |
| `past-calls.ts`      | `pastStakeCall`: a past transaction, read as a deposit, a claim or a withdrawal                                                              | `wallet-history.ts`                                                                                                                          |
| `history-view.ts`    | `historyViewOf`: a wallet's open stakes and its past, as one list                                                                            | `service.ts`                                                                                                                                 |
| `calendar.ts`        | `calendarFile`, `assertZone`                                                                                                                 | `wallet-calendar.ts`, `service.ts`                                                                                                           |
| `wallet-calendar.ts` | `walletCalendar`: a wallet's calendar file, with the transactions that made its stakes                                                       | `service.ts`                                                                                                                                 |
| `log-lines.ts`       | `txText`, `txDescriber`, `walletLine`, `statsLine`: what the log says of a transaction, a wallet and the Stats figures                       | The server's entry, `pool-reads.ts`; `tx-tracker.ts`, for a type; the page's `log-lines.ts`                                                  |

### The Storage Modules

| Module                | What it exports                                                                                                                                   | Who calls it                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app-folders.ts`      | `appFolders`, `isInstalled`: the folders of the app's logs, and of what every copy of the account shares, for an installed app and for a checkout | The server's entry, `scripts/desktop-icon/index.ts`                                                                                              |
| `owner-only.ts`       | `OWNER_FILE`, `OWNER_FOLDER`: the modes that let only the account itself read what the app writes                                                 | `run-record.ts`, `lib/log/log-file.ts`                                                                                                           |
| `run-record.ts`       | `runRecordFile`, `recordOf`, `RUN_RECORD_FILE`: the note that a copy of the app runs                                                              | The server's entry; `lib/launcher/one-copy.ts`, for the types                                                                                    |
| `build-file.ts`       | `writeBuilt`, `writeFingerprinted`, `removeEarlier`, `namesIn`, `readIfPresent`, `isMissing`                                                      | The build, `scripts/build-pages-site/`, `scripts/build-release/`, `scripts/desktop-icon/`, `lib/config/read-config.ts`, `lib/http/page-files.ts` |
| `fingerprints.ts`     | `fingerprintedName`, `isFingerprinted`: a file's name with a fingerprint of what it holds                                                         | `build-file.ts`, `lib/http/page-files.ts`                                                                                                        |
| `repository-files.ts` | `repositoryFiles`, `folderReader`: the files git tracks or would track                                                                            | `lint:unused-modules`, `audit:keys`, `test:folders-kept`                                                                                         |

### The Token Logo Modules

| Module          | What it exports                                                                        | Who calls it                                |
| --------------- | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| `fetch-logo.ts` | `fetchLogo`, `LogoError`: one request for an image, with a time limit and a size limit | The build                                   |
| `png.ts`        | `pngSize`, `logoProblem`: whether bytes are a PNG image within the size allowed        | `fetch-logo.ts`, `saved-logo.ts`, the build |
| `saved-logo.ts` | `savedLogoAddress`: the look for a saved logo when the app starts                      | The server's entry                          |

### The Update Modules

| Module               | What it exports                                                                                                                                                                                                                                                                                                                                                 | Who calls it                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `release-check.ts`   | `createReleaseCheck`: whether a newer version is out; and the `UpdateView` type                                                                                                                                                                                                                                                                                 | The server's entry; its routes and the page's `updates-dialog.ts`, for the types |
| `update-commands.ts` | `installWayOf`: how a copy was installed; `needsSudo`: whether npm needs `sudo` to replace it; `updateCommands`: what a person types to update it; `startCommand`: what a person types to start an app that npm installed; `SCRIPTS_ALLOWED`: the packages whose install script that command lets npm run; and the `InstallWay` type, `npm`, `git` or `release` | `release-check.ts`, `scripts/build-page/`                                        |

The app asks when the page's dialog _Check for Updates_ opens, and never
by itself. Whom it asks follows from how the copy was installed, which its
own folder tells: npm's folder is in one named `node_modules`, a clone has
git's folder `.git` in it, and the download of a release has neither.

- **From npm:** npm's registry, for the package's latest version. A release
  reaches npm some time after GitHub, once the owner has approved it there. So
  the app offers no version that npm could not install yet.
- **From source, or from a release's download:** GitHub, for the project's
  latest release. A release's tag is always the version in `package.json`,
  since the workflow that publishes a release refuses any other.

The app compares that version with the one that runs, as npm does, through
the package `semver`. An answer is kept for `cacheMinutes`: 5 as shipped,
in `config/defaults/updates.json`. The commands are constants of the code.
No answer from outside, and no path of the computer, goes into them. npm's
has `sudo` in front where the app may not write into the folder that npm
installed it in: the system's, and not the person's own. On Windows, it
begins with `npm.cmd`, and the command that starts the app ends in `.cmd`
too ([why](infra.md#powershell-scripts-on-windows)). A copy from a
release's download has no command: the dialog says to download the new
version the same way. `tests/update-commands.test.ts` holds the commands to
those of the README, of the User Manual and of the installation notes.

### The Page Helper Modules

| Module             | What it exports                                                                                                                                                                                                   | Who calls it                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `api.ts`           | `getJson`, `postJson`, `getBytes`, `readJson`, `logFailed`, `ApiError`, `isAbort`, `NOT_ANSWERING`, `OTHER_VERSION`                                                                                               | Every page module that asks the server                                                |
| `page-log.ts`      | `pageLog`, `consoleParts`, `PAGE_COLORS`: the page's one way to the browser's console                                                                                                                             | Every page module that logs                                                           |
| `uncaught.ts`      | `watchUncaught`: hears each error of the page that nothing caught, logs it, and has the person told                                                                                                               | `main.ts`                                                                             |
| `browser-store.ts` | `browserStore`, `localStorageOrNull`, `storageManagerOrNull`, `askToPersist`: the page's one way to the browser's storage                                                                                         | `main.ts` and `token-logos.ts`; `kept-past.ts` and `local-settings.ts`, for the types |
| `browser.ts`       | `isSafari`, `browserFacts`: whether the page is in Safari; `viewportFor`: how wide a phone or a tablet lays the app out                                                                                           | `main.ts`                                                                             |
| `dom.ts`           | `byId`, `within`, `setVisible`: typed lookups of elements; `onPress`: a button that is off while the app works on a press, and keeps the focus; `liveLine`: a line that a screen reader reads out when it changes | Most page modules                                                                     |
| `latest.ts`        | `latest`: a read of which only the latest answer is drawn                                                                                                                                                         | `main.ts`, and each page module with a read of its own                                |
| `next-read.ts`     | `nextRead`: the timer of a page's next read, which waits while the page is out of view                                                                                                                            | `main.ts`, `stats-panel.ts`                                                           |
| `rank-list.ts`     | `createRankList`: a list whose rows a person drags up and down, or moves with two buttons                                                                                                                         | `rpc-dialog.ts`, `providers-dialog.ts`                                                |
| `rank-geometry.ts` | `landingPlace`, `landingLine`, `shiftWithin`, `scrollSpeed`: the arithmetic of such a drag                                                                                                                        | `rank-list.ts`                                                                        |
| `template.ts`      | `cloneTemplate`, `part`                                                                                                                                                                                           | Every page module that makes elements                                                 |

## The App

The app is `app/staking/`: the server in `server/`, the page in `ui/`,
the installed command's entry in `launcher/`, and the built files in
`dist/`.

### The Server's Wiring

`app/staking/server/index.ts` builds every part once and hands each part
the others it needs. In order:

1. **The options and the logs.** `buildCommand` in `cli.ts` reads the
   options. `openLogs` opens the logs, where `logging.json` and the
   options say. So everything after this is in the log, and
   `watchForCrash` writes an uncaught error there too. Then
   `watchForShutdown` waits for Ctrl+C, SIGTERM or a closed window
   ([Shutdown](architecture.md#shutdown)).
2. **The copy that runs.** `onePlace` in `one-place.ts` names the one
   place there is for a running copy. A copy is looked for there, by its
   record. When there is one, `deferTo` says so in the log, opens its page
   if `--open` was given, and the start ends
   ([One Copy at a Time](architecture.md#one-copy-at-a-time)).
3. **The settings.** `loadSettings` in `settings.ts` loads the other
   fourteen files of `config/defaults/` that the app uses: all but
   `spin.json`. `--port` replaces the `port` of `server.json`. A file that
   breaks its schema gives one line in the log, and ends the start with
   exit code 1. The settings the client starts with are picked from the
   same files (`loadClientSettings`).
4. **The client's files.** `appFiles` reads each of them once, from
   `app/staking/dist/`, and puts those settings into the HTML.
   `requirePageBuilt` stops the start when a page is missing there, or a
   file that a page names. `savedLogoAddress` looks once for each saved
   logo. What was read stands until the app stops.
5. **The port.** `reserve` listens before anything asks the chain. When
   the port is in use, what has it is asked for the app's name, so a copy
   that left no record is found here. From now on this copy's record is
   there, and `--open` opens the page.
   Until step 8, `startingHandler` in `starting.ts` serves the page and
   its files, and answers each request of the API with status 503 and
   `The app is still starting. It goes on by itself once it is ready.`
6. **The chain and the parts.** `createChainOrders` opens the endpoints in
   the order of `rpc.json`: it checks every one and picks one. The orders
   that people set are opened as their requests come. `createPastLists`
   opens the shipped list of the providers of the past, and has them checked
   in the background. Then come the failure
   explainer, the Sea Creature sizes, the transaction tracker, the prices,
   and the staking service, which is handed all of them. It is handed a
   way to make the pool's history too, since it makes one for each list of
   providers that is open.
7. **One read of the pool.** `service.overview` reads the stake pool
   before the API answers. A pool the chain does not hold stops the
   start, with a line that names the settings to check.
8. **The handler.** `port.serve` takes `createPageHandler` with the file
   map and two route lists: `apiRoutes` and `settingsRoutes`. The app runs
   now, so `begin` takes the errors of the earlier runs out of the error
   log. A start that failed before this step has left them there, beside its
   own.

An error during the start closes the server and the Sea Creature
worker. An error written for the person is one `[staking] ERROR` line,
and the exit code is 1. Any other error is a bug: its stack is in the log
and in the error log too.

### The Routes

`app/staking/server/routes.ts` holds sixteen routes, and
`settings-routes.ts` beside it the six of the rpc endpoints and of the
providers of the chain's past.
[The API Layer](architecture.md#the-api-layer) lists each path. A route is
a method, a path pattern and a handler (`Route` in
`lib/http/page-handler.ts`). A handler reads its body with
`readJsonObject` and passes it through its schema's checker before it
calls the service. A body may be 56 KiB long (`WITH_OWN_BYTES`): 16 KiB
for the request itself, and 40 KiB for the person's settings. Four requests
can also bring what the browser kept of the past, and may be longer by as much
as it may keep: `/api/activity`, `/api/history`, `/api/calendar` and
`/api/kept/hand`.
`withDeadline` bounds the service's work, and answers with status 503 past
the deadline. Work that prepares a transaction is told to give up then, so
none is registered after the page was told that none was. `untilOver` bounds
the work on the past, and tells it as soon as the request is over, also when
its browser is gone: a list of providers that the request brought is let go
then. A handler that
cannot answer throws, and `failure` in `lib/http/respond.ts` turns the
error into the answer: a `UserError` with its message and status, and
anything else as status 500 and
`Something went wrong in the app. Its error log says what: the User Manual, under Troubleshooting, says where that is.`
The error itself goes to the log with its stack, in a line that names the
request's method and path.

### The Files It Serves

`app/staking/server/app-files.ts` lists the files. The build writes them all
into one folder, `app/staking/dist/`. The server reads each once, as it
starts (`lib/http/page-files.ts`), and serves it from memory. A build or an
update that replaces the files does not reach a running app, so its page and
its server are always of one version. A change of a page, the stylesheet or
a logo shows once the app is built and started again, and the tab reloaded.
Only an app that `npm run build-and-start` started reads the files again while
it runs, whenever that command has built them anew ([The Watch](#the-watch)).
A change of a setting needs no build: the app's HTML goes out with this run's
settings for the client in it
([Settings, From the Files to a Request](#settings-from-the-files-to-a-request)).

| Plain address             | Made from                             | Notes                                                            |
| ------------------------- | ------------------------------------- | ---------------------------------------------------------------- |
| `/`                       | `app/staking/ui/index.html`           | The app's page, as the build assembles it                        |
| `/app.js`                 | `app/staking/ui/main.ts`              | The page's script, as the build bundles it                       |
| `/styles.css`             | `app/staking/ui/styles.css`           | The one stylesheet, as it is written                             |
| `/user-manual.html`       | `app/staking/ui/user-manual.html`     | The User Manual, as it is written but for the names of its files |
| `/disclosure.html`        | `app/staking/ui/disclosure.html`      | The Disclosure, likewise                                         |
| `/favicon.svg`            | `app/staking/ui/favicon.svg`          | The page's icon                                                  |
| `/favicon.ico`            | `app/staking/ui/favicon.ico`          | The same icon, at 16, 32, 48 and 256 pixels                      |
| `/apple-touch-icon.png`   | `app/staking/ui/apple-touch-icon.png` | The same icon, for the home screen of an iPhone                  |
| `/token-logo.png`         | The internet                          | The coin's logo. Status 404 when the build saved none            |
| `/staking-token-logo.png` | The internet                          | The staking token's logo. Status 404 likewise                    |

The **plain address** is the one that a page's source names a file by.
Each of the app's own files but the three pages has a **fingerprint** in its
name: the first 16 characters of its content's SHA-256 hash. `app.js` is
built as `app-fb37162493044714.js`, for one, and is served at
`/app-fb37162493044714.js`. The build writes each file under that name, puts
the names into the three pages, and removes what an earlier build wrote of
the file (`scripts/build-page/write-client.ts`, `lib/storage/fingerprints.ts`):

- **A page's source names a file by its plain address**, whole
  (`/styles.css`) or from the page's own place (`styles.css`). Each `href`
  and `src` that names a listed file is replaced.
- **Such a file is served only when its name fits what it holds.** So one
  that was changed in the folder by hand is not served, and the app says that
  it is not built.
- **The two logos are not the app's own** (`fetched` in that list). Each has
  a plain name in the folder, such as `token-logo.png`. The server puts the
  fingerprint into its address alone, as it starts.
- **Page code is told an address by the server**, as those of the two
  logos (`coinLogo` and `stakingLogo` in the answer of `/api/app`). The
  stylesheet names no file.
- **A plain address gives no file.** So a file that is named in any other
  way is missing at once, and not only after an update. The one exception
  is `/favicon.ico`, which a browser also asks for by itself.

`secured` in `lib/http/respond.ts` tells the browser what it may keep, in
the `Cache-Control` header:

| Answer                                                | `Cache-Control`                       | What the browser does                                       |
| ----------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------- |
| A file with a fingerprint in its name                 | `public, max-age=31536000, immutable` | It keeps the file for a year, and does not ask for it again |
| All else: the three pages, and each answer of the API | `no-cache, no-store, must-revalidate` | It keeps no copy, and asks each time                        |

With `no-cache` alone, a browser would keep a copy of a page, and ask
whether the copy is still good. But it does not ask when it is started
again and opens its last tabs. After an update, such a tab would show the
app's old version.

Any other address gets status 404 and `{"error":"Not found."}`
(`lib/http/unknown-address.ts`). The page asks only for addresses that its
own server knows. So it takes that answer for a server of another version,
and says so (`OTHER_VERSION` in `lib/ui/api.ts`).

The icon is the color wheel of the pages' header, `.gofurs-brand-mark`
in `styles.css`. CSS draws the wheel there with a gradient that runs
around a point, which SVG lacks, so `favicon.svg` draws it in 120
slices. A current browser uses that file. The other two show the same
wheel to whoever takes no SVG. A browser also asks for `/favicon.ico` by
itself when a tab shows something that names no icon, such as an image.
A fourth file, `app/staking/ui/desktop.png`, is not served: it is the
picture of the icon on a Linux desktop, and Windows takes the largest size
of `favicon.ico`. The four files are drawn once and kept in the
repository. A change of the wheel in the stylesheet needs them drawn anew:
`tests/page-icon.test.ts` compares each with the stylesheet, and fails
until they match.

### The Page's Modules

`app/staking/ui/main.ts` is the page's entry. It opens the page behind the
Disclosure, reads the settings out of the HTML (`client-info.ts`), and
reads `/api/app` once. Then it sets up what is kept in the browser, behind
a notice in Safari: what the person set, the final part of the chain's
past, and a copy of each token's logo. It wires the modules below to the
overview read. The modules, grouped by what the person sees:

| What the person sees                  | Modules in `app/staking/ui/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The card "Your Stakes"                | `stakes-panel.ts`, `stake-row.ts`, `wallet-unread.ts`, `calendar-download.ts`, `usd.ts`, `marks.ts` (an amount, with its token's logo), `time-mark.ts` (a time still to come, with the day of the week), `size-mark.ts` (a Sea Creature size, with its symbol), `format.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The card "Stake Gofurs del Sol"       | `stake-form.ts`, `stake-input.ts`; `actions.ts` and `confirm.ts`, which put each action to the person to confirm                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| The card "Your Transaction"           | `tx-flow.ts`, which prepares, has signed and follows a transaction; `tx-panel.ts`, which draws its five steps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The timeline of the wallet's stakes   | `history-loader.ts`, `stake-timeline.ts`, `timeline-layout.ts`, `timeline-chart.ts`, `timeline-rewards.ts`, `stake-facts.ts`, `stake-detail.ts`, `stake-worth.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The card "The Staking Pool"           | `pool-panel.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The Stats section                     | `stats-panel.ts`, `charts.ts`, `chart-bars.ts`, `chart-scroll.ts` (a chart that is wider than its figure), `chart-symbols.ts` (the symbols in front of a chart's names), `chart-figure.ts`, `chart-theme.ts`, `chart-words.ts`, `weight-chart.ts`, `activity-map.ts`, `activity-days.ts`, `pool-timeline.ts`, `heatmaps.ts`, `wallet-search.ts`, `staker-list.ts`                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The header, the dialogs and the menus | `home-link.ts` (the color wheel and the app's name, which return the page to its start), `token-logos.ts` (the logos of the coin and of the staking token, the app's or the copies that the browser stores), `dialogs.ts`, `menus.ts`, `settings-dialogs.ts`, `rpc-dialog.ts` (Network Connection) and `providers-dialog.ts` (History Providers), which share the row of `endpoint-row.ts`, with `provider-changes.ts` (the steps of a change of the providers), `change-turns.ts` and `providers-words.ts`, `price-updates.ts`, `local-settings-dialog.ts` (Clear Local Settings), `help-dialogs.ts` (the Help menu, with Donate and About), `updates-dialog.ts` (Check for Updates), `endpoint-words.ts`, `said-line.ts`, `disclosure.ts`, `notices.ts`, `copy.ts`, `links.ts`, `wallets.ts` |
| What the person set                   | `local-settings.ts`, which keeps it in the browser and hands it to each request that needs it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| What the browser keeps of the past    | `kept-past.ts`, which gives it to each request that needs it, and keeps what the answer has; `kept-dialog.ts`, the dialog Stored History; `storage-notice.ts`, Safari's notice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Help and the User Manual              | `help.ts`, with `user-manual.html`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The page's log, in the console        | `log-lines.ts`: what the log says of each answer of the server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

The Stats section draws tiles, six charts, a map of the pool's activity
day by day, the timeline of the pool's open stakes, two heat maps and a
list of the largest stakers. The activity map is a table: weeks are
columns, Sunday is the top row, and days are UTC days. It is drawn from the
pool's past, which `stats-panel.ts` reads by itself, so the other figures do
not wait for it. The dialogs are native `<dialog>` elements, and the menus are
popovers. `wallets.ts` is the only module that imports the Wallet Standard
packages.

### Settings, From the Files to a Request

The server's settings files give each client its initial settings, and
what a person sets in their own browser takes precedence.
[How the Settings Reach a Client](architecture.md#how-the-settings-reach-a-client)
gives the steps. In the code:

- **What the client starts with** is `ClientSettings` in
  `lib/config/client-settings.ts`. `loadClientSettings` picks each value by
  name from the checked files, so a new setting of a file does not get into
  the client by itself. No address of `rpc.json` is among them, since one
  in an override can hold the host's own key.
- **The block.** `withSettings` in `lib/config/settings-block.ts` puts them
  into the element with the id `gofurs-settings` (`SETTINGS_BLOCK`): a
  `<script type="application/json">`, which a browser never runs. In
  `app/staking/ui/index.html` it holds `{}`. The build fills it, and the
  server fills it anew each time it serves the HTML. Each `<` is written as
  `\u003c`, so no value can end the block early.
- **What a person sets** is `OwnSettings` in `lib/config/own-settings.ts`:
  how often prices are updated, the order of the rpc endpoints
  (`rpcOrder`, a list of their names), and their list of history
  providers. What was never set is missing. `createLocalSettings` in
  `app/staking/ui/local-settings.ts` keeps it in the browser's
  `localStorage`, under a key of its own. It reads it once, as the tab
  opens. What the browser refuses to store holds until the tab is closed,
  and the person is told so. A stored value of another shape counts as
  nothing set.
- **Each open tab runs by itself.** It goes by what it read as it opened,
  and by what is set in it, until it is reloaded. All open tabs use the
  same storage. So a tab stores only the setting that was changed in it,
  and leaves the rest as it is stored, since another tab may have set it.
- **The two together.** `priceMinutesOf`, `ranked` and `composeProviders`
  lay what is set over what the files say. The client and the server both
  call the first two, so the two never differ.
- **The request.** `along` adds it to a body as `own`, only where something
  is set. A request that reads or changes the network as it is now needs
  only the order of the endpoints. `orderAlong` adds that alone, so such a
  request holds no key. The server checks what it is sent against a schema
  of the same shape (`OWN` in `lib/staking/api-schema.ts`), since a
  browser's storage can be changed by its owner.
- **A change of the order of the endpoints** needs no server: the client
  stores it at once, and asks right after how the endpoints stand in it.
- **A change of the providers** needs the server, which checks a provider
  before it is used. The client sends its list and the change, and gets the
  new list back, for the browser to keep. `change-turns.ts` says whose turn
  it is among the changes a person asks for: a newer move of a row takes the
  place of the one under way, and any other change waits for its end.
- **A clearing** removes what is stored, and the initial settings hold again
  in that tab. A change of the providers that the tab asked for before it is
  not stored after it, and the person is told so (`keepList` in
  `app/staking/ui/provider-changes.ts`). `spec/settings.pml` checks this and
  the turns above in every order of events, up to the server and back.
  [spec/README.md](../spec/README.md#settingspml) gives each rule.

## The Page's Rules in Practice

The page's rules are in [CLAUDE.md](../CLAUDE.md). This section says how
the code keeps each one, and which tool checks it.

- **Templates, never markup strings.** Every repeated piece of the page is
  a `<template>` element in `index.html`. `cloneTemplate(id, type)` clones
  one, and `part(root, name, type)` finds an element in the clone by its
  `data-part` name. Page code sets text and attributes on the clone.
  ESLint, the linter for the TypeScript code, refuses `innerHTML`,
  `insertAdjacentHTML`, `document.write`, and every other way to hand a
  page a string to read as HTML (`NO_HTML_SINKS` in `eslint.config.ts`).
- **One way to the server.** `lib/ui/api.ts` is the only page module that
  sends a request. `postJson` adds the `X-Gofurs` header that every POST
  needs. `getJson` and `postJson` turn every failure into an `ApiError`
  whose message the page can show. When the server does not answer, the
  message is: "The app's server is not answering. If you run it on this
  computer, check that the terminal window it runs in is still open, and
  start the app again if it is not. Then try again." ESLint refuses
  `fetch`, `XMLHttpRequest`, `WebSocket` and `EventSource` in any other
  page code.
- **One way to the browser's storage.** `lib/ui/browser-store.ts` is the
  only page module that keeps data in the browser. It keeps four values,
  each under a key of its own: what the person set, the final part of the
  chain's past, and a copy of the logo of each of the two tokens. The
  page's entry asks the browser for its local storage and hands it in, so
  the module touches nothing when it is loaded. A read that fails gives
  `null`, and a write says whether it was kept, found no room, or was
  refused. ESLint refuses `localStorage`, `sessionStorage`, `indexedDB`,
  `caches` and `cookieStore` in any other page code.
- **One way to the console.** Page code logs through `lib/ui/page-log.ts`
  alone. So each line has the same shape as the server's, and starts with
  the package's name, by which it can be told from the lines of the
  person's extensions. ESLint refuses `console` in any other page code.
  The page logs what it read, each step of a transaction, what it stored,
  and why something failed. Each call to the server is a line of its own,
  at the level `debug`, which a browser hides until it is asked for.
- **An error that nothing caught is told.** `lib/ui/uncaught.ts` hears it,
  logs it with its stack, and has the page show a notice. An error of
  another script, such as a wallet's extension, is logged as a warning
  only. The script at the top of an error's stack is the one that made
  it, whichever script it was called from.
- **The words fit the wallet's state.** A page with no figures of a
  wallet has none for one of three reasons: no wallet is connected, the
  connected one is being read, or it could not be read.
  `app/staking/ui/wallet-unread.ts` holds what each part of the page says
  for each, so that no part asks for a wallet that is connected.
- **A browser's name is asked once.** Page code tests for a feature,
  and never for a browser. The one exception is `isSafari` in
  `lib/ui/browser.ts`, which `main.ts` asks before it stores anything:
  Safari's deletion of a site's storage is a rule of the browser, and no
  feature to test for.
- **Class names start with `gofurs-`.** Every class matches
  `^gofurs-[a-z0-9]+(-[a-z0-9]+)*$`. stylelint, the linter for CSS,
  checks the stylesheet (`selector-class-pattern` in
  `.stylelintrc.json`). html-validate, the checker for HTML, checks the
  markup (`class-pattern` in `.htmlvalidate.json`).
- **Each color is written once.** `styles.css` writes each color code
  once, as a variable named for the color, such as `--gofurs-azure`. A
  second set of variables names roles, such as `--gofurs-action` and
  `--gofurs-error`, and each role names a color. A tint mixes a role
  with the page's color through `color-mix`. The charts read the same
  variables by name (`chart-theme.ts`), so the page code holds no color.
  html-validate refuses an inline style, and stylelint refuses
  `!important`.
- **Dates in UTC and in local time.** `bothTimes` and `utcAndLocal` in
  `format.ts` write every time twice, each with its zone's code, such as
  `2026-12-25 15:42 UTC · 2026-12-25 10:42 EST`. Where the two need two
  lines, the first ends behind the dot (`DOT`). The two lines that say
  when figures were read, in the cards _Your Stakes_ and _Stats_, are the
  exception: `localTime` writes theirs, in local time alone. A time at
  which a stake will unlock has the day of the week in front of each of
  the two, such as `Friday, 2026-12-25 15:42 UTC`, to prepare the person
  for the unstaking. `weekdayOf` in `lib/weekday.ts` names the day. In a
  panel, such a time is a piece of a line (`TimeAhead` in `marks.ts`), and
  `time-mark.ts` draws it: each of the two has a line of its own, which
  breaks before the clock alone.
- **`---` for missing data.** `MISSING` in `format.ts` is the text the
  page writes for a value it does not have.
- **Help lives in the User Manual.** Each explanation is written once,
  in `user-manual.html`, as a section marked `data-help` with the
  topic's key. The build copies those sections into the app's page,
  inside the template `gofurs-help-topics`. A circled "i" is a button
  that carries the same key, and `help.ts` opens the one help dialog
  with that topic and a link to it in the manual.
- **The accuracy notice is written once.** The notice, "A Best Effort,
  Not an Audit", is in the manual at `#accuracy`. The build copies it
  into the app's page, inside the template `gofurs-accuracy-notice`. A
  help topic marks the place for the notice with `data-notice`, on the
  paragraph that links to it, and `showNotice` in `help.ts` puts a copy
  of the notice before that paragraph in the help dialog. Only the
  `stats` topic has that mark, so the circled "i" of the Stats section
  shows the notice itself. Every other topic that states a rule of
  staking refers to the notice by a link.
- **The server is the source of truth.** The page works out no amount.
  After each action it reads the overview again, and it shows a
  transaction as the server reports it.

## The Rpc Decider

The Rpc Decider (`lib/rpc/`) is the one way the project reaches the
chain. `createRpcDecider` builds one rpc client of `@solana/kit` over a
transport of its own, and every call of the chain client passes through
that transport. `endpoints` in `rpc.json` lists the endpoints that answer
everything but the chain's past. The app runs a decider for each order of
them that is in use ([The Endpoints in Each Person's
Order](#the-endpoints-in-each-persons-order)), and one for each list of the
providers of the past
([The Providers of the Past](#the-providers-of-the-past)). ESLint refuses
kit's rpc factories, and the packages that open a connection to an
endpoint, in every file but `lib/rpc/rpc-decider.ts`. The settings are in
`config/defaults/rpc.json`, and
[docs/infra.md](infra.md#the-rpc-endpoints) lists the endpoints and
limits as shipped.

### One Request's Path

1. **The queue.** The request waits its turn in the lane of the endpoint
   in use (`request-queue.ts`, `lanes.ts`), first in first out. The
   methods in `urgentMethods` go ahead of the others: they are those of a
   transaction, which can land for about a minute only. The lane paces
   requests by the endpoint's published limits, less
   `pacingMarginPercent`: 10 as shipped. The methods in `heavyMethods`
   have a slower pace of their own.
2. **The endpoint.** The request goes to the endpoint that selection
   names. A method that `rpc.json` lists under that endpoint's
   `unservedMethods` goes to the first endpoint in the list that
   serves it, for this request alone. When none does, the request fails
   at once with `RpcMethodUnservedError`.
3. **One attempt.** `endpoint-transport.ts` sends one HTTP request,
   bounded by `timeoutMs`: 20,000 milliseconds as shipped. It reads at
   most `maxAnswerBytes` of the answer: 32,000,000 as shipped. It follows
   no redirect, since the other address could be anyone's and need not be
   https. `classify.ts` names the outcome, and `outcome-window.ts` counts
   it toward the endpoint's failure rate.
4. **The retry.** On the endpoint's fault, the decider reports the
   failure to selection and asks again, `retryDelayMs` later: 500
   milliseconds as shipped. When selection moved, it asks the new
   endpoint without that delay.

This loop is the one retry for every rpc call, and it never gives up by
itself. A caller that needs a bound passes an abort signal, as a route's
deadline does.

### How an Outcome Is Classified

| Verdict        | What counts as it                                                                                                                                                                                                                                       | What the decider does                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ok`           | A result                                                                                                                                                                                                                                                | Hands it back, and notes the success                                                   |
| `answer`       | The request's own error, such as HTTP 400 or 413, or JSON-RPC -32002                                                                                                                                                                                    | Hands it back: asking again would change nothing                                       |
| `fault`        | No connection, a timeout, a redirect, HTTP 5xx, 401, 402, 403, 404, 405, 408, 410 or 421, an answer larger than `maxAnswerBytes`, a body that is not JSON or holds neither a result nor an error with a code, JSON-RPC -32005, -32016, -32019 or -32603 | Counts a failure, and asks again                                                       |
| `rate-limited` | HTTP 429, JSON-RPC -32429, or a message that speaks of a rate limit                                                                                                                                                                                     | Counts a failure, and the endpoint rests                                               |
| `capability`   | JSON-RPC -32601, -32010 or -32011: the endpoint cannot serve this method, or this request of it                                                                                                                                                         | Asks another endpoint, for this request alone. Nothing is counted against the endpoint |
| `aborted`      | The caller gave up                                                                                                                                                                                                                                      | Hands the abort back                                                                   |

After a rate limit the endpoint rests (`rests.ts`): nobody asks it
anything, also one whose request stands in the queue already. The rest is
as long as the `Retry-After` header says, or `retryAfterFallbackSeconds`
when there is none: 5 seconds as shipped. It doubles with each rate limit
in a row, up to `maxRateLimitPenaltyMs`: 60,000 milliseconds as shipped.
Requests sent together can be refused together, and that counts as one:
the next in a row is one that comes after the rest. Only an answer to a
request sent after the rest ends the row.

An endpoint can ask for a longer rest than that. It is not waited out
while another endpoint can answer: the endpoint is out of service until
the rest is over, and the next one is asked. No rest is longer than an
hour, since a `Retry-After` can be a mistake.

### Failover, Return and the Hold

`selection.ts` decides which endpoint is in use. A decider's list is in
failover order, and its first endpoint is the one preferred.

- **At start,** every endpoint is checked. One that serves another
  network is set aside for the run. The first healthy one is used. When
  none is healthy, the app does not start. An order that a person set
  starts with its first request: its endpoints are checked in turn until
  one is healthy.
- **A move** happens only when the endpoint in use is out of service: at
  least `ratePercentage` of its requests failed within
  `rateDurationMinutes`, 50 percent within 5 minutes as shipped, or it
  asked for a long rest. The endpoints after it are checked in turn, then
  those before it. The first healthy one takes over for `stickyMinutes`:
  60 as shipped. A list of one endpoint never moves.
- **The hold.** When no other endpoint is healthy, the failing one is
  checked last. If it passes, it stays in use. If not, every request
  waits in the queue for `allEndpointsDownPauseMinutes`: 1 as shipped.
  After the hold, the list starts over from its first endpoint. A
  request that was under way when the hold began can still fail, and
  starts no move: it would put another endpoint in the first one's
  place.
- **The return.** Once the sticky time is over, the next request starts
  a check of the first endpoint in the background. Selection returns to
  it only if it passes. Otherwise it stays for another `stickyMinutes`.
  Nothing runs on a timer: each check starts from a request.
- **One decision at a time.** A move is one shared promise, so ten
  failures at once move selection once. A move and a return never
  overlap, and no move starts during the hold: `spec/rpc-failover.pml`
  checks both rules.
- **What the page shows.** `status` gives each endpoint's state, and
  what was found wrong when it was last asked: for one that is down, and
  for the one in use while it fails. The last matters most for a list of
  one, which never moves. A good answer takes it back.

### The Endpoints in Each Person's Order

A person ranks the endpoints of `rpc.json` in the app, under _Settings_,
_Network Connection_. Their browser keeps the order, as a list of names, and
each request brings it along. `lib/chain/chain-orders.ts` uses it for that
request.

- **A chain client for each order**, with a decider of its own: which
  endpoint is in use, and when to move on, depend on the order. `ranked` puts
  the endpoints in it. One that the order does not name comes after the rest,
  and a name that stands for none is passed over.
- **The open orders.** That of `rpc.json` is always open, for everyone who
  set none. Of the others, the eight used last stay open (`ORDERS_KEPT`), and
  one that is in use is never let go: a transaction may be followed through
  it.
- **What the orders share** is what is known of the endpoints themselves
  (`endpoint-records.ts`): the lane in which each one's requests wait, so
  that all orders together stay under its limits; its rest after a rate
  limit; what its last check said; and the newest slot seen at any of
  them.
- **The answers are everyone's.** The endpoints are the same in every order,
  and so is what they tell. So the kept reads of the pool
  (`lib/staking/pool-reads.ts`) are one copy for everyone. A read is made in
  the order of the person whose request began it.
- **One slot floor where it matters.** Each order's reads are held to the
  newest slot that its own endpoints have shown. As a transaction is signed,
  and as one settles, `raiseFloor` holds every order to the newest slot seen
  in any. A signed transaction is then checked by no endpoint that lacks the
  block it was prepared from, and no read after a landing shows the chain
  from before it.

### The Providers of the Past

Few endpoints keep the chain's whole past. One that keeps only its last
days answers a question about older transactions with nothing, and with no
error. So the reads of the past have a list of their own,
`historyEndpoints` in `rpc.json`, and a decider of their own with the
rules above. A person can set another list in the app, which their browser
keeps and sends along with each request that reads the past.

- **The list.** `provider-list.ts` composes it from the settings and from
  what the person set under _Settings_, _History Providers_: providers
  they added by address, their keys, and their order. A service whose
  address has a place for a key (`httpTemplate`) is passed over until the
  person gives one. The list ends at ten providers. One of the settings'
  that finds no room is left out until the person removes another.
- **A change.** `history-providers.ts` checks a new provider, or a new
  key, before it takes it. It answers with the new list, for the person's
  browser to keep, and holds none itself.
- **The shipped list is always open.** `lib/chain/past-lists.ts` opens it as
  the app starts, with a decider of its own. Every request that brings no list
  goes by it.
- **A list that a request brings is there for that request alone.** `use`
  opens it, with a decider of its own, and lets it go as soon as the request
  is over: answered, out of time, or left by its browser. What was read
  through it goes too (`lib/staking/pasts.ts`), and a read that still goes on
  through it ends. So neither a key, nor an address, nor what a provider said
  stays on the server. What is worth keeping is in the answer, for the
  person's browser to keep, and comes along with the next request.
- **Requests that bring the very same list at one time share it**, such as the
  two for the activity map and for the wallet's past as a page opens. Its
  providers are then checked once. The list goes with the last of them, and
  none of them ends the reads of another: `spec/settings.pml` checks both.
- **Lists never mix.** What was worked out from the reads of a list is held
  for that list alone: the pool's past, the wallets' pasts, and their exchange
  with the browser. So is what is known of its providers, such as how far each
  has got (`recordsBeside` in `lib/rpc/endpoint-records.ts`). So what a
  provider of one person's choosing says is no part of what the others are
  shown, and holds none of them up. One person's key is never used for
  another. One case joins the two: when a person gives up a list of their own,
  their browser hands the past that it stored to the shipped list. A server
  that takes nothing from a browser closes that, too (`characters` under
  `browser` in `history.json`, set to 0).
- **One pace for the providers of `rpc.json`.** The turns at each of them, and
  its rest after a rate limit, count for every list that it is in, since a
  provider's limits count the requests of this computer. A provider that a
  person added, or has a key of their own to, is paced for their list alone.
- **When a person's own list is checked.** For each request that needs the
  past, its providers are checked in their order until one can be used, and the
  rest are not asked. The page also has them checked as the dialog opens and
  after a change (`check` in the body of `POST /api/history-providers`), and
  never by a timer. A check is about six requests, and some seconds.
- **The check.** Beside what every endpoint is asked, a provider must list
  the pool's first transaction (`firstTransactions` in
  `config/defaults/staking.json`) with its time, and hold it with what it
  did. And a page of the pool's list must give 500 transactions or more of
  the 1,000 asked for. So a provider that lacks the start of the past, or
  hides a part of it, is never used. At most eight such checks run at
  once, whoever asks for them.

### Health Checks and the Slot Floor

`health.ts` checks an endpoint with three calls, and a provider of the
past with three more. A check is never retried, and never counts toward the
failure rate.

- **`getGenesisHash`** must give `genesisHash` of
  `config/defaults/chains.json`. Only another genesis hash sets the
  endpoint aside for the run. An answer that is no hash is a failed check.
- **`getHealth`** must answer `ok`. An endpoint that does not serve that
  method passes this part.
- **`getSlot`** must be within `maxSlotLag` slots of the highest slot the
  app has seen: 150 as shipped. A provider of the past is held to the slot
  that the endpoints of the live figures have reached, too. And the slot
  must go on: an endpoint that has shown no newer one for a minute is
  stuck, and fails the check.

The decider keeps the highest slot that an answer showed to be confirmed:
the slot floor. `answer-slot.ts` reads it from a read at `confirmed` or
`finalized`, and from the status of a transaction whose block is confirmed.
The chain client passes the floor with every read as `minContextSlot`. So an
endpoint that is behind answers "not yet" where it would otherwise answer with
older data.

An endpoint's URL can carry an API key. So the log, every error and the
page name an endpoint by its `name` only. What an endpoint says of an
error is cleaned of every part of its URL, and cut at 300 characters
(`endpoint.ts`). What it answers in place of an `ok`, a hash or a slot is
not repeated at all.

## Transactions

A transaction passes through seven steps: plan, build, simulate, sign,
check, send and follow. The server does every step but the signature.
The settings are in `config/defaults/transactions.json`.

The plan states rules of staking as the code reads them from the staking
program. How far to rely on that account is said once, in the User
Manual's notice,
[A Best Effort, Not an Audit](https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/user-manual.html#accuracy).

### Plan

`prepare` in `lib/staking/service.ts` runs for a stake, a claim and an
unstake alike. It refuses with status 409 when the wallet has a
transaction on its way. Otherwise it reads the pool and the wallet from
the chain again, and hands that read to `lib/staking/plan.ts`:

| Planner       | What it refuses                                                                                                                                                   | What it plans                                                                                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `planStake`   | A pool that takes no deposits; an amount of zero, or above the wallet's balance; a lock-up outside the pool's shortest and longest; a stake number that is in use | It opens the wallet's account for the staking token when that is missing, then adds the `deposit` instruction                                                                        |
| `planClaim`   | A stake with nothing to claim                                                                                                                                     | It opens a missing token account for each reward above zero, then adds `claim_all`. With `unwrap`, it closes the wrapped SOL account afterward, which turns the wrapped SOL into SOL |
| `planUnstake` | A stake that is still locked, unless the pool's escape hatch is switched on; a wallet that does not hold the staking tokens the program burns                     | It opens the reward accounts as a claim does, then adds the `withdraw` instruction, which also pays the stake's rewards. `unwrap` works as for a claim                               |

A stake's number must also be below `receiptSlots`: 64 as shipped, in
`config/defaults/staking.json`. A refusal that the person can put right
has status 422. A refusal because the chain has moved on since the
page's read has status 409. A refusal here costs nothing, since nothing
was signed.

### Build and Simulate

`buildTransaction` in `lib/chain/build.ts` turns the plan into a
transaction:

1. **The priority fee.** It reads the fees that recent transactions paid
   on the accounts this one writes, takes the percentile `percentile`
   (60 as shipped), and keeps it between `minMicroLamports` (1,000) and
   `maxMicroLamports` (250,000), in micro-lamports for each compute
   unit. When the fees cannot be read, it pays the least.
2. **The trial run.** It runs the transaction on an rpc endpoint without
   sending it, with the highest compute-unit limit, 1,400,000. A trial
   that fails ends the request with status 422 and the reason in the
   person's terms.
3. **The limit and the message.** It takes the units the trial used,
   adds `unitMarginPercent` (20), then `unitHeadroom` (20,000), and caps
   the result at 1,400,000. Then it writes a legacy transaction message:
   the wallet pays the fee, the two compute-budget instructions come
   first, and the planned instructions follow.

The fee shown to the person is the most the transaction can pay: 5,000
lamports for the signature, plus the units times the price.

### Sign and Check

The tracker registers the transaction as `awaiting-signature` and gives
the page its unsigned bytes. The page hands them to the wallet through
the Wallet Standard's `SolanaSignTransaction` feature, and posts the
signed bytes back.

`readSigned` in `lib/chain/signed.ts` then checks that the signed bytes
are the transaction the server built. The fee payer must be the wallet,
and the signature must be the wallet's own, which is checked against its
address. Each planned instruction must be there, in order and unchanged:
the same program, the same accounts in the same order, and the same data.
A wallet may add instructions of its own: some guard the wallet's
balances, and some set their own fee. So the signed bytes are what the app
sends. A transaction of version 1, or one that names accounts through a
lookup table, is refused, and so is one above 1,232 bytes. Each refusal
has status 422 and ends with "Nothing was sent."

### Send and Follow

`follow` in `lib/chain/follow.ts` takes the transaction from signed to
settled. It never throws: every outcome is reported.

1. **The check before sending.** It runs the signed transaction once more
   without sending it, with its signature verified. A failure here ends
   the transaction as `failed`, unsent. One answer is no failure: that the
   network has the transaction already. Then the wallet has sent it too,
   and the follower goes on. An unknown blockhash ends it as `expired`,
   unsent. But one that the wallet put in itself can be newer than what
   the endpoint knows. So for such a one the check is made up to
   `settleChecks` (5) times. When the check goes unanswered three times,
   the transaction ends as `failed`, unsent, and the page says that the
   network could not be reached.
2. **The send.** It sends the bytes, and sends the same bytes again every
   `resendSeconds` (4) until the transaction settles.
3. **The status.** Every `statusSeconds` (2) it reads the transaction's
   status. Once its block is confirmed, the transaction ends: as `failed`
   when the status holds an error, and as `landed` when it holds none. A
   block that is only processed settles nothing, since the network can
   still drop it.
4. **The expiry.** A transaction is valid up to a last block height, which
   comes with the blockhash the server chose. When the wallet put in a
   blockhash of its own, the follower takes the current block height plus
   `validBlocks` (150). With no status, the follower compares the chain's
   finalized block height with the last valid one. Once that is past,
   `settleChecks` (5) reads made at or after that block must find no trace
   of the transaction. Then it is `expired`.
5. **The finality.** A landed transaction is watched for up to
   `finalitySeconds` (45), until its block is final. When the block is
   not final by then, the watch ends, and the transaction's status says
   so.

The follower gives up each call that goes unanswered for `answerSeconds`
(20), and makes it anew, since the Rpc Decider itself never gives one up.
Once the bytes may have been sent, only the chain settles the transaction.
While the network cannot be reached, the card says so, and the
transaction's state stays.

### The Tracker's States

`lib/chain/tx-tracker.ts` keeps each transaction in one of seven
states. Only the first two can change.

| State                | What it means                                                                                                                     | What can follow                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `awaiting-signature` | Prepared, and waiting for the wallet                                                                                              | `sending`, `declined`, `replaced`, `expired` |
| `sending`            | Signed, checked, and being sent and followed                                                                                      | `landed`, `failed`, `expired`                |
| `landed`             | On the chain. `finalized` says whether its block is final                                                                         | Nothing                                      |
| `failed`             | The program refused it, or the check before sending found that it would be refused, or could not reach the network                | Nothing                                      |
| `expired`            | Its blockhash ran out before the chain took it, sent or not; or it waited for its signature for `signatureMinutes`, 60 as shipped | Nothing                                      |
| `declined`           | The person refused it in the wallet or canceled it on the page, or another wallet was connected meanwhile                         | Nothing                                      |
| `replaced`           | A newer transaction was prepared for the same wallet while this one waited                                                        | Nothing                                      |

Every change raises the transaction's `version` by one. The page's wait on
`/api/tx/{id}` compares its `?after=` with that version and starts waiting
in one step, so no change falls between the two. A transaction that can
still change is never forgotten. Of those that have ended, the tracker
remembers the latest `remembered` (50 as shipped). An id it has forgotten
gets status 404, and so does one from before the app was started again:
the page then says what to look at before anything is signed anew.

## Reading the Past

The chain's accounts say what a wallet holds at the moment they are
read. What a stake was paid, and which stakes are over, is only in past
transactions. The app reads those through two rpc methods:
`getSignaturesForAddress`, which lists the transactions that named an
account, 1,000 to a page at most, and `getTransaction`, which reads one.
Both go to [the providers of the past](#the-providers-of-the-past). The
settings are in `config/defaults/history.json`.

### Where a List Ends

An endpoint gives a list a page at a time, and never says which page is
the last. A page that is not full is no proof: some releases of Solana's
node software leave out a few entries in the middle of a list, while they
move their newest transactions to long-term storage. So `listNewer` in
`lib/chain/past-list.ts` takes a list for ended only:

- **At the edge**, for a list that was read before
  ([What Is Kept, and Where](#what-is-kept-and-where)): an entry below the
  edge shows that the list has passed it.
- **At the pool's first transaction**, for the whole list of the pool, whose
  first one the settings name. A list that ends before it is a fault, and
  nothing of it is counted.
- **At a page with fewer than 500 entries** (`FEWEST_PER_READ`), for a list
  of which neither is known, and for one that has nothing below the edge.

A list that is longer than `pages` pages is not whole, and says so.

### A Wallet's History

`readWalletPast` in `lib/staking/wallet-history.ts` reads one wallet's
stakes, past and present. A stake's receipt is an account whose address
follows from the wallet, the stake pool and the stake's number. So the
reader goes through the numbers from 0:

1. It derives the receipt's address, and lists the transactions that
   named it, for at most `pages` pages: 20 as shipped. When it holds a
   kept part of that number's past, it lists only back to that part's
   edge.
2. It reads each successful one, oldest first, and takes the deposit,
   the claims and the withdrawal from it (`past-calls.ts`). It follows
   the final ones first, on from the stakes that were kept, and the
   newer ones after them.
3. It goes on past the highest open stake, and past every number it
   holds a kept part of, until it finds `unusedNumbersToStop` numbers
   in a row that were never used: 2 as shipped. It never goes past
   `receiptSlots` numbers.

`history-view.ts` merges that past with the wallet's open stakes, which
come from the receipts. The answer says `complete: false` when a list was
longer than the pages allowed, when there were more transactions than one
read takes (`transactionsKept`, 5000 as shipped), when the endpoint had no
record of a listed transaction, or did not say what it did, or when a
claim or a withdrawal had no deposit before it. It says so, too, when an
open stake is not in the past that was read, and when a past stake has
neither an unstake nor a receipt.

`createWalletPasts` in `lib/staking/wallet-pasts.ts` keeps each wallet's
answer for `cacheMinutes`: 10 as shipped. It also holds the kept part of
each wallet's past, for as long as its list of providers is open, and
gives it to the next read. The page asks for a wallet's past when the
wallet connects, after one of its transactions settles, when the person
changes the list of history providers, and when the person asks. It does
not ask at every refresh.

### The Pool's Activity

`createPoolHistory` in `lib/staking/history.ts` lists the transactions
that named the stake pool, newest first, back to the pool's first one.
It does that once. Afterward it lists back to the newest _final_ one it has
counted. What was not final yet is listed again at each reading, since an
endpoint can tell of a new slot before it has the whole of it. It counts
each successful transaction under its UTC day, written as `YYYY-MM-DD`.
A reading that fails part of the way changes nothing.

The Stats section's activity map draws those counts, and the time of the
pool's first transaction is when the pool opened. When the pool's past is
longer than `pages` pages, the app does not know when the pool opened,
and the map starts where the reading stopped.

An endpoint may list a new transaction some seconds before it knows its
time. With no time it has no day. So it is not counted yet, and nothing
from its slot on is taken for good: each reading lists it again, until an
endpoint tells its time. In the same way a wallet's past reads a
transaction again when it came without its time.

The map has a request of its own, `POST /api/activity`, and the other
figures do not wait for it. The page asks as it opens, and then as often as it
reads the figures. What its browser kept of the pool's past comes along with
the request, and spares most of the reading. The answer waits for the reading,
for at most `historyDeadlineSeconds` of `config/defaults/page.json`: 600 as
shipped. It gives the page the final part to keep.

Through the shipped list, a reading stands for `cacheSeconds` of
`config/defaults/stats.json`, 300 as shipped, unless the person asks for a new
one. Through a list that a request brought, nothing stands from an earlier
request, so each request reads what is new.

When what is new cannot be read, and an earlier part is held, the answer has
that part, and `behind` says why the rest is missing. The page says so in the
map's note. With nothing held, the answer is the failure, and the map's place
says why. Either way the page asks again after `refreshSeconds`, 30 as
shipped. Through the shipped list, a reading that failed is made again no
sooner than `retrySeconds` after the failure, 60 as shipped, unless the person
asks for a new one. Until then, whoever asks is told of the same failure.

### What Is Kept, and Where

A slot that the network has made final can no longer change. So what
its transactions tell is read once, and kept.

- **The edge.** `lib/chain/edge.ts` notes how far a list of transactions
  was taken: the newest final slot, and the transactions taken in that
  slot, since two transactions of one slot have no order that every
  endpoint agrees on. Before a read, the reader asks the chain for the
  newest final slot (`tip("finalized")`). It then lists back to the
  edge: it gives the endpoint the edge's first transaction as the place
  to stop. An endpoint that has no record of that transaction answers
  with an error, and is asked again with no place to stop. The reader
  then stops by itself, at the first entry below the edge. Only entries
  at or under the final slot move the edge. A newer transaction is shown,
  and is read again at the next read.
- **Nothing is missed between two questions.** The slot and the list can
  come from two providers. So every read after a final slot was told names
  that slot, and a provider that has not got as far answers "not yet". And
  a page of a list can end inside a slot, whose transactions have no fixed
  order. So the next page begins where that slot began (`nextPage`), and
  what was listed before is passed over.
- **The kept part.** For the pool it is the final transactions counted
  by day, and when the pool opened (`PoolPast`). For a wallet it is each
  stake number's stakes as its final transactions tell them
  (`NumberPast`). A number's kept part moves only on a whole step: its
  list read whole, each listed transaction read, and the final ones
  followed with nothing missing.
- **In the server's memory.** The pool's history and the wallets' pasts
  hold their kept parts, apart for each list of providers, for as long as
  the list is open. So for a list that a request brought, they are held until
  that request is over.
- **In the browser.** `lib/staking/kept-past.ts` gives the stored
  shapes, `KeptPool` and `KeptWallet`: plain JSON, with amounts as
  digits and a fact left out where the chain did not say it. The answer to a
  read has them (`keep`), and the page stores them in the browser's local
  storage under one key (`app/staking/ui/kept-past.ts`). It keeps the wallets
  seen most recently, `browser.wallets` of them, within `browser.characters`
  characters in all.
- **Handed back.** What the page stored goes along with each request that
  reads the past: the pool's part to `POST /api/activity`, and a wallet's to
  `POST /api/history` and `POST /api/calendar`. To show the timeline at once,
  the page first sends the wallet's part to `POST /api/kept/hand`, which reads
  nothing of the past. `lib/staking/kept-exchange.ts` checks each part against
  the stored shape (`kept-schema.ts`), and against the network's
  genesis hash, the stake pool, the wallet and the pool's reward
  vaults. What fits is joined with what the server holds. What does
  not fit is passed over with one line in the log, and that past is
  read from the network. Where `browser.characters` is 0, nothing is taken
  at all: a server that is open to the public should take none, since a
  made-up past that fits cannot be told from a true one.
- **Joined by one rule.** Two readings of one past can differ: a provider
  can lack the record of a transaction, and a tab can hold an older copy.
  So they are joined part by part, a part being the pool's past or one
  stake number of a wallet: the part whose edge reaches further stays
  (`kept-join.ts`). The server and the page both go by that rule. So no
  reading takes away what an earlier one found.
- **No older shape is read.** A stored value of any other shape counts
  as nothing kept, and the next write replaces it. A change to the
  stored shapes therefore costs each browser one full read.

### Why It Can Take a While

A read of the past is many requests, and the public endpoint allows few
of this kind: about ten `getTransaction` requests in ten seconds, by the
comment in `config/defaults/rpc.json`. Both methods are in
`heavyMethods`, which the Rpc Decider paces more slowly. The reader asks
for one transaction at a time, so that two reads of the past share the
pace evenly. A send never waits behind either: it goes through the other
decider.

`history.json` reckons about a second and a half for each transaction.
The page shows the progress from `/api/history/progress`. The request
has `historyDeadlineSeconds` to finish: 600 as shipped, in
`config/defaults/page.json`. The final part of what the read found is kept
in the browser, so a later read lists only what is new: one request for each
stake number the wallet has used. Through the shipped list, each transaction
that was read is in the server's memory, too.

The two lists are paced apart. So a long read of the past does not slow
down the reads of the pool, also when one service is in both lists.

## Stats and Prices

### The Stats Read

`readStats` in `lib/staking/stats.ts` makes three reads at once: a
snapshot of the pool, every stake receipt of the pool, and every token
account of the staked token. The last two use the rpc method
`getProgramAccounts` with filters, so the endpoint returns only the
accounts wanted. An endpoint must serve that method for the Stats
section to work.

`statsViewOf` turns the read into the section's figures: the count of
stakers and of open stakes, the stakes grouped by lock-up, the unlocks
and deposits by UTC month, the largest stakers, each staker's Sea
Creature size, the curve of weight by lock-up, and the heat maps of
holders. Staked tokens are counted to the wallets that staked them. The
pool's own accounts and the addresses in `burnAddresses` are left out of
the holders.

The read is kept for `cacheSeconds`: 300 as shipped, in
`config/defaults/stats.json`. The page reads the section again at the
same interval while it is in view.

### The Price Read

`createUsdPrices` in `lib/prices/usd-prices.ts` prices two tokens in US
dollars: the staked token and wrapped SOL. No request of the page waits
for a price. `known` answers at once with what is kept, and starts a
round of asking in the background when that is older than the minutes the
request names: those the person set under _Settings_, _USD Price Updates_.
Where none are set, it is `updateMinutes`: 10 as shipped, in
`config/defaults/prices.json`. The choices are `updateChoices`: 5, 10 and
60 minutes. The prices are one for all clients. So the round starts as
soon as the one that wants them newest asks.

The one source is GeckoTerminal, asked without an API key through the
`crypto-price-fetchers` package. `poolSource` chooses a price this way:

1. It lists the token's pools, takes the `poolsConsidered` (5) that the
   source lists first, orders them by liquidity, and drops those under
   `minLiquidityUsd` (1,000 US dollars).
2. It reads the newest one-minute candle of the first `poolsTried` (3),
   the deepest first. A candle is one minute of a pool's trading, and
   its close is the price.
3. A candle younger than `freshMinutes` (60) is taken at once. Otherwise
   the newest candle among the pools tried is taken, unless it is older
   than `maxAgeDays` (30).

A token that no source prices keeps the price it had, with the time it
is from. A token never priced has no price, and the page shows `---` for
what it is worth.

### A Stake in US Dollars on the Two Timelines

The timeline of the wallet's stakes and that of the pool's open stakes give
what each stake is worth in US dollars: what was staked, and what it
earned. `app/staking/ui/stake-worth.ts` multiplies each amount by today's
price of its token, the newest one the app has read. That holds for a stake
of the past, for an open one, and for the days still to come. The app reads
no price of a past day, and guesses none for a day ahead. The words beside
the figures say so, on the chart, in its table and in its help topic. A
figure that lacks a price is `---`.

### The Sea Creature Sizes

A Sea Creature size is a name for how large a holding is as a share of
a whole, from "Silent Shell" to "Wide Ocean". The names and the
thresholds belong to `crypto-price-fetchers`.
`lib/prices/sea-creature.ts` runs that package's `getSeaCreatureSize` in
a worker thread, which the server opens once and closes at shutdown.

## The Build and the Package

### What Each Build Script Makes

These four scripts all run `scripts/build-page/index.ts`, with different
options. [docs/project-commands.md](project-commands.md) has each
option.

| Script        | Options                | What it makes                                                                                                                                                   |
| ------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`       | None                   | In `app/staking/dist/`: the three pages, the files that they name, and the two logos                                                                            |
| `build:page`  | `--no-logo`            | The pages and their files only. It needs no internet                                                                                                            |
| `postinstall` | `--install`            | The two logos, and in a checkout the pages and their files too. npm runs it at the end of an install, and [the icon's maker](#the-icon-on-the-desktop) after it |
| `prepack`     | `--no-logo --launcher` | The pages, their files and `app/staking/dist/launcher.js`. npm runs it before it packs the app                                                                  |

The build works in this order:

1. **The settings check.** `checkConfigTree` checks every JSON file under
   `config/` against its schema, each default with its override merged:
   the one in `config/overrides/`, or in the folder that `--overrides`
   names. A file that breaks its schema, a file with no schema, and an
   override of a file that does not exist are each named, and nothing is
   built. The build uses the same settings, so it cannot go on without
   them.
2. **The pages and the files that they name.** `clientParts` gathers them:
   all that `app/staking/server/app-files.ts` lists, but the logos
   (`client-parts.ts`). esbuild, an outside party's bundler, bundles
   `app/staking/ui/main.ts` and all it imports into one ES module.
   `assemble.ts` copies
   `app/staking/ui/index.html` and replaces each include mark, such as
   `<!-- gofurs:include disclosure.html#disclosure -->`, with the region
   of that name from the file named. A region is what a file holds between
   its marks `<!-- gofurs:region disclosure -->` and
   `<!-- gofurs:end disclosure -->`. The page has three include marks:
   `disclosure.html#disclosure`, the text of the dialog that opens with
   the app; `user-manual.html#help-topics`, the explanations behind each
   circled "i"; and `user-manual.html#accuracy-notice`, the accuracy
   notice. `withSettings` puts the settings the client starts with into the
   HTML
   ([Settings, From the Files to a Request](#settings-from-the-files-to-a-request)).
   Last, `writeClient` writes the files, each under its name with a
   fingerprint, then the pages, which name them so, and then removes the files
   of an earlier build (`write-client.ts`). So a build that is cut short
   leaves no page that names a missing file.
   With `--install`, this step is left out where the app came with its pages
   built: from npm, or as a release's download (`came-built.ts`). A
   checkout builds them at every install, since git may have changed the
   code.
3. **The launcher,** with `--launcher` ([The Launcher](#the-launcher)).
4. **The logos,** unless `--no-logo`. `fetchLogo` asks each of the two
   addresses in `config/defaults/token-logo.json` for a PNG image, for at
   most `timeoutSeconds` (20). An image may be at most `maxKilobytes`
   (256) in size and `maxPixels` (1024) each way. A logo that cannot be
   fetched is said in the log, and the build still succeeds. A logo saved
   earlier is kept.

Each file is written beside its place and then renamed, so a reader never
sees half a file (`lib/storage/build-file.ts`). Without a saved logo, a
browser shows the copy that it stored at an earlier visit. One that has
none of the coin's shows nothing in the top row, and the token's text,
`$gofurs` as shipped, in front of each amount of the coin.

### The Watch

Whoever works on the client wants to see each change without running the
build by hand. So a watch builds the client again whenever its source changes.
Two commands have it: `npm run build:watch` by itself (`scripts/build-watch/`),
and `npm run build-and-start` beside the app that it starts
(`scripts/build-and-start/`).

- **What is watched:** every file that the client is made of, and no other.
  `watchClient` in `scripts/build-page/build-client.ts` uses esbuild's own watch
  mode. esbuild looks at each file that the script is bundled from, and
  `watchClient` names the rest to it (`plainSources` in `client-parts.ts`): the
  app's page, the User Manual, the Disclosure, the stylesheet and the icon's
  files. The tokens' logos are left out. Only an install, `npm run build` and
  the start of `npm run build-and-start` fetch them.
- **What a change does:** the client is gathered and written as in any build.
  The terminal names what is new in `app/staking/dist/`, or says that nothing
  is, as after a change to a comment. A build that fails says why, and the build
  before it stays. The next change builds again.
- **How a running app hears of it:** `npm run build-and-start` starts the
  server with a message channel, which Node.js opens between a program and one
  that it starts (`startWithChannel` in `lib/launcher/process-host.ts`). After
  each build with something new in it, `startWatched` sends one fixed word
  (`lib/launcher/client-built.ts`). The server then reads the client's files
  again, but for the two logos, and serves them from its next answer on
  (`readAgain` in `lib/http/page-files.ts`). It goes on with the files it had when the new ones
  are not whole, or cannot be read, and says so in the log. An app that was
  started in any other way has no channel, and keeps the page it started with.
- **What it never does:** it does not start the app again. A change to the
  server's code or to a setting builds nothing, and shows once the app is
  stopped with Ctrl+C and started again. Until then the page can be newer than
  its server.
- **How it ends:** `npm run build:watch` ends on Ctrl+C. The watch of
  `npm run build-and-start` ends with the app. Either one first finishes what it
  is writing. esbuild runs as a process of its own, which a Ctrl+C in the
  terminal ends at once. So the client is written outside of esbuild's work, and
  a build that esbuild had not finished is dropped.

### What the npm Package Holds

`files` in `package.json` lists what npm packs:

- **The built files,** in `app/staking/dist/`: the pages, the files that they
  name, and `launcher.js`. An entry has a `*` where a file's name has its
  fingerprint. The logos are not among them: each install fetches them.
- **The source the app runs from:** `app/staking/server/`,
  `app/staking/launcher/`, `lib/` and `tsconfig.json`.
- **The source of the pages,** `app/staking/ui/`, which also has the
  picture for the icon on the desktop.
- **The tools of the install script:** `scripts/build-page/`, which
  fetches the logos there, and `scripts/desktop-icon/`, which makes the
  icon.
- **The settings and four documents:** `config/defaults/`,
  `config/README.md`, `config/overrides/README.md`,
  `docs/configuration.md` and `docs/blockchain-contract-info.md`. npm adds
  the project's README and license by itself.
- **The exact versions** of every package that the app uses, in the
  package's own `package.json`, and `crypto-price-fetchers` whole, with
  all that it needs. [Dependencies](#dependencies) says why.

`bin` names one command, `gofurs-del-sol-staking-fun`, which is
`app/staking/dist/launcher.js`.

### What a GitHub Release Holds

A release on GitHub has two files of the project's own, which
`npm run build:release` makes (`scripts/build-release/`): a tarball, and
the file with its SHA-256 hash. The tarball holds every file of the
repository, and the built files that the npm package has too. A
person verifies it, unpacks it, and runs `npm ci --omit=dev` there, which
installs the packages of `package-lock.json` and then fetches the logos.
GitHub adds two archives of the source by itself, which have no such hash
and nothing built.

`publish.yml` adds the two files to a release once the gate has passed. It
does so whether or not npm takes the package.

### The Launcher

The build bundles `app/staking/launcher/index.ts` into
`app/staking/dist/launcher.js`, an ES module for Node.js 26 with the
first line `#!/usr/bin/env node` and the mode of a program. The
launcher exists because Node.js runs no TypeScript from an installed
package by itself. `lib/launcher/launch.ts` decides four things:

- **`nodeArguments`:** the server is started as a second Node.js
  process with `--import`, tsx, the server's entry, and then the options
  the person gave. tsx is an outside party's package that loads
  TypeScript into Node.js.
- **The signals:** each one that asks for a stop is passed on to the
  server, since it may have reached the launcher alone. After a Ctrl+C in a
  terminal the server has it already, and takes the two for one request
  (`lib/shutdown.ts`). On Windows none is passed on: Windows tells every
  program of a window by itself, and a signal from one program ends another
  there at once.
- **`exitCodeOf`:** the launcher ends with the server's exit code, or
  with 128 plus the signal's number when a signal ended the server. It
  ends with 1 when the server could not be started, after the line
  `[launcher] the app could not be started: …`.
- **`holdsWindow`:** the icon's window would close as soon as the app ends.
  So when the app ends with a problem, the launcher waits for Enter, and
  the reason can be read. An app that the person stopped leaves nothing to
  read, and its window closes. An Enter that was pressed while the app
  still ran arrives only now. It is passed over, since it answers nothing
  that was on the screen (`waitForEnter` in `lib/launcher/enter-key.ts`).

The server itself decides where the app's logs go, and opens the page. So
both are the same for the icon, for the command, and for `npm start`.
`npm run build-and-start` starts the server by the same module, once the
build has gone well (`scripts/build-and-start/`). It also gives the server a
channel, by which it tells the server of each later build
([The Watch](#the-watch)).

### The Icon on the Desktop

`scripts/desktop-icon/index.ts` makes the icon, with the package
`create-desktop-shortcuts`. `npm run desktop-icon` runs it in a checkout,
and `postinstall` runs it with `--install`, which makes an icon for a
global install only.

- **What it starts** (`starts.ts`): Node.js with the installed command, or
  with tsx and the launcher's source in a checkout, and `--open`. Each path
  is written whole, since a program started from a desktop does not know
  the folders that a terminal looks in. Homebrew removes a version of
  Node.js as it brings the next. So the path of its lasting link is written
  where there is one.
- **What it is on each system** (`shortcut.ts`): a desktop entry on Linux,
  a link to a `.command` file on macOS, and a shortcut on Windows. The
  package writes what it is given as it is, so this module quotes each word
  the way the file needs it.
- **Where it goes** (`make-icon.ts`): the system is asked for the desktop's
  folder. On Linux the entry on the desktop is marked as trusted, so that
  opening it asks nothing, and another goes into the applications menu. A
  menu that cannot have one is told of, and the icon on the desktop stays.
  The package takes no link for a folder, so it is given the folder that a
  link leads to. Each file is looked for afterward, since the package
  cannot tell on Windows whether it made one.
- **Whose desktop it is** (`owner.ts`): on Linux the install runs through
  `sudo`, as root. Root never writes into a person's folders. The process
  starts itself once more as the person who typed the command, and that
  second one makes the icon.

No failure here fails an install. The line `[icon] …` says what was made,
or why nothing was.

## How It Is Tested

[docs/test-details.md](test-details.md) is the full account. In brief,
the project has three kinds of check on its behavior:

- **The tests** are the files `tests/*.test.ts`, run by `npm test` on
  Node's own test runner. A test still running after 60 seconds fails,
  by name. A test file is named for what it tests, with its area first,
  such as `rpc-`, `staking-`, `http-`, `spec-`, `timeline-`, `docs-`,
  `config-`, `page-` and `server-`. The gate measures how much of the code
  they ran, and fails under 80% of the lines
  ([How Much the Tests Run](test-details.md#how-much-the-tests-run)).
- **The models** check the rules of concurrent work in every order of
  events ([The Concurrency Models](#the-concurrency-models)).
- **The install test** installs the app as the README says, in new
  containers of three stock Linux systems, and checks that it works there
  ([The Install Test](test-details.md#the-install-test)). It is no part of
  the gate. GitHub runs it on Ubuntu for each pull request, and on the
  other two when someone starts it.

The project's rule is that a test asks no service outside the computer.
Each kind of outside thing has a fake in `tests/helpers/`:

- **The chain:** `fake-chain.ts` holds accounts and past transactions in
  memory, behind the app's own `ChainClient`. `pool-fixture.ts` loads
  the stake pool's accounts as Solana's main network held them, from
  `tests/fixtures/mainnet-stake-pool.json`.
- **The rpc endpoints:** `rpc-fakes.ts` answers JSON-RPC as a healthy
  node would, or as the test scripts it.
- **Time:** `fake-clock.ts` moves only when the test moves it.
- **Spin and the C compiler:** `spec-fakes.ts` stands in for both.
- **LXD and its containers:** `install-fakes.ts` answers as a new container
  would, so the install test's own steps are tested too.
- **Files:** a test that writes makes a folder of its own under the
  system's temp directory. `config.ts` gives readers of the settings
  that never see this computer's overrides.

`npm run test:folders-kept` runs the tests and then checks that
`config/` holds what it held before them. The gate runs the tests
through that script.

## The Concurrency Models

Six models in `spec/` state the rules of the app's concurrent work:
`transaction.pml`, `cache.pml`, `pages.pml`, `stored-history.pml`,
`settings.pml` and `rpc-failover.pml`. Spin is an outside party's model checker, and
`npm run spec` runs it over each model, in every order of events.
[Concurrency](architecture.md#concurrency) says what each model proves,
and [spec/README.md](../spec/README.md) explains each model.

- **Each model follows named code.** A model's header names the modules
  and functions it follows.
- **Each rule has a mutant.** A mutant is the model with one design
  rule switched off. The check runs a model's mutants before the model
  itself. A property that still holds with its rule off means the model
  cannot see the race, and the check fails.
- **The models are optional in the gate.** `npm run check` leaves them
  out unless it is given `--spin-run`. They need Spin and a C compiler,
  and no GitHub Actions workflow runs them.

[The Concurrency Models: npm run spec](project-commands.md#the-concurrency-models-npm-run-spec)
has the command's options and exit codes.

## Dependencies

`package.json` gives every dependency as a range, never as one pinned
version, and has no `overrides`. `package-lock.json` records the exact
versions of one install, which the gate and every workflow test. So a
developer takes a dependency's fixes within its range by updating that
file.

**Whoever installs a release gets those exact versions, and no newer
one.** The app prepares transactions. So a version that no test of the app
has seen could do harm, and one that an attacker has put out would.

- **From a GitHub release,** `npm ci` installs what the
  `package-lock.json` in the tarball has.
- **From npm,** the versions stand in the package's own `package.json`.
  npm puts no lock file into a package. So `prepublishOnly`, which npm
  runs before it packs the app to publish it, writes them there
  (`scripts/pin-dependencies/`). It names every package that an install
  brings along, also one that only another package asks for, and npm then
  takes that version for both. Two versions of one package cannot both be
  named. Where two are needed, the package that brings the second is
  shipped inside the app's, by `bundleDependencies`. Today that is
  `crypto-price-fetchers`, which needs `commander` 12, while the app uses 15.

So a fix of a dependency reaches these people with the app's next release.
The repository's own `package.json` keeps its ranges:
`tests/pin-dependencies.test.ts` holds it to them, and the package to the
exact versions. The install test checks what npm took.

### The Runtime Dependencies

These are what an installed app carries.

| Package                            | Range     | What uses it                                                                                         |
| ---------------------------------- | --------- | ---------------------------------------------------------------------------------------------------- |
| `@solana/kit`                      | `^8.5.0`  | `lib/chain/`, `lib/rpc/`, `lib/staking/`, `lib/config/schema.ts`, the server                         |
| `@solana/rpc-spec-types`           | `^8.5.0`  | `lib/rpc/endpoint-transport.ts`: JSON with large integers                                            |
| `@solana/sysvars`                  | `^8.5.0`  | `lib/staking/instructions.ts`, `pool-reader.ts`: the chain's clock, the rent account                 |
| `@solana-program/compute-budget`   | `^0.20.0` | `lib/chain/build.ts`: the compute-unit limit and price                                               |
| `@solana-program/system`           | `^0.16.0` | `lib/staking/instructions.ts`, `explain.ts`                                                          |
| `@solana-program/token`            | `^0.19.0` | `lib/staking/`: token accounts, mints and their addresses                                            |
| `@solana/wallet-standard-features` | `^1.3.0`  | `app/staking/ui/wallets.ts`                                                                          |
| `@wallet-standard/app`             | `^1.1.0`  | `app/staking/ui/wallets.ts`                                                                          |
| `@wallet-standard/base`            | `^1.1.0`  | `app/staking/ui/wallets.ts`                                                                          |
| `@wallet-standard/features`        | `^1.1.0`  | `app/staking/ui/wallets.ts`                                                                          |
| `ajv`                              | `^8.20.0` | `lib/config/`, `lib/http/schema-body.ts`, `lib/staking/api-schema.ts` and `kept-schema.ts`           |
| `chart.js`                         | `^4.5.1`  | The charts and timelines in `app/staking/ui/`                                                        |
| `chartjs-chart-matrix`             | `^3.1.1`  | `app/staking/ui/`: the heat maps and the timelines                                                   |
| `chartjs-plugin-annotation`        | `^3.1.0`  | `app/staking/ui/charts.ts`: the line of today                                                        |
| `commander`                        | `^15.0.0` | `app/staking/server/cli.ts`, each `cli.ts` in `scripts/`                                             |
| `create-desktop-shortcuts`         | `^1.12.0` | `lib/desktop-icon/`, `scripts/desktop-icon/index.ts`: the icon on the desktop                        |
| `crypto-price-fetchers`            | `^2.6.2`  | `lib/prices/`; its steps for LXD, in `scripts/test-install/index.ts`                                 |
| `csv-stringify`                    | `^6.9.0`  | `lib/staking/calendar.ts`                                                                            |
| `env-paths`                        | `^4.0.0`  | `lib/storage/app-folders.ts`: the folders each system gives an account for a program's data and logs |
| `esbuild`                          | `^0.28.2` | `scripts/build-page/`: the bundles of the page's script and of the installed command; the watch      |
| `ical-generator`                   | `^11.1.5` | `lib/staking/calendar.ts`                                                                            |
| `open`                             | `^11.0.4` | The server's entry: the page, in the default browser                                                 |
| `semver`                           | `^7.8.6`  | `lib/updates/release-check.ts`: which of two versions is newer; `scripts/test-install/ways.ts`       |
| `tsx`                              | `^4.19.0` | `npm start`, the installed command, every script                                                     |

tsx and esbuild are runtime dependencies: the server runs with tsx, which
needs esbuild, and an install from source builds the client side with
esbuild. [Technology Choices](architecture.md#technology-choices) says why
each package was chosen. The development dependencies are the tools of the
gate, among them TypeScript, ESLint with its plugins, Prettier, stylelint,
html-validate, markdownlint-cli2, knip and secretlint.

Three of them measure how much of the code the tests run, in
`scripts/test-coverage/`: `@bcoe/v8-coverage`, `v8-to-istanbul` and
`istanbul-lib-coverage`. They are the parts of `c8`, the widely used
coverage tool. `c8` itself is not a dependency, since it brings a matcher
of file patterns that has open advisories. Node's own report,
`--experimental-test-coverage`, is not used either: through `tsx` it counts
the comment that opens a file as lines that never ran.

### Audits and Their Exceptions

`npm run audit:npm` runs `npm audit --audit-level=high --omit=dev`. It
checks the dependencies that ship against the advisory database, and
fails on a vulnerability of high severity or above. It is part of
`npm run audit`, and so of the gate.

The development tools are not in that check. `npm audit
--audit-level=high`, without `--omit=dev`, audits them too. Nothing runs
it automatically, so it is run by hand whenever the lockfile changes and
before a release.

An advisory that can be fixed is fixed, whether or not it ships. An
exception is the project owner's decision, and is made only for an
advisory that does not ship and cannot be fixed. Each exception is
recorded, with the condition that would let it be fixed, in the table
in [docs/claude/CLAUDE-SECURITY.md](claude/CLAUDE-SECURITY.md). The
table holds one exception: GHSA-238p-pmpm-9mq7, of low severity, in
`katex`, which only markdownlint-cli2 reaches.

An audit result is a reading from one day, since the advisory database
changes by itself. Before an old pass is trusted, the audit is run
again.

## JSON Schema

JSON Schema is a standard for describing what a JSON value must look
like. The project uses it for every JSON value that comes from outside
the code: the settings files, and the bodies of the page's requests.
Ajv, an outside party's validator, checks a value against its schema.
Both uses compile their schemas for draft 2020-12, in Ajv's strict mode.

### The Config Files' Schemas

Each of the sixteen files in `config/defaults/` has a schema in
`lib/config/`, and `LAYERED_FILE_SCHEMAS` in `file-schemas.ts` lists
them all. A schema is built by a function, such as `serverFileSchema`,
when a loader or a check asks for it. No module builds one as it is
loaded, since only an entry point runs anything then.
[docs/configuration.md](configuration.md) describes each setting.

| Module                | The files whose schemas it holds                                                 |
| --------------------- | -------------------------------------------------------------------------------- |
| `settings.ts`         | `server.json`, `chains.json`, `explorers.json`, `transactions.json`, `page.json` |
| `staking-settings.ts` | `staking.json`, `stats.json`                                                     |
| `rpc-settings.ts`     | `rpc.json`                                                                       |
| `feature-settings.ts` | `prices.json`, `calendar.json`, `history.json`, `updates.json`, `donation.json`  |
| `logo-settings.ts`    | `token-logo.json`                                                                |
| `log-settings.ts`     | `logging.json`                                                                   |
| `spin-settings.ts`    | `spin.json`                                                                      |

A settings file is read in four steps (`load.ts`, `schema.ts`):

1. **The default** is read from `config/defaults/`. A missing default is
   an error.
2. **The override** is read, when there is one. An override is a file of
   the same name that holds only what it changes. It is in
   `config/overrides/`, or in the folder that `--overrides` names, and
   then only there.
3. **The comments are dropped, and the two are merged.** A key that
   starts with `_`, such as `_about`, documents its file and is not a
   setting: it is dropped from both files. Then objects merge key by
   key, an array replaces the default's array whole, and a plain value
   or `null` replaces the default's value.
4. **The result is checked** against the schema, and frozen. Every
   schema refuses a key it does not know, so a misspelled setting is an
   error and never a silent default.

A file that is not JSON is told by the line and the column of the
mistake (`json-mistake.ts`). The JSON parser's own words quote the file,
and an override can hold a key.

An error names the file and the key, in one line, such as
`config rpc.json: "failover.ratePercentage" must be a whole number from 1 to 100`.
The app logs it and does not start. The build makes the same checks on
every file. Besides ranges and types, the schemas hold formats of their
own, in `schema.ts`, such as `solana-address`, `https-url` and
`endpoint-url`. A message never repeats an endpoint's address, which can
hold a key. `server.json` accepts three hosts only: `127.0.0.1`, `::1` and
`localhost`.

What a person sets in the app is in no file. Their browser keeps it, and
the client checks it by hand as it reads it (`ownSettingsOf`), since Ajv is
too large to send to a browser for that. The server then checks it against
a schema in every request that brings it along.

### The Request Bodies' Schemas

`apiBodies` in `lib/staking/api-schema.ts` compiles one checker for each
body the page sends. The types of the bodies are in
`lib/staking/api-paths.ts`.

| Checker         | Routes                          | Fields                                                                                                                            |
| --------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `overview`      | `/api/overview`                 | `wallet`, optional, 32 to 44 characters; `fresh`, optional, true or false; `own`                                                  |
| `stats`         | `/api/stats`                    | `wallet`, optional, at most 4,096 characters, as a person typed it; `fresh` and `own`, as above                                   |
| `activity`      | `/api/activity`                 | `pool`, optional, an object; `fresh` and `own`, as above                                                                          |
| `history`       | `/api/history`                  | `wallet`, 32 to 44 characters; `walletPast`, optional, an object; `fresh` and `own`, as above                                     |
| `progress`      | `/api/history/progress`         | `wallet` and `own`, as above                                                                                                      |
| `calendar`      | `/api/calendar`                 | `wallet`, `walletPast` and `own`, as above; `format`, one of `ics`, `google-csv` and `outlook-csv`; `zone`, at most 64 characters |
| `preview`       | `/api/preview`                  | `amount`, 1 to 20 digits; `lockupSeconds`, a whole number from 1 to 10,000,000,000; `wallet`, optional; `own`                     |
| `stake`         | `/api/stake`                    | `wallet`, `amount` and `lockupSeconds` as above; `nonce`, a whole number from 0 to 10,000; `own`                                  |
| `action`        | `/api/claim`, `/api/unstake`    | `wallet`, `nonce`, and `unwrap`, true or false; `own`                                                                             |
| `signed`        | `/api/tx/{id}/signed`           | `transaction`, 4 to 1,700 characters of base64; `own`                                                                             |
| `handKept`      | `/api/kept/hand`                | `wallet`, `walletPast` and `own`, as above                                                                                        |
| `endpoints`     | `/api/rpc-endpoints`            | `own`                                                                                                                             |
| `providers`     | `/api/history-providers`        | `check`, optional, true or false; `own`                                                                                           |
| `addProvider`   | `/api/history-providers/add`    | `address`, at most 4,096 characters; `own`                                                                                        |
| `providerKey`   | `/api/history-providers/key`    | `name`, 1 to 300 characters; `key`, at most 4,096 characters; `own`                                                               |
| `providerOrder` | `/api/history-providers/order`  | `names`, at most ten, none twice; `own`                                                                                           |
| `provider`      | `/api/history-providers/remove` | `name`, as above; `own`                                                                                                           |

`own` is what the person set in the app, and is always optional:
`usdPriceMinutes`, a whole number from 1 to 1,440; `rpcOrder`, at most ten
names, none twice; and `historyProviders`, at most ten entries, each with
a `name` and at most one of a `url`, an https address of at most 2,048
characters, and a `key`, 8 to 64 characters. The form of the two is
checked by formats of this module's own, `endpoint-url` and
`provider-key`.

Of a kept past, `pool` or `walletPast`, these checkers ask only that it is an
object. Each has a closed schema of its own in
`lib/staking/kept-schema.ts`, which holds every address, signature and
amount to its form, and limits the length of every list. A kept past
that breaks its schema is no error: it is passed over, and the past is
read from the network.

Every schema refuses a field it does not know. `validBody` in
`lib/http/schema-body.ts` answers a body that breaks its schema with
status 400 and a sentence that names the first thing wrong. The sentence
repeats a field's name, and never a value the caller sent. A schema
checks a value's shape only. Whether an address is a real address, and
whether an amount is within the balance, is checked by the service and
the plan.

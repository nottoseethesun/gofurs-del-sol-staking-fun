# Engineering Reference

This document says how the code of Gofurs del Sol Staking is built and
how its parts fit together, the most general first. The app is one
Node.js server and one page, for the GOFURS staking pool on Solana's
main network. [docs/architecture.md](architecture.md) gives the parts
and the path of a request. This document gives each module and each
rule.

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
  - [The Launcher Module](#the-launcher-module)
  - [The Log Modules](#the-log-modules)
  - [The Price Modules](#the-price-modules)
  - [The Rpc Modules](#the-rpc-modules)
  - [The Staking Modules](#the-staking-modules)
  - [The Storage Modules](#the-storage-modules)
  - [The Token Logo Modules](#the-token-logo-modules)
  - [The Page Helper Modules](#the-page-helper-modules)
- [The App](#the-app)
  - [The Server's Wiring](#the-servers-wiring)
  - [The Routes](#the-routes)
  - [The Files It Serves](#the-files-it-serves)
  - [The Page's Modules](#the-pages-modules)
- [The Page's Rules in Practice](#the-pages-rules-in-practice)
- [The Rpc Decider](#the-rpc-decider)
  - [One Request's Path](#one-requests-path)
  - [How an Outcome Is Classified](#how-an-outcome-is-classified)
  - [Failover, Return and the Hold](#failover-return-and-the-hold)
  - [Health Checks and the Slot Floor](#health-checks-and-the-slot-floor)
- [Transactions](#transactions)
  - [Plan](#plan)
  - [Build and Simulate](#build-and-simulate)
  - [Sign and Check](#sign-and-check)
  - [Send and Follow](#send-and-follow)
  - [The Tracker's States](#the-trackers-states)
- [Reading the Past](#reading-the-past)
  - [A Wallet's History](#a-wallets-history)
  - [The Pool's Activity](#the-pools-activity)
  - [What Is Kept, and Where](#what-is-kept-and-where)
  - [Why It Can Take a While](#why-it-can-take-a-while)
- [Stats and Prices](#stats-and-prices)
  - [The Stats Read](#the-stats-read)
  - [The Price Read](#the-price-read)
  - [The Sea Creature Sizes](#the-sea-creature-sizes)
- [The Build and the Package](#the-build-and-the-package)
  - [What Each Build Script Makes](#what-each-build-script-makes)
  - [What the npm Package Holds](#what-the-npm-package-holds)
  - [The Launcher](#the-launcher)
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

| Module                 | What it exports                                                                                            | Who calls it                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/base64.ts`        | `bytesOfBase64`, `base64Of`: base64 text to bytes, and back                                                | The page's `tx-flow.ts`                                                                                                               |
| `lib/cached.ts`        | `cached`: a kept read, with `get` and `forget`                                                             | `lib/staking/service.ts`                                                                                                              |
| `lib/error-message.ts` | `messageOf`: what was thrown, as text                                                                      | The page, `lib/shutdown.ts`, `lib/chain/`, `lib/http/`, `lib/prices/`, `lib/rpc/`, `lib/staking/`, `lib/token-logo/`, `scripts/spec/` |
| `lib/recent.ts`        | `recentOf`: the few most recently used of many kept things                                                 | `lib/staking/service.ts` and `wallet-pasts.ts`                                                                                        |
| `lib/format-amount.ts` | `formatAmount`, `typedDigits`, `formatShare`: token amounts as text, in whole numbers                      | The page; `lib/staking/calendar.ts` and `plan.ts`                                                                                     |
| `lib/shutdown.ts`      | `watchForShutdown`, `shutDownInOrder`, `finishFirst`, `exitCodeFor`, `STOP_SIGNALS`                        | The server's entry, `lib/launcher/launch.ts`, `scripts/spec/index.ts`                                                                 |
| `lib/user-error.ts`    | `UserError`: an error whose message is written for the person, with an HTTP status, 400 when none is given | Every layer that refuses something                                                                                                    |

### The Chain Modules

| Module                | What it exports                                                                                                           | Who calls it                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `chain-client.ts`     | `connectChain`, `chainClientFromRpc`, the `ChainClient` type, `MAX_ACCOUNTS_PER_READ` (100), `SIGNATURES_PER_READ` (1000) | The server's entry; `build.ts`, `follow.ts`, `tx-tracker.ts`; the readers in `lib/staking/` |
| `build.ts`            | `buildTransaction`, `unitLimitFor`, `percentileOf`, `MAX_UNITS` (1,400,000)                                               | `lib/staking/service.ts`; `tx-tracker.ts`, for a type                                       |
| `signed.ts`           | `readSigned`, `MAX_TRANSACTION_BYTES` (1232)                                                                              | `tx-tracker.ts`; `follow.ts`, for a type                                                    |
| `follow.ts`           | `follow`, `NOT_CHECKED`                                                                                                   | `tx-tracker.ts`                                                                             |
| `tx-tracker.ts`       | `createTxTracker`, `IN_FLIGHT`, the `TxView` and `TxState` types                                                          | The server's entry and routes; `lib/staking/service.ts`; the page's types                   |
| `past-transaction.ts` | `pastTransaction`: a past transaction, as the app reads one                                                               | `chain-client.ts`; `lib/staking/past-calls.ts` and `wallet-history.ts`                      |
| `edge.ts`             | `edgeAfter`, `isTaken`, `isBelow`, the `Edge` type: how far an address's list of transactions has been taken, for good    | `lib/staking/history.ts`, `wallet-history.ts` and `kept-past.ts`                            |

### The Config Modules

`lib/config/` reads the settings files. [JSON Schema](#json-schema) says
how a file is checked.

| Module                | What it exports                                                                                                                             | Who calls it                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `load.ts`             | `loadConfigFile`, `deepMerge`, `stripDocKeys`, `parseConfigObject`, `ConfigError`                                                           | The settings modules below; the server's entry         |
| `read-config.ts`      | `configReader`, `readConfigText`, `listConfigTree`: where the files are read from                                                           | The server's entry, the build, `scripts/spec/index.ts` |
| `schema.ts`           | `loadChecked`, `checked`, and the pieces every schema shares, such as `ADDRESS`, `HTTPS_URL`, `PORT`, `BIND_HOSTS`, `whole`, `strictObject` | The settings modules below                             |
| `settings.ts`         | `loadServerSettings`, `loadNetwork`, `loadExplorer`, `loadTxSettings`, `loadPageSettings`                                                   | The server's entry; `lib/http/`, for the types         |
| `staking-settings.ts` | `loadStakingSettings`, `loadStatsSettings`, `MAX_RECEIPT_SLOTS` (80)                                                                        | The server's entry and routes; the build               |
| `rpc-settings.ts`     | `loadRpcSettings`, `MAX_ENDPOINTS` (10)                                                                                                     | The server's entry; `lib/rpc/`, for the types          |
| `feature-settings.ts` | `loadPriceSettings`, `loadCalendarSettings`, `loadHistorySettings`                                                                          | The server's entry                                     |
| `logo-settings.ts`    | `loadLogoSettings`                                                                                                                          | The server's entry; the build                          |
| `spin-settings.ts`    | `loadSpinSettings`                                                                                                                          | `scripts/spec/index.ts`                                |
| `file-schemas.ts`     | `LAYERED_FILE_SCHEMAS`, `checkConfigFiles`, `checkConfigTree`: every settings file with its schema                                          | The build                                              |
| `startup.ts`          | `loadSettingsOrReport`: loads the settings, or prints the one line that says which file and key is wrong                                    | The server's entry                                     |

### The HTTP Modules

| Module            | What it exports                                                                             | Who calls it                                          |
| ----------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `node-adapter.ts` | `reserve`, `serve`, `startClosing`, `closeServer`, `toRequest`, `writeResponse`             | The server's entry; `page-handler.ts`, for a type     |
| `page-handler.ts` | `createPageHandler`, and the `Route` and `PageFile` types                                   | The server's entry, routes and file map               |
| `guard.ts`        | `checkSender`, `ACTION_HEADER`, `ALLOWED_METHODS`                                           | `page-handler.ts`                                     |
| `authority.ts`    | `authorityOf`: the server's host and port as a URL writes them, such as `[::1]:4747`        | `guard.ts`, `node-adapter.ts`, the server's entry     |
| `respond.ts`      | `json`, `failure`, `secured`, `HttpError`, `PAGE_CSP`                                       | The routes; every module here but `page-files.ts`     |
| `body.ts`         | `readJsonObject`, `readJson`, `readBody`, `MAX_JSON_BYTES` (16 KiB)                         | The routes                                            |
| `schema-body.ts`  | `validBody`, `describeSchemaError`                                                          | `lib/staking/api-schema.ts`                           |
| `deadline.ts`     | `withDeadline`: work bounded by a time limit, answered with status 503 past it              | The routes                                            |
| `id-path.ts`      | `idPath`, which makes a route's path pattern, and `idOf`, which reads the id a path carries | The routes                                            |
| `page-files.ts`   | `pageFiles`, `requirePageBuilt`                                                             | `app/staking/server/app-files.ts`, the server's entry |
| `rpc-routes.ts`   | `rpcRoutes`: the route `GET /api/rpc-endpoints`                                             | The server's entry                                    |

### The Launcher Module

`lib/launcher/launch.ts` exports `launch`, `nodeArguments`, `passesOn`,
`exitCodeOf` and `NOT_STARTED`. They are the decisions of the installed
command, and `app/staking/launcher/index.ts` calls them.
[The Launcher](#the-launcher) says what they decide.

### The Log Modules

| Module        | What it exports                                                                      | Who calls it                                                                                    |
| ------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `ansi.ts`     | `styleOf`, `backgroundOf`, `RESET`: 24-bit colors for a terminal                     | `colors.ts`, `log-line.ts`                                                                      |
| `colors.ts`   | The log's named colors                                                               | `log-line.ts`                                                                                   |
| `log-line.ts` | `formatLine`, `writeLine`, `relayLine`, `cleanLine`, `categoryOf`, `CATEGORY_COLORS` | The server's and the launcher's entries, `lib/config/startup.ts`, each `index.ts` in `scripts/` |

A log line starts with the time in UTC, written as ISO 8601, and then a
category in square brackets, such as `[staking]`, `[rpc]`, `[tx]` or
`[http]`. `cleanLine` writes a control character as its code, such as
`\x1b`, so text from outside cannot send commands to a terminal.

### The Price Modules

| Module            | What it exports                                                                          | Who calls it                                     |
| ----------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `usd-prices.ts`   | `createUsdPrices`, `poolSource`, `geckoTerminalClient`                                   | The server's entry                               |
| `sea-creature.ts` | `openSeaCreatures`, `seaCreaturesFrom`, `seaCreatureScript`, and the `SeaCreatures` type | The server's entry; `lib/staking/`, for the type |

### The Rpc Modules

`lib/rpc/` is the Rpc Decider. [The Rpc Decider](#the-rpc-decider) says
how the modules work together.

| Module                  | What it exports                                                    | Who calls it                                                                                                            |
| ----------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `rpc-decider.ts`        | `createRpcDecider`, and the `RpcDecider` and `RpcStatus` types     | The server's entry, `lib/chain/chain-client.ts`, `lib/http/rpc-routes.ts`; the page's `settings-dialogs.ts`, for a type |
| `selection.ts`          | `createSelection`: which endpoint is in use                        | `rpc-decider.ts`                                                                                                        |
| `request-queue.ts`      | `createRequestQueue`, `pacingFor`, `SYSTEM_CLOCK`                  | `rpc-decider.ts`, `selection.ts`, `endpoint.ts`                                                                         |
| `classify.ts`           | `classifyResponse`, `classifyThrown`, `retryAfterMs`               | `rpc-decider.ts`                                                                                                        |
| `health.ts`             | `checkHealth`, `describeHealth`, `RpcAnswerError`                  | `rpc-decider.ts`, `selection.ts`                                                                                        |
| `outcome-window.ts`     | `createOutcomeWindow`: an endpoint's failure rate                  | `rpc-decider.ts`, `selection.ts`                                                                                        |
| `endpoint.ts`           | `endpointFrom`, `HTTP_ATTEMPTS`                                    | `rpc-decider.ts`, `selection.ts`                                                                                        |
| `endpoint-transport.ts` | `createEndpointTransport`, `redact`                                | `endpoint.ts`                                                                                                           |
| `rpc-errors.ts`         | `RpcUnavailableError`, `RpcStoppedError`, `RpcMethodUnservedError` | `rpc-decider.ts`, `selection.ts`                                                                                        |

### The Staking Modules

| Module              | What it exports                                                                                                                              | Who calls it                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `service.ts`        | `createStakingService`, `walletAddress`                                                                                                      | The server's entry and routes; the page's `main.ts`, for a type                        |
| `api-paths.ts`      | `API_PATHS`, `CALENDAR_FORMATS`, `txPath`, and the types of the request bodies                                                               | The routes, the page, `api-schema.ts`, `calendar.ts`, `service.ts`                     |
| `api-schema.ts`     | `apiBodies`: the checker of each request body                                                                                                | The server's entry and routes                                                          |
| `layouts.ts`        | `decodeStakePool`, `decodeReceipt`, `usedRewardPools`, `STAKE_POOL_SIZE` (1120), `RECEIPT_SIZE` (304), `AccountShapeError`                   | `pool-reader.ts`, `stats.ts`, `views.ts`, `pool-timeline.ts`                           |
| `math.ts`           | `stakeWeight`, `effectiveStakeOf`, `stakeTokensOf`, `claimableOf`, `rewardsPerStakeNow`, `lockupRecorded`, `fractionOf`                      | `plan.ts`, `views.ts`, `stats.ts`, `holders.ts`, `pool-timeline.ts`, `history-view.ts` |
| `addresses.ts`      | `receiptAddress`, `receiptAddresses`, `tokenAccountAddress`                                                                                  | `plan.ts`, `pool-reader.ts`, `wallet-history.ts`                                       |
| `instructions.ts`   | `depositInstruction`, `claimAllInstruction`, `withdrawInstruction`, and the eight bytes that name each                                       | `plan.ts`, `past-calls.ts`                                                             |
| `pool-reader.ts`    | `readShape`, `readSnapshot`, `ShapeChangedError`                                                                                             | `service.ts`, `stats.ts`; other modules, for the types                                 |
| `plan.ts`           | `planStake`, `planClaim`, `planUnstake`, and the `TxKind` and `TxSummary` types                                                              | `service.ts`; the tracker and the page, for the types                                  |
| `views.ts`          | `poolViewOf`, `walletViewOf`, `stakeViewsOf`, `previewOf`, `rewardsNow`, `circulatingOf`                                                     | `service.ts`, `stats.ts`, `plan.ts`, `pool-timeline.ts`                                |
| `view-types.ts`     | Types only: the shape of each answer the server gives the page                                                                               | The page; `service.ts`, `views.ts`, `calendar.ts`, `history-view.ts`                   |
| `flags.ts`          | `poolFlags`: the pool's switches                                                                                                             | `plan.ts`, `views.ts`, `view-types.ts`, the page's `pool-panel.ts`                     |
| `named-accounts.ts` | `namedAccounts`: every account the app reads or names, with a label                                                                          | `service.ts`; the page's `settings-dialogs.ts`, for a type                             |
| `program-errors.ts` | `explainFailure`, `failureOf`, `raisedBy`: a failure on the chain, in the person's terms, and the program that raised it, from the run's log | `lib/chain/build.ts`, `follow.ts`, `tx-tracker.ts`; `explain.ts`                       |
| `explain.ts`        | `failureExplainer`                                                                                                                           | The server's entry; `service.ts`, for a type                                           |
| `stats.ts`          | `readStats`, `statsViewOf`, `stakersOf`, `sizeCounts`, `monthsBetween`                                                                       | `service.ts`; the page, for the types                                                  |
| `holders.ts`        | `rankHolders`, `searchHolder`, `heatmapWindow`, `heatCell`                                                                                   | `stats.ts`, the page's `heatmaps.ts`                                                   |
| `pool-timeline.ts`  | `poolTimelineOf`                                                                                                                             | `stats.ts`; the page's `pool-timeline.ts`, for the types                               |
| `history.ts`        | `createPoolHistory`, `dayOf`, the `PoolPast` type                                                                                            | The server's entry; `service.ts`, `stats.ts`, `kept-past.ts`; the page's activity map  |
| `wallet-history.ts` | `readWalletPast`, `createTransactionKeeper`, `followStakeNumber`, `oldestFirst`                                                              | `wallet-pasts.ts`, `history-view.ts`, `kept-past.ts`                                   |
| `wallet-pasts.ts`   | `createWalletPasts`, `pastOfKept`: each wallet's past, read once and then brought up to date                                                 | `service.ts`, `kept-exchange.ts`                                                       |
| `kept-past.ts`      | The stored shapes of the past, and `keptPoolOf`, `poolPastOf`, `keptWalletOf`, `walletKeptOf`                                                | `kept-exchange.ts`, `kept-schema.ts`, `wallet-pasts.ts`, `view-types.ts`               |
| `kept-schema.ts`    | `keptChecker`: the check of a kept past against its stored shape                                                                             | The server's entry; `kept-exchange.ts` and `service.ts`, for a type                    |
| `kept-exchange.ts`  | `createKeptExchange`: takes a kept past from a browser, and gives one to it                                                                  | `service.ts`                                                                           |
| `past-calls.ts`     | `pastStakeCall`: a past transaction, read as a deposit, a claim or a withdrawal                                                              | `wallet-history.ts`                                                                    |
| `history-view.ts`   | `historyViewOf`: a wallet's open stakes and its past, as one list                                                                            | `service.ts`                                                                           |
| `calendar.ts`       | `calendarFile`, `assertZone`                                                                                                                 | `service.ts`                                                                           |

### The Storage Modules

| Module                | What it exports                                                        | Who calls it                                                                                                           |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `build-file.ts`       | `writeBuilt`, `readIfPresent`, `isMissing`                             | The build, `scripts/build-pages-site/`, `lib/config/read-config.ts`, `lib/http/page-handler.ts`, the server's file map |
| `repository-files.ts` | `repositoryFiles`, `folderReader`: the files git tracks or would track | `lint:unused-modules`, `audit:keys`, `test:folders-kept`                                                               |

### The Token Logo Modules

| Module          | What it exports                                                                         | Who calls it                                |
| --------------- | --------------------------------------------------------------------------------------- | ------------------------------------------- |
| `fetch-logo.ts` | `fetchLogo`, `LogoError`: one request for the image, with a time limit and a size limit | The build                                   |
| `png.ts`        | `pngSize`, `logoProblem`: whether bytes are a PNG image within the size allowed         | `fetch-logo.ts`, `saved-logo.ts`, the build |
| `saved-logo.ts` | `tokenMarkGetter`, `isLogoAddress`: the look for the saved logo when the app starts     | The server's entry                          |

### The Page Helper Modules

| Module             | What it exports                                                                                                                          | Who calls it                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `api.ts`           | `getJson`, `postJson`, `readJson`, `ApiError`, `isAbort`, `NOT_ANSWERING`                                                                | Every page module that asks the server                 |
| `browser-store.ts` | `browserStore`, `localStorageOrNull`, `storageNews`, `storageManagerOrNull`, `askToPersist`: the page's one way to the browser's storage | `main.ts`; `kept-past.ts`, for the types               |
| `browser.ts`       | `isSafari`, `browserFacts`: whether the page is in Safari                                                                                | `main.ts`                                              |
| `dom.ts`           | `byId`, `within`, `setVisible`, `fillSelect`: typed lookups of elements                                                                  | Most page modules                                      |
| `latest.ts`        | `latest`: a read of which only the latest answer is drawn                                                                                | `main.ts`, and each page module with a read of its own |
| `template.ts`      | `cloneTemplate`, `part`                                                                                                                  | Every page module that makes elements                  |

## The App

The app is `app/staking/`: the server in `server/`, the page in `ui/`,
the installed command's entry in `launcher/`, and the built files in
`dist/`.

### The Server's Wiring

`app/staking/server/index.ts` builds every part once and hands each part
the others it needs. In order:

1. **The options and the settings.** `buildCommand` in `cli.ts` reads
   `--port` and `--overrides`. `loadSettingsOrReport` loads twelve
   settings files: every file in `config/defaults/` but `spin.json`.
   `--port` replaces the `port` of `server.json`. A file that breaks its
   schema prints one line to standard error, and the exit code is 1.
2. **The page's files.** `requirePageBuilt` stops the start when
   `app/staking/dist/main.js` is missing. `tokenMarkGetter` looks once
   for the saved logo, and its answer stands until the app stops.
3. **The port.** `reserve` listens before anything asks the chain, so a
   second copy of the app stops here. Until step 6, every request gets
   status 503 and `This app is still starting: try again in a moment.`
4. **The chain and the parts.** `createRpcDecider` checks every rpc
   endpoint and picks one, and `connectChain` wraps it as the chain
   client. Then come the failure explainer, the Sea Creature sizes, the
   transaction tracker, the prices, the pool's history, and the staking
   service, which is handed all of them.
5. **One read of the pool.** `service.overview` reads the stake pool
   before the page is served. A pool the chain does not hold stops the
   start, with a line that names the settings to check.
6. **The handler.** `port.serve` takes `createPageHandler` with the file
   map and two route lists, `apiRoutes` and `rpcRoutes`. Then
   `watchForShutdown` waits for Ctrl+C or SIGTERM
   ([Shutdown](architecture.md#shutdown)).

An error during the start closes the server and the Sea Creature
worker. An error written for the person is printed as one `[staking]`
line, and the exit code is 1. Any other error is a bug, and is thrown
with its stack.

### The Routes

`app/staking/server/routes.ts` holds fifteen routes, and
`lib/http/rpc-routes.ts` the sixteenth.
[The API Layer](architecture.md#the-api-layer) lists each path. A route
is a method, a path pattern and a handler (`Route` in
`lib/http/page-handler.ts`). A handler reads its body with
`readJsonObject` and passes it through its schema's checker before it
calls the service. The body of `POST /api/kept` is the one longer body:
it is read with `readJson`, up to what the page may keep and 16 KiB
more. `withDeadline` bounds the service's work, and answers
with status 503 past the deadline. Work that prepares a transaction is
told to give up then, so none is registered after the page was told
that none was. A handler that cannot answer throws, and `failure` in
`lib/http/respond.ts` turns the error into the answer: a `UserError`
with its message and status, and anything else as status 500 and
`Something went wrong; the server log has details.`

### The Files It Serves

`app/staking/server/app-files.ts` maps each address to one file. The
server reads the file from disk at every request, so a running app
serves a rebuilt page at the next reload.

| Address             | File                              | Notes                                                 |
| ------------------- | --------------------------------- | ----------------------------------------------------- |
| `/`                 | `app/staking/dist/index.html`     | The app's page, as the build assembled it             |
| `/app.js`           | `app/staking/dist/main.js`        | The page's script, as the build bundled it            |
| `/styles.css`       | `app/staking/ui/styles.css`       | The one stylesheet, served as written                 |
| `/user-manual.html` | `app/staking/ui/user-manual.html` | The User Manual, served as written                    |
| `/disclosure.html`  | `app/staking/ui/disclosure.html`  | The Disclosure, served as written                     |
| `/favicon.svg`      | `app/staking/ui/favicon.svg`      | The page's icon                                       |
| `/token-logo.png`   | `app/staking/dist/token-logo.png` | The coin's logo. Status 404 when the build saved none |

Any other address gets status 404 and `{"error":"Not found."}`.

### The Page's Modules

`app/staking/ui/main.ts` is the page's entry. It opens the page behind
the Disclosure, and reads `/api/app` once. Then it sets up the keeping
of the past in the browser, behind a notice in Safari, and wires the
modules below to the overview read. The modules, grouped by what the person sees:

| What the person sees                | Modules in `app/staking/ui/`                                                                                                                                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The card "Your stakes"              | `stakes-panel.ts`, `stake-row.ts`, `calendar-download.ts`, `usd.ts`, `marks.ts`, `format.ts`                                                                                                                                             |
| The stake form, "Stake GOFURS"      | `stake-form.ts`, `stake-input.ts`; `actions.ts` and `confirm.ts`, which put each action to the person to confirm                                                                                                                         |
| The card "Your transaction"         | `tx-flow.ts`, which prepares, has signed and follows a transaction; `tx-panel.ts`, which draws its five steps                                                                                                                            |
| The timeline of the wallet's stakes | `history-loader.ts`, `stake-timeline.ts`, `timeline-layout.ts`, `timeline-chart.ts`, `timeline-rewards.ts`, `stake-facts.ts`, `stake-detail.ts`                                                                                          |
| The card "The staking pool"         | `pool-panel.ts`                                                                                                                                                                                                                          |
| The Stats section                   | `stats-panel.ts`, `charts.ts`, `chart-bars.ts`, `chart-figure.ts`, `chart-theme.ts`, `chart-words.ts`, `weight-chart.ts`, `activity-map.ts`, `activity-days.ts`, `pool-timeline.ts`, `heatmaps.ts`, `wallet-search.ts`, `staker-list.ts` |
| The dialogs and menus               | `dialogs.ts`, `menus.ts`, `settings-dialogs.ts`, `disclosure.ts`, `notices.ts`, `copy.ts`, `links.ts`, `wallets.ts`                                                                                                                      |
| What the browser keeps of the past  | `kept-past.ts`, which hands it to the server and keeps it; `kept-dialog.ts`, the dialog Stored History; `storage-notice.ts`, Safari's notice                                                                                             |
| Help and the User Manual            | `help.ts`, with `user-manual.html`                                                                                                                                                                                                       |

The Stats section draws tiles, six charts, a map of the pool's activity
day by day, the timeline of the pool's open stakes, two heat maps and a
list of the largest stakers. The activity map is a table: weeks are
columns, Sunday is the top row, and days are UTC days. The dialogs are
native `<dialog>` elements, and the menus are popovers. `wallets.ts` is
the only module that imports the Wallet Standard packages.

## The Page's Rules in Practice

The page's rules are in [CLAUDE.md](../CLAUDE.md). This section says how
the code keeps each one, and which tool checks it.

- **Templates, never markup strings.** Every repeated piece of the page
  is a `<template>` element in `index.html`. `cloneTemplate(id, type)`
  clones one, and `part(root, name, type)` finds an element in the clone
  by its `data-part` name. Page code sets text and attributes on the
  clone. ESLint, the linter for the TypeScript code, refuses
  `innerHTML`, `outerHTML`, `insertAdjacentHTML` and `document.write`.
- **One way to the server.** `lib/ui/api.ts` is the only page module
  that sends a request. `postJson` adds the `X-Gofurs` header that every
  change needs. `getJson` and `postJson` turn every failure into an
  `ApiError` whose message the page can show. When the server does not
  answer, the message is: "The app on this computer is not answering.
  Check that it is still running in its terminal window, then try
  again." ESLint refuses `fetch`, `XMLHttpRequest`, `WebSocket` and
  `EventSource` in any other page code.
- **One way to the browser's storage.** `lib/ui/browser-store.ts` is the
  only page module that keeps data in the browser. The page's entry
  asks the browser for its local storage and hands it in, so the module
  touches nothing when it is loaded. A read that fails gives `null`, and
  a write says whether it was kept, found no room, or was refused. The
  module also hears, through the window's `storage` event, when another
  tab removes the value.
  ESLint refuses `localStorage`, `sessionStorage`, `indexedDB`, `caches`
  and `cookieStore` in any other page code.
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
  `2026-12-25 15:42 UTC · 2026-12-25 10:42 EST`.
- **`---` for missing data.** `MISSING` in `format.ts` is the text the
  page writes for a value it does not have.
- **Help lives in the User Manual.** Each explanation is written once,
  in `user-manual.html`, as a section marked `data-help` with the
  topic's key. The build copies those sections into the app's page,
  inside the template `gofurs-help-topics`. A circled "i" is a button
  that carries the same key, and `help.ts` opens the one help dialog
  with that topic and a link to it in the manual.
- **The accuracy notice is written once.** The notice, "A best effort,
  not an audit", is in the manual at `#accuracy`. The build copies it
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
that transport. ESLint refuses kit's rpc factories, and the packages
that open a connection to an endpoint, in every file but
`lib/rpc/rpc-decider.ts` and `lib/rpc/endpoint-transport.ts`. The
settings are in `config/defaults/rpc.json`, and
[docs/infra.md](infra.md#the-rpc-endpoints) lists the endpoints and
limits as shipped.

### One Request's Path

1. **The queue.** The request waits its turn in the lane of the endpoint
   in use (`request-queue.ts`), first in first out. The lane paces
   requests by the endpoint's published limits, less
   `pacingMarginPercent`: 10 as shipped. The methods in `heavyMethods`
   have a slower pace of their own.
2. **The endpoint.** The request goes to the endpoint that selection
   names. A method that `rpc.json` lists under that endpoint's
   `unservedMethods` goes to the first endpoint in the list that
   serves it, for this request alone. When none does, the request fails
   at once with `RpcMethodUnservedError`.
3. **One attempt.** `endpoint-transport.ts` sends one HTTP request,
   bounded by `timeoutMs`: 20,000 milliseconds as shipped. `classify.ts`
   names the outcome, and `outcome-window.ts` counts it toward the
   endpoint's failure rate.
4. **The retry.** On the endpoint's fault, the decider reports the
   failure to selection and asks again, `retryDelayMs` later: 500
   milliseconds as shipped. When selection moved, it asks the new
   endpoint without that delay.

This loop is the one retry for every rpc call, and it never gives up by
itself. A caller that needs a bound passes an abort signal, as a route's
deadline does.

### How an Outcome Is Classified

| Verdict        | What counts as it                                                                                                                      | What the decider does                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ok`           | A result                                                                                                                               | Hands it back, and notes the success                                                   |
| `answer`       | The request's own error, such as HTTP 400 or 413, or JSON-RPC -32002                                                                   | Hands it back: asking again would change nothing                                       |
| `fault`        | No connection, a timeout, HTTP 5xx, 401, 403, 404, 408, 410 or 421, a body that is not JSON, JSON-RPC -32005, -32016, -32019 or -32603 | Counts a failure, and asks again                                                       |
| `rate-limited` | HTTP 429, JSON-RPC -32429, or a message that speaks of a rate limit                                                                    | Counts a failure, and makes every caller wait out the penalty                          |
| `capability`   | JSON-RPC -32601, -32010 or -32011: the endpoint cannot serve this method, or this request of it                                        | Asks another endpoint, for this request alone. Nothing is counted against the endpoint |
| `aborted`      | The caller gave up                                                                                                                     | Hands the abort back                                                                   |

A rate limit's penalty starts from the `Retry-After` header, or from
`retryAfterFallbackSeconds` when there is none: 5 seconds as shipped. It
doubles with each rate limit in a row, up to `maxRateLimitPenaltyMs`:
60,000 milliseconds as shipped. A `Retry-After` longer than that is
waited out in full.

### Failover, Return and the Hold

`selection.ts` decides which endpoint is in use. The list in `rpc.json`
is in failover order, and its first endpoint is the one preferred.

- **At start,** every endpoint is checked. One that serves another
  network is set aside for the run. The first healthy one is used. When
  none is healthy, the app does not start.
- **A move** happens only when the endpoint in use is out of service: at
  least `ratePercentage` of its requests failed within
  `rateDurationMinutes`, 50 percent within 5 minutes as shipped. The
  endpoints after it are checked in turn, then those before it. The
  first healthy one takes over for `stickyMinutes`: 60 as shipped. A
  list of one endpoint never moves.
- **The hold.** When no other endpoint is healthy, the failing one is
  checked last. If it passes, it stays in use. If not, every request
  waits in the queue for `allEndpointsDownPauseMinutes`: 1 as shipped.
  After the hold, the list starts over from its first endpoint.
- **The return.** Once the sticky time is over, the next request starts
  a check of the first endpoint in the background. Selection returns to
  it only if it passes. Otherwise it stays for another `stickyMinutes`.
  Nothing runs on a timer: each check starts from a request.
- **One decision at a time.** A move is one shared promise, so ten
  failures at once move selection once. A move and a return never
  overlap. `spec/rpc-failover.pml` checks both rules.

### Health Checks and the Slot Floor

`health.ts` checks an endpoint with three calls. `getGenesisHash` must
give `genesisHash` of `config/defaults/chains.json`. `getHealth` must
answer `ok`, and an endpoint that does not serve that method passes this
part. `getSlot` must be within `maxSlotLag` slots of the highest slot
the app has seen: 150 as shipped. A check is never retried, and never
counts toward the failure rate.

The decider keeps the highest slot seen in a confirmed answer: the slot
floor. The chain client passes it with every read as `minContextSlot`.
So an endpoint that is behind answers "not yet" where it would otherwise
answer with older data.

An endpoint's URL can carry an API key. So the log, every error and the
page name an endpoint by its `name` only.

## Transactions

A transaction passes through seven steps: plan, build, simulate, sign,
check, send and follow. The server does every step but the signature.
The settings are in `config/defaults/transactions.json`.

The plan states rules of staking as the code reads them from the staking
program. How far to rely on that account is said once, in the User
Manual's notice,
[A best effort, not an audit](https://nottoseethesun.github.io/gofurs-del-sol-staking-fun/user-manual.html#accuracy).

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
and its signature must be present. Each planned instruction must be
there, in order and unchanged: the same program, the same accounts in
the same order, and the same data. A wallet may add instructions of its
own: some guard the wallet's balances, and some set their own fee. So
the signed bytes are what the app sends. A transaction of version 1, or
one that names accounts through a lookup table, is refused, and so is
one above 1,232 bytes. Each refusal has status 422 and ends with
"Nothing was sent."

### Send and Follow

`follow` in `lib/chain/follow.ts` takes the transaction from signed to
settled. It never throws: every outcome is reported.

1. **The check before sending.** It runs the signed transaction once
   more without sending it, with its signature verified. A failure here
   ends the transaction as `failed`, unsent. An unknown blockhash ends
   it as `expired`, unsent. When the network cannot be reached for this
   check, the transaction also ends as `failed`, unsent.
2. **The send.** It sends the bytes, and sends the same bytes again
   every `resendSeconds` (3) until the transaction settles.
3. **The status.** Every `statusSeconds` (2) it reads the transaction's
   status. A status with an error ends the transaction as `failed`. A
   confirmed status ends it as `landed`.
4. **The expiry.** A transaction is valid up to a last block height,
   which comes with the blockhash the server chose. When the wallet put
   in a blockhash of its own, the follower takes the current block
   height plus `validBlocks` (150). With no status, the follower
   compares the chain's finalized block height with the last valid one.
   Once it is past that for `settleChecks` (5) checks in a row, the
   transaction is `expired`.
5. **The finality.** A landed transaction is watched for up to
   `finalitySeconds` (45), until its block is final.

While the network cannot be reached, the follower settles nothing. The
card says so, and the transaction's state stays.

### The Tracker's States

`lib/chain/tx-tracker.ts` keeps each transaction in one of seven
states. Only the first two can change.

| State                | What it means                                                                                                      | What can follow                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `awaiting-signature` | Prepared, and waiting for the wallet                                                                               | `sending`, `declined`, `replaced` |
| `sending`            | Signed, checked, and being sent and followed                                                                       | `landed`, `failed`, `expired`     |
| `landed`             | On the chain. `finalized` says whether its block is final                                                          | Nothing                           |
| `failed`             | The program refused it, or the check before sending found that it would be refused, or could not reach the network | Nothing                           |
| `expired`            | Its blockhash ran out before the chain took it, sent or not                                                        | Nothing                           |
| `declined`           | The person refused it in the wallet                                                                                | Nothing                           |
| `replaced`           | A newer transaction was prepared for the same wallet while this one waited                                         | Nothing                           |

Every change raises the transaction's `version` by one. The page's wait
on `/api/tx/{id}` compares its `?after=` with that version and starts
waiting in one step, so no change falls between the two. The tracker
remembers `remembered` transactions (50 as shipped) and forgets the
oldest finished ones first. An id it has forgotten gets status 404.

## Reading the Past

The chain's accounts say what a wallet holds at the moment they are
read. What a stake was paid, and which stakes are over, is only in past
transactions. The app reads those through two rpc methods:
`getSignaturesForAddress`, which lists the transactions that named an
account, 1,000 to a page, and `getTransaction`, which reads one. The
settings are in `config/defaults/history.json`.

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
come from the receipts. The answer says `complete: false` when a list
was longer than the pages allowed, when there were more transactions
than one read takes (`transactionsKept`, 5000 as shipped), when the
endpoint had no record of a listed transaction, or when a claim or a
withdrawal had no deposit before it.

`createWalletPasts` in `lib/staking/wallet-pasts.ts` keeps each wallet's
answer for `cacheMinutes`: 10 as shipped. It also holds the kept part of
each wallet's past, for as long as the app runs, and gives it to the
next read. The page asks for a wallet's past when the wallet connects,
after one of its transactions settles, and when the person asks. It
does not ask at every refresh.

### The Pool's Activity

`createPoolHistory` in `lib/staking/history.ts` lists the transactions
that named the stake pool, newest first, back to the pool's first one.
It does that once. Afterward it lists only back to its edge, and counts
what it has not counted. It counts each successful transaction under its UTC day,
written as `YYYY-MM-DD`. The Stats section's activity map draws those
counts, and the day of the oldest transaction is when the pool opened.
When the pool's past is longer than `pages` pages, the app does not know
when the pool opened, and the map starts where the reading stopped.

The first reading starts with the first read of the Stats figures, and
never before: a page hands over what its browser kept before it asks
for those figures, and that spares the reading. From then on the read
runs in the background with each read of Stats, and no other request
waits for it. A reading that failed or stopped short is tried again
when the page next reads the pool, no sooner than `retrySeconds` after
the failure: 60 as shipped.

### What Is Kept, and Where

A slot that the network has made final can no longer change. So what
its transactions tell is read once, and kept.

- **The edge.** `lib/chain/edge.ts` notes how far a list of transactions
  was taken: the newest final slot, and the transactions taken in that
  slot, since two transactions of one slot have no order that every
  endpoint agrees on. Before a read, the reader asks the chain for the
  newest final slot (`tip("finalized")`). It then lists back to the
  edge: it gives the endpoint the edge's first transaction as the place
  to stop, and stops by itself at the first entry below the edge. Only
  entries at or under the final slot move the edge. A newer transaction
  is shown, and is read again at the next read.
- **The kept part.** For the pool it is the final transactions counted
  by day, and when the pool opened (`PoolPast`). For a wallet it is each
  stake number's stakes as its final transactions tell them
  (`NumberPast`). A number's kept part moves only on a whole step: its
  list read whole, each listed transaction read, and the final ones
  followed with nothing missing.
- **In the server's memory.** The pool's history and the wallets' pasts
  hold their kept parts while the app runs.
- **In the browser.** `lib/staking/kept-past.ts` gives the stored
  shapes, `KeptPool` and `KeptWallet`: plain JSON, with amounts as
  digits and a fact left out where the chain did not say it. The page
  fetches them from `GET /api/kept` once a read is over, and stores
  them in the browser's local storage under one key
  (`app/staking/ui/kept-past.ts`). It keeps the wallets seen most
  recently, `browser.wallets` of them, within `browser.characters`
  characters in all.
- **Handed back.** Before each read the page sends what it stored to
  `POST /api/kept`. `lib/staking/kept-exchange.ts` checks it against
  the stored shape (`kept-schema.ts`), and against the network's
  genesis hash, the stake pool, the wallet and the pool's reward
  vaults. What fits is taken where the server holds nothing. What does
  not fit is passed over with one line in the log, and that past is
  read from the network.
- **No older shape is read.** A stored value of any other shape counts
  as nothing kept, and the next write replaces it. A change to the
  stored shapes therefore costs each browser one full read.

### Why It Can Take a While

A read of the past is many requests, and the public endpoint allows few
of this kind: about ten `getTransaction` requests in ten seconds, by the
comment in `config/defaults/rpc.json`. Both methods are in
`heavyMethods`, which the Rpc Decider paces more slowly, and they share
that pace with `sendTransaction`. So the reader asks for one transaction
at a time, and a send never waits behind a wallet's past.

`history.json` reckons about a second and a half for each transaction.
The page shows the progress from `/api/history/progress`. The request
has `historyDeadlineSeconds` to finish: 600 as shipped, in
`config/defaults/page.json`. Each transaction is kept in memory once
read, and the final part of what the read found is kept in the browser,
so a later read lists only what is new: one request for each stake
number the wallet has used.

An endpoint that keeps only the chain's recent past answers these
methods with nothing, and with no error. Such an endpoint must list both
methods under `unservedMethods` in `rpc.json`, so the Rpc Decider asks
another.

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
round of asking in the background when that is older than
`cacheSeconds`: 600 as shipped, in `config/defaults/prices.json`.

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
is from. A token never priced has no price, and the page shows no
dollars for it.

### The Sea Creature Sizes

A Sea Creature size is a name for how large a holding is as a share of
a whole, from "Silent Shell" to "Wide Ocean". The names and the
thresholds belong to `crypto-price-fetchers`.
`lib/prices/sea-creature.ts` runs that package's `getSeaCreatureSize` in
a worker thread, which the server opens once and closes at shutdown.

## The Build and the Package

### What Each Build Script Makes

All four scripts run `scripts/build-page/index.ts`, with different
options. [docs/project-commands.md](project-commands.md) has each
option.

| Script        | Options                | What it makes                                                                                    |
| ------------- | ---------------------- | ------------------------------------------------------------------------------------------------ |
| `build`       | None                   | `app/staking/dist/main.js`, `app/staking/dist/index.html`, and `app/staking/dist/token-logo.png` |
| `build:page`  | `--no-logo`            | The script and the page only. It needs no internet                                               |
| `postinstall` | None                   | The same as `build`. npm runs it at the end of an install                                        |
| `prepack`     | `--no-logo --launcher` | The script, the page and `app/staking/dist/launcher.js`. npm runs it before it packs the app     |

The build works in this order:

1. **The settings check.** `checkConfigTree` checks every JSON file
   under `config/` against its schema, each default with this
   computer's override merged. A file that breaks its schema, a file
   with no schema, and an override of a file that does not exist are
   each named, and nothing is built.
2. **The script and the page.** esbuild, an outside party's bundler,
   bundles `app/staking/ui/main.ts` and all it imports into one ES
   module, `app/staking/dist/main.js`. `assemble.ts` copies
   `app/staking/ui/index.html` and replaces each include mark, such as
   `<!-- gofurs:include disclosure.html#disclosure -->`, with the region
   of that name from the file named. A region is what a file holds
   between its marks `<!-- gofurs:region disclosure -->` and
   `<!-- gofurs:end disclosure -->`. The page has three include marks:
   `disclosure.html#disclosure`, the text of the dialog that opens with
   the app; `user-manual.html#help-topics`, the explanations behind
   each circled "i"; and `user-manual.html#accuracy-notice`, the
   accuracy notice.
3. **The launcher,** with `--launcher` ([The Launcher](#the-launcher)).
4. **The logo,** unless `--no-logo`. `fetchLogo` asks the address in
   `config/defaults/token-logo.json` for a PNG image, for at most
   `timeoutSeconds` (20). The image may be at most `maxKilobytes` (256)
   in size and `maxPixels` (1024) each way. A logo that cannot be
   fetched is said in the log, and the build still succeeds. A logo
   saved earlier is kept.

Each file is written beside its place and then renamed, so a reader
never sees half a file (`lib/storage/build-file.ts`). Without a saved
logo, the page writes the token's text, `$gofurs` as shipped, in front
of each amount.

### What the npm Package Holds

`files` in `package.json` lists what npm packs:

- **The built files:** `index.html`, `main.js` and `launcher.js` in
  `app/staking/dist/`. The logo is not among them: each install fetches
  it.
- **The source the app runs from:** `app/staking/server/`,
  `app/staking/ui/`, `app/staking/launcher/`, `lib/` and
  `tsconfig.json`.
- **The build itself:** `scripts/build-page/`, so an install can build
  the page again and fetch the logo.
- **The settings and two documents:** `config/defaults/`,
  `config/README.md`, `config/overrides/README.md`,
  `docs/blockchain-contract-info.md`, and the image the README shows.

`bin` names one command, `gofurs-del-sol-staking-fun`, which is
`app/staking/dist/launcher.js`.

### The Launcher

The build bundles `app/staking/launcher/index.ts` into
`app/staking/dist/launcher.js`, an ES module for Node.js 26 with the
first line `#!/usr/bin/env node` and the mode of a program. The
launcher exists because Node.js runs no TypeScript from an installed
package by itself. `lib/launcher/launch.ts` decides three things:

- **`nodeArguments`:** the server is started as a second Node.js
  process with `--import`, tsx, the server's entry, and then the options
  the person gave. tsx is an outside party's package that loads
  TypeScript into Node.js.
- **`passesOn`:** SIGTERM is always passed on to the server. Ctrl+C is
  passed on only when the launcher is not at a terminal. At a terminal,
  Ctrl+C reaches both processes already, and a second one would make the
  server quit at once.
- **`exitCodeOf`:** the launcher ends with the server's exit code, or
  with 128 plus the signal's number when a signal ended the server. It
  ends with 1 when the server could not be started, after the line
  `[launcher] the app could not be started: …`.

## How It Is Tested

[docs/test-details.md](test-details.md) is the full account. In brief,
the project has two kinds of check on its behavior:

- **The tests** are the files `tests/*.test.ts`, run by `npm test` on
  Node's own test runner. A test still running after 60 seconds fails,
  by name. A test file is named for what it tests, with its area first,
  such as `rpc-`, `staking-`, `http-`, `spec-`, `timeline-`, `docs-`,
  `config-`, `page-` and `server-`.
- **The models** check the rules of concurrent work in every order of
  events ([The Concurrency Models](#the-concurrency-models)).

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
- **Files:** a test that writes makes a folder of its own under the
  system's temp directory. `config.ts` gives readers of the settings
  that never see this computer's overrides.

`npm run test:folders-kept` runs the tests and then checks that
`config/` holds what it held before them. The gate runs the tests
through that script.

## The Concurrency Models

Four models in `spec/` state the rules of the app's concurrent work:
`transaction.pml`, `cache.pml`, `pages.pml` and `rpc-failover.pml`. Spin
is an outside party's model checker, and `npm run spec` runs it over
each model, in every order of events.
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
versions of one install. So an install takes each dependency's fixes
within its range.

### The Runtime Dependencies

These are what an installed app carries.

| Package                            | Range     | What uses it                                                                         |
| ---------------------------------- | --------- | ------------------------------------------------------------------------------------ |
| `@solana/kit`                      | `^8.5.0`  | `lib/chain/`, `lib/rpc/`, `lib/staking/`, `lib/config/schema.ts`, the server         |
| `@solana/rpc-transport-http`       | `^8.5.0`  | `lib/rpc/endpoint-transport.ts`                                                      |
| `@solana/sysvars`                  | `^8.5.0`  | `lib/staking/instructions.ts`, `pool-reader.ts`: the chain's clock, the rent account |
| `@solana-program/compute-budget`   | `^0.20.0` | `lib/chain/build.ts`: the compute-unit limit and price                               |
| `@solana-program/system`           | `^0.16.0` | `lib/staking/instructions.ts`, `explain.ts`                                          |
| `@solana-program/token`            | `^0.19.0` | `lib/staking/`: token accounts, mints and their addresses                            |
| `@solana/wallet-standard-features` | `^1.3.0`  | `app/staking/ui/wallets.ts`                                                          |
| `@wallet-standard/app`             | `^1.1.0`  | `app/staking/ui/wallets.ts`                                                          |
| `@wallet-standard/base`            | `^1.1.0`  | `app/staking/ui/wallets.ts`                                                          |
| `@wallet-standard/features`        | `^1.1.0`  | `app/staking/ui/wallets.ts`                                                          |
| `ajv`                              | `^8.20.0` | `lib/config/`, `lib/http/schema-body.ts`, `lib/staking/api-schema.ts`                |
| `chart.js`                         | `^4.5.1`  | The charts and timelines in `app/staking/ui/`                                        |
| `chartjs-chart-matrix`             | `^3.1.1`  | `app/staking/ui/charts.ts`, the heat maps and the timelines                          |
| `chartjs-plugin-annotation`        | `^3.1.0`  | `app/staking/ui/charts.ts`: the line of today                                        |
| `commander`                        | `^15.0.0` | `app/staking/server/cli.ts`, each `cli.ts` in `scripts/`                             |
| `crypto-price-fetchers`            | `^2.6.2`  | `lib/prices/`                                                                        |
| `csv-stringify`                    | `^6.9.0`  | `lib/staking/calendar.ts`                                                            |
| `esbuild`                          | `^0.28.2` | `scripts/build-page/index.ts`                                                        |
| `ical-generator`                   | `^11.1.5` | `lib/staking/calendar.ts`                                                            |
| `tsx`                              | `^4.19.0` | `npm start`, the installed command, every script                                     |

esbuild and tsx are runtime dependencies because the build and the
server run on the person's computer.
[Technology Choices](architecture.md#technology-choices) says why each
package was chosen. The development dependencies are the tools of the
gate, among them TypeScript, ESLint with its plugins, Prettier,
stylelint, html-validate, markdownlint-cli2, knip and secretlint.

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

Each of the thirteen files in `config/defaults/` has a schema in
`lib/config/`, and `LAYERED_FILE_SCHEMAS` in `file-schemas.ts` lists
them all. A schema is built by a function, such as `serverFileSchema`,
when a loader or a check asks for it. No module builds one as it is
loaded, since only an entry point runs anything then.
[config/README.md](../config/README.md) describes each setting.

| Module                | The files whose schemas it holds                                                 |
| --------------------- | -------------------------------------------------------------------------------- |
| `settings.ts`         | `server.json`, `chains.json`, `explorers.json`, `transactions.json`, `page.json` |
| `staking-settings.ts` | `staking.json`, `stats.json`                                                     |
| `rpc-settings.ts`     | `rpc.json`                                                                       |
| `feature-settings.ts` | `prices.json`, `calendar.json`, `history.json`                                   |
| `logo-settings.ts`    | `token-logo.json`                                                                |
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

An error names the file and the key, in one line, such as
`config rpc.json: "failover.ratePercentage" must be a whole number from 1 to 100`.
The app prints it and does not start. The build makes the same checks
on every file. Besides ranges and types, the schemas hold four formats
of their own: `solana-address`, `https-url`, `address-url-template` and
`signature-url-template`. `server.json` accepts three hosts only:
`127.0.0.1`, `::1` and `localhost`.

### The Request Bodies' Schemas

`apiBodies` in `lib/staking/api-schema.ts` compiles one checker for each
body the page sends. The types of the bodies are in
`lib/staking/api-paths.ts`.

| Checker   | Routes                       | Fields                                                                                                                      |
| --------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `preview` | `/api/preview`               | `amount`, 1 to 20 digits; `lockupSeconds`, a whole number from 1 to 10,000,000,000; `wallet`, optional, 32 to 44 characters |
| `stake`   | `/api/stake`                 | `wallet`, `amount` and `lockupSeconds` as above; `nonce`, a whole number from 0 to 10,000                                   |
| `action`  | `/api/claim`, `/api/unstake` | `wallet`, `nonce`, and `unwrap`, true or false                                                                              |
| `signed`  | `/api/tx/{id}/signed`        | `transaction`, 4 to 1,700 characters of base64                                                                              |
| `kept`    | `POST /api/kept`             | `pool` and `walletPast`, each optional, an object; `wallet`, optional, 32 to 44 characters                                  |

The `kept` checker looks at the outside of its body only. Each kept
past inside it has a closed schema of its own in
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

# The Concurrency Models

Gofurs del Sol Staking Fun has six parts where work overlaps: the record of
a wallet's transactions, the kept reads of the chain, the page's requests, the
history that the page stores in its browser, the settings of the network and of
the history, and the choice of rpc endpoint. In each, two things can happen in
either order, such as two browser tabs preparing a transaction for one wallet. A
mistake in such code shows in one order of events among many.

Each part has a model in this folder, and Spin checks each model. Spin is a
model checker, a program from outside this project (<https://spinroot.com>). It
tries every order in which a model's steps can run, and names an order that
breaks a property. A property is a statement the model checks, such as "a
wallet never has two transactions on their way at once". A model is written in
Promela, Spin's language.

`npm run spec` is this project's command that has Spin check the six models.
It is an optional check, and runs on a developer's machine only:
[How They Are Checked](#how-they-are-checked). The rules for changing a model
are in [docs/claude/CLAUDE-SPIN.md](../docs/claude/CLAUDE-SPIN.md).

---

## Table of Contents

- [How a Model Is Built](#how-a-model-is-built)
- [The Models](#the-models)
  - [cache.pml](#cachepml)
  - [pages.pml](#pagespml)
  - [rpc-failover.pml](#rpc-failoverpml)
  - [settings.pml](#settingspml)
  - [stored-history.pml](#stored-historypml)
  - [transaction.pml](#transactionpml)
- [How They Are Checked](#how-they-are-checked)
- [Reading a Run](#reading-a-run)
- [Known Failures](#known-failures)
- [Reading a Counterexample](#reading-a-counterexample)
- [When to Run Them](#when-to-run-them)

---

## How a Model Is Built

A model is one Promela file, `spec/<name>.pml`. It holds only what its
properties need of the code it follows, and its header names that code.

- **Processes stand for the actors.** A Promela model is processes that run
  side by side. A process, or one of its steps, stands for the page (a browser
  tab, or one of its requests), the server (one run of its code), the chain (a
  transaction landing, an rpc endpoint's health changing), the person (a click,
  a signature or a refusal in the wallet) or the clock (a window or a hold
  running out).
- **A step is what Node.js runs between two `await`s.** Another piece of the
  app's code runs only where the first one waits. Promela's `atomic` block
  keeps such a step whole. No time is kept: a window or a hold may run out at
  any moment, so a search tries every timing.
- **Each size is the smallest that shows its race.** A race is two steps whose
  order changes the outcome. A size is how many of a thing a model has, such as
  two tabs. Each added one multiplies the states a search stores, so each
  header says which race needs each size.
- **Each property is an invariant**, a statement that holds in every state. The
  step that breaks a property sets a ghost flag, a variable the app's code does
  not have. The model declares `ltl <name> { [] !<flag> }`, where `[]` reads
  "always".
- **Each design rule is a `-D` flag whose default is the current design.** A
  design rule is a rule the code keeps so that a property holds. In a model it
  is a macro set to 1, and `-D<RULE>=0` on Spin's command line switches it off.
- **Each rule's mutant must fail.** A mutant is the model with one rule
  switched off. `scripts/spec/mutants.ts` lists each mutant with the properties
  it must break. A mutant that leaves one of them holding fails the run: the
  model no longer sees the race the rule closes.

Each model is checked in one configuration, named `current design`, with no
flag set (`scripts/spec/runs.ts`).

## The Models

Each section names the part of the app a model covers, with the files that
implement it, and the model's processes. Its first table gives each design
rule: its flag, the rule in plain words, and the properties that fail under
`-D<flag>=0`. Its last table gives each property.

### cache.pml

The app keeps what a slow read of the chain returned, for a while: the pool
with a wallet's place in it, and the figures of the Stats section.
[lib/cached.ts](../lib/cached.ts) keeps one such value, and has one read answer
every request that waits for it.
[lib/staking/service.ts](../lib/staking/service.ts) forgets the kept values as
a wallet's transaction settles, and builds the overview the page shows.

The model has one process, `App`. Each of its steps is a request arriving, the
read under way ending (it may fail), the chain changing once as the transaction
lands, or the transaction settling. Its sizes are four requests and one failed
read.

| Flag               | The rule                                                                                                    | Breaks without it                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `ONE_READ`         | A request that finds a read under way waits for it, and starts none.                                        | `oneRead`                                 |
| `AGES`             | Each forgetting starts an age. Only a kept value, or a read under way, of the present age answers.          | `freshReadAfterAsk`, `forgottenNotServed` |
| `KEEP_AGE`         | A value is kept under the age its read began in.                                                            | `forgottenNotServed`                      |
| `NEXT_AT_END`      | The read the waiting requests share begins in the step in which the read under way ends.                    | `freshReadAfterAsk`                       |
| `CLEAR_ON_FAIL`    | A failed read is forgotten: its error goes to the requests that waited, and the next request starts a read. | `failureForgotten`                        |
| `STATE_FIRST`      | The overview takes the transaction's state before it waits for the figures.                                 | `settledWithItsFigures`                   |
| `FORGET_AT_SETTLE` | The kept values are forgotten in the step in which the transaction settles.                                 | `settledWithItsFigures`                   |

| Property                | What it says                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `oneRead`               | One read of the chain runs at a time, however many ask.                                              |
| `freshReadAfterAsk`     | A request for a fresh value is answered by a read that began after it asked.                         |
| `forgottenNotServed`    | Once a kept value is forgotten, no later request is answered by it, nor by a read that began before. |
| `failureForgotten`      | A failed read's error answers only those who waited.                                                 |
| `settledWithItsFigures` | A page told that a transaction settled is shown figures read after it settled.                       |

### pages.pml

The page sends several requests at once, and their answers arrive in any order.
[lib/ui/latest.ts](../lib/ui/latest.ts) numbers each read the page asks for.
[app/staking/ui/tx-flow.ts](../app/staking/ui/tx-flow.ts) decides which
transaction the page follows, and when it asks the wallet to sign. On the
server, `wait` in [lib/chain/tx-tracker.ts](../lib/chain/tx-tracker.ts) holds
the page's request for news open, and `overview` in
[lib/staking/service.ts](../lib/staking/service.ts) brings the transaction's
state too.

A run plays one of six scenes, chosen in `init`, the process a Promela model
starts from. The scenes share nothing, so a search covers their sum, not their
product. `Poll` is the page's wait for news, and `News` the transaction
changing, twice. `OldOverview` and `OldNews` are answers still on their way as
`Prepare` takes up a second transaction. `Learns(true)` is the tab that
prepared the transaction.

| Scene                                              | Processes                           | Properties                       |
| -------------------------------------------------- | ----------------------------------- | -------------------------------- |
| Three reads of the same thing                      | `Read`, three times                 | `latestDrawn`                    |
| Two clicks on an action's button                   | `Click`, twice                      | `oneRequestPerClick`             |
| One transaction's news, arriving two ways          | `Poll`, `Overview`, `News`          | `txNeverOlder`, `noChangeMissed` |
| A newer transaction takes an older one's place     | `OldOverview`, `Prepare`, `OldNews` | `followsNewest`                  |
| Two tabs learn of one transaction                  | `Learns(true)`, `Learns(false)`     | `oneAutomaticPrompt`             |
| The wallet changes while a transaction is prepared | `PrepareFor`, `Switch`              | `signsOwnWallet`                 |

| Flag              | The rule                                                                                                  | Breaks without it              |
| ----------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `COUNTED`         | Each read is numbered as it is asked for, and only the answer to the last one asked for is drawn.         | `latestDrawn`, `followsNewest` |
| `BUSY`            | While an action's request runs, its button sends nothing.                                                 | `oneRequestPerClick`           |
| `NEWER_ONLY`      | The page takes a state of a transaction only when its version is higher than the one shown.               | `txNeverOlder`                 |
| `WAIT_ONE_STEP`   | The server compares the page's version with its own, and starts to wait, in one step.                     | `noChangeMissed`               |
| `ASK_WITH_FOLLOW` | As the page takes up a transaction it prepared, it asks for the overview again in the same step.          | `followsNewest`                |
| `POLL_BOUND`      | News of a transaction the page no longer follows is dropped.                                              | `followsNewest`                |
| `OWN_ONLY`        | Only the tab that prepared a transaction asks the wallet to sign it unasked. Another tab offers a button. | `oneAutomaticPrompt`           |
| `EPOCH`           | A prepared transaction is taken up only when the wallet has not changed since the click.                  | `signsOwnWallet`               |

| Property             | What it says                                                                     |
| -------------------- | -------------------------------------------------------------------------------- |
| `latestDrawn`        | The page shows the answer to the last read it asked for.                         |
| `oneRequestPerClick` | An action's button sends its request once, until that request answers.           |
| `txNeverOlder`       | The page never puts an older state of a transaction over a newer one.            |
| `noChangeMissed`     | The page's wait for a transaction's news is never held open while there is news. |
| `followsNewest`      | The page never goes back from a transaction to one prepared before it.           |
| `oneAutomaticPrompt` | Only the tab that prepared a transaction asks the wallet to sign it, unasked.    |
| `signsOwnWallet`     | A wallet is never asked to sign a transaction prepared for another.              |

### rpc-failover.pml

Every request to the chain goes through the Rpc Decider, which sends it to one
rpc endpoint of the list in `config/defaults/rpc.json`.
[lib/rpc/selection.ts](../lib/rpc/selection.ts) decides which endpoint is in
use, and [lib/rpc/rpc-decider.ts](../lib/rpc/rpc-decider.ts) sends each request
and reports each failure. The app runs a decider for each order of the endpoints
in use, and one for each list of providers of the chain's past, and the model
stands for any of them. A **move**
switches to another endpoint, after a health check of each candidate. For a time
after a move, the sticky window, that endpoint stays in use. The **return** then
checks the first endpoint in the background, and goes back to it if it passes.
The **hold** makes every request wait while no endpoint passes its check. Once it
is over, the list starts over from its first endpoint.

The processes are `Request`, one request and its attempts; `Move`; `TryReturn`,
one return; and `Env`, everything outside the decider: it starts the requests,
turns an endpoint's health over, and lets a sticky window or a hold run out.
The sizes are three endpoints, two requests of two attempts each, four changes
of health, and one running out. The model has no change of the endpoint list:
a decider's list is fixed, and a new order of the endpoints, or a new list of
the past's providers, gets a decider of its own. It has no endpoint set aside
for serving another network.

| Flag           | The rule                                                                                       | Breaks without it                |
| -------------- | ---------------------------------------------------------------------------------------------- | -------------------------------- |
| `MOVE_WAITS`   | While the return checks the first endpoint, a failure starts no move. Requests go on as usual. | `oneDecision`, `holdOnlyAllDown` |
| `RETURN_WAITS` | While a move runs, no return starts.                                                           | `oneDecision`, `holdOnlyAllDown` |
| `HOLD_WAITS`   | During the hold, a failure of a request sent before it starts no move.                         | `holdStartsOver`                 |

| Property          | What it says                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------- |
| `holdOnlyAllDown` | Every rpc request is held only while no endpoint has passed its latest check.               |
| `oneDecision`     | A move to another rpc endpoint and the return to the first never run at once.               |
| `holdStartsOver`  | No endpoint is put in use during the hold, after which the list starts over from the first. |

### settings.pml

A person ranks the rpc services that the app asks: the endpoints under
Settings, Network Connection, and the providers of the chain's past under
Settings, History Providers. The browser keeps both, each request brings them
along, and the server uses them for that request. The model follows them from
the browser to the server and back.

In the browser, [local-settings.ts](../app/staking/ui/local-settings.ts) keeps
what is set, [change-turns.ts](../app/staking/ui/change-turns.ts) says whose turn
it is among the changes of the list of providers, and
[providers-dialog.ts](../app/staking/ui/providers-dialog.ts) and
[rpc-dialog.ts](../app/staking/ui/rpc-dialog.ts) are the two dialogs. On the
server, [chain-orders.ts](../lib/chain/chain-orders.ts) opens a chain client for
each order of the endpoints in use, and
[past-lists.ts](../lib/chain/past-lists.ts) one for each list of providers.
[answer-slot.ts](../lib/rpc/answer-slot.ts) says how far an answer shows an
endpoint to have got. A slot is the network's count of time: each block is in
one, and a later block is in a higher one.

A run plays one of three scenes, chosen in `init`, which share nothing.

| Scene                                                                                                                        | Processes                               | Properties                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------- |
| The list of history providers is changed in two tabs of a browser, and the settings are cleared in either                    | `Dialog`, `OtherTab`                    | `otherTabStays`, `clearedIsGone`, `laterMoveHolds`, `failedGoesBack`, `changeAnswered` |
| Two people's requests each bring an order or a list, the server opens it, and the app is stopped                             | `Browser`, twice, and `Stop`            | `drawnAsSet`, `stopReachesAll`                                                         |
| A transaction is prepared through the endpoints in one order and signed in another, and the chain is read once it has landed | `Endpoints`, `Transaction` and `Reader` | `preparedIsKnown`, `readSinceLanding`                                                  |

What one tab does reaches the other late, and in two steps, as in
[stored-history.pml](#stored-historypml). A list is only set or not, since two
lists show no race that one does not. The sizes are two tabs, one of them with
one change under way and one that waits for it; two requests, two settings
beside the server's own, and one of them kept; two endpoints; and three slots. A
write that the browser refuses is left out.

| Flag            | The rule                                                                                                                                       | Breaks without it  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `OVER_SAME`     | A changed list is stored only over the list that the change was made from.                                                                     | `otherTabStays`    |
| `CLEAR_COUNTS`  | A change is turned down when the settings were cleared after it was asked for, also where no list was set.                                     | `clearedIsGone`    |
| `TAKES_BACK`    | As a tab hears that another one cleared the settings, it removes its own last write, if that is still what is stored.                          | `clearedIsGone`    |
| `LATEST_STORES` | Only the answer to the latest change asked for is stored. A move of a row takes the place of the one before it.                                | `laterMoveHolds`   |
| `GOES_BACK`     | As a change fails, the list is drawn as the server last told it.                                                                               | `failedGoesBack`   |
| `READ_WAITS`    | The list is not read again while a change is under way, which answers with the list as well.                                                   | `changeAnswered`   |
| `ONE_WAITS`     | While a change waits for a move, nothing else can be asked for.                                                                                | `changeAnswered`   |
| `MAKES_NEXT`    | The change that waits begins as the move ends, however the move ended.                                                                         | `changeAnswered`   |
| `PER_REQUEST`   | The server answers each request by the setting that the request brought.                                                                       | `drawnAsSet`       |
| `ASKS_ANEW`     | As a person changes a setting, the page asks again in the same step, and draws no answer from before.                                          | `drawnAsSet`       |
| `KEEPS_USED`    | The server lets go of no order that a request still uses.                                                                                      | `stopReachesAll`   |
| `ENDS_LET_GO`   | As the server lets go of a list, it ends the reads that go through it.                                                                         | `stopReachesAll`   |
| `STOPS_LATER`   | An order or a list that is opened after the app was told to stop is stopped at once.                                                           | `stopReachesAll`   |
| `SIGN_RAISES`   | As a signed transaction arrives, every later read, in any order, is held to the newest slot that the app has seen.                             | `preparedIsKnown`  |
| `RAISES_ALL`    | So it is as a transaction settles.                                                                                                             | `readSinceLanding` |
| `LANDING_SEEN`  | The slot that a transaction landed in counts as seen. The endpoint that tells of the landing does not say in the usual way how far it has got. | `readSinceLanding` |

| Property           | What it says                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `otherTabStays`    | A changed list never takes the place of one that another tab set meanwhile, where the tab can see it.     |
| `clearedIsGone`    | Once every tab has heard that the settings were cleared, nothing asked for before the clearing is stored. |
| `laterMoveHolds`   | Of two moves of a row, the later one is never turned down for the earlier one.                            |
| `failedGoesBack`   | A row whose move failed never stays where it was put.                                                     |
| `changeAnswered`   | Each change is made or refused with a word, but for a move that a newer one replaces.                     |
| `drawnAsSet`       | A page draws how the services stand only in the order, or the list, that its own person set last.         |
| `stopReachesAll`   | The app's stop ends whatever goes on, through any order or list.                                          |
| `preparedIsKnown`  | A signed transaction is checked only by an endpoint that knows the block it was prepared from.            |
| `readSinceLanding` | No read made after a transaction settled shows the chain from before it, in any order.                    |

Two things no rule of the app's can close:

- **Two writes that cross.** The browser holds all the settings as one value. So
  a tab can store a change over another tab's that its browser does not show it
  yet. `otherTabStays` speaks of what a tab can see.
- **A read of the past that was on its way as its list was changed.** It can
  reach the server after the change, and open the list before it once more, for
  that one read.

### stored-history.pml

The page keeps the final part of the chain's past in its browser, so that the
next visit reads only what is new. Two open tabs share that value, and a person
can delete it in either.
[app/staking/ui/kept-past.ts](../app/staking/ui/kept-past.ts) decides when a
page writes it, deletes it and stops, and
[lib/ui/browser-store.ts](../lib/ui/browser-store.ts) reaches the browser's
storage.

The processes are two `Page`s, each a tab with the page open in it. A step is
what a page runs between two waits, or one act of the browser's. A page is
allowed to store, asks the app what is worth storing, takes the answer, looks at
what is stored, deletes it, and is opened again, at any moment and any number of
times. What one tab does reaches the other late, and in two steps, as in a real
browser: for a moment the other tab is still shown the old value, and the news
of a deletion comes later still. A reading of the past is a number, 1 older than 2. Nothing is counted, so a search covers any number of reads, deletions and
openings.

One thing no rule of the page's can close: two writes that cross. A page can put
an older reading over a newer one that its browser does not show it yet. So
`newerStays` speaks of what a page can see. The next read of the past brings the
stored value up to date again, and nothing else is lost.

| Flag             | The rule                                                                                                | Breaks without it                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `ASKS_FIRST`     | A page stores nothing until the person lets it.                                                         | `consentFirst`                                    |
| `CHECK_AT_WRITE` | Whether it may store is looked at again in the step that writes, and not only as the page asks the app. | `stoppedStays`, `goneNotPutBack`, `deletedIsGone` |
| `READ_AT_WRITE`  | The storage is read again in the step that writes.                                                      | `newerStays`, `goneNotPutBack`                    |
| `EMPTY_STOPS`    | A page that had a stored history, and finds none, takes it for deleted and stops.                       | `goneNotPutBack`                                  |
| `HELD_ONLY`      | A page that never found anything stored takes an empty storage for what it is.                          | `stopNeedsDeletion`                               |
| `TAKES_BACK`     | As a page hears of a deletion, it removes what it wrote last, if that is still there.                   | `deletedIsGone`                                   |
| `STOP_ENDS`      | A page that is opened again has not stopped.                                                            | `stopNeedsDeletion`                               |

| Property            | What it says                                                               |
| ------------------- | -------------------------------------------------------------------------- |
| `consentFirst`      | Nothing is stored before the person has let the page store.                |
| `stoppedStays`      | A page that has stopped stores nothing more.                               |
| `newerStays`        | A page never writes an older reading over a newer one that it can see.     |
| `goneNotPutBack`    | A page that had a stored history, and finds it gone, does not put it back. |
| `deletedIsGone`     | Once every open page has heard of a deletion, nothing is stored.           |
| `stopNeedsDeletion` | No page stops, but for a deletion.                                         |

### transaction.pml

The server keeps the record of each transaction it prepares for a wallet.
`prepare` in [lib/staking/service.ts](../lib/staking/service.ts) checks that
the wallet has none on its way, reads the chain and builds the transaction,
then registers it with `open`.
[lib/chain/tx-tracker.ts](../lib/chain/tx-tracker.ts) has `open`, `signed`,
`declined` and `onSettled`, which the follower of a sent transaction calls.

A transaction is waiting for its signature, sending, settled, declined or
replaced, and the last three are its end. Landed, failed and expired are one
state, settled. The processes are `Tab`, a tab that prepares one transaction,
in two steps; `Signed`, the page posting the bytes the wallet signed;
`Declined`, the page posting that the person said no in the wallet; and
`Follower`, which settles a transaction that is sending. The sizes are two tabs
on one wallet. Each transaction's signed bytes are posted twice, and it is
declined once, at any moment after it is prepared.

| Flag              | The rule                                                                                                        | Breaks without it                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `OPEN_CHECKS`     | `open` registers no transaction while one of the wallet is on its way: a signature can arrive during the build. | `oneOnItsWay`                       |
| `REPLACES`        | `open` replaces the wallet's transaction that still waits for its signature.                                    | `oneOnItsWay`, `latestKnowsSending` |
| `SIGN_WAITING`    | `signed` takes a transaction only while it waits for its signature.                                             | `endedStays`, `latestKnowsSending`  |
| `DECLINE_WAITING` | `declined` ends a transaction only while it waits for its signature.                                            | `declineSparesSent`, `endedStays`   |
| `SAME_ONCE`       | The same signed bytes arriving again start no second follower.                                                  | `oneFollower`                       |

| Property             | What it says                                                                            |
| -------------------- | --------------------------------------------------------------------------------------- |
| `oneOnItsWay`        | A wallet never has two transactions on their way at once.                               |
| `endedStays`         | A transaction that settled, was declined or was replaced never changes again.           |
| `declineSparesSent`  | A late "declined" never ends a transaction that is on its way.                          |
| `oneFollower`        | The signed bytes arriving again start nothing new.                                      |
| `latestKnowsSending` | The transaction on its way is always the wallet's latest, so the check for one sees it. |

## How They Are Checked

`npm run spec` checks the models. It needs two programs installed: Spin, as
`spin`, and the C compiler `gcc`. Its help names `brew install spin` and
`apt install spin`. Spin writes a verifier in C from a model, `gcc` compiles it
into a program named pan, and pan does the search.

The models are checked one at a time, in the order `transaction`, `cache`,
`pages`, `stored-history`, `settings`, `rpc-failover`. A model's mutants come
first: each property a mutant must break is searched alone, and the search stops
at its
first counterexample, an order of steps that breaks the property. Then one
search checks every property of the current design at once. When it finds an
error, each property is searched alone, to name the one that fails.

pan is compiled with `-DSAFETY`, which leaves out the checks for cycles that an
invariant does not need; `-DCOLLAPSE`, which stores each state compressed, and
exactly; and `-DMEMLIM`, which stops a search at its RAM limit. A search goes
at most 300,000 steps down one path, its depth limit. It may use the least of
three amounts of RAM:

- its own limit: 4,000 MB for `rpc-failover`, and 1,000 MB for each other model
  (`scripts/spec/runs.ts`); 1,000 MB under a mutant
  (`scripts/spec/mutants.ts`);
- 50% of this machine's RAM;
- the cap `memoryCapGb` in `config/defaults/spin.json`, 48 GB as shipped, where
  a GB is 1,024 MB. A file `config/overrides/spin.json` changes it on one
  machine: [docs/configuration.md](../docs/configuration.md).

| Option              | What it does                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `--model <name>`    | Checks only this model: `transaction`, `cache`, `pages`, `stored-history`, `settings` or `rpc-failover`. |
| `--property <name>` | Checks only this property, in each mutant that must break it and in each configuration.                  |
| `--spin-run`        | Checks the models, also after `--no-spin-run`.                                                           |
| `--no-spin-run`     | Checks nothing, and says so.                                                                             |

`npm run check`, the gate, ends with `npm run spec -- --no-spin-run`. That step
checks nothing, and logs one line:

```text
[spec] SPIN NOT RUN, an optional check (--no-spin-run): no model was checked, and logs/spec-report.txt still holds the last run's summary. npm run check -- --spin-run checks the models too
```

`npm run check -- --spin-run` puts `--spin-run` after that option, and the step
checks the models. No workflow of GitHub Actions, the service that runs a
repository's checks on GitHub's machines, checks them: a free machine there has
too little RAM ([docs/claude/CLAUDE-CI.md](../docs/claude/CLAUDE-CI.md)).

A run ends with a summary in plain English, of 1,000 words at most, which
`scripts/spec/summary.ts` builds. It is logged, and written to
`logs/spec-report.txt`, in a folder git ignores. Each run that checks writes
that file afresh, so after a run of one model the report covers that model
alone.

The exit code is 0 when every property is as expected. It is 1 for bad
arguments, and for a `--property` that no model checked declares: such a run
checked nothing, and leaves the report as it was.
It is 2 when a property fails that is not a known failure, when a known failure
holds, or when a property holds with the rule that guards it switched off.
Otherwise it is 3 when a search did not settle, or Spin or the C compiler
failed. Ctrl+C starts no new search, and a second Ctrl+C quits at once.

## Reading a Run

Each search has one line in the log. The line names the model and, in brackets,
its configuration or its mutant's flags. Then it names the property, how the
search ended, and the search's figures, as
`<n> states, depth <n>, <n> MB, <n> s, partial order reduction on`.

**States** is how many states the search stored. A state is one snapshot of the
model: every variable's value, and each process's place in its code. **Depth**
is the most steps the search went down one path. **MB** is the RAM the search
used, and **s** the seconds it took. **Partial order reduction** is Spin's way
of skipping orders of steps that end in the same state, and the line says `on`
or `OFF`. `pan WARNED:` follows, with any warning pan gave. Two are left out:
the one every search here gives, which changes nothing for an invariant, and
the one a search that stopped early gives.

A search ends in one of three ways:

- **Holds.** The search finished, and no state breaks the property:
  `<property> holds, <figures>`, or
  `<n> properties hold, in one search of <figures>: <names>`. The property is
  proved for the model at its sizes.
- **Fails.** The search found a counterexample. Under a mutant that is the
  expected end:
  `<property> fails, as it must with this rule switched off, after <figures>`.
  In a configuration it is a race in the design:
  `<property> FAILS, after <figures>, and is not a known failure`.
- **Not settled.** The search did not finish, so it proves nothing:
  `<property> NOT SETTLED: <why>, after <figures>`. The reasons are
  `it ran out of memory`, `it reached its depth limit`,
  `the search did not finish` and `pan reported no result`.

**A search that is not settled is never a pass.** A search that ran out of
memory, or reached its depth limit, has not tried every order. A mutant has one
more end, which fails the run:
`<property> HOLDS with this rule switched off, <figures>: the model no longer sees the race the rule closes`.

The summary gives the same in sentences, and `logs/spec-report.txt` holds the
last run's. A search of the `transaction` model's current design reads there
as `transaction (current design): 1,964 states, depth 80, 144 MB, 0.1 s`, with
partial order reduction on. The figures are those of one model on one machine:
a change to a model changes its states and its depth.

## Known Failures

There are none. A known failure is a race a model shows that the code has not
yet closed. `scripts/spec/runs.ts` would list such a property under its
configuration's `knownFailures`. The run passes while that property still
fails, and fails once it holds, so the list stays true. Each configuration's
list is empty. Every property also has a mutant: `WITHOUT_MUTANT` in
`scripts/spec/mutants.ts`, the list of properties that no rule's switch breaks,
is empty too.

## Reading a Counterexample

A counterexample is an order of steps that breaks a property. pan writes it as
a trail, a file named `<model>.pml.trail`, in the folder its search ran in.
That folder is the verifier's own, under the system's temp directory, and is
removed once its searches are done. Two kinds of failure keep it: a property
that fails in a configuration and is not a known failure, and a property asked
for by `--property` that fails. The second covers a mutant too, where the trail
is the race its rule closes. So
`npm run spec -- --model cache --property freshReadAfterAsk` keeps the trail of
each mutant that breaks `freshReadAfterAsk`.

For each kept trail the log names the file, and the command that replays it:

```text
[spec] <model> (<flags>): <property>'s counterexample: <trail>; replay it with: cd <folder>/<property> && spin -t -k <model>.pml.trail -p -B <flags> <folder>/<model>.pml
```

`-t` has Spin follow a trail, and `-k` names the trail's file. `-p` prints each
statement as it runs, with the process that ran it. `-B` leaves out the listing
of the last state.

## When to Run Them

Spin runs as the work goes, not only at its end. A race found while its code is
being written costs minutes. One found later costs a redesign. Rule 7 of
[docs/claude/CLAUDE-SPIN.md](../docs/claude/CLAUDE-SPIN.md) sets when, and how
much:

- **After each change to code a model follows**, and before the work is called
  done. Each model's section above names the code it follows.
- **Within a budget.** The total time Spin runs stays at approximately 34% of
  the development time. Keep count of both: each run's summary gives its time.
- **When the count nears that share**, check only the models a change touches,
  with `npm run spec -- --model <name>`, and say which models were left out. A
  model left out was not checked, and is no pass.

A branch that changes what the app does also runs `npm run spec` on its last
commit before it is merged
([docs/claude/CLAUDE-CI.md](../docs/claude/CLAUDE-CI.md)).

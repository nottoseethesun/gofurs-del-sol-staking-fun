# Best Practices

Companion to [CLAUDE.md](../../CLAUDE.md). The engineering discipline
for Gofurs del Sol Staking Fun's code (TypeScript + Solana).

## Table of Contents

- [Core Essentials](#core-essentials)
- [Code Quality](#code-quality)
- [Graceful Shutdown](#graceful-shutdown)
- [Type Checks](#type-checks)
- [Formatting & Line Limits](#formatting--line-limits)
- [Test Isolation](#test-isolation)
- [Coverage](#coverage)
- [RPC & Network](#rpc--network)
- [Logging](#logging)
- [Debugging & Investigation](#debugging--investigation)
- [CLI Tools](#cli-tools)
- [UI & Display](#ui--display)
- [HTTP Caching](#http-caching)
- [Documentation](#documentation)
- [Dependencies & Tooling](#dependencies--tooling)
- [Git & CI](#git--ci)

## Core Essentials

Highest-priority rules. Violations here are deal-breakers — review every PR for them first.

- **NEVER mirror code — anywhere, for any reason.** A "mirror" is a copy-paste re-expression of an existing function into a second location. Most commonly it is a test that re-implements the code under test locally. The test does so to sidestep an import or visibility obstacle. The rule applies just as much to a runtime module that duplicates another's logic. Mirrors silently drift: a green test says nothing about whether the real code still works, and a duplicated runtime path guarantees one side falls behind on the next fix. **Say a private helper needs a caller, test or otherwise. Extract it as an exported pure decision**, and drive that directly. Leave I/O in a thin wrapper. This is absolute — no "the mirror is small enough to keep in lockstep by inspection" exceptions. Smell markers: doc comments that say `Mirror of …`, `In-test replica`, `re-implement`, or any local function whose body is byte-for-byte identical to one elsewhere. See [CLAUDE-TESTING.md § No Mirroring](CLAUDE-TESTING.md#no-mirroring) for the extract-then-test pattern.
- **NEVER modify standard JS globals.** In TypeScript / JavaScript, do not reassign or wrap `console.log` / `console.warn` / `console.error` / `console.debug` / `console.info`, `Array.prototype.*`, `Date`, `Math`, `fetch`, `window.*`, or any other built-in. This includes "install" / "patch" helpers that wrap a global at startup. There are two reasons. (1) **Clashes with other libraries.** A third-party module may also wrap the same global. It then double-wraps the project's own wrapping, or shadows it. Mocking libraries that replace `console.*` in tests will collide. (2) **Security.** With patched globals, no reviewer can trust that `console.log(secret)` only writes to stdout. When you need cross-cutting behavior (timestamps, structured fields, redaction, color), build a thin **opt-in wrapper module** that callers import explicitly. In production code the rule is absolute — there are no grandfathered exceptions.

  **One exception, test code only, and only where unavoidable.** A test may replace a global when there is genuinely no other way to reach the behavior under test. Controlling the clock to age something out of a time window is the usual case. Unavoidable means what it says: if the code under test offers an injection seam, use that, and if it does not but easily could, add one and use it. Code that needs the time takes it as a parameter. When a swap is genuinely the only way, **capture the original before the swap. Restore it in a `finally`.** Then a failing assertion cannot leak the patched global into the rest of the file. Restore it immediately after the call that needed it, not at the end of the suite.

  **Every such swap carries a comment saying so**, opening with the literal words `TEST-ONLY global swap:` followed by why no seam exists. The fixed opener is what makes the exception auditable — one grep finds every use, and a swap without one reads as an oversight rather than a decision. The comment also states that the original is restored pristine immediately, so a reader of the swap does not have to scroll to the `finally` to learn whether it is:

  ```ts
  /*-
   *  TEST-ONLY global swap: aging a sample out of the window needs the
   *  clock, and there is no seam for it. Restored pristine in the
   *  `finally` below, immediately after the call that needed it.
   */
  const realNow = Date.now;
  Date.now = () => nowMs;
  ```

  So only a test replaces a global, and only where no seam exists. It marks the swap with a `TEST-ONLY global swap:` comment, and restores the original immediately.

- **NEVER bolt ad-hoc properties onto objects that were not built to carry them.** In TypeScript / JavaScript that means no `myArray.foo = "bar"` — no expando property on an `Array`, `Map`, `Set`, `Promise`, function, DOM node, or any other built-in. The property is invisible to every mechanism that matters. `JSON.stringify` drops it. Spread / `slice` / `map` / `Array.from` do not carry it. `structuredClone` and `postMessage` discard it. The type system cannot see it without a cast that defeats the check. An array whose extra field evaporates the moment it crosses a serialization boundary is a data-loss bug that no assertion against the in-memory object will catch. Carry the value in a typed object that declares the field (`{ items, meta }`), in a `Map` keyed by the object, or as a separate parameter.
- **NEVER let the client have the last word on user input.** Validation in the page is a UX affordance, not a control: an attacker composes the instruction by hand and the UI never runs. Every rule that must actually hold — amounts, lock-ups, which transaction is sent — is enforced by the on-chain program, and by any server process that authorizes an action. See [CLAUDE-SECURITY.md § Client-side validation is not validation](CLAUDE-SECURITY.md#client-side-validation-is-not-validation).

## Code Quality

- **No band-aid fixes** — fix the root cause, not the symptom. If a UI shows wrong data, fix the data source (RPC query, codec), not the display. When fixing a bug, search for the same pattern elsewhere before declaring it done — a single symptom fix should trigger an audit for the same class of bug.
- **Consolidate duplication on contact** — when adding a cross-cutting concern. Such concerns are logging, retry, rate limiting, signature validation and account decoding. Say the concern applies to an operation done in multiple places. Consolidate the duplicated codepaths into one shared function FIRST. Then add the concern once. Do not add parallel implementations that don't coordinate. Grep for ALL call sites of the underlying operation before implementing.
- **Functional pattern for new TypeScript code** — no classes (except thin wrappers required by libraries), no mutable object state scattered across instances. Functions receive data, return results. The code should look like Kit-style composition: pure builders + signers + senders.
- **Never use a delay as flow control** — no `setTimeout` / `await sleep(500)` dropped in to make a race go away. A sleep synchronizes nothing; it makes the failure rarer and the suite slower. The failure then returns on a loaded machine or a slow RPC. Await the actual condition — the confirmation, the promise, the channel, the state read. On Solana this bites hardest right after a send. Sleeping a fixed interval, then assuming the transaction landed, is precisely the error. [CLAUDE-SECURITY.md § Transaction confirmation and retry](CLAUDE-SECURITY.md#transaction-confirmation-and-retry) exists to prevent it. A delay is legitimate only as a deliberate backoff between retries, never as a stand-in for waiting on a result.
- **Read all comments before touching code** — file-header doc comments, function comments and inline comments. They document design decisions. Examples: why a transaction is run before it is sent, why the port is taken first, where a value was computed. Understand them before making any changes.
- **Show dashes (`---`) for missing data, not zero** — when a value hasn't been computed yet. One example is a wallet's share of the pool before a wallet is connected. Display `---` then, instead of a false zero.

## Graceful Shutdown

The app, and every command that runs until it is stopped, shuts down
gracefully on Ctrl+C. A process killed outright stops between two steps
that belong together. That can leave a request half-answered. It can
leave a temp folder that nothing removes. So a stop is a sequence the
program runs itself:

1. **The first Ctrl+C, a SIGTERM, or the closing of the terminal's
   window starts it**, and says so in the log. SIGTERM is what one
   program sends to stop another, so the app shuts down the same way
   whether a person or a program stops it.
2. **Take no new work.** A server stops listening. It closes each
   connection once that connection has no request in flight.
3. **Let the work in flight finish.** Requests already being answered
   are answered, and work they queued runs to its end. Never abandon
   such work halfway to make the stop quicker.
4. **Release what is held**, in reverse order of taking it: worker
   threads, temp folders, files being written.
5. **Log each step, then exit.** A step that fails is logged, the rest
   still run, and the exit code says it failed.

**A second Ctrl+C quits at once**, for the person who will not wait.
That is the only abrupt exit, and it is the person's choice.

**One request to stop can arrive as several signals.** npm passes a
Ctrl+C on to the program, which has it from the terminal already. A
log-out sends a SIGTERM and a SIGHUP at once. A Ctrl+C can end the
window's shell, and so close the window. So whatever arrives within half a
second of the first signal is part of the same request, and is passed
over (`SAME_REQUEST_MS` in `lib/shutdown.ts`).

**A closed window is a stop like any other.** The system tells the
program so by SIGHUP, and may do it more than once. So a SIGHUP never
counts, however late it comes, neither as the first signal nor as the
second. From then on, each write to the terminal fails. That
failure counts as the closed window too, and never as an error of the
program's: the app still ends in order, and the rest of its lines go to
its log file. The icon on the desktop starts the app in a window of its
own. So this is how many people stop it.

**A line that is lost for another reason stops nothing.** A program whose
output goes to a file on a full disk warns once in its log, and goes on.

`lib/shutdown.ts` is the one implementation: `watchForShutdown` hears
the signals, calls the program's own shutdown on the first, and quits
on the second. A program supplies only its steps. Work in flight is
whatever requests its server is still answering. `startClosing` in
`lib/http/node-adapter.ts` stops the server listening, before any other
step, and hands back the wait for those requests. `closeServer` does
both at once.

**A program that shuts down through `lib/shutdown.ts` runs as one
process.** Its npm script is `exec node --import tsx <file>`, and nothing
else. Each part has its reason:

- **`node --import tsx`, never the `tsx` command.** That command is a
  launcher: a second process in front of the program, which can end before
  the program does.
- **`exec`.** npm runs a script in a shell, and passes a signal on to that
  shell. Some shells, such as Ubuntu's, end on a SIGTERM and leave the
  program running, with no window and no one to stop it. With `exec`, the
  shell hands its own process to the program, and the signal reaches the
  program.

`tests/one-process-commands.test.ts` holds each such script to this form.
No `.npmrc` names the shell for npm to use: npm then runs no script at
all, the install's own included, on a system without that shell.

**A command that runs to completion**, such as `npm run build` or a
lint script, may keep Node's default, which ends it at once. That holds
only while an interrupted run leaves nothing a rerun cannot redo:
nothing half-written, nothing held. A command that writes or holds
anything follows the steps above.

So a program that runs until stopped shuts down through
`lib/shutdown.ts`, as one process. Its first Ctrl+C lets the work in
flight finish. A second quits at once.

## Type Checks

**For type checks in TypeScript, never rely on JavaScript's built-in type conversions.** Write the check explicitly.

Do NOT use these "sloppy" idioms as a stand-in for a real type check:

- `if (x)` — treats `0`, `""`, `false`, `null`, `undefined`, `NaN`, `0n` all as absent. Fine for "is this string non-empty?"; wrong for "is this value present?" A zero-lamport balance and a missing account are not the same thing.
- `if (x != null)` — blocked by the project's `eqeqeq: ["error", "always"]` rule in `eslint.config.ts`.
- `if (x !== undefined)` **alone** — silently lets `null` through. `String(null)` is `"null"` (the string), which then corrupts every downstream comparison.
- `x || defaultValue` — treats every falsy value as absent, hiding a legitimate `0` / `0n` / `""` / `false`. A real `0n` balance replaced by a default is a fund-accounting bug. Only use `||` when you actually want falsy-fallback semantics; for "null/undefined only", use `??`.
- `Number(x)` / `String(x)` / `BigInt(x)` on a value of ambiguous type without first checking what `x` is. `String(null)` is `"null"`, `Number("")` is `0` — neither is what a caller usually means.

DO use explicit checks:

```ts
// "value present" (neither undefined nor null):
if (x !== undefined && x !== null) { ... }

// "value is a string":
if (typeof x === "string") { ... }

// "the account exists" — Kit's fetch helpers return a discriminated
// result; branch on the flag, never on the truthiness of decoded data:
if (account.exists) { ... }

// "coalesce ONLY null/undefined to a default" (`??` is an explicit
// null/undefined check — different from `||`):
const v = x ?? defaultValue;
```

The TypeScript compiler checks types too, but it cannot replace these explicit checks. `tsx` runs TypeScript without checking it, so `npm run typecheck` does, in the gate (see [CLAUDE-CODE-STYLE.md § TypeScript-Specific](CLAUDE-CODE-STYLE.md#typescript-specific)). With `noUncheckedIndexedAccess: true`, every array index is `T | undefined`. The compiler then demands guards like the explicit checks above. It cannot see a value coerced at run time. So the rule stays: write the check explicitly.

## Formatting & Line Limits

- **NEVER compact code to fit a line-count rule** — compacting undoes Prettier formatting and destroys readability. When a file exceeds the 500-line `max-lines` rule, the ONLY acceptable solution is to split the file into a new module. Never merge lines, collapse structures, remove whitespace, or otherwise condense code to fit.
- **No backwards compatibility** — never add migration code, version discriminators, fallback paths, or legacy support unless explicitly ordered. When changing config formats, just change them. If old data is incompatible, let it fail cleanly.

## Test Isolation

- **Tests must NEVER write production files** — not the operator's overrides under `config/`. Nor the app's data and logs, in `logs/` or in the account's own folders. A test that would touch one points the code at a temp folder instead, and never snapshots and restores the file ([CLAUDE-TESTING.md § Production File Protection](CLAUDE-TESTING.md#production-file-protection)).
- **Every path a module reaches is a parameter, so only a test that names a path itself can reach the operator's files.** A config loader takes its reader (`ReadConfigText`, in `lib/config/load.ts`), and a test gives it one with this machine's overrides held out.
- **Audit ALL test files when adding new persistent state** — any new on-disk artifact. Examples: a local cache, a file the build writes. When one appears, grep all test files. Verify no test reaches it but through a path the test names itself. A single unprotected test file can destroy an operator's configuration.
- **In-memory singletons must be restored too, not just files** — restoring a file on disk does nothing for a value another module is already holding. A module-level `let` or a memoized handle outlives every test in the process. Such a handle is an RPC client, or a cached config object. So the `after` hook must reset it to match what the file was restored to. Otherwise the next save writes stale test data back over the real thing. Prefer passing state in as a parameter so there is no singleton to restore; where a test must set one, reset it in that same test.
- **Use temp directories for test-specific files** — never the project's working directories. Some tests create their own config files. They must use `fs.mkdtempSync()`. They also remove the temp directories. See [CLAUDE-TESTING.md § Temp folders](CLAUDE-TESTING.md#temp-folders).
- **NEVER run the full `npm run check` inside a sub-agent** — the main session runs it, sees every line it prints, and reports each Spin run in full ([CLAUDE-SPIN.md](CLAUDE-SPIN.md)). A sub-agent can be stopped mid-run (timeout, SIGKILL), and hands back only a summary.

## Coverage

- **The gate fails under 80% of the lines** — `npm run test:coverage` measures it, over every TypeScript file in `app/`, `lib/` and `scripts/`, also one that no test loads. Every line of a file counts, its comments among them ([How Much the Tests Run](../test-details.md#how-much-the-tests-run)). `coverage/report.txt` names the lines that never ran.
- **Maintain coverage at least 1% above the minimum** — different CI runners and toolchain versions can report slightly different coverage numbers. If local coverage is at 80.01% (minimum 80%), it may report 79.97% on CI. Always ensure coverage is at least 81% locally to avoid CI flakes from rounding variance.
- **Real tests only** — placeholder tests (`assert(true)`, empty `it.todo()`) do NOT count toward coverage. A real test calls the code under test, asserts what it returns and what it changes, and verifies post-conditions.

## RPC & Network

- **Never duplicate RPC calls** — when multiple features need the same on-chain data. One example is an account's data, for both balance display and instruction construction. Fetch once, and pass the result to all consumers. RPC calls are slow, rate-limited, and cost real money at scale. Design data-fetching as a separate layer from business logic so the same raw data can be reused.
- **Cache derived data, not raw RPC responses** — raw account data goes stale on every slot. Cache the _decoded, derived_ view (e.g. "user position size at slot N") with explicit slot tagging, and re-fetch when the slot changes.
- **Prefer `getProgramAccounts` with `dataSlice` + `memcmp` filters** over fetching every account and decoding. Reduces bandwidth and CPU dramatically.
- **Set a confirmation commitment explicitly** on every send — `processed` for UX, `confirmed` for state reads, `finalized` for anything irreversible. Never use the SDK default.
- **Compute-unit budgeting on every TX** — set the compute unit limit (`getSetComputeUnitLimitInstruction`, based on a measured upper bound, not a guess) and the compute unit price (`getSetComputeUnitPriceInstruction`, the priority fee), both from `@solana-program/compute-budget`. On Solana mainnet the priority fee varies.

## Logging

The log is how a person finds out what the app did when nobody watched.
A failure that leaves no line is a defect of its own.

- **Nothing ends silently.** An error that nothing caught, and a promise whose failure nobody heard, are written with their stack to the window, the log and the error log. The program then ends with exit code 1 (`lib/log/crash-watch.ts`). The page hears its own uncaught errors in the same way, logs them, and tells the person (`lib/ui/uncaught.ts`).
- **Log through the `Log` you are handed**, never through `console`. A module takes its log as a parameter and never knows where the lines end up. Page code logs through `lib/ui/page-log.ts` alone. `lib/log/log.ts` says what each of the four levels is for.
- **The category names the part that logs**: `[rpc]`, `[tx]`, `[http]`. It follows the time, so one search finds all that a part did.
- **Give the full context in every line of the main operations.** A line about a transaction says what it does, its amounts, its wallet, and its signature or its id. The reader of one line must not need the line before it.
- **Say what was found, what was decided, and how many.** `[stats] …: open stakes= 226, stakers= 177, …, read in 2018 ms` can be checked against the page. `reading done` cannot.
- **Write a token's symbol beside its amount or address.** A line with a bare number or a bare mint leaves the reader to look it up.
- **Log signatures and pubkeys with a space after `=`** — write `signature= %s` and `pubkey= %s` so the value is a separate word that can be double-click-copied in the terminal. Applies to every TX signature, account address, and program ID a developer might need to copy.
- **Never log a secret**, nor what a person typed, nor a transaction's bytes. An endpoint appears by its name, never its address. A request appears by its method and path, never its query: a person can paste a secret into any field. [CLAUDE-SECURITY.md § Private key exposure](CLAUDE-SECURITY.md#private-key-exposure) has the lint rule that watches for it.
- **The app never reads its own logs.** What the server must know later goes in its data folder, and what is one person's stays in that person's browser.
- **Never remove a log line because the work it helped with is done.** It helps with the next fault too. A line too frequent for every day is logged as `verbose`.
- **The error log holds errors only**, never a warning, and each that nothing in the app was ready for with its stack. A start that succeeds empties it, once the app serves its page. A start that fails adds its reason, and takes nothing away. So whatever stands in it went wrong since the app last started well.

## Debugging & Investigation

- **Trace the COMPLETE data flow before writing fixes** — read every function in the chain from page → server → RPC → account → return value. Identify the exact line where the bug manifests. A fix that addresses the wrong layer creates a new bug.
- **Use definitive boolean / status fields** — never use heuristic guesses for state. When tracking lifecycle (e.g. "has this transaction landed?"), use an explicit flag set at the moment the event occurs, not an inference from balances or counters.

## CLI Tools

These rules bind every command-line tool — the app's own command, a `scripts/` helper, a diagnostic.

- **Never hand-roll argument parsing.** Use `commander`. No `process.argv.indexOf`, no `startsWith("--")` scanning, no hand-written `USAGE` string. Declare the command once — name, description, each option with its default — and the help is generated from that declaration, so the two cannot drift. A parser also catches what hand-rolling misses: unknown flags, missing option values.
- **Every CLI answers `--help` and `-h`, and is not finished until it does.** The parser does this for free, ahead of any validation. That is the right order: someone reaching for `--help` is unsure of the arguments and must not be refused for omitting one.
- **Help goes to stdout and exits 0; an argument mistake goes to stderr and exits non-zero.** Reversing them breaks `tool --help | less` and any script reading the exit status. The parser already behaves this way, so wrap it in nothing that changes it.
- **Validate option values inside the parser.** The parser then names the option in its message and refuses before the tool does any work. In commander that is a function as `.option()`'s third argument, throwing `InvalidArgumentError`. Accepting a bad value instead surfaces it later, as a failure that never mentions the flag.
- **Lead the description with what the tool is for**, not how to spell a flag. Put exit codes and trailing notes after the options: `.addHelpText("after", …)` in commander.
- **Build the command inside a function, not at module scope**, so a test can parse several argument lists without options accumulating. That means `new Command()` inside a function, never commander's shared `program`.
- **A tool that needs more than one file gets its own directory, named for the tool.** That is a directory with an `index` entry and its pure logic in a sibling module; the tests stay under `tests/`. Never split a tool into prefix-sharing siblings. The entry re-exports nothing ([CLAUDE-CODE-STYLE.md § Module Structure](CLAUDE-CODE-STYLE.md#module-structure)).
- **A diagnostic that may run against a live service loads nothing with load-time side effects.** Such side effects reach the service's log file or its operator settings. An `import` runs the imported module's top level, so such a tool imports nothing from the app's source. Accept a duplicated default over that, and say so in the file header.

## UI & Display

- **No skeuomorphic icons** — avoid emoji icons that mimic real-world objects. Use minimal inline SVG or Unicode geometric symbols. Icons should be abstract and consistent. A Sea Creature size is not an icon. It is shown as `crypto-price-fetchers` names it, such as "🐬 Dabbing Dolphin": the emoji is part of the size's name.
- All date / time displays show both UTC and local time with timezone code. The two lines that say when figures were read, in _Your Stakes_ and in _Stats_, are the exception: local time alone, with its code.
- **A page's server is the source of truth for every data value.** A change a person asks for goes to the server first. The page shows it only once a server answer carries it. That means no optimistic display. One thing is shown before: a row that a person drags to another place, in a list of their own that they rank, stays where they put it while the change is made, and goes back when it fails. It means no flag that makes the page skip a server answer. It also means no browser copy of a server value, but for two. The first is the chain's final past. The page never shows it from there: it hands it back to the server, which checks it and answers with the past. The second is the coin's logo, a picture alone ([CLAUDE.md § The Page](../../CLAUDE.md#the-page)).
- **Never read rendered DOM to decide a page's state** — no `classList.contains(...)`. Read no computed style or `data-` attribute to choose what happens next. The DOM is an output of state, never an input to it; reading it back couples logic to presentation and breaks the moment a class is renamed. Keep state in the page code's own variables, and let the DOM render from them.
- CSS and markup rules live in [CLAUDE-CODE-STYLE.md § CSS](CLAUDE-CODE-STYLE.md#css) — they are not repeated here.
- **Page code never draws HTML.** A page's structure is raw markup in an `.html` file, which html-validate checks. So is every repeating piece, such as a list's row or a menu's item. The markup is the page itself, or a `<template>` in it. The page code clones that template, and fills it with text (`lib/ui/template.ts`). No `createElement` trees for structure, and no markup strings. State updates target specific text nodes, never rewrite a parent's `innerHTML`. Page code older than this rule is changed to follow it when next touched.

## HTTP Caching

- **A browser keeps every file that a page names, and nothing else.** A file is kept for a year, and not asked for again: `Cache-Control: public, max-age=31536000, immutable`. A page and an answer of the API are never kept: `no-cache, no-store, must-revalidate`. `secured` in `lib/http/respond.ts` sets either, and the second unless it is told otherwise.
- **The name of such a file has a fingerprint of its content**, such as `styles-3f2a9c1de4b5a697.css`, which makes it safe to keep. The build writes the file under that name, and has each page name it so (`scripts/build-page/write-client.ts`, `lib/storage/fingerprints.ts`). The server gives it out under the same name, and only when the name fits what the file holds (`lib/http/page-files.ts`). So no person has to think of it. Scripts, stylesheets, images and fonts are all treated alike.
- **That is for the app's own files.** A file that is fetched from elsewhere has a plain name on the disk, as the two tokens' logos have. It is marked `fetched` in `LISTED`, and the server puts the fingerprint into its address alone.
- **The fingerprint goes in the file's own name, on the disk too, and never in a query string** such as `/styles.css?v=3f2a9c1de4b5a697`. The main reason is the caches on the server's side: to each of them, a new name is a new file. A cache in front of a hosted copy, such as a content delivery network's, can be set to ignore the query string ([Cloudflare's](https://developers.cloudflare.com/cache/how-to/set-caching-levels/), for one), and would then go on handing out the old file. A web server that takes a file from the disk can hold on to the one it opened under a plain name ([nginx's `open_file_cache`](https://nginx.org/en/docs/http/ngx_http_core_module.html#open_file_cache)). Google's guide puts the fingerprint in the file's name too ([web.dev](https://web.dev/articles/http-cache)).
- **To add a file**, put it in `app/staking/ui/`, and list it in `LISTED` in `app/staking/server/app-files.ts`. Add its built name to `files` in `package.json`, with a `*` for the fingerprint. Name it in the page's HTML by its plain address: `/styles.css`. The plain address itself gives no file. So page code never writes one: it takes the address from an answer of the server, as it does for the logos. A stylesheet that is to name a file, such as a font, first needs the same treatment as the pages, in `scripts/build-page/write-client.ts`.
- **Why a page has `no-store`, and not `no-cache` alone:** with `no-cache`, a browser keeps a copy and asks whether it is still good. It does not ask when it is started again and opens its last tabs. After an update, such a tab would show the app's old version.

## Documentation

- **Technical docs describe how the system works, not how it came to work that way.** Never recount a past bug in one. No "used to", "previously", "this was broken", "the fix caught two of the four call sites", no narrative of who found what when. A reader needs the current mechanism and the constraint it satisfies. The story of the defect is noise they must read past to reach it. The story also dates the document the moment anything changes. The sole exception is a document whose stated purpose _is_ a root-cause analysis.
- **Replace a removed story with the mechanism, not with nothing.** A bug narrative is usually carrying the reason a rule exists, so deleting it outright loses information. Keep the reason, drop the incident: state the invariant, what breaks if it is violated, and where it is enforced. "A page on another origin cannot send the `X-Gofurs` header without a CORS preflight, which the server never grants" is the reason; "we got this wrong twice" is not.
- **No adjective-and-analogy substitutes for explanation.** Do not write that something is "load-bearing", "surprisingly subtle", or "a footgun" and stop there. Name the actual mechanism: what calls what, what value flows where, what fails. If the explanation cannot be written concretely, it is not yet understood well enough to document.
- **History belongs in git and in the project's Claude memory dir.** Commit messages carry the incident and the diagnosis; memory files carry decisions and user preferences. Neither is a reason to duplicate that material into a reference doc.

## Dependencies & Tooling

- **Never use `npx` — JavaScript and TypeScript alike.** Every TypeScript tool this project runs — `tsx`, `tsc`, `eslint`, `prettier`, `markdownlint-cli2`, `stylelint`, `secretlint` — is an npm binary, so this rule governs everyday TypeScript work, not just JS scripts. Run them through `npm run <script>` or an explicit `node_modules/.bin/<tool>` path. `npx <tool>` resolves — and will silently _install_ — a version the lockfile does not record, at run time, so the tool that shaped your output need not be the tool CI runs. When a tool has no script yet, add it to `devDependencies` and give it a `package.json` script rather than typing a one-off command.
- **An npm script longer than 100 characters moves into a file.** Past that length an inline `package.json` command cannot be read at a glance, cannot carry a comment explaining why a step is ordered where it is, and cannot be tested. Extract it to `scripts/<name>.ts`, have the npm script run that file with `tsx`, and document it. No script exceeds it, and `tests/npm-scripts.test.ts` holds them all to it. The test-protection check, `npm run test:folders-kept`, runs a file of its own, `scripts/folders-kept/index.ts`. So each npm script that lists other scripts still stays under the limit.
- **Prefer well-known npm packages** for anything mildly specialized (token math, codec, signature primitives) rather than hand-rolling. Examples: `@solana/kit`, `@solana-program/token`, `@solana-program/compute-budget`.
- **Never pin a dependency.** `package.json` names ranges (`^1.2.3`), never an exact version, with no `overrides` entry. The rule is for the project's dependencies. It is not for how the project's own workflows reference the GitHub Actions they run. Each action is named by the exact commit of one of its releases. The release is in a comment beside it, since a tag can be moved. The lockfile is committed and regenerated often. See [engineering.md § Dependencies](../engineering.md#dependencies). Three exceptions alone:
  - The project does not build, or does not work, without the pin. The pin then says why, and what will lift it. It is claimed only after the gate has failed without the pin.
  - A pin, or an `overrides` entry, keeps `npm audit` free of a high or critical finding. It is listed with its advisory in engineering.md § Dependencies. It is removed once a release of the package clears it.
  - What a person installs is pinned, since the app deals with cryptocurrency (the owner's order of 2026-12-27). A GitHub Release is pinned by the lockfile it carries. The package on npm names the lockfile's versions in its own `package.json`: npm runs `prepublishOnly`, `scripts/pin-dependencies/`, before it packs the app to publish it. Meanwhile `main` and every branch keep their ranges, and `tests/pin-dependencies.test.ts` holds `package.json` to that.

## Git & CI

- **CI before merge** — push the branch to GitHub first and wait for CI to pass before merging to `main`. Never merge to `main` with failing or untested CI.
- **Stay on the feature branch** — never checkout `main` or merge until the user explicitly says to. After CI passes, inform the user and wait. The user must manually test before giving the merge order. This rule governs **step 3** of [CLAUDE-CI.md](CLAUDE-CI.md#the-eight-steps), the local merge-to-main check. That step is optional and skipped by default, while `main`'s remote CI stays green. When it is brought back, it leaves the feature branch, so it still needs the user's say-so. "Push the branch" is not permission for it. One standing exception: once a merge's final checks pass on `main`, [CLAUDE-CI.md](CLAUDE-CI.md#the-eight-steps)'s step 8 checks out `main`, by the user's word of 2026-12-15.
- **Never delete branches** — branches are cheap and serve as history. Do not pass `--delete-branch` to `gh pr merge`.

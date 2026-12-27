# Testing

Companion to [CLAUDE.md](../../CLAUDE.md). This document defines the
test layers, and the tools each uses. It also defines the rules that
protect production state from the tests.

## Table of Contents

- [No Mirroring](#no-mirroring)
- [Test Layers](#test-layers)
- [Running Tests](#running-tests)
- [95% Coverage Regions](#95-coverage-regions)
- [Production File Protection](#production-file-protection)
  - [Protected files](#protected-files)
  - [How a test keeps off them](#how-a-test-keeps-off-them)
  - [`logs/`](#logs)
  - [Adding new cache or config files](#adding-new-cache-or-config-files)
  - [Vanilla state](#vanilla-state)
  - [Test config files](#test-config-files)
  - [Temp folders](#temp-folders)
  - [Settings moved off what ships](#settings-moved-off-what-ships)
  - [No outside service asked](#no-outside-service-asked)
  - [A free port for every test that listens](#a-free-port-for-every-test-that-listens)
- [Test Discipline](#test-discipline)
- [TypeScript Test Patterns](#typescript-test-patterns)
- [NEVER rules](#never-rules)

---

## No Mirroring

**Never copy-paste a function into its test.** A "mirror" or "in-test replica" — re-expressing a function locally in the test to sidestep an import or visibility obstacle — is banned. Mirrors silently drift from the real code, so a green test says nothing about whether the code under test still works.

Smell: doc comments that say `Mirror of …`, `In-test replica`, or "the mirror is small enough to keep in lockstep by inspection." If you are tempted to write one of those, stop.

**Correct pattern** — when a function is private and needs a test, **extract it as a pure decision** and drive that directly. `import` the real module. If a helper is module-private and needs coverage, export it. No bundler, no `tsx` loader quirk, and no DOM obstacle justifies a local copy.

Some logic is entangled with I/O or chain state: RPC round-trips, signing. There, extract only the **pure decision**, and leave the I/O in a thin wrapper. The pure decision is a function that takes state as parameters. It returns the intended action. Test the decision exhaustively; cover the wrapper once, with a fake in place of the chain.

A change made purely for testability must be behavior-neutral: the wrapper still executes the same code path, it just routes the decision through an extracted function.

---

## Test Layers

Each layer of tests has its own tool, scope and speed:

| Layer                  | Tool                                 | Scope                                                                                                                               | Speed                                                |
| ---------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **TypeScript**         | `tsx --test` (`node:test` under tsx) | TypeScript helpers, codecs, builders                                                                                                | A minute's limit on each test                        |
| **Concurrency models** | Spin (`npm run spec`)                | Every interleaving of the off-chain processes, in Promela models (`spec/`)                                                          | Grows with a model's states; on this machine only    |
| **Install**            | LXD (`npm run test-install`)         | The README's own commands on three new Linux systems, from npm, from a release's download and from source, and the app they install | About a minute for each install; no part of the gate |

---

## Running Tests

```bash
# The tests, a minute's limit on each
npm test

# Combined: lint + test + security
npm run check

# The same, then the Spin models, an optional check
npm run check -- --spin-run
```

The gate runs `npm test` itself. **Never invoke a test runner directly — always `npm run check`.** Not `npm test`, not `tsx --test`, not `node --test`. `npm run check` runs the tests through `test:folders-kept`. That script fails a run whose tests changed a production file (below), or ran too little of the code ([95% Coverage Regions](#95-coverage-regions)). A bare runner checks nothing. Say a test writes to a real config or cache path. The damage stays in place. The suite still exits 0, so nothing tells you.

Every run of the tests passes `--test-timeout=60000`, the gate's and `npm test`'s alike. A test or hook still running after a minute fails, by name. The rest of its file runs. The limit is per test. It cannot end a test file that leaves a timer running, whose process never exits; in CI the check job's time limit does (`timeout-minutes` in `.github/workflows/ci.yml`).

So run the tests through `npm run check` alone. Each test has a minute to finish.

---

## 95% Coverage Regions

The suite as a whole keeps at least 80% line coverage. Some code is held higher: **95% of lines and 95% of branches, in each file on its own**. A file in a region cannot lean on the rest of the suite's average.

The gate measures the whole, and fails under 80% of the lines
(`npm run test:coverage`, which `test:folders-kept` runs). It counts every
TypeScript file in `app/`, `lib/` and `scripts/`, also one that no test
loads. Only a file that holds types alone is left out: nothing in it can
run. `TYPES_ALONE` in `scripts/test-coverage/cli.ts` lists those, and a
test holds the list to the files. Never leave out a file for having no
test. A comment, a blank line and a type count too, as run once their
file is loaded
([How Much the Tests Run](../test-details.md#how-much-the-tests-run)). So
a comment more is no test more: judge a file by the lines that never ran.

The gate does not check a region. So measure one whenever one of its
files changes, from the gate's own report, `coverage/report.txt`. Never
measure it by invoking a test runner directly (see Running Tests above).
Under a file's name, the report gives the lines that never ran, and the
lines that hold a branch no test took.

A branch no caller can reach is removed, with any test that existed only to reach it. A branch left uncovered is reachable, from data the app does not control. A test of it would pin a meaningless input as if it were correct. Each such branch is listed under its region, with why.

No region is listed yet.

---

## Production File Protection

A test never writes a production file: it points the code at a temp folder or a reader of its own (below), and never snapshots and restores an operator's file. The gate fails a run whose tests changed `config/` (`npm run test:folders-kept`). It names each file made, removed or written. The gate takes no backup. The check names the damage, and a test's own care prevents it.

### Protected files

Each file below is a production file, and a test never writes one. Update
the list as files appear.

**App config and runtime data** — the three-tier layout: configuration,
durable runtime data, and write-only logs never share a directory.

- `config/defaults/*.json` — tracked, shipped defaults.
- `config/overrides/*.json` — an operator's overrides. Gitignored contents, tracked `README.md`.
- `running.json` — the note of the copy that runs. Every copy keeps it in the account's data folder, a checkout's too (`lib/storage/app-folders.ts`).
- The app's log and its error log — write-only diagnostic output; the app never reads it back. A checkout keeps them in `logs/`, an installed app in the account's log folder. **Not protected** — see [below](#logs).

What a person sets in the app's own menu is in no file: their browser
keeps it (`lib/config/own-settings.ts`). A test gives the page a store of
its own (`tests/helpers/`).

**Caches (when added):** in the account's data folder, never `config/` or
`tmp/`.

The gate checks `config/` alone. An app that runs in the checkout while
the gate does writes to `logs/` itself, and would fail a check of it with
nothing wrong in the tests.

### How a test keeps off them

- **Every path is a parameter.** A module reaches a file only through a path or a reader it is given. So only a test that names a path itself can reach the operator's files. See [CLAUDE-BEST-PRACTICES.md § Test Isolation](CLAUDE-BEST-PRACTICES.md#test-isolation).
- **Config through a reader**, with this machine's overrides held out
  ([Test config files](#test-config-files)).
- **A folder of its own** for any other file ([Temp folders](#temp-folders)).
- **`--data`, for a test that starts the app.** It names a folder of the
  test's own, which takes the app's logs too. Without it the app writes
  into the folders of the person who runs the tests, and may find their
  own copy running there. A test that needs its log in one certain file
  names it with `--log-file`, in the same folder.
  `tests/server-logs.test.ts` and `tests/server-one-copy.test.ts` show
  how.

### `logs/`

Nothing restores a log file that a test truncates or deletes. So a test
never opens one: a module under test logs to a log that keeps its lines
in memory (`tests/helpers/base-log.ts`), and an app that a test starts
gets `--log-file` in a folder of the test's own.

### Adding new cache or config files

When adding a new disk-backed cache or config file:

1. If it's durable runtime data the app reads back later, a cache of what the chain or a service answered among it → the account's data folder, never `config/` or `tmp/`. What one person set or read never goes there: one server serves many people, so it stays in their own browser.
2. If it's an override an operator chooses → `config/overrides/`, under the name of the default it overrides.
3. If it's a shipped default → `config/defaults/`, one file per concern, and commit it. Its JSON Schema sits beside its loader, listed in `lib/config/file-schemas.ts`. The build and `tests/config-schema.test.ts` fail a shipped file that no schema covers, or that breaks its schema, naming the file and, where there is one, the key.
4. If it's write-only diagnostic output → the app's folder of logs, `logs/` in a checkout, which no test may open from the repository's root: see above.
5. Document new files in this file under "Protected files."

### Vanilla state

A test starts from the shipped defaults, never this machine's overrides:
the config readers below hold the overrides out. No fixture copies of
the defaults are kept: the shipped files are the defaults.

### Test config files

A test that needs config gives the code a reader of its own, a `ReadConfigText` (`lib/config/load.ts`):

- One serves files from a map.
- One reads the shipped defaults, with this machine's overrides held out.
- One puts one override of the test's own on top of them.

A test that needs any other file, such as a folder of overrides for `configReader` (`lib/config/read-config.ts`), makes it in a temp folder (below) and passes the path. Never the production path: nothing restores it yet.

### Temp folders

A run of the tests leaves no folder behind. A test that needs a folder
makes it in the system's temp directory, named for its purpose:
`mkdtemp(join(tmpdir(), "gofurs-<purpose>-"))`. It removes it in a
`finally` or an `after` hook, whether its tests passed or failed.

Use the system's temp directory, not the project's `tmp/`. Anything left in the project stays in the checkout. The system's directory is outside the checkout, and most systems clear it at boot. One folder per test, not one shared: the runner runs test files in parallel processes, which would overwrite one another's files.

### Settings moved off what ships

A test of a configured value runs on a value other than the shipped
one: at the shipped value, code with that figure typed in passes too.
A reader that puts the test's own value over the shipped defaults does
that, and so does one that serves a whole config of the test's own. A
test never writes a tracked file under `config/defaults/`. A test that
checks the shipped values themselves, as `tests/config-schema.test.ts`
does, reads the shipped files and moves nothing.

### No outside service asked

A test asks no service outside the machine. A result that depends on a third party fails when that party changes its answer, and a public rpc endpoint limits each caller's requests. The stand-ins: fakes for the chain and the rpc endpoints (`tests/helpers/`), and chain data saved in `tests/fixtures/`. One stage reaches out on purpose, the dependency audit: `npm audit`. The install test reaches out too, and so is no part of the gate.

To find a test that still asks an outside service, use a preload. Run the gate with `NODE_OPTIONS` loading it. The preload subscribes to two channels of `node:diagnostics_channel`:

- `undici:request:create`, which every `fetch` passes.
- `net.client.socket`, which every `net.connect` passes.

The preload logs each request or connection that leaves loopback. Only the dependency audit should appear.

### A free port for every test that listens

A test that starts a server listens on port 0, so the system picks a free port, never a fixed number, however high. The system hands out high ports for outgoing connections too (32768–60999 on Linux). So another program can hold a fixed port when the test asks for it. The test then fails with nothing wrong in the code.

---

## Test Discipline

- **Placeholder tests don't count.** `assert(true)`, empty `it.todo()`, or a body that does nothing is NOT a test. A real test calls the code under test, asserts what it returns and what it changes, and verifies post-conditions.
- **One assertion per concept** — multiple `assert` calls are fine in one test, but each should check a distinct property. A failing assertion should tell you immediately which invariant broke.
- **No shared mutable state between tests.** Each test sets up its own fakes and data. This covers in-process state as much as files on disk — see the in-memory-singleton rule in [CLAUDE-BEST-PRACTICES.md § Test Isolation](CLAUDE-BEST-PRACTICES.md#test-isolation).
- **Deterministic seeds.** When tests generate keypairs or random data, use a seeded RNG so failures reproduce. Derive test keypairs from fixed bytes, never a fresh one per run: Kit's `createKeyPairFromPrivateKeyBytes`, on 32 bytes worked out in code, such as one repeated byte (`tests/helpers/chain-signing.ts`). A keypair's own 64 bytes are never written in a file: `npm run audit:keys` fails on them. Keep `Date.now()` / `Math.random()` out of anything you assert on. A test that cannot be re-run to the same outcome cannot be debugged.
- **Coverage ≥ 81%.** See [CLAUDE-BEST-PRACTICES.md § Coverage](CLAUDE-BEST-PRACTICES.md#coverage) for the rounding-variance margin.

---

## TypeScript Test Patterns

The shape of a TypeScript test, on `node:test`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { stakeWeight } from "../lib/staking/math.ts";

test("a lock-up shorter than the pool's shortest is refused", () => {
  const rule = {
    baseWeight: 1_000_000_000n,
    maxWeight: 2_000_000_000n,
    minDuration: 60n,
    maxDuration: 120n,
  };
  assert.throws(() => stakeWeight(rule, 59n), RangeError);
});
```

---

## NEVER rules

- **Never invoke a bare test runner** — `npm test`, `tsx --test` or `node --test`. Each bypasses the production-file check, `test:folders-kept`. See "Running Tests" above.
- **Never run `npm run check` inside a sub-agent.** Sub-agents can be killed mid-process. A gate run killed during the tests never reports a production file they changed. Always run the full check directly in the main session where the process lifecycle is controlled.
- **Never test against mainnet from CI.** A test asks no service outside the machine: see "No outside service asked" above. The install test alone starts the real app, which reads the pool, as any person's copy does. It sends no transaction.

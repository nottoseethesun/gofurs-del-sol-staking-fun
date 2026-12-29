# Security Audit Guide

Companion to [CLAUDE.md](../../CLAUDE.md). Covers the automated security
checks, why they matter for Solana fund safety, how to run them, and how
to triage findings. The controls themselves, as a reader meets them, are
described in [docs/security.md](../security.md).

## Table of Contents

- [What the Audit Checks](#what-the-audit-checks)
- [Why Each Check Matters for Solana Fund Safety](#why-each-check-matters-for-solana-fund-safety)
  - [Private key exposure](#private-key-exposure)
  - [Unsafe entropy](#unsafe-entropy)
  - [Injection (eval, dynamic import, child process)](#injection-eval-dynamic-import-child-process)
  - [Untrusted input reshaping a value (prototype pollution, deserialization)](#untrusted-input-reshaping-a-value-prototype-pollution-deserialization)
  - [Path traversal](#path-traversal)
  - [Integer precision](#integer-precision)
  - [Non-null assertions and unchecked indexing](#non-null-assertions-and-unchecked-indexing)
  - [Client-side validation is not validation](#client-side-validation-is-not-validation)
  - [Compute-unit exhaustion](#compute-unit-exhaustion)
  - [Dependency CVEs (supply chain)](#dependency-cves-supply-chain)
  - [The app](#the-app)
  - [The Rpc Decider (`lib/rpc/`)](#the-rpc-decider-librpc)
- [How to Run Locally](#how-to-run-locally)
- [How to Triage Findings](#how-to-triage-findings)
  - [Severity levels](#severity-levels)
  - [Advisories with no fix available](#advisories-with-no-fix-available)
  - [An audit result has a date](#an-audit-result-has-a-date)
  - [The two security-lint rules](#the-two-security-lint-rules)
  - [Exempt files](#exempt-files)
  - [secretlint false positives](#secretlint-false-positives)
- [Fund Safety Architecture](#fund-safety-architecture)
  - [Transaction confirmation and retry](#transaction-confirmation-and-retry)

---

## What the Audit Checks

The security audit has four independent layers:

| Check                   | Command                                   | What it catches                                                                                                                               |
| ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **npm dependency CVEs** | `npm audit --audit-level=high --omit=dev` | High-severity vulnerabilities in the dependencies that ship                                                                                   |
| **Solana keypairs**     | `npm run audit:keys`                      | A Solana keypair, as a JSON byte array or a base58 string, or a seed phrase of 12 or 24 BIP-39 words, in any file git tracks or would track   |
| **Secret scan**         | `npm run audit:secrets` (secretlint)      | Hardcoded service tokens and PEM private keys; no rule for a Solana keypair or a seed phrase                                                  |
| **Security lint**       | `npm run audit:security`                  | Unsafe TS/JS patterns via eslint-plugin-security (`eslint-security.config.ts`); a secret handed to a log (`gofurs-del-sol/no-secret-logging`) |

All four run locally via `npm run check`. In CI, `ci.yml` runs all of it but the Spin models, on Node 26. `security-audit.yml` also runs the four as jobs of their own: the dependency audit, the security lint, the secret scan and the Solana key scan. Each runs through its npm script. So each shows on a pull request as its own status check. Neither GitHub Actions workflow re-lists a tool, so CI and the local gate cannot drift. See [CLAUDE-CI.md § What Runs on the Remote](CLAUDE-CI.md#what-runs-on-the-remote).

---

## Why Each Check Matters for Solana Fund Safety

### Private key exposure

The app holds no key. A browser wallet signs each transaction, and the
app's server sends what the wallet signed. A key can still reach the
repository from the machine of whoever works on it: Solana's CLI keeps a
keypair in a plaintext file, and a wallet exports one as a string. A
leaked keypair means total loss of any assets held by its on-chain
account.

Three of the gate's checks look for a secret written into a file.
**secretlint** catches the hardcoded credentials its recommended preset
knows: service tokens, such as AWS's, GitHub's and Slack's, and private
keys in PEM form (`-----BEGIN … PRIVATE KEY-----`). No rule in it
matches a Solana keypair, as a 64-byte JSON array or a base58 string, or
a seed phrase. The security lint's `no-secrets` rule runs at
`tolerance: 4.5` bits a character. It flags a base58 key in a TypeScript
string. It does not flag a byte array or a seed phrase. It also misses
any file ESLint does not lint, such as a keypair's JSON file. Checked
2026-12-25 with made-up keys. `npm run audit:keys` fills that gap. It
names each Solana keypair, as a byte array or a base58 string. It reads
any text file git tracks or would track. A keypair counts only when its
last 32 bytes are its first 32's public key. So a signature passes.
`npm run audit:keys` catches a seed phrase too. It looks for 12 or 24
words in a row from BIP-39's English list. It takes them for a seed
phrase only when their checksum holds (`@scure/bip39`). It shows a
keypair's address and a phrase's line, never the key or the words.

The security lint's own rule, `gofurs-del-sol/no-secret-logging`, guards
the logs (`scripts/eslint-rules/no-secret-logging.ts`). It fails a log
call handed a value whose name says it holds a secret. The rule reads
names alone. So a key held as `key` passes. A log call the rule fails is
reworked, and no file is exempt from the rule.

### Unsafe entropy

For nonce generation, key derivation, or any security-sensitive
randomness, use `crypto.getRandomValues`. `Math.random()` is **never**
acceptable for crypto.

### Injection (eval, dynamic import, child process)

The app's server and the tooling around it run as the person who started
them. They have that person's full privileges. Code that can be steered
into executing an attacker's string acts with those privileges. It
reaches that person's files, and the transactions the app prepares for a
wallet to sign.

`eval()` and `new Function(str)` execute arbitrary code;
`child_process.exec()` with an interpolated argument hands a shell the
same power; a dynamic `import()` / `require()` on a computed path loads
a module nobody reviewed. The security lint flags all three
(`detect-eval-with-expression`, `detect-child-process`,
`detect-non-literal-require`). The main lint refuses every `import()`,
whatever its path. Build commands as argument arrays with `execFile` /
`spawn` — never `exec` with a template string — and keep every module
path a literal.

### Untrusted input reshaping a value (prototype pollution, deserialization)

The app's code parses input from outside, such as http request bodies and account data. Crafted input can change a value's shape, not only its contents.

**Prototype pollution.** `obj[key] = value` with an untrusted `key` can reach `__proto__`, `constructor` or `prototype`. It then changes objects the assignment never named. That is the malicious form of the "no ad-hoc properties" rule. See [CLAUDE-BEST-PRACTICES.md § Core Essentials](CLAUDE-BEST-PRACTICES.md#core-essentials). Deep-merging parsed JSON is the usual vector. Use a `Map` for untrusted keys, `Object.create(null)` for a bare dictionary, or an explicit allowlist of field names. The `detect-object-injection` rule covers this and is **off** — see "The two security-lint rules".

**Deserialization.** An account's data is bytes from outside. A decoder
will construct whatever the bytes describe: a discriminator or a length
prefix taken at face value is a decode-time weapon. Validate lengths and
discriminators before indexing decoded account data. The app's readers
do so. `lib/staking/pool-reader.ts` checks who owns an account before it
decodes a pool, a stake's receipt, a token account or a mint. It checks
a token account's size, and a mint's. `checkKind` in
`lib/staking/layouts.ts` checks the size of a pool or a receipt, then
the eight bytes that name its kind.

### Path traversal

Path traversal is about the app's server, the tests and the tooling.
Each has a filesystem, and runs with the full privileges of the person
who started it.

`fs.readFileSync(userInput)` reads any file the process can reach.
`path.join(base, userInput)` does **not** keep the path inside `base`
when `userInput` holds `../`. Resolve first, then verify containment
(`path.resolve(base, p).startsWith(path.resolve(base) + path.sep)`), or
restrict the name to an allowlist.

No request reaches a filesystem path in this project. The person who
starts the app may name a folder or a file on the command line, and no
one else can: `--overrides <folder>`, `--data <folder>` and
`--log-file [file]`.

The `detect-non-literal-fs-filename` rule covers this, and it is **on**. Fourteen files are exempt:

- `lib/config/read-config.ts` lists and reads the files in `config/`. Started with `--overrides <folder>`, the app reads its overrides from that folder instead.
- `lib/storage/run-record.ts` makes, reads and removes the record of the copy of the app that runs, `running.json`, in the account's folder for the app's data, or in the one that `--data` names.
- `lib/log/log-file.ts` writes the app's two logs, in the app's folder of logs, or where `--log-file` says.
- `lib/storage/build-file.ts` lists, reads, writes and removes the files the build makes. `scripts/build-page/build-client.ts`, the build of the client, reads its sources.
- `lib/http/page-files.ts` reads the app's page files, from the one folder that the build writes them into.
- `lib/storage/repository-files.ts` reads the repository's own files, for the gate's checks.
- `scripts/desktop-icon/index.ts`, which makes the desktop icon, looks at the person's own desktop and applications folders, and at the place of the Node.js that runs it.
- `scripts/spec/index.ts`, the model checks, reads the models in `spec/`, works in folders of its own under the system's temp directory, and writes the last run's report.
- `scripts/test-install/index.ts`, the install test, packs the app into a folder of its own under the system's temp directory, reads the package there, and reads the README. It also puts `package.json` back as it was, once npm has packed the app as for a release.
- Two test helpers. `tests/helpers/base-disk.ts` looks at the disk itself for the tests of modules that write files, in folders of their own under the system's temp directory. `tests/helpers/pool-fixture.ts` reads the saved pool, `tests/fixtures/mainnet-stake-pool.json`, at a location that is a constant of the module.
- Two tests, `tests/build-file.test.ts` and `tests/repository-files.test.ts`. Each looks at the disk itself to see what the module it tests did there, in a folder of its own under the system's temp directory.

See "Exempt files".

### Integer precision

Solana programs run on `u64` and `i64` math. A JS `number` is a float64.
Every integer above `Number.MAX_SAFE_INTEGER` (2^53 − 1) is approximate.
`u64` amounts reach that range routinely. A 9-decimal mint (the lamport
scale) crosses it at about 9.01 million whole tokens. A 6-decimal mint
crosses it at about 9.01 billion. `Number(someU64)` does not throw; it
rounds, and the rounded figure then settles as a real transfer.

- **Keep `u64` / `i64` values as `bigint` end to end.** `@solana/kit` decodes them that way already; do not widen to `number` to compare, sum, or scale.
- **Never `JSON.parse` a response carrying a raw `u64`** into a `number`-typed field — the precision is gone before your code ever sees it. Take the string form or the `bigint` codec.
- **Convert only at the display boundary**, and log both forms per [CLAUDE-CODE-STYLE.md § Naming and Identifiers](CLAUDE-CODE-STYLE.md#naming-and-identifiers).
- **Mind the mixed-type traps:** `bigint` and `number` cannot be mixed in arithmetic (`TypeError`), and `JSON.stringify` throws on a `bigint`. Both are louder and safer than a silently wrong number — never "fix" either by casting to `number`.

The app's own API keeps to this. A request carries an amount as a string
of digits (`lib/staking/api-schema.ts`). The server reads it with
`BigInt` (`app/staking/server/routes.ts`). An answer carries a `bigint`
as a decimal string (`json` in `lib/http/respond.ts`).

### Non-null assertions and unchecked indexing

The non-null assertion `x!` and unchecked indexing are the same move:
asserting a value is there because it usually is. Both are refused
before runtime. The type-check, `tsc` with `strict`, runs with
`noUncheckedIndexedAccess` (`npm run typecheck`, in the gate). So an
index reads as possibly absent. ESLint's
`@typescript-eslint/no-non-null-assertion` rejects `x!`. Left unchecked,
either surfaces at runtime in client code, possibly after a transaction
has already been submitted. Use the explicit guards in
[CLAUDE-BEST-PRACTICES.md § Type Checks](CLAUDE-BEST-PRACTICES.md#type-checks).

### Client-side validation is not validation

The app cannot enforce anything on the chain: its page and its server
are a client of the staking program. Anyone can build the same
instruction with `@solana/kit` and send it straight to an RPC endpoint,
or invoke the program by CPI from a program of their own. The app never
runs on that path. Treat every client-side check as a courtesy that
saves an honest user a failed transaction and its fee.

The authority is the on-chain program. It is not this project's:
`config/defaults/staking.json` names it, as `program`.

The rule holds at every other trust boundary too. The app's server is
such a boundary. Input from the browser is re-validated there as well.
The browser is a client to that server exactly as it is to the chain. A
check that runs only in the client is not defense in depth, because
there is no depth behind it.

Client-side validation is _for_ an honest user. It tells them their
input is wrong before they pay for the attempt. Keep it, keep it cheap,
and never let it be the only copy of the rule.

### Compute-unit exhaustion

A transaction that runs out of compute units (CU) fails, and still pays
its fee. Set a CU limit on every transaction
(`getSetComputeUnitLimitInstruction`, from
`@solana-program/compute-budget`). Make it 1.2–1.5× the measured upper
bound.

`buildTransaction` in `lib/chain/build.ts` measures each transaction by
a trial run, with the chain's `simulateTransaction`. The limit it sets
is what the trial used, plus `unitMarginPercent`, plus `unitHeadroom`
for the instructions some wallets add before they sign. As shipped, they
are 20 percent and 20,000 units (`config/defaults/transactions.json`).

### Dependency CVEs (supply chain)

A compromised npm package in the dependency tree runs with the app's
privileges. It could change the transactions the app prepares for a
wallet to sign, or read the files of the person who runs the app.
`npm audit --audit-level=high --omit=dev` catches known vulnerabilities
in what ships. It runs inside `npm run check`, locally and in CI.
Development tooling is audited too, but does not gate — see "Advisories
with no fix available" below.

### The app

`npm start` serves a page that prepares transactions for a person's
wallet to sign. The app holds no key: the browser wallet signs, and the
app's server sends what it signed. It has no account, no session and no
cookie: what a person set in the app comes along in the body of a
request, and is checked there. Each defense below lives in a module
under `lib/`.

- **Who may talk to the server.** The app's server listens on a loopback
  address only, which config enforces (`lib/config/schema.ts`). Every
  request must carry this server's `Host`, against DNS rebinding. Only
  `GET` and `POST` are answered; any other method is a 405. A TRACE is
  refused sooner, with a 400: it cannot be held as a `Request`
  (`lib/http/node-adapter.ts`). So is a request whose target is no path
  on this server: two slashes at its start, a whole address, or `*`.
  Every state change must carry this page's `Origin` and the `X-Gofurs`
  header, which a page on another origin cannot send without a CORS
  preflight the server never grants (`lib/http/guard.ts`). Bodies are
  size-limited before they are read (`lib/http/body.ts`).
- **What the page may do.** Its Content Security Policy admits scripts,
  styles and requests from its own origin only, images from there or
  held by the page itself (`data:`), and no framing
  (`lib/http/respond.ts`). Server text is placed with `textContent`,
  never as HTML, and ESLint bans the HTML-string sinks, which
  `NO_HTML_SINKS` in `eslint.config.ts` names. The logos of the two
  tokens come from outside: each install fetches them from the addresses
  in `config/defaults/token-logo.json`. Each is taken as a PNG only,
  since an SVG can carry script. An image's type is read from its bytes,
  never from its file name (`lib/token-logo/png.ts`). The browser stores
  a copy, and the page shows a logo only once the browser has decoded it
  (`app/staking/ui/token-logos.ts`).
- **What gets sent.** The app sends nothing it did not ask for. Before a
  signed transaction is sent, each planned instruction must be in it as
  it was planned: the same program, the same accounts in the same order,
  the same data. The wallet that pays must be the wallet the transaction
  was prepared for, and the signature must be that wallet's own
  (`readSigned` in `lib/chain/signed.ts`). Every input is checked again
  on the app's server, whatever the page checked.
- **What the app trusts.** The app trusts the stake pool by its
  configured address, checked at startup.
  `config/defaults/staking.json` names the program, the pool and the
  mint. As the app starts, it reads the pool once. The pool's account
  must belong to that program and take that mint, or the app does not
  start (`lib/staking/pool-reader.ts`).
- **Cheap checks first.** In order: who sent the request, the path and
  method, the body's size, the JSON Schema, then the wallet's address.
  All come before the chain is read. A refusal costs no rpc call.
- **The schemas are the contract.** Every request body is a JSON Schema,
  checked with Ajv, strict, with no extra properties
  (`lib/staking/api-schema.ts`). A wallet's address passes kit's
  `isAddress`.
- **No CORS.** The server sends no CORS headers, so no page on another
  origin can read its answers.
- **Logs never hold a key or a keyed url.**

### The Rpc Decider (`lib/rpc/`)

Every rpc call goes through the Rpc Decider. It fails over between the
endpoints in `config/defaults/rpc.json`, and only to one that answers
the network's genesis hash. How it behaves is in the headers of
`lib/rpc/rpc-decider.ts` and `lib/rpc/selection.ts`. The rules for code
that reaches the chain:

- **Never build an rpc client.** Use `connectChain(decider)` from
  `lib/chain/chain-client.ts`, or the decider's `rpc`. A lint rule,
  `no-restricted-imports` in `eslint.config.ts`, fails any other file
  that imports kit's rpc factories, or the packages they come from. An
  rpc that bypasses the decider skips failover, pacing, the hold and the
  genesis check. That check keeps a misconfigured endpoint from ever
  being read from or sent to.
- **Never show an endpoint's url.** A url can carry an api key. Logs,
  errors, responses and the page name an endpoint by its `name`. The
  decider redacts every failure it logs; code that writes its own
  message about an endpoint uses the name. A url with a key goes in a
  gitignored `config/overrides/rpc.json`, or in the `rpc.json` of the
  folder `--overrides` names, never in `config/defaults/`.
- **Hold a read that decides a write to the newest slot seen.** The
  chain client passes the decider's slot floor as `minContextSlot` on
  every read of an account or a blockhash, and on simulations. A method
  added to the client does the same, with its `confirmed()` or
  `atLeastSeen()`, unless the rpc method takes no `minContextSlot`, as
  `getSignatureStatuses` does not. Without it, a read after a failover
  to a node that lags can return older state: a wallet's balance from
  before its last transaction, and a transaction planned on it.
- **A failover resends; it never re-signs.** The decider resends a
  failed request's payload unchanged. So a send carries the same signed
  bytes to the next endpoint. That is one signature, which lands once at
  most. `follow` in `lib/chain/follow.ts` takes the answer
  `AlreadyProcessed`, from its check before sending, as sent. It sends
  the same signed bytes again every `resendSeconds`, until the chain
  settles the transaction.
- **Key a long-lived map by an endpoint's `id`, never by its url.** The
  `id` is a hash of that url. So no such map holds an api key after its
  endpoint leaves the endpoint list.
- **Retry only in the decider.** Its loop is the one retry for every
  rpc call. Never write another: a caller may poll for the chain to
  change, and may bound a call with an abort signal, but never asks a
  failed call again. A call the decider hands back failed has been
  retried as far as it may be, and asking again second-guesses its
  classifier.
- **A failed status read is unknown, never failed.** The decider can
  hand a status read back failed. The cause is a shutdown
  (`RpcStoppedError`), the caller's signal, or the request's own error.
  That leaves the outcome unknown: the transaction stays `sending`, and
  the follower reads again. See `observed` in `lib/chain/follow.ts`. A
  step that follows a send can fail, such as the next read of the
  wallet's balances. That failure must not lose the send's outcome: a
  settled state stays (`lib/chain/tx-tracker.ts`).

---

## How to Run Locally

```bash
npm run lint
npm run typecheck
npm run format:check
npm run test:folders-kept                 # the tests, holding config/
npm audit --audit-level=high --omit=dev   # the gate: the tree that ships
npm audit --audit-level=high              # the full tree, read but not gated
npm run audit:secrets
npm run audit:keys                        # Solana keypairs and seed phrases
npm run audit:security

# All at once
npm run check
```

---

## How to Triage Findings

### Severity levels

- **High / Critical (npm audit):** Fix immediately. Update the package or find an alternative. If no fix exists, follow "Advisories with no fix available" below.
- **Moderate / Low (npm audit):** Assess whether the vulnerable code path is reachable. Fix if practical. Otherwise, at the project owner's say-so, accept it. Record it in the table under "Advisories with no fix available" below.
- **Security lint warnings:** Each rule flags a pattern, not a confirmed vulnerability. Evaluate whether untrusted input reaches the flagged code.

### Advisories with no fix available

A dependency audit reports advisories: known vulnerabilities in the
packages a project uses. Some advisories have no fix this project can
take. One that never ships is recorded below, as an exception.

The gate's npm audit covers only the dependency tree that **ships**.
`npm run audit:npm` passes `--omit=dev`, and `npm run audit` and
`npm run check` both call it. The runtime `dependencies` are what the
app carries onto each computer it is installed on. Development tooling
never ships.

The full tree, development tooling included, is audited by `npm audit --audit-level=high`, without `--omit=dev`. Nothing runs it automatically, so run it whenever the lockfile changes and before a release.

The split between the tree that ships and development tooling is not
convenience. A dev-tool advisory is reached through glob patterns this
repository writes, never through anything an attacker supplies. It can
also be unfixable through no fault of ours. Gating on it would mean a
permanently red gate with no action available, which teaches people to
ignore the gate.

When a high advisory appears:

1. **Regenerate the lockfile.** Delete both `package-lock.json` and
   `node_modules`, run `npm install`, then `npm ci --dry-run`. A parent
   whose declared range already accepts a patched version picks it up
   here, with no override.
2. **Establish whether it reaches the shipped tree.**
   `npm run audit:npm` reports that tree alone.
3. **If it does, fix it.** A scoped `overrides` entry that prunes an
   unused subtree is a legitimate fix.
4. **If it does not ship and cannot be fixed, record it in the table below.** Name it, and say why it cannot be fixed. State the condition that would let it be fixed. An exception is the project owner's decision: [engineering.md § Audits and Their Exceptions](../engineering.md#audits-and-their-exceptions).

| Advisory                                                                       | Package      | Reaches                                                                                    | Why it cannot be fixed                                                          | Revisit when                                    |
| ------------------------------------------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------- |
| [GHSA-238p-pmpm-9mq7](https://github.com/advisories/GHSA-238p-pmpm-9mq7) (low) | `katex` 0.16 | Dev tooling only: markdownlint-cli2, through `markdownlint` and `micromark-extension-math` | The fix, 0.18.2, is outside the `^0.16` that `micromark-extension-math` accepts | `micromark-extension-math` accepts `katex` 0.18 |

**A dev-only advisory that CAN be fixed is still fixed.** The gate does
not force the issue, which is exactly why this has to be said.
`--omit=dev` means "not a release blocker", never "not our problem". A
patched version that a regenerated `package-lock.json` would pick up
should be picked up. What the narrower gate buys is that an advisory
nobody can act on cannot hold the branch hostage. It is not permission
to stop looking.

So an advisory that can be fixed is fixed, whether or not it ships. If
an advisory cannot be fixed and never ships, it waits in the table. Its
row names the condition that would let it be fixed.

### An audit result has a date

An audit result is not a function of the code alone. It is the code
against the advisory database on the day it runs, and that database
moves on its own. A tree that has not changed can start failing, and
yesterday's pass proves nothing about today.

`ci.yml` and `security-audit.yml` run on pull requests, on pushes to
`main`, and when started by hand. The badge on `main` is therefore the
audit as of the last push. Nothing re-audits an idle `main` on a
schedule. Before trusting an old green, run `npm run audit:npm` locally,
or start Security Audit from the Actions tab.

So every audit result is a reading from one day. Before trusting an old
green on `main`, audit again.

### The two security-lint rules

A security lint flags a code pattern that can hide a bug. Two such
patterns are path traversal and object injection.
`eslint-plugin-security` has a rule for each, and each rule here is
gated on an invariant. The invariant is the durable part; the lint is
just the tool that enforces it.

| Generic class                                                                      | Rule                                                                                                      | Valid while this invariant holds                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Path traversal** — a computed path reaching a filesystem call                    | `security/detect-non-literal-fs-filename` — **on**, a short list of files exempt, each in the table below | No outside input reaches a filesystem path. It does not hold: the person who starts the app may name a folder or a file on the command line. `--overrides` reaches a path in `lib/config/read-config.ts`, `--data` in `lib/storage/run-record.ts` and `lib/log/log-file.ts`, and `--log-file` in the latter. `--overrides` of the build reaches the first too. No request reaches a filesystem path. |
| **Object injection** — an untrusted property key or index reaching a read or write | `security/detect-object-injection` — off                                                                  | No untrusted value is used as a property key; bracket access is on key sets this repo owns.                                                                                                                                                                                                                                                                                                          |

The two rules fire on any computed path or non-literal key, safe ones
included. No surrounding rule makes a computed path or a non-literal key
safe. So each is gated on an invariant, instead of left on. The
path-traversal invariant does not hold, so that rule is on. The
object-injection invariant holds, so that rule is off.

When an invariant stops holding, turn that rule back on rather than
relitigating the false-positive count.

### Exempt files

Never exclude a file from a whole lint pass, and never switch a rule off
by a comment: `tests/lint-config.test.ts` fails both. Where a security
lint flags an intentional pattern, `eslint-security.config.ts` gets an
entry that switches that one rule off for that one file, with the reason
in a comment. Keep such a file small, so that the exemption covers
little.

The table lists every exempt file, what in it the rule flags, the rule,
and the reason. `tests/lint-config-security.test.ts` holds it to the
configuration. Audit the list on every release.

| File                                                                 | Where                                                                                                                                                                        | Rule                                      | Reason                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lib/config/read-config.ts`                                          | the whole module, its `readFileSync` and `readdirSync` calls, exempted by a files-scoped override in `eslint-security.config.ts`                                             | `security/detect-non-literal-fs-filename` | Lists and reads the files in `config/`. The path is the fixed `config/` directory, then at most one of two layer names. The file name must match a bare `name.json`, so the path cannot leave `config/`. Started with `--overrides <folder>`, the app reads its overrides from that folder instead, by the same bare names. The person who starts the app names the folder; no request does                  |
| `lib/storage/build-file.ts` and `scripts/build-page/build-client.ts` | the whole modules, their `readFile`, `readdir`, `mkdir`, `writeFile`, `chmod`, `rename` and `rm` calls, exempted by a files-scoped override in `eslint-security.config.ts`   | `security/detect-non-literal-fs-filename` | The build's files, and the build that writes them. Each path is a constant place under `app/staking/dist/` or `app/staking/ui/`, a name that the first of these folders lists, or a file the page's own HTML names beside it. None comes from a request. One comes from the command line: the folder that `npm run build:release` is given for a release's two files                                         |
| `lib/http/page-files.ts`                                             | the whole module, its `readFile` call, exempted by a files-scoped override in `eslint-security.config.ts`                                                                    | `security/detect-non-literal-fs-filename` | Reads the app's page files, once, as the app starts, from the one folder that the build writes them into. Each name is one that the folder lists, and that belongs to a file of the app's own list, in `app/staking/server/app-files.ts`. No location comes from a request                                                                                                                                   |
| `lib/storage/repository-files.ts`                                    | the whole module, its `lstatSync`, `readdirSync` and `readFileSync` calls, exempted by a files-scoped override in `eslint-security.config.ts`                                | `security/detect-non-literal-fs-filename` | The one reader of the repository's own files. It serves the gate's checks: `lint:unused-modules`, `audit:keys` and `test:folders-kept`. Every path it opens is one git lists, or one under a path a check names in its code. No path comes from a request or an argument                                                                                                                                     |
| `lib/storage/run-record.ts`                                          | the whole module, its `readFileSync`, `mkdirSync`, `writeFileSync` and `rmSync` calls, exempted by a files-scoped override in `eslint-security.config.ts`                    | `security/detect-non-literal-fs-filename` | The record of the copy of the app that runs, `running.json`: its process, its address and since when. The folder is the account's own for the app's data, or the one the person who starts the app names with `--data`. The file's name is a constant of the module. No path comes from a request. What the file says is held to the exact shape of a record, whose address can only be this computer's own. |
| `lib/log/log-file.ts`                                                | the whole module, its `statSync`, `mkdirSync`, `renameSync`, `appendFileSync` and `rmSync` calls, exempted by a files-scoped override in `eslint-security.config.ts`         | `security/detect-non-literal-fs-filename` | The app's two logs. The folder is the app's own folder of logs, and the names are those in `config/defaults/logging.json`, each held to a bare file name. Started with `--log-file <file>`, the app writes its log there, and the error log beside it. The person who starts the app names the file; no request does                                                                                         |
| `scripts/desktop-icon/index.ts`                                      | the whole module, its `stat`, `mkdir`, `access` and `realpath` calls, exempted by a files-scoped override in `eslint-security.config.ts`                                     | `security/detect-non-literal-fs-filename` | Makes the app's icon. It looks at the person's own desktop and applications folders, as the system names them, and at the place of the Node.js that runs it. No path comes from a request or a command-line argument                                                                                                                                                                                         |
| `scripts/test-install/index.ts`                                      | the whole module, its `mkdtemp`, `readdir`, `readFile`, `writeFile` and `rm` calls, exempted by a files-scoped override in `eslint-security.config.ts`                       | `security/detect-non-literal-fs-filename` | The install test, `npm run test-install`. It has npm write the app's package, or a release's two files, into a folder it makes under the system's temp directory, reads them there, and removes the folder. It also reads the repository's own README, and puts `package.json` back as it was before npm packed the app. No path comes from a request or a command-line argument                             |
| `tests/helpers/base-disk.ts`                                         | the whole file, its `readFile`, `readdir`, `stat`, `writeFile` and `mkdir` calls, exempted by a files-scoped override in `eslint-security.config.ts`                         | `security/detect-non-literal-fs-filename` | The tests' look at the disk itself, for the tests of modules that write files: a module's own reader cannot vouch for its writer. Every path is in a folder the test made under the system's temp directory, and removes, or is a constant place in the repository, which is only read                                                                                                                       |
| `scripts/spec/index.ts`                                              | the whole module, its `readFile`, `writeFile`, `mkdir`, `mkdtemp` and `rm` calls, exempted by a files-scoped override in `eslint-security.config.ts`                         | `security/detect-non-literal-fs-filename` | The model checks, `npm run spec`. They read each Spin model in the repository's own `spec/`, by a name `scripts/spec/runs.ts` lists. They make and remove folders of their own under the system's temp directory, and write the last run's report to `logs/spec-report.txt`. No path comes from a request, and `--model` must name a model `runs.ts` lists                                                   |
| `lib/http/id-path.ts`                                                | the whole module, its one `new RegExp` call, exempted by a files-scoped override in `eslint-security.config.ts`                                                              | `security/detect-non-literal-regexp`      | Builds each route's path pattern. The pattern comes from a path a route table writes in code, with `{id}` replaced by one fixed pattern: 1 to 64 letters, digits and hyphens. No request shapes a pattern; a request's path is only what a pattern is tried on                                                                                                                                               |
| `tests/helpers/pool-fixture.ts`                                      | the whole file, its one `readFileSync` call, exempted by a files-scoped override in `eslint-security.config.ts`                                                              | `security/detect-non-literal-fs-filename` | Reads the saved pool, `tests/fixtures/mainnet-stake-pool.json`, at a location that is a constant of the module. No test and no caller names the file                                                                                                                                                                                                                                                         |
| `tests/build-file.test.ts` and `tests/repository-files.test.ts`      | the whole files, their `readFile`, `readdir`, `stat`, `writeFile`, `mkdir`, `symlink` and `utimes` calls, exempted by a files-scoped override in `eslint-security.config.ts` | `security/detect-non-literal-fs-filename` | The tests of the two modules that read and write files. Each looks at the disk itself to see what its module did there, since a module's own reader cannot vouch for its writer. Every path is in a folder the test made under the system's temp directory, and removes.                                                                                                                                     |

### secretlint false positives

If a flagged string is a known Solana program ID (a base58 32-byte
pubkey), not a secret, add it to `.secretlintrc.json` via
`allowMessageIds` per rule. Never disable the rule itself.

---

## Fund Safety Architecture

The audit's tools do not check the design decision below. It is critical
to fund safety, so it is documented here.

### Transaction confirmation and retry

A client that sends a transaction must learn whether it landed. Until it
knows, a rebuilt transaction can make one action happen twice.

On EVM this problem is nonce management. On Solana the shape differs
but the hazard is identical: **a client that does not know whether its
transaction landed must not guess.**

- A transaction is bound to a recent blockhash, and expires once that blockhash ages out. That takes 150 blocks, tracked as the `lastValidBlockHeight` returned with the blockhash. The wall-clock equivalent depends on slot time. Before expiry, re-sending the _same signed bytes_ is safe — the network deduplicates by signature.
- After expiry it can never land, and rebuilding produces a **different** signature. Re-signing and re-sending before confirming the first is how one intended action becomes two.
- A timeout is not a failure. Confirm by signature (`getSignatureStatuses`, or Kit's confirmation strategy) before concluding anything, and treat "unknown" as "may still land".

**At most one execution per intent.** A rebuilt transaction carries a
new signature, so nothing on the network stops both it and the
original from landing. Rebuild only once the chain has settled what
happened to the first:

- **It landed.** `getSignatureStatuses` returns a status for it. Read that status's `err`, because a failed transaction has a status too: it was included and paid its fee, but its instructions changed nothing. "Has a status" is not "succeeded".
- **It can no longer land.** The block height has passed its `lastValidBlockHeight`, and a lookup with `searchTransactionHistory: true` still finds nothing.
- **Neither is established.** Fail instead of rebuilding, with an error that says the outcome is unknown. Keep that a distinct error type. A fallback that reads "unknown" as "nothing happened" — a second RPC endpoint, a second instruction path — sends the same action again. Failing costs the user a deliberate retry; guessing can cost them twice. (The Rpc Decider's failover is not such a fallback. It resends the same signed bytes to the next endpoint: one signature. So the transaction lands once at most.)

In the app, `follow` in `lib/chain/follow.ts` keeps these rules for
every transaction a wallet signs. It first runs the signed transaction
without sending it, and sends nothing that would fail, or that it could
not check. It then sends the same signed bytes every `resendSeconds`. A
status counts only once its block is confirmed. Its `err` then says
**failed** or **landed**. With no status, the follower reads the chain's
newest final block. Once that block is past the transaction's
`lastValidBlockHeight`, a status read counts only from a node that has
reached it, since a node that lags can be missing the block the
transaction landed in. When `settleChecks` such reads find no status,
the transaction is **expired**. A read that fails, or a clock running
out, settles nothing.

While neither is established, the follower gives up on nothing, so it
raises no error of an unknown outcome. The transaction stays `sending`,
and the follower keeps reading. `lib/chain/tx-tracker.ts` starts one
follower for each signed transaction, never a second. While a wallet's
transaction is `sending`, the app prepares no other for that wallet. So
nothing is rebuilt before the chain settles the first.
`spec/transaction.pml` checks these rules in every order of events.

So a client rebuilds a transaction only once the chain settles the
first. Otherwise it fails, with an error that says the outcome is
unknown.

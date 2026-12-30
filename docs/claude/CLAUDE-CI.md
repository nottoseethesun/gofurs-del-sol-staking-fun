# CI and Merge Protocol

Companion to [CLAUDE.md](../../CLAUDE.md). This document defines the
exact steps for getting code from a feature branch into `main`. The
remote must **always stay clean** — no failures should ever appear on
GitHub.

## Table of Contents

- [The Eight Steps](#the-eight-steps)
  - [Why this order?](#why-this-order)
- [What `npm run check` Covers](#what-npm-run-check-covers)
- [The pre-push Hook](#the-pre-push-hook)
- [What Runs on the Remote](#what-runs-on-the-remote)
- [Rules](#rules)
- [Release-Cutting Reminder (Claude behavior)](#release-cutting-reminder-claude-behavior)

---

## The Eight Steps

| Step  | What                                                         | Command / Action                                                                                                                                                                  |
| ----- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1** | Fix on feature branch                                        | Never commit directly to `main`                                                                                                                                                   |
| **2** | Local check on feature branch                                | `npm run check` (format + lint + tests + security); `npm run check -- --spin-run` adds the Spin models, an optional check                                                         |
| **3** | Local merge-to-main check — **optional, skipped by default** | Only while `main`'s build is breaking on the remote, and only with the user's say-so: `git checkout main && git merge <branch>` then `npm run check`                              |
| **4** | Undo local merge (only after step 3)                         | `git reset --hard origin/main` — main stays clean locally; `--keep` instead if the tree is dirty                                                                                  |
| **5** | Push branch to GitHub                                        | `git push -u origin <branch>` — remote CI runs automatically                                                                                                                      |
| **6** | PR + merge on GitHub                                         | For a branch with app work, `npm run spec` on its last commit; then `gh pr create`, `gh pr checks <number> --watch` and `gh pr merge --merge` — never squash, never delete branch |
| **7** | Pull main locally                                            | `git pull origin main`                                                                                                                                                            |
| **8** | Verify main CI green, then land on `main`                    | `gh run list -b main -L 3` — confirm the merge commit's CI and Security Audit runs pass on main; then `git checkout main`, so new work branches from it                           |

### Why this order?

- **Step 2** catches issues before they touch any shared state.
- **Steps 3–4**, when run, catch merge conflicts and integration
  failures locally, then undo the local merge so main stays at
  `origin/main`.
- **Step 3 is optional, and skipped by default.** Merging into `main`
  locally and re-running the gate is a good check. It is not necessary
  while `main`'s CI stays green on the remote. Built on the current
  `main`, a branch's own CI run already exercises the merged result. If
  `main`'s build starts breaking on the remote after merges, reinstate
  step 3. Even then it needs the user's say-so every time. It is the
  only step that leaves the feature branch before the merge, and
  [CLAUDE-BEST-PRACTICES.md § Git & CI](CLAUDE-BEST-PRACTICES.md#git--ci)
  forbids checking out `main` until the user says so. From outside,
  `git checkout main && git merge` is indistinguishable from merging. In
  Claude Code's auto mode, the safety classifier blocks the step
  outright, so the user runs it.
- **Step 6** merges via PR on GitHub (not a direct push), so the PR's CI
  result is in front of whoever merges. The Spin models are an optional
  check. No GitHub Actions workflow runs them: a free runner has too
  little RAM. A branch with app work, a change to what the app does,
  runs them on the developer's machine first, since the models cover
  that. A branch of infrastructure alone, such as commands, the gate or
  docs, may leave them out.
- **Step 8 ends on `main`.** Once the merge commit's GitHub Actions runs
  pass, `git checkout main` lands the working tree on `main`. That is
  the user's standing say-so of 2026-12-15. So the next change branches
  from `main`, never from the merged branch. A failed run leaves the
  checkout on the branch, where its fix goes.
- The principle: the remote is a shared resource. All breakage stays
  local.

---

## What `npm run check` Covers

`npm run check` is the single local gate. It runs `check:ci`, then
`spec`. `check:ci` is one chain of npm scripts. So each tool list is
written exactly once:

- **`npm run check:ci`** — `lint`, `typecheck`, `format:check`, `test:folders-kept`, `audit` (`audit:npm`, `audit:secrets`, `audit:keys`, `audit:security`)
- **`npm run spec`** — the Spin models, an optional check, on this machine only: CI runs `check:ci` ([engineering.md § The Concurrency Models](../engineering.md#the-concurrency-models)). `npm run check -- --spin-run` runs them as the gate's last step; without it that step checks nothing, and says so. A branch with app work runs them before its merge (step 6)

Run `npm run check:ci` or `npm run spec` on its own while iterating.
`npm run check` runs them in order and stops at the first failure.
Nothing re-lists a tool, so the chain and the full gate cannot diverge.

| Check                  | Command                     | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lint**               | `npm run lint`              | These run in parallel. ESLint (`--max-warnings 0`), stylelint, markdownlint-cli2 and html-validate, which checks accessibility too. `lint:html` builds the page first (`build:page`), so html-validate reads the built page too. knip, for a file no entry point reaches. The unused-module check (`lint:unused-modules`), for a module only its tests load. zizmor over the GitHub Actions workflows (`lint:zizmor`), for a security finding of high severity. actionlint over the same workflows (`lint:actionlint`), for any mistake in one. |
| **Types**              | `npm run typecheck`         | `tsc` with `strict` and `noUncheckedIndexedAccess`, over every TypeScript file; no implicit `any`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Prettier**           | `npm run format:check`      | Every TS / JS / JSON / MD / YAML file formatted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Tests**              | `npm run test:folders-kept` | `tsx --test --test-timeout=60000 "tests/**/*.test.ts"`: a test or hook still running after a minute fails, by name                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Coverage**           | `npm run test:folders-kept` | The tests ran at least 80% of the lines of `app/`, `lib/` and `scripts/` (`npm run test:coverage`). `coverage/report.txt` names the lines that never ran, by file.                                                                                                                                                                                                                                                                                                                                                                              |
| **Folders kept**       | `npm run test:folders-kept` | After the tests, `config/` holds what it held before. Each file made, removed or written is named.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Security: deps**     | `npm run audit:npm`         | `npm audit --audit-level=high --omit=dev` — no high-severity CVEs in what ships                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Security: secrets**  | `npm run audit:secrets`     | secretlint — no hardcoded token of an outside service, and no PEM private key                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Security: keys**     | `npm run audit:keys`        | No Solana keypair, as a JSON byte array or a base58 string, and no seed phrase of 12 or 24 BIP-39 words, in any file git tracks or would track                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Security: lint**     | `npm run audit:security`    | `eslint-security.config.ts` — the eslint-plugin-security pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Concurrency models** | `npm run spec`              | Spin over `spec/*.pml`: every interleaving. A known failure is a race the models show, unfixed in the code. It passes the gate while it still fails. Optional, by `npm run check -- --spin-run`. This machine only.                                                                                                                                                                                                                                                                                                                             |

All of these must pass for `npm run check` to exit 0.

**Not wired in.** The gate does not check a region of the code that is
held to 95% ([CLAUDE-TESTING.md](CLAUDE-TESTING.md#95-coverage-regions)):
none is listed yet. Nor does `npm test` run
`tests/config-schema.test.ts` before every other test. That file is the
shipped config files' own test. Run first, it would report a wrong
shipped value as the cause. The failures that value causes would come
after. Wiring it splits `test` in two: that file first, then the rest.

**The install test is no part of the gate.** `npm run test-install`
installs the app as the README says, in new LXD containers of three stock
Linux systems, and checks that it works there
([test-details.md § The Install Test](../test-details.md#the-install-test)).
Run it by hand before a push that changes what an install does: the
README's commands, `files` or the install scripts in `package.json`, the
build, the launcher, the icon, or the app's start.

**The knip gate checks files, not exports.** `lint:knip` runs `knip --include files`: a TypeScript or JavaScript file that no entry point reaches fails the lint. Only that issue type gates. Unused _exports_ are deliberate seams that keep a module composable and testable, not defects. knip finds most entry points by itself, the test files among them. `knip.json` declares the rest: files loaded by a path rather than an import. One is `eslint-security.config.ts`, which only an npm script's `--config` names. Another is `eslint.config.ts`, which ESLint loads by its name. knip finds that one itself. `lint:unused-modules` does not: it walks from `knip.json`'s entry list and the npm scripts' files. Add each new one there. Undeclared, a tool run from a shell reads as unreachable and fails the gate. Running `node_modules/.bin/knip` with no flags also lists unused exports and dependencies, as information only. Expect false positives there: it cannot see the secretlint preset that `.secretlintrc.json` loads.

So the knip gate fails only on unreachable files, never on unused exports. Each file loaded by its path, not an import, belongs in `knip.json`.

**One target list per tool.** `npm run check` composes the same npm
scripts you run by hand: it calls `npm run lint` rather than keeping a
private copy of the lint tool list. Keep it that way. The moment a gate
re-lists its own tools, the two lists drift. The drift is invisible. A
tool silently stops running in one list, while both still report
success. When you add a lint tool, add it to the `lint:*` scripts and
verify `npm run check` picks it up.

---

## The pre-push Hook

`.githooks/pre-push` refuses a direct push to `main` and runs
`npm run check` before any other push. `npm ci`, or `npm install`, wires
the hook up: the `prepare` script points `core.hooksPath` at
`.githooks/`. That is why the hook is version-controlled, rather than
living in `.git/hooks`. A hook there protects only the machine it was
written on.

It **checks; it never rewrites.** A hook that reformats on the way out
invalidates the `npm run check` that just passed, because the pushed
bytes stop being the bytes that were checked.

**What it cannot do:** gate a merge on github.com. No local hook runs
there. It catches the accidental `git push origin main` and the push of
an unchecked branch — nothing more. Requiring CI to pass before a merge
needs branch protection, which is set on GitHub, not in the repository's
files.

`--no-verify` bypasses it, which the Rules section forbids.

---

## What Runs on the Remote

Five GitHub Actions workflows run on the remote, each a file in
`.github/workflows/`.

| GitHub Actions workflow | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ci.yml`                | Two jobs, side by side, on Node 26. `check` installs zizmor and actionlint (`.github/actions/install-workflow-linters`), then runs `npm run check:ci`, the gate without the optional Spin models. `install-test` installs LXD, then runs `npm run test-install` on Ubuntu                                                                                                                                                                                                                                                                        |
| `install-test.yml`      | Runs `npm run test-install` on the other systems of `scripts/test-install/systems.ts`, each as a job of its own, side by side                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `security-audit.yml`    | Runs the dependency audit, the security lint, the secret scan and the Solana key scan, each as a job of its own — one npm script each                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pages.yml`             | Builds the site with `npm run build:pages`, and publishes it on GitHub Pages: the User Manual and the Disclosure, from the same files the app serves, and the Gallery                                                                                                                                                                                                                                                                                                                                                                            |
| `publish.yml`           | Runs when a GitHub release is published, as three jobs. `check` checks that the release's tag is the version in `package.json`, and runs `npm run check:ci`. The other two follow it, each without waiting for the other. `stage`, which alone can ask for the token npm knows it by, stages the package on npm with provenance (`npm stage publish`). The owner approves the staged release. `attach`, which alone may write to the repository's releases, adds the tarball and the file with its hash to the release (`npm run build:release`) |

`ci.yml` and `security-audit.yml` run on PRs to `main`, on pushes to
`main`, and when started by hand. `pages.yml` runs when one of the site's
files, the script that builds the site or the workflow itself changes on
`main`, or when started by hand. `install-test.yml` is optional, and runs
only when started by hand: on GitHub by _Actions_, _Install Test_, _Run
workflow_, or by `gh workflow run install-test.yml --ref <branch>`. No
merge waits for it. Only the install test on Ubuntu is required there.

Every workflow installs with `npm ci --ignore-scripts`. So no
dependency's install script runs on a runner, and no runner fetches a
token's logo. The install test is the one exception, and keeps to its own
containers: there it installs the app as a person would, with its install
scripts. Each action a step uses is named by the exact commit of one of
its releases, the release in a comment beside it, since a tag can be
moved. Each workflow gives no permission at its top, and each job is
given only the ones it uses.

**The install test can fail through no fault of the code.** It asks the
Snap Store for LXD, and then the makers of its Linux systems, NodeSource,
npm and the chain's rpc endpoints, and any of them may not answer. Read
the job's last lines first: they name the step, with what it wrote. For
an outside service's fault, start the failed job again with
`gh run rerun <run id> --failed`. A pull request is merged only once it
is green.

zizmor and actionlint are not npm packages. A development machine
installs both with Homebrew (`brew install zizmor actionlint`), and
`npm run lint` fails without them. A runner takes each one's newest
release, checked against the SHA-256 GitHub records for it.

`ci.yml` runs the gate on Node 26, the lowest version `engines` in
`package.json` allows. It runs all but the optional Spin models. Those
run on the developer's machine only. No GitHub Actions workflow runs
them, since a free runner has too little RAM. A local run covers only
the Node on your `PATH`, so run the gate under Node 26. Toolchain
mismatches are the single largest source of "works locally, fails in CI"
surprises. So when CI fails where the local gate passed, compare
versions first.

`security-audit.yml` repeats four scripts that `npm run check` already runs, as jobs of their own. Each then shows on the PR as its own status check, by name. The README's CI and Security Audit badges follow `ci.yml` and `security-audit.yml`. `ci.yml` and `security-audit.yml` never re-list the individual tools: every job calls an npm script. So `package.json` stays the only list of what runs. A second list would drift, and a tool would silently stop running in one of them while both still reported success.

So CI runs the gate on each PR to `main`, without the Spin models. The
person merging must read each result.

---

## Rules

- **Never push `main` directly.** The merge to `main` always happens on
  GitHub through a PR.
- **Never commit to `main`.** Always fix on the feature branch first.
- **Never merge app work without the Spin models.** For a branch that
  changes what the app does, step 6 runs `npm run spec` on its last
  commit first. Infrastructure alone may leave them out.
- **Run formatters before commit.** Run `npm run format` on changed
  files, then re-run `npm run check`. Formatters can expand compact
  lines past the 500-line `max-lines` limit, so formatting first keeps
  the line-count check accurate. A commit hook must _check_ formatting
  and fail — never rewrite files underneath an `npm run check` that has
  already passed.
- **Never skip local checks.** Run `npm run check` before every push.
- **Never merge a red branch.** Wait for remote CI to pass before
  creating the PR merge. Use `gh pr checks <number> --watch` to confirm
  all checks are green before running `gh pr merge`.
- **Never delete a branch.** Do not use `--delete-branch` with
  `gh pr merge`. Branches are cheap and serve as history.
- **Never bypass hooks.** No `--no-verify` on commit, no `--no-gpg-sign`,
  no `-c commit.gpgsign=false`. If a hook fails, fix the issue.

---

## Release-Cutting Reminder (Claude behavior)

The user may mention that they are about to cut a release. Similar
phrasings count: "I'll cut a release", "cutting release X.Y.Z", "ready
to release". Claude MUST then reply with a short manual reminder that
reads:

> **Reminder: prepend `docs/release-notes-header.md` to the release
> body.** The file holds the standard first-time-install / update
> instructions blockquote that every release ships with. Copy its
> current contents into the top of the GitHub release notes before
> publishing.

The reminder fires even when Claude is not the one cutting the release.
The user cuts every release personally, so this is a checklist prompt,
never an action Claude performs: Claude must not run `gh release create`
or any equivalent.

`docs/release-notes-header.md` holds that block: which way to install is
preferred, which of the release's files to download and how to verify
them, what an update does and leaves alone, and the Disclosure. Keep it
true to the README's Install and Update sections, since each release's
notes carry a copy of it.

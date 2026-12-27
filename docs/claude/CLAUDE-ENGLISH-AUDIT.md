# Auditing the English of Docs and TSDoc: a Hand-off

This hand-off says how to audit the English writing in a code project.
That writing is:

- its Markdown docs, such as a README, an architecture doc or an
  engineering reference;
- its command-line help;
- its TSDoc: the doc comments in TypeScript files. Each describes a
  file, function or value in a set form (`@param`, `@returns`,
  `@throws`).

The hand-off gives:

- the standard each text must meet;
- how to check each text against the code;
- how to write a fix;
- the loop of fresh readers that checks an audit before its fixes are
  made.

The hand-off comes from audits of the owner's projects. Here, "this
repo" is Gofurs del Sol Staking Fun: a web app for staking in a Solana
staking pool through a browser wallet, easily either self-hosted, or
alternatively, hosted on the Internet as a public app. The examples are
this repo's own. Where a rule here is this repo's own, it says so.

## Table of Contents

- [1. What an Audit Covers](#1-what-an-audit-covers)
- [2. The Standard Every Text Meets](#2-the-standard-every-text-meets)
  - [Describe the System as It Is](#describe-the-system-as-it-is)
  - [Lead Each Topic With Its Context](#lead-each-topic-with-its-context)
  - [Introduce Each Tool Where It Is First Named](#introduce-each-tool-where-it-is-first-named)
    - [What Counts as a Tool](#what-counts-as-a-tool)
    - [The Four Parts of an Introduction](#the-four-parts-of-an-introduction)
    - [Where an Introduction Must Appear](#where-an-introduction-must-appear)
  - [Facts, Not Adjectives](#facts-not-adjectives)
  - [Leave Out No Step of the Logic](#leave-out-no-step-of-the-logic)
  - [One Word for One Thing](#one-word-for-one-thing)
  - [Say What Can Change a Figure](#say-what-can-change-a-figure)
  - [Name the Clock and the Calendar](#name-the-clock-and-the-calendar)
  - [Quote Outputs Exactly](#quote-outputs-exactly)
  - [Structure and Navigation](#structure-and-navigation)
- [3. TSDoc and Comments](#3-tsdoc-and-comments)
  - [File Headers](#file-headers)
  - [Function Docstrings](#function-docstrings)
  - [Inline Comments](#inline-comments)
  - [Test Titles](#test-titles)
- [4. Checking Every Claim Against the Code](#4-checking-every-claim-against-the-code)
  - [What to Check](#what-to-check)
  - [How to Check It](#how-to-check-it)
  - [Where Docs Most Often Go Wrong](#where-docs-most-often-go-wrong)
  - [Keeping Every Text Saying the Same Thing](#keeping-every-text-saying-the-same-thing)
- [5. Significant and Minor Findings](#5-significant-and-minor-findings)
- [6. Writing a Fix](#6-writing-a-fix)
- [7. The Fresh-Reader Loop](#7-the-fresh-reader-loop)
  - [Why Fresh Readers](#why-fresh-readers)
  - [The Files of the Loop](#the-files-of-the-loop)
  - [The Steps of the Loop](#the-steps-of-the-loop)
  - [The Full-Pass Brief](#the-full-pass-brief)
  - [The Efficient-Pass Brief](#the-efficient-pass-brief)
- [8. Automated Checks Worth Having](#8-automated-checks-worth-having)
- [9. A Checklist for Each Text](#9-a-checklist-for-each-text)

## 1. What an Audit Covers

A doc is read by someone who does not have the code open: a user
deciding how to run a tool, or a developer about to change it. An audit
makes sure of three things. What they read is true of the code as it
stands. A newcomer can follow the doc. It leaves out no condition that
changes what the code does. An audit covers every text a reader meets:

- the Markdown docs:
  - the README;
  - `CLAUDE.md` and the guides in `docs/claude/`;
  - `docs/architecture.md` (how the parts work);
  - `docs/engineering.md` (the files, the checks, the tests and CI);
  - `docs/security.md`;
  - `docs/project-commands.md` (every command);
  - `docs/test-details.md` (the tests);
  - `docs/blockchain-contract-info.md` (the programs the staking runs
    on);
  - `docs/configuration.md` (every setting) and
    `config/overrides/README.md` (how to override one);
  - `spec/README.md` (the concurrency models);
- the help a command line prints for `--help`: the app's, and that of
  each command in `scripts/`;
- the TSDoc of each file and function, and the comments in the code;
- the titles of the tests, which say what each test holds the code to;
- any other text the app shows its user:
  - the User Manual (`app/staking/ui/user-manual.html`);
  - the explanations behind each circled "i" on the page, which are
    parts of the User Manual;
  - the page's own words (`app/staking/ui/index.html`);
  - the notes under `_about` in each file of `config/defaults/`;
  - the log lines a person reads.

The Disclosure (`app/staking/ui/disclosure.html`) is not part of an
audit. The notes in the project's Claude memory dir are a record, not
docs, and keep their history.

## 2. The Standard Every Text Meets

### Describe the System as It Is

A doc says how the system works now. It tells no story of an old bug or
an old design: no "used to", "previously", "now", "no longer", "was
fixed", "after the change". A reader of the doc needs the rule, not how
the rule came about; the history belongs in commit messages and pull
requests.

- Before: "The app now takes its port before it asks the chain for
  anything; it used to ask first."
- After: "The app takes its port first. A second copy of the app, which
  fails on the port, stops there, before it asks the chain for
  anything."

### Lead Each Topic With Its Context

Every topic and sub-topic opens with what a reader needs to follow it:
the situation it is about, and why it matters, before the rule. A
cache's section first says what is kept, and why a reader would care. A
fallback's section first says what the first source is, and when it
fails.

### Introduce Each Tool Where It Is First Named

#### What Counts as a Tool

A tool is anything a reader runs or a program uses. It may be an
`npm run` command or a script in `scripts/`. It may be a package. It may
be an outside service, such as a price service or an rpc endpoint. Treat
a technical term the same way: an http status, a hash function such as
SHA-256, an address format such as base58, a "UTC month". A name a
reader has not met is a gap in the text, however familiar it is to the
writer.

#### The Four Parts of an Introduction

1. The big picture: what kind of thing it is.
2. A few words of context, or a scenario in which it is used.
3. Which codebase it comes from: this repo, another of the owner's, or
   an outside party.
4. What it does, in precise words.

Here is an example. "`npm run audit:keys` is this repo's command for
finding a Solana key written into a file of the repository. It reads
each text file git tracks or would track. It fails when one holds a
keypair, as a byte array or a base58 string, or a seed phrase of 12 or
24 words. It names the file and the line of each, and a keypair's
address, never the key or the words."

#### Where an Introduction Must Appear

- At the first mention in each doc: a reader may open any doc first.
- At the first mention in each part a reader can see alone, such as each
  explanation behind a circled "i" on the page, which is shown by
  itself.
- Before the text uses the name, not after: a rule that names a source
  above the paragraph that introduces it fails, even if the
  introduction is a few lines below.

### Facts, Not Adjectives

Replace each adjective or adverb that stands in for an explanation with
the fact it hides. Words to look for: robust, seamless, powerful,
efficient, simple, simply, just, easily, properly, correctly, gracefully,
"reads right", "works as expected", "best".

- Before: "The page updates in real time."
- After: "The page reads the pool and the connected wallet again every
  `refreshSeconds`, 30 seconds as shipped."

Give each number its unit, and the one the code uses: seconds or
milliseconds, days or hours, decimal places.

### Leave Out No Step of the Logic

Every condition that changes the outcome is a turning point. Each one is
in the text. That means the order in which sources are asked, and each
fallback. It also means each case that gives no result, each limit and
each skip. For every "when X, then Y", check what happens when X is not
so, and whether the text says it.

- A list of what a tool does in each case is complete only when every
  branch of the code is in it. Read the branches, then the list.
- A rule with an exception states the exception where the rule is
  stated, not three sections later.
- A sentence that says the app reads its overrides from
  `config/overrides/` must also cover the option that changes it:
  `--overrides <folder>` names another folder.

### One Word for One Thing

Name each idea with one word through every text, and use the name the
code uses for a setting, a file or a message. A text that says "period"
in one place and "window" in another makes the reader wonder whether
they are two things. Pick one, and change the other everywhere it
appears in the docs, the help and the TSDoc.

### Say What Can Change a Figure

Sometimes a settings file can change a number or a choice the doc
states. Say so where the doc states it: "as shipped". Then name the file
and the setting. For example, `refreshSeconds` is 30 seconds in
`config/defaults/page.json`. A file of the same name can replace it, in
`config/overrides/` or in the folder `--overrides` names. Do the same
for a default that a command-line option replaces: the port is 4747 in
`config/defaults/server.json`, and `--port` replaces it. Advice that
rests on a setting says which setting it rests on. One example is how
long the app takes to call a transaction expired, once the transaction
can no longer land. That is `settleChecks` reads of its status, one
every `statusSeconds`, both in `config/defaults/transactions.json`.

### Name the Clock and the Calendar

A day, a week or a month in the text is in a time zone, and a week
starts on a day. Say both wherever a reader acts on them: "the stakes
that unlock in each month, counted in UTC". A reader in another time
zone counts a local day; a reader in the United States counts weeks from
Sunday. Either can act too early on text that leaves the zone or the
first day out.

### Quote Outputs Exactly

Quote a message, a column header or a file name as the code writes it.
Put it in a code span, with the same capitals, spaces and punctuation.
An example is `That request did not come from the app itself.`, the
server's answer to a change that another website asked for. Where the
message holds a value, quote the fixed part and mark the rest:
`[keys] … files; no Solana keypair or seed phrase in any`, the last line
of `npm run audit:keys` when it finds none.

### Structure and Navigation

- A long doc opens with a clickable table of contents that goes down at
  least three levels of sub-heading where the doc has them.
- Every heading is unique in its doc, so that each link to it has one
  target; a heading names its topic.
- Every link resolves: to a file the repo keeps, or to a heading that
  exists. A link to a heading uses the heading's anchor as the site
  that shows the doc makes it (on GitHub: lower case, spaces as hyphens,
  punctuation removed).
- A table is used when the reader compares rows; prose when the reader
  follows steps.

## 3. TSDoc and Comments

TSDoc is what a developer reads before changing the code. It is held to
the same standard as the docs. It is true of the code, complete at each
turning point, with each name introduced.

### File Headers

This repo opens each TypeScript file in `app/`, `lib/` and `scripts/`
with a TSDoc header: a `/** … */` block that ends with `@module`. It
reads as one flowing argument in three parts:

- What: what the file does, and the situation it serves.
- How: how it does it, step by step, at the level a reader needs before
  reading the code.
- Fit: which other files use it, and why it is a file of its own.

A header in `lib/` names the parts that use it. The parts are the app's
server, the page and the commands in `scripts/`. A header says where the
rest of the story is told, such as a model in `spec/` or a section of
`CLAUDE.md`.

### Function Docstrings

- The first sentence says what the function gives or does, in the
  terms of its caller.
- Each `@param` gives the unit, the values it takes, and what `null` or
  a missing value means. Its type is in the signature, not in the tag.
- `@returns` names every case: "The last block it can land in, when it
  may be sent; `null` when it was settled here, or the app stopped"
  (`checkedBeforeSending`, `lib/chain/follow.ts`).
- `@throws` says when.
- The docstring matches the order of the code. Say a comment says the
  app asks the chain "before it takes its port". It is wrong, since the
  code takes the port first. The difference decides whether a second
  copy of the app asks the chain for anything.
- A docstring says why a step is there when the code alone does not
  show it, and does not restate the code line by line.

### Inline Comments

- A comment says why, not what; it tells no history.
- It follows this repo's form
  ([CLAUDE-CODE-STYLE.md § Comments](CLAUDE-CODE-STYLE.md#comments)). A
  multi-line comment is a `/*-` … `*/` block, never stacked `//` lines.
  A test's swap of a global opens its comment with
  `TEST-ONLY global swap:`
  ([CLAUDE-BEST-PRACTICES.md § Core Essentials](CLAUDE-BEST-PRACTICES.md#core-essentials)).
- A comment beside code that the audit changes is read again: a comment
  that described the old behavior is now a wrong fact.

### Test Titles

A test's title is a claim about the code. When a fix changes what a test
expects, read two titles again. They are the test's title, and its
group's. Take a case titled "a transaction is expired once its last
block has passed". Say its test now checks that the transaction is
expired only once `settleChecks` reads find no trace of it. Then the
title is wrong.

## 4. Checking Every Claim Against the Code

### What to Check

Check each of these against the code, not against another doc:

- every number: times, counts, limits, decimal places, retries;
- every name: settings, files, folders, options, environment variables,
  functions, messages;
- the order of steps and of sources;
- each condition, its boundary included: "after" or "at or after", "over"
  or "not over", "less than a day" or "a day or less";
- each default, and where it lives: in the code, in a committed settings
  file, or in a settings file git ignores;
- each path and link.

### How to Check It

1. Read the code path end to end, from the entry point the doc describes
   to the output it names; do not stop at the first function that seems
   to match.
2. For a claim that turns on several branches, write a small script that
   runs the code with a stand-in for each service, and check each case
   the text names. A script worth keeping goes into the tests, so the
   next audit reuses it.
3. Search the whole repo for each fact the audit changes (`git grep`),
   and read every place it appears.
4. Record each fact confirmed, with its file and line, so that the next
   reader can skip it.

### Where Docs Most Often Go Wrong

- Letter case: a name may be matched in any letter case, or only as
  typed. The security lint's own rule,
  `gofurs-del-sol/no-secret-logging`, fails a log call handed a value
  whose name says it holds a secret. It reads such a name in any letter
  case, yet passes a bare name in capitals, as a constant written in the
  code. The doc says which the code does.
- Retries: a doc that says the app moves to the next rpc endpoint on any
  failure, when a failure is only a report: the request is asked again
  of the same endpoint, and a rate limit is waited out there. Selection
  moves off an endpoint only once failures are at least
  `failover.ratePercentage` percent of its requests in the last
  `failover.rateDurationMinutes` minutes (`config/defaults/rpc.json`).
- Caches: what is kept, for how long, and what is never kept, such as a
  read of the pool and a wallet, kept for `overviewCacheSeconds`, 5
  seconds as shipped. A read made for a transaction is never a kept
  one.
- Defaults: a default described as a setting of a file that does not
  hold it. Or a default described as fixed, when an override can replace
  it. One such is the port, 4747 in `config/defaults/server.json`: an
  override can replace it, and so can `--port`.
- Edge cases of time: a blockhash that ages out while the wallet still
  shows the transaction. The signed transaction then comes back too
  late, and is called expired without being sent
  (`checkedBeforeSending`, `lib/chain/follow.ts`).
- Fallbacks: the case in which the fallback is not taken. A request for
  a method an rpc endpoint does not serve goes to the next endpoint.
  When no endpoint in use serves the method, the request fails at once
  (`RpcMethodUnservedError`, `lib/rpc/rpc-errors.ts`).
- Outputs: a doc that says a transaction "failed" when the app tells
  four ends apart besides `landed`: `failed`, `expired`, `declined` and
  `replaced` (`lib/chain/tx-tracker.ts`).

### Keeping Every Text Saying the Same Thing

A fact is often stated in several places: the README, the architecture
doc, a script's help, a file header, a function's docstring, the
command's `--help`, a test's title. An audit that changes one changes
all, and checks that none now says the same fact twice in one text, or
says it two ways. Where two texts must say the same thing, a test can
hold them to it. One such test checks a help's examples. Every option
they use must be listed in that help.

## 5. Significant and Minor Findings

A finding is significant when it is:

- a wrong fact, in a doc or in a proposed fix;
- a missing turning point, or a missing step of reasoning;
- a sentence that would mislead a reader into acting wrongly;
- a name or tool used before it is introduced;
- a fix that would leave a file wrong, unclear or repeating itself;
- a change that would break a test or the project's checks.

Wording that is only a matter of taste is minor, and an audit does not
report it.

## 6. Writing a Fix

- Name the file, and the line or heading.
- Quote the whole text the fix replaces, a sentence or a paragraph, and
  give the whole new text. An editor then cannot apply it in the wrong
  place, or leave half of the old text behind.
- Check the new text against the code as hard as the old: a fix can
  bring in a wrong fact of its own.
- After the fix, run the checks that read text: the Markdown lint, the
  link and anchor checks, and the tests that assert on help or message
  text.

## 7. The Fresh-Reader Loop

### Why Fresh Readers

An audit report, or a large rewrite of the docs, is checked by fresh
readers before its fixes are made. A fresh reader is an agent that knows
nothing of the project but its brief. So the text must make sense to a
newcomer. A newcomer is the reader the docs are for. Each reader reports
only significant findings; the editor fixes those, and sends the next
reader, until one finds no significant issue. Only then are the fixes
made.

A reader that checks every fact repeats the work of every reader before
it. So only the first reader does a full pass. Every later reader also
gets the facts earlier readers confirmed. It gets a diff of what changed
since the last pass, too. It skips the confirmed facts. It checks the
changed text hardest. It checks against the code only what no reader has
confirmed yet.

### The Files of the Loop

In the loop, fresh readers check one report in turn. The loop's files
carry each pass's work to the next reader. Keep them in one folder
beside the report, such as `tmp/<audit>/`; git ignores `tmp/` in this
repo, so nothing of the loop is committed:

- `report.md`: the live report, edited after each pass.
- `report-pass-N.md`: a copy of the report exactly as reader N checked
  it.
- `changes-since-pass-N.diff`: what changed after reader N's pass, made
  with `diff report-pass-N.md report-pass-M.md`, where M is the next
  pass.
- `confirmed-facts.md`: every fact a reader confirmed against the
  repository, each with its evidence (file and line), under a heading
  for the reader who confirmed it. A later reader skips a fact unless
  the report now words it differently, or it reads as wrong.

### The Steps of the Loop

1. Copy the report to `report-pass-1.md`, and send reader 1 with the
   full-pass brief.
2. When a reader reports, check each finding yourself, against the files
   and the code. Do so before fixing anything. A reader can be wrong. A
   fix it suggests can bring in a wrong fact.
3. Fix each finding that holds, in `report.md`, and add the facts the
   reader confirmed to `confirmed-facts.md`, under its name.
4. Copy `report.md` to the next pass's file, and make the diff from the
   two copies.
5. Send the next reader, a new agent, with the efficient-pass brief.
   Repeat steps 2 to 5 until a reader finds no significant issue; then
   make the fixes.

Send a new agent for every pass, and never go back to full passes after
the first. If a pass is cut off and its copy is missing, rebuild the copy
by undoing the edits made since, then make the diff.

### The Full-Pass Brief

Fill in each part in angle brackets.

```text
You're a fresh reader checking an audit report before anyone acts on it. You know nothing of this project yet, and that's the point: the report must make sense to a reader like you.

The report is <path to report.md>. It audits <what it audits>, and proposes a fix for each problem. Once the report passes, each fix will be made as written, so a wrong fix would go straight into <the files it changes>.

First read the report once, alone, top to bottom. Note every passage you can't follow, every name it uses before saying what it is, and every step of reasoning it skips. Then check it against its sources:
- each item's diagnosis against the files it cites
- each fix's facts against the code it cites, which is in <code paths>, with the tests in <test paths>
- each fix against the report's own rules
- the fixes against each other: whether two now say the same fact twice, contradict each other, or one breaks another
- whether each fix says plainly what it replaces, so that an editor can't apply it wrongly
- whether any change would break a test or the project's checks

Report only significant issues:
- a wrong fact, in a diagnosis or in a fix
- a fix that would leave a file wrong, unclear, or repeating itself
- a missing step of reasoning
- a name or tool the report uses before it's introduced
- anything that would mislead, or break a test

Wording that is only a matter of taste isn't significant. <The project's own exclusions, such as rulings the owner has made.> For each issue, give the item number, what's wrong, the evidence (file and line), and the fix. If you find no significant issue, say so plainly, in one line.

End with a list of the facts you confirmed against the repository, each with its evidence (file and line), so the next reader can skip them.

Change no file. Return your findings as your final message.
```

### The Efficient-Pass Brief

Fill in each part in angle brackets, with N the number of readers so
far.

```text
You're a fresh reader checking an audit report before anyone acts on it. You know nothing of this project yet, and that's the point: the report must make sense to a reader like you.

The report is <path to report.md>. It audits <what it audits>, and proposes a fix for each problem. Once the report passes, each fix will be made as written, so a wrong fix would go straight into <the files it changes>.

<N> readers have already checked the report, and each problem they found has been fixed. Two files save you from repeating their work:
- <path to confirmed-facts.md> lists the facts they confirmed against the repository, each with its evidence. Skip a fact listed there unless the report now words it differently, or it reads as wrong to you.
- <path to changes-since-pass-N.diff> shows what changed in the report since the last reader.

Read the whole report once, alone, top to bottom, as a newcomer: note every passage you can't follow, every name it uses before saying what it is, and every step of reasoning it skips. Then check the changed text hardest. Check against the files and the code only the facts that the confirmed-facts file doesn't list. The code is in <code paths>, the tests in <test paths>. Also check:
- each fix against the report's own rules
- the fixes against each other: whether two now say the same fact twice, contradict each other, or one breaks another
- whether each fix says plainly what it replaces, so that an editor can't apply it wrongly

Report only significant issues:
- a wrong fact, in a diagnosis or in a fix
- a fix that would leave a file wrong, unclear, or repeating itself
- a missing step of reasoning
- a name or tool the report uses before it's introduced
- anything that would mislead, or break a test

Wording that is only a matter of taste isn't significant. <The project's own exclusions.> For each issue, give the item number, what's wrong, the evidence (file and line), and the fix. If you find no significant issue, say so plainly, in one line.

End with a list of the facts you confirmed against the repository that the confirmed-facts file doesn't already list, each with its evidence (file and line), so the next reader can skip them.

Change no file. Return your findings as your final message.
```

The same briefs serve for a set of docs with no report: name the docs
in place of the report, and the code they describe.

## 8. Automated Checks Worth Having

An audit checks each fact against the code. Checks of a text's form need
no reader: a program can run them. This repo runs some of these in
`npm run lint` and `npm run check`; each item says which.

- markdownlint, a program that checks the form of Markdown files.
  `npm run lint:md`, part of `npm run lint`, runs it over the repo's
  Markdown files, with `.markdownlint-cli2.jsonc`:
  - `MD024` set to `siblings_only`, so a heading may repeat only under
    different parents;
  - `MD041`, so each file opens with a heading;
  - `MD033`, so no file holds inline HTML, but for `<details>` with its
    `<summary>`, which folds a long text away until a reader asks for it;
  - `MD051`, a default, so each link to a heading of the same file finds
    it.
- A link and anchor check across files. Every link points at a file the
  repo keeps, or at a heading in one. `tests/docs-markdown.test.ts`
  checks both, in `npm run check`, with the links to the published site
  and to files on GitHub. No check reads the paths in code spans.
- A help check: each command line answers `--help`, which the tests of
  each tool's `cli.ts` hold, and every option its examples use is listed
  in its help. No check compares the two.
- A check that `docs/project-commands.md` has a row for each script of
  `package.json`, and none for another: `tests/npm-scripts.test.ts`. No
  check holds the docs to the test files and helpers that exist.
- A check that `docs/configuration.md` has every setting, with its
  shipped value and what is allowed: `tests/docs-configuration.test.ts`.
- A check of the capitals of each title, button and label:
  `tests/docs-titles.test.ts`.
- Prettier, a program that formats code. `npm run format:check`, part of
  `npm run check`, runs it on this repo's TypeScript, JavaScript, JSON,
  Markdown and YAML, never on HTML or CSS. And ESLint, which checks
  TypeScript against rules. Its length rule (`max-lines`, 500) is set to
  skip comments.

These checks catch form; only a reader catches a wrong fact.

## 9. A Checklist for Each Text

- [ ] Says how the system works now; tells no history.
- [ ] Each topic and sub-topic opens with its context.
- [ ] Each tool and term is introduced at its first mention in this
      text, in four parts.
- [ ] No adjective stands in for a fact; each number has its unit.
- [ ] Every branch of the code that changes the outcome is in the text,
      each exception beside its rule.
- [ ] One word for each idea, and the code's names for settings, files
      and messages.
- [ ] Each figure a setting can change says so, and names the setting.
- [ ] Each day, week or month names its time zone, and each week its
      first day.
- [ ] Each message and output is quoted exactly.
- [ ] A clickable table of contents, three levels deep; unique
      headings; every link resolves.
- [ ] Each TSDoc block matches its code's order and every return case.
- [ ] Each test title still matches what its test holds the code to.
- [ ] Every other text that states the same fact says it the same way.
- [ ] Each fix quotes the whole text it replaces and gives the whole new
      text.

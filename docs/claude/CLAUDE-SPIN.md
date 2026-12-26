# Spin and Promela

Companion to [CLAUDE.md](../../CLAUDE.md). A bug in the app's
overlapping work shows in one order of events among millions. Spin is a
model checker: it tries every order a model's steps can run in. Each
model is written in Promela, Spin's language. The rules for every change
to a model in `spec/`, to the runner in `scripts/spec/`, or to how the
gate checks them. What each model covers:
[spec/README.md](../../spec/README.md). How the runner works:
[engineering.md § The Concurrency Models](../engineering.md#the-concurrency-models).
The command, `npm run spec`:
[project-commands.md](../project-commands.md#the-concurrency-models-npm-run-spec).

## Table of Contents

- [The Rules](#the-rules)
- [How Spin Counts States](#how-spin-counts-states)
- [Keeping the Count Down](#keeping-the-count-down)
- [Proving a Model Can Still Fail](#proving-a-model-can-still-fail)
- [References](#references)

---

## The Rules

1. **Economize on state, everywhere.** Not avoiding an explosion only:
   a model holds nothing its properties do not need, because every
   state costs time, RAM, and the credits spent waiting on it. Every
   variable, value, process and step must serve a property. Each size
   is the smallest that still shows the race it is there for, and the
   model's header says which race that is. Before a change, estimate
   what it adds; after, measure it, and explain any growth past the
   estimate.
2. **Prove each model can still fail.** Each design rule is a `-D`
   flag whose default is the current design, and its mutant, the model
   with that rule switched off, is listed in `scripts/spec/mutants.ts`.
   A new rule gets its flag and its mutant in the same change.
3. **Report every run in full:** for each search, the states stored,
   the depth reached, the RAM used, the time, whether partial order
   reduction was on, and any warning. The runner's log gives each.
4. **Never call an incomplete run a pass.** A search that ran out of
   RAM or depth, or that stored hashes in place of states, did not cover
   every state. Say so plainly.
5. **Ask first.** This covers each model, mutant, size, RAM limit and
   gate flag. Before changing one, describe the change and its expected
   effect on states and RAM. Then wait for the user's yes.
6. **Explain in plain words.** Define each Spin term at its first use,
   and call a property "a statement the model checks", never a "claim".
7. **Run Spin as the work goes, within a budget.** Run the models
   periodically while developing, and not only at the end: after each
   change to code a model follows, and before the work is called done.
   A race found while its code is being written costs minutes. One
   found later costs a redesign. Keep the total time Spin runs to
   approximately 34% of the development time. Keep count of both: each
   run's summary gives its time. When the count nears that share, check
   only the models a change touches, with
   `npm run spec -- --model <name>`, and say which were left out
   (rule 4). This is the project owner's rule of 2026-12-25.

---

## How Spin Counts States

A **state** is one complete snapshot of the model: every global
variable, each process's local variables and its place in its code, and
every channel's contents. Two snapshots are one state only if all of
that matches.

Spin starts from one state, the initial one. It finds the rest by
running the model. From each state, it tries every possible move. It
stores each state it has not seen. A state seen before is not explored
again. So the count is of distinct situations, never of orderings. Say A
then B, and B then A, end in the same snapshot. Spin stores that
snapshot once.

An input is a choice the model's environment makes, a move like any
other. An rpc endpoint failing is one input, and a person clicking is
another. The same input at a different moment is a different state,
since the other processes stand elsewhere in their code. Trying every
moment is how races are found, and the main reason counts grow large.

Counts grow by **multiplication**: each part of the snapshot that varies
on its own multiplies the total by its number of values. One more yes or
no that really varies doubles the count; a three-way value triples it.
The count's base-2 logarithm reads as that many independent yes or no
switches: 50 million states are about 25.6. A change whose growth is far
past its estimate has added an interleaving, or a value that never
resets.

So each value that varies raises the count. Each moment an input can
come raises it too. That is why a model holds nothing its properties do
not need.

---

## Keeping the Count Down

What Spin does by itself:

- **Partial order reduction** skips orders of moves that touch
  different variables, since they end in the same state. It is on unless
  pan is built with `-DNOREDUCE`; each log line says whether it was.
  Variables that processes share weaken it, so data one process alone
  uses is local to it.
- **The gate's builds**: `-DCOLLAPSE` stores each state compressed,
  exactly. `-DSAFETY` leaves out the cycle checks. So the runner
  searches only invariants, `[] p`, and refuses any other property as
  unsettled. `-DMEMLIM` sets the configuration's RAM limit. Never use
  `-DHC` or `-DBITSTATE` in the gate: they store hashes, so a pass under
  them is likely, never proven.

What the model's writer does:

- **Smallest sizes.** Two or three actors, a few values each, show most
  races. Add size only for a race that needs it, and say so in the
  header.
- **Scenes.** A run that plays one of several scenes, chosen in `init`,
  searches their sum, not their product, as long as they share nothing.
- **Merged steps.** Merge only what the code cannot interleave: here, a
  step is what the server or the page runs between two awaits, such as
  one on the chain or on the wallet's signature. Merging more hides the
  races a model is for. `atomic` keeps other processes out of a block
  until it ends, unless a statement in it blocks. `d_step` stores no
  state inside its block, which must be deterministic and never block.
- **Reset what is done.** A variable left holding a value it no longer
  needs splits otherwise equal states. Set it back to its start.
- **No counters.** A counter, a sequence number or a clock gives each
  pass through a loop a new state. Cap a count at what the property
  needs.
- **Symmetry by hand.** Spin has no symmetry reduction: two
  interchangeable processes in swapped states are two states. Store such
  processes in a fixed order, and check the mutants again after.

---

## Proving a Model Can Still Fail

A model cut too far passes because it can no longer see the race, so its
pass proves nothing. The mutants guard against that: `npm run spec`
checks each model's mutants first, and each must break every property
its rule guards. A mutant runs at the smallest sizes that still break
its property. Its search stops at its first counterexample. A
counterexample is a run of steps that breaks the property. A mutant
whose property holds fails the gate.

A property that no rule's switch can break is listed in
`WITHOUT_MUTANT`, in `scripts/spec/mutants.ts`, until a mutant breaks
it: the gate cannot yet tell whether a change hides its race.

---

## References

- [pan's options](https://spinroot.com/spin/Man/Pan.html): the build
  flags above, and what each report line means
- [`atomic`](https://spinroot.com/spin/Man/atomic.html) and
  [`d_step`](https://spinroot.com/spin/Man/d_step.html)
- [Basic Spin Manual](https://web.mit.edu/spin_v6.4.7/Doc/Manual.html),
  and its [first exercises](https://web.mit.edu/spin_v6.4.7/Doc/1_Exercises.html),
  on predicting and measuring state counts
- _The SPIN Model Checker: Primer and Reference Manual_, by Spin's
  author
- [_Is Parallel Programming Hard, And, If So, What Can You Do About It?_](https://arxiv.org/pdf/1701.00854),
  § 12.1.2.1, on how Promela differs from C

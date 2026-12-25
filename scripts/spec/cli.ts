/**
 * The command behind `npm run spec`: what it is for, its options, its
 * help and exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh, parse several argument lists, and read its help.
 * `index.ts` attaches the checks.
 *
 * @module
 */
import { Command, InvalidArgumentError } from "commander";
import type { Tally } from "./check.ts";
import { MEMORY_SHARE, MODELS, modelNamed } from "./runs.ts";

/** Exit codes. */
export const EXIT = {
  /** Every property is as expected: holding, or a known failure failing. */
  ok: 0,
  /** Bad arguments, or a property that no model checked declares. */
  usage: 1,
  /**
   * A property fails that is not a known failure. Or a known failure
   * holds. Or a property holds with the rule that guards it switched
   * off.
   */
  changed: 2,
  /** A search did not settle, or SPIN or the C compiler failed. */
  unsettled: 3,
} as const;

/**
 * The exit code for how the checks ended.
 *
 * @param tally - How many hold, fail, changed, and were not settled.
 * @returns An {@link EXIT} code: a change outranks a search not settled.
 */
export function exitFor(tally: Tally): number {
  if (tally.newFails > 0 || tally.nowHold > 0 || tally.mutantsHold > 0) {
    return EXIT.changed;
  }
  return tally.unsettled > 0 ? EXIT.unsettled : EXIT.ok;
}

/** What the options parse to. */
export interface SpecOptions {
  readonly model?: string;
  readonly property?: string;
  /**
   * Whether `npm run spec` checks the models. `false` checks nothing.
   * The models are an optional check. So `npm run check` passes
   * `--no-spin-run`. With `--spin-run` after it, the models are checked
   * after all. That is what `npm run check -- --spin-run` gives.
   */
  readonly spinRun?: boolean;
}

/**
 * Says that a run which named a property checked nothing. No model it
 * checked declares the property, as when its name is misspelled. Such a
 * run must not end as if the property held.
 *
 * @param options - What the command line asked for.
 * @param checks - How many checks the run made.
 * @returns The line to log; `null` when the run made a check, or named
 *   no property.
 */
export function nothingChecked(
  options: SpecOptions,
  checks: number,
): string | null {
  if (options.property === undefined || checks > 0) {
    return null;
  }
  const none =
    options.model === undefined
      ? "no model declares a property"
      : `the model ${options.model} declares no property`;
  return (
    `[spec] NOTHING WAS CHECKED: ${none} named ${options.property}. ` +
    "Each model's properties are the ltl claims in its file under spec/."
  );
}

/** The line logged in place of every check when the models are not run. */
export const NOT_RUN_LINE =
  "[spec] SPIN NOT RUN, an optional check (--no-spin-run): no model was " +
  "checked, and logs/spec-report.txt still holds the last run's summary. " +
  "npm run check -- --spin-run checks the models too";

/** Text shown after the generated help. */
const HELP_AFTER = `
Checks the SPIN models of the app's concurrency, under spec/. First,
each model's mutants (scripts/spec/mutants.ts): each design rule switched
off must break the properties it guards, so the model can still see the
race the rule closes; each search stops at its first counterexample.
Then each configuration scripts/spec/runs.ts lists, by a full search of
every interleaving: one search for all the properties expected to hold,
and one for each known failure, a race the models show today
(spec/README.md). The log gives every search in full: its states, depth,
RAM, time, whether partial order reduction was on, and any warning.
It is an optional check: the last step of npm run check when asked for,
by npm run check -- --spin-run. It runs on this machine only; CI runs
npm run check:ci, the gate without it.

One search runs at a time. Each may use its configuration's RAM limit,
and never more than ${MEMORY_SHARE * 100}% of this machine's RAM, nor the cap in
config/defaults/spin.json, memoryCapGb, which config/overrides/spin.json
changes on one machine: the first line of the log says how much that is
here.
SPIN builds each verifier in a folder of its own under the system's temp
directory, removed once its searches are done, unless a property fails
that is not a known failure, or one asked for by --property fails,
which keeps a mutant's trail too: the race its rule closes. Then the log
names its counterexample's trail, and the command that replays it, step
by step.

The run ends with a summary of its results in plain English, at most
1,000 words: each configuration's search, the mutants in brief, and
each known race explained, logged and written to
logs/spec-report.txt. Each run that checks writes that report afresh,
over the last.

npm run check passes --no-spin-run to this step, which then checks
nothing, says so, and leaves the report as it was. --spin-run after it,
as npm run check -- --spin-run gives it, checks the models after all,
and SPIN_RUN=1 git push makes a push's gate do the same. A branch with
app work runs it before its merge.

Needs SPIN and a C compiler: brew install spin, or apt install spin.

Examples:
  npm run spec
  npm run spec -- --model transaction
  npm run spec -- --model cache --property freshReadAfterAsk

Exit codes: 0 every property as expected, 1 bad arguments, or a
property that no model checked declares, 2 a property
fails that is not a known failure, a known failure now holds, or a
property holds with the rule that guards it switched off, 3 a
search did not settle, or SPIN or the C compiler failed. Ctrl+C starts no
new search, and a second quits at once.`;

/**
 * Parses `--model`: one of the models runs.ts lists.
 *
 * @param value - The option's value.
 * @returns The model's name.
 * @throws {InvalidArgumentError} When there is no such model.
 */
function parseModel(value: string): string {
  if (modelNamed(value) === undefined) {
    throw new InvalidArgumentError(
      `there is no model ${value}; the models: ` +
        MODELS.map((model) => model.name).join(", "),
    );
  }
  return value;
}

/**
 * Parses `--property`: a claim's name, as a model declares it.
 *
 * @param value - The option's value.
 * @returns The name.
 * @throws {InvalidArgumentError} When it cannot be a claim's name.
 */
function parseProperty(value: string): string {
  if (!/^\w+$/.test(value)) {
    throw new InvalidArgumentError(
      "a property's name is letters, digits and underscores",
    );
  }
  return value;
}

/**
 * Declares the command.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("spec")
    .description(
      "Check the app's concurrency models with SPIN: every interleaving " +
        "of the page's requests, the wallet, the chain and the clock.",
    )
    .option("--model <name>", "check only this model", parseModel)
    .option("--property <name>", "check only this property", parseProperty)
    .option(
      "--spin-run",
      "check the models, also after --no-spin-run: npm run check -- --spin-run",
    )
    .option(
      "--no-spin-run",
      "check nothing and say so: npm run check passes it, the models being optional",
    )
    .hook("preAction", (command) => {
      const { model, property, spinRun } = command.opts<SpecOptions>();
      if (spinRun === false && (model ?? property) !== undefined) {
        command.error(
          "error: --model and --property check part of the models, which " +
            "--no-spin-run leaves out; add --spin-run",
          { exitCode: EXIT.usage },
        );
      }
    })
    .addHelpText("after", HELP_AFTER);
}

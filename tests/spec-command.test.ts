/**
 * Tests of the command behind `npm run spec` (`scripts/spec/cli.ts`),
 * and of the RAM a search may use (`scripts/spec/runs.ts`). They cover
 * the options the command takes and refuses, with the message a person
 * reads; that `--no-spin-run`, which `npm run check` passes, checks
 * nothing; the help; the exit code for each way the checks end; and
 * the memory budget, from the machine's RAM and the configured cap. No
 * test starts SPIN.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { loadSpinSettings } from "../lib/config/spin-settings.ts";
import {
  EXIT,
  NOT_RUN_LINE,
  buildCommand,
  exitFor,
  nothingChecked,
  type SpecOptions,
} from "../scripts/spec/cli.ts";
import {
  MEMORY_SHARE,
  MODELS,
  memoryBudgetMb,
  modelNamed,
} from "../scripts/spec/runs.ts";
import {
  MAX_WORDS,
  REPORT_FILE,
  REPORT_FOLDER,
} from "../scripts/spec/summary.ts";
import { propertiesOf } from "../scripts/spec/verdict.ts";
import { overriding, shipped } from "./helpers/config.ts";
import {
  onOneLine,
  runCommand,
  type CommandRun,
} from "./helpers/scripts-command.ts";
import { npmScripts, repositoryText } from "./helpers/scripts-repository.ts";
import { tally } from "./helpers/spec-fakes.ts";

/** Bytes in a gigabyte of RAM. */
const GB = 1024 * 1024 * 1024;

/**
 * Runs the command on an argument list, with an action that only counts
 * its calls: the checks themselves are attached by the entry point.
 *
 * @param args - The arguments.
 * @returns What the options parsed to, how often the action ran, and
 *   what the command wrote.
 */
async function parsed(...args: Array<string>): Promise<{
  readonly options: SpecOptions;
  readonly acted: number;
  readonly run: CommandRun;
}> {
  let acted = 0;
  const command = buildCommand().action(() => {
    acted += 1;
  });
  const run = await runCommand(command, args);
  return { options: command.opts<SpecOptions>(), acted, run };
}

describe("the options of npm run spec", () => {
  test("with none, every model and property is to be checked", async () => {
    const { options, acted, run } = await parsed();
    assert.deepEqual(options, {});
    assert.equal(acted, 1);
    assert.deepEqual(run, { stdout: "", stderr: "", exitCode: null });
  });

  test("a model and a property narrow the checks", async () => {
    const { options, acted } = await parsed(
      "--model",
      "cache",
      "--property",
      "freshReadAfterAsk",
    );
    assert.deepEqual(options, {
      model: "cache",
      property: "freshReadAfterAsk",
    });
    assert.equal(acted, 1);
  });

  test("every model the checks list is taken by name", async () => {
    for (const model of MODELS) {
      const { options } = await parsed("--model", model.name);
      assert.deepEqual(options, { model: model.name });
      assert.equal(modelNamed(model.name), model);
    }
  });

  test("a model that is not listed is refused, and the models are named", async () => {
    const { acted, run } = await parsed("--model", "nope");
    assert.equal(modelNamed("nope"), undefined);
    assert.equal(acted, 0);
    assert.equal(run.exitCode, EXIT.usage);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /^error: option '--model <name>' argument 'nope'/);
    assert.ok(
      run.stderr.includes(
        "there is no model nope; the models: transaction, cache, pages, " +
          "stored-history, settings, rpc-failover",
      ),
    );
  });

  test("a property's name that no model could declare is refused", async () => {
    for (const name of ["not-a-name", "a b", "x;rm", ""]) {
      const { acted, run } = await parsed("--property", name);
      assert.equal(acted, 0, name);
      assert.equal(run.exitCode, EXIT.usage, name);
      assert.match(
        run.stderr,
        /a property's name is letters, digits and underscores/,
        name,
      );
    }
  });

  test("an option the command does not have is a usage error", async () => {
    const { acted, run } = await parsed("--models", "cache");
    assert.equal(acted, 0);
    assert.equal(run.exitCode, EXIT.usage);
    assert.match(run.stderr, /unknown option '--models'/);
  });
});

describe("--no-spin-run, which npm run check passes", () => {
  test("parses to a run that checks nothing", async () => {
    const { options, acted, run } = await parsed("--no-spin-run");
    assert.deepEqual(options, { spinRun: false });
    assert.equal(acted, 1);
    assert.equal(run.exitCode, null);
  });

  test("the line logged in place of the checks says nothing was checked", () => {
    assert.match(NOT_RUN_LINE, /^\[spec\] SPIN NOT RUN, an optional check/);
    assert.match(NOT_RUN_LINE, /\(--no-spin-run\): no model was checked/);
    assert.ok(
      NOT_RUN_LINE.includes(
        `${REPORT_FOLDER}/${REPORT_FILE} still holds the last run's summary`,
      ),
    );
    assert.match(NOT_RUN_LINE, /npm run check -- --spin-run checks the models/);
  });

  test("npm run check passes it, and CI's gate has no SPIN step at all", () => {
    const scripts = npmScripts();
    assert.match(scripts.check ?? "", /"spec -- --no-spin-run \{@\}"/);
    assert.match(scripts.check ?? "", /\bcheck:ci\b/);
    assert.doesNotMatch(scripts["check:ci"] ?? "", /\bspec\b/);
  });

  test("--spin-run after it checks the models after all", async () => {
    assert.deepEqual((await parsed("--no-spin-run", "--spin-run")).options, {
      spinRun: true,
    });
    assert.deepEqual((await parsed("--spin-run")).options, { spinRun: true });
    const narrowed = await parsed(
      "--no-spin-run",
      "--spin-run",
      "--model",
      "pages",
    );
    assert.deepEqual(narrowed.options, { spinRun: true, model: "pages" });
    assert.equal(narrowed.acted, 1);
  });

  test("the last of the two options given decides", async () => {
    const { options } = await parsed("--spin-run", "--no-spin-run");
    assert.deepEqual(options, { spinRun: false });
  });

  test("a model or a property with it is refused: it would check neither", async () => {
    for (const narrowing of [
      ["--model", "cache"],
      ["--property", "oneRead"],
      ["--model", "cache", "--property", "oneRead"],
    ]) {
      const { acted, run } = await parsed("--no-spin-run", ...narrowing);
      assert.equal(acted, 0, narrowing.join(" "));
      assert.equal(run.exitCode, EXIT.usage);
      assert.equal(
        run.stderr,
        "error: --model and --property check part of the models, which " +
          "--no-spin-run leaves out; add --spin-run\n",
      );
    }
  });
});

describe("the help of npm run spec", () => {
  test("goes to stdout, exits 0, and checks nothing", async () => {
    const { acted, run } = await parsed("--help");
    assert.equal(acted, 0);
    assert.equal(run.exitCode, 0);
    assert.equal(run.stderr, "");
    assert.match(run.stdout, /^Usage: spec \[options\]/);
  });

  test("names each option, the RAM rule, the report, what it needs and each exit code", async () => {
    const help = onOneLine((await parsed("--help")).run.stdout);
    for (const phrase of [
      "--model <name> check only this model",
      "--property <name> check only this property",
      "--spin-run check the models, also after --no-spin-run",
      "--no-spin-run check nothing and say so",
      `never more than ${MEMORY_SHARE * 100}% of this machine's RAM, nor the cap in config/defaults/spin.json, memoryCapGb, which config/overrides/spin.json changes on one machine`,
      `a summary of its results in plain English, at most ${MAX_WORDS.toLocaleString("en-US")} words`,
      `written to ${REPORT_FOLDER}/${REPORT_FILE}`,
      "Needs SPIN and a C compiler: brew install spin, or apt install spin.",
      "CI runs npm run check:ci, the gate without it",
      "SPIN_RUN=1 git push",
      "npm run spec -- --model cache --property freshReadAfterAsk",
      "Exit codes: 0 every property as expected, 1 bad arguments, or a property that no model checked declares, 2 a property fails that is not a known failure, a known failure now holds, or a property holds with the rule that guards it switched off, 3 a search did not settle, or SPIN or the C compiler failed.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("its examples name models and a property that exist", () => {
    assert.notEqual(modelNamed("transaction"), undefined);
    assert.notEqual(modelNamed("cache"), undefined);
    assert.ok(
      propertiesOf(repositoryText("spec/cache.pml")).includes(
        "freshReadAfterAsk",
      ),
    );
  });
});

describe("the exit code of npm run spec", () => {
  test("the codes are the four the help gives", () => {
    assert.deepEqual(EXIT, { ok: 0, usage: 1, changed: 2, unsettled: 3 });
  });

  test("is 0 when nothing was checked", () => {
    assert.equal(exitFor(tally()), EXIT.ok);
  });

  test("is 0 for properties that hold, known failures that fail and mutants that break what they must", () => {
    assert.equal(
      exitFor(tally({ holds: 19, knownFails: 3, mutantsFail: 22 })),
      EXIT.ok,
    );
  });

  test("is 2 for a property that fails and is not a known failure", () => {
    assert.equal(exitFor(tally({ holds: 18, newFails: 1 })), 2);
  });

  test("is 2 for a known failure that now holds", () => {
    assert.equal(exitFor(tally({ holds: 18, nowHold: 1 })), 2);
  });

  test("is 2 for a mutant that passes: a rule nothing checks", () => {
    assert.equal(
      exitFor(tally({ holds: 19, mutantsFail: 21, mutantsHold: 1 })),
      EXIT.changed,
    );
  });

  test("is 3 for a search that did not settle, though all the others pass", () => {
    assert.equal(exitFor(tally({ holds: 18, unsettled: 1 })), 3);
  });

  test("a change outranks a search that did not settle", () => {
    for (const change of ["newFails", "nowHold", "mutantsHold"] as const) {
      assert.equal(
        exitFor(tally({ [change]: 1, unsettled: 4 })),
        EXIT.changed,
        change,
      );
    }
  });
});

describe("a run that named a property and checked nothing", () => {
  test("says no model declares the property, so the run cannot pass for it", () => {
    assert.equal(
      nothingChecked({ property: "freshReadAfterAks" }, 0),
      "[spec] NOTHING WAS CHECKED: no model declares a property named freshReadAfterAks. Each model's properties are the ltl claims in its file under spec/.",
    );
  });

  test("names the model when the run was for one model alone", () => {
    assert.equal(
      nothingChecked({ model: "cache", property: "oneFollower" }, 0),
      "[spec] NOTHING WAS CHECKED: the model cache declares no property named oneFollower. Each model's properties are the ltl claims in its file under spec/.",
    );
  });

  test("says nothing of a run that made a check, or that named no property", () => {
    assert.equal(nothingChecked({ property: "oneRead" }, 1), null);
    assert.equal(nothingChecked({ model: "cache" }, 0), null);
    assert.equal(nothingChecked({}, 0), null);
  });
});

describe("the RAM one search may use", () => {
  test("is half the machine's RAM, under a cap far above it", () => {
    assert.equal(MEMORY_SHARE, 0.5);
    const { memoryCapMb } = loadSpinSettings(
      overriding("spin.json", { memoryCapGb: 512 }),
    );
    assert.equal(memoryBudgetMb(16 * GB, memoryCapMb), 8 * 1024);
    assert.equal(memoryBudgetMb(2 * GB, memoryCapMb), 1024);
    assert.equal(memoryBudgetMb(1000 * GB, memoryCapMb), 500 * 1024);
  });

  test("is never more than the configured cap", () => {
    const { memoryCapMb } = loadSpinSettings(
      overriding("spin.json", { memoryCapGb: 8 }),
    );
    assert.equal(memoryCapMb, 8 * 1024);
    assert.equal(memoryBudgetMb(64 * GB, memoryCapMb), 8 * 1024);
    assert.equal(memoryBudgetMb(16 * GB, memoryCapMb), 8 * 1024);
    assert.equal(memoryBudgetMb(12 * GB, memoryCapMb), 6 * 1024);
  });

  test("the shipped cap bounds a machine with more than twice as much", () => {
    const { memoryCapMb } = loadSpinSettings(shipped);
    const capBytes = memoryCapMb * 1024 * 1024;
    assert.equal(memoryBudgetMb(4 * capBytes, memoryCapMb), memoryCapMb);
    assert.equal(memoryBudgetMb(2 * capBytes, memoryCapMb), memoryCapMb);
    assert.equal(memoryBudgetMb(capBytes, memoryCapMb), memoryCapMb / 2);
  });

  test("is a whole number of megabytes, rounded down", () => {
    const mb = 1024 * 1024;
    assert.equal(memoryBudgetMb(7 * mb, 100), 3);
    assert.equal(memoryBudgetMb(3 * mb + 1, 100), 1);
  });

  test("each configuration's own limit is a whole number of megabytes", () => {
    for (const model of MODELS) {
      for (const run of model.runs) {
        assert.ok(
          Number.isInteger(run.memoryMb) && run.memoryMb > 0,
          `${model.name} (${run.name})`,
        );
      }
    }
  });
});

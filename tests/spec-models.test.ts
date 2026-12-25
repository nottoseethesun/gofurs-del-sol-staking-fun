/**
 * Tests that hold the tables of `npm run spec` to the Spin models under
 * `spec/`, read as text: the models and their configurations
 * (`scripts/spec/runs.ts`), the mutants (`scripts/spec/mutants.ts`),
 * and the plain words the summary has for each property
 * (`scripts/spec/summary.ts`). A table that names a model, a flag or a
 * property the models lack would check nothing, and pass. No test
 * starts Spin.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  MUTANTS,
  WITHOUT_MUTANT,
  type Mutant,
} from "../scripts/spec/mutants.ts";
import { MODELS, modelNamed } from "../scripts/spec/runs.ts";
import {
  HOLDS,
  MAX_WORDS,
  RACES,
  summaryOf,
  wordCount,
  type Outcome,
  type SearchRecord,
} from "../scripts/spec/summary.ts";
import {
  GATE_CLAIM,
  claimsOf,
  isInvariant,
  propertiesOf,
} from "../scripts/spec/verdict.ts";
import {
  folderNames,
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** A model file's ending. */
const MODEL_FILE = /\.pml$/;

/**
 * Reads a model's text.
 *
 * @param model - The model's name.
 * @returns The text of its file under `spec/`.
 */
function textOf(model: string): string {
  return repositoryText(`spec/${model}.pml`);
}

/**
 * Finds the macros a model lets a `-D` flag set: each is defined only
 * when no flag defined it.
 *
 * @param text - The model's text.
 * @returns Each such macro's default, by its name.
 */
function settable(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of text.matchAll(
    /^#ifndef (\w+)\n#define (\w+)\s+(\w+)/gm,
  )) {
    const [, guarded, defined, value] = match;
    if (guarded !== undefined && guarded === defined && value !== undefined) {
      found.set(guarded, value);
    }
  }
  return found;
}

/**
 * Counts how often a model's text uses a name.
 *
 * @param text - The model's text.
 * @param name - The name, a whole word.
 * @returns How many times it stands in the text.
 */
function uses(text: string, name: string): number {
  return (text.match(/\w+/g) ?? []).filter((word) => word === name).length;
}

/**
 * Lists every mutant with its model.
 *
 * @returns Each model's name with one of its mutants.
 */
function everyMutant(): Array<readonly [string, Mutant]> {
  return MODELS.flatMap((model) =>
    model.mutants.map((mutant) => [model.name, mutant] as const),
  );
}

describe("the models the checks list", () => {
  test("are the model files under spec/, each one and no other", () => {
    const files = folderNames("spec")
      .filter((name) => MODEL_FILE.test(name))
      .map((name) => name.replace(MODEL_FILE, ""));
    assert.deepEqual(MODELS.map((model) => model.name).sort(), files.sort());
  });

  test("are each found by name, and listed once", () => {
    for (const model of MODELS) {
      assert.equal(modelNamed(model.name), model);
    }
    assert.equal(
      new Set(MODELS.map((model) => model.name)).size,
      MODELS.length,
    );
  });

  test("each declare properties, every one an invariant: what a search without cycle checks settles", () => {
    for (const model of MODELS) {
      const claims = claimsOf(textOf(model.name));
      assert.ok(claims.length > 0, `${model.name} declares no property`);
      for (const claim of claims) {
        assert.ok(
          isInvariant(claim),
          `${model.name}'s ${claim.name} is not [] p: ${claim.formula}`,
        );
      }
    }
  });

  test("declare no property twice, and none under the joined property's name", () => {
    for (const model of MODELS) {
      const properties = propertiesOf(textOf(model.name));
      assert.equal(new Set(properties).size, properties.length, model.name);
      assert.ok(!properties.includes(GATE_CLAIM), model.name);
    }
  });
});

describe("each model's configurations", () => {
  test("begin with the current design: the model's own defaults, no flag set", () => {
    for (const model of MODELS) {
      assert.equal(model.runs[0]?.name, "current design", model.name);
      assert.deepEqual(model.runs[0]?.flags, [], model.name);
    }
  });

  test("are named apart, so each log line and outcome names one", () => {
    for (const model of MODELS) {
      const names = model.runs.map((run) => run.name);
      assert.equal(new Set(names).size, names.length, model.name);
    }
  });

  test("set only macros their model lets a flag set", () => {
    for (const model of MODELS) {
      const macros = settable(textOf(model.name));
      for (const flag of model.runs.flatMap((run) => run.flags)) {
        const name = /^-D(\w+)=\w+$/.exec(flag)?.[1] ?? "";
        assert.ok(macros.has(name), `${model.name}: ${flag} sets nothing`);
      }
    }
  });

  test("list as known failures only properties their model declares", () => {
    for (const model of MODELS) {
      const properties = propertiesOf(textOf(model.name));
      for (const known of model.runs.flatMap((run) => run.knownFailures)) {
        assert.ok(
          properties.includes(known),
          `${model.name} declares no property ${known}`,
        );
      }
    }
  });
});

describe("the mutants", () => {
  test("are listed for the models, each model's under its name", () => {
    assert.deepEqual(
      Object.keys(MUTANTS).sort(),
      MODELS.map((model) => model.name).sort(),
    );
    const listed: Readonly<Record<string, ReadonlyArray<Mutant>>> = MUTANTS;
    for (const model of MODELS) {
      assert.equal(model.mutants, listed[model.name]);
    }
  });

  test("each name -D flags their model's text really has, set off its default", () => {
    for (const [model, mutant] of everyMutant()) {
      const text = textOf(model);
      const macros = settable(text);
      for (const flag of mutant.flags) {
        const [, name = "", value = ""] = /^-D(\w+)=(\w+)$/.exec(flag) ?? [];
        assert.notEqual(name, "", `${model}: ${flag} is not -DNAME=value`);
        assert.ok(
          macros.has(name),
          `spec/${model}.pml has no #ifndef ${name}: ${flag} changes nothing`,
        );
        assert.notEqual(
          macros.get(name),
          value,
          `${model}: ${flag} is the model's default, so it switches nothing off`,
        );
        assert.ok(
          uses(text, name) > 2,
          `spec/${model}.pml defines ${name} and never reads it`,
        );
      }
    }
  });

  test("each switch off a rule of their own", () => {
    for (const model of MODELS) {
      const rules = model.mutants.map((mutant) => mutant.flags[0]);
      assert.equal(new Set(rules).size, rules.length, model.name);
    }
  });

  test("each must break properties their model declares, and at least one", () => {
    for (const [model, mutant] of everyMutant()) {
      const properties = propertiesOf(textOf(model));
      assert.ok(mutant.breaks.length > 0, `${model} ${mutant.flags[0]}`);
      assert.equal(new Set(mutant.breaks).size, mutant.breaks.length);
      for (const property of mutant.breaks) {
        assert.ok(
          properties.includes(property),
          `${model} ${mutant.flags[0]}: no property ${property}`,
        );
      }
    }
  });

  test("leave no property unguarded, but those listed as having no mutant yet", () => {
    const without: Readonly<Record<string, ReadonlyArray<string>>> =
      WITHOUT_MUTANT;
    for (const model of MODELS) {
      const broken = new Set(model.mutants.flatMap((mutant) => mutant.breaks));
      const unguarded = without[model.name] ?? [];
      for (const property of propertiesOf(textOf(model.name))) {
        assert.notEqual(
          broken.has(property),
          unguarded.includes(property),
          `${model.name}'s ${property}: broken by a mutant, or listed as having none, and not both`,
        );
      }
    }
    for (const model of Object.keys(without)) {
      assert.notEqual(modelNamed(model), undefined, model);
    }
  });
});

describe("the summary's plain words", () => {
  /**
   * Lists every property of every model.
   *
   * @returns Each property's name, once.
   */
  function everyProperty(): Set<string> {
    return new Set(MODELS.flatMap((model) => propertiesOf(textOf(model.name))));
  }

  test("say what holds, and what goes wrong, for every property", () => {
    for (const property of everyProperty()) {
      assert.notEqual(HOLDS[property], undefined, `what holds: ${property}`);
      assert.notEqual(RACES[property], undefined, `the race: ${property}`);
    }
  });

  test("are for properties the models declare, and for no other", () => {
    const every = everyProperty();
    for (const property of [...Object.keys(HOLDS), ...Object.keys(RACES)]) {
      assert.ok(every.has(property), `no model declares ${property}`);
    }
  });

  test("read as part of a list where a property holds, and as sentences where it fails", () => {
    for (const [property, words] of Object.entries(HOLDS)) {
      assert.match(words, /^[a-z].*[^.\s]$/s, `what holds: ${property}`);
    }
    for (const [property, words] of Object.entries(RACES)) {
      assert.match(words, /^["A-Z].*\.$/s, `the race: ${property}`);
    }
  });

  test("send the reader to a file that is there", () => {
    assert.ok(
      repositoryList().includes("spec/README.md"),
      "the summary ends: Details: spec/README.md.",
    );
  });
});

describe("the summary of a run in which every model checks out", () => {
  /**
   * The outcomes and searches of such a run: each mutant breaks what it
   * must, each known failure fails, and every other property holds.
   *
   * @returns The run's outcomes and searches.
   */
  function fullRun(): {
    readonly outcomes: Array<Outcome>;
    readonly searches: Array<SearchRecord>;
  } {
    const outcomes: Array<Outcome> = [];
    const searches: Array<SearchRecord> = [];
    const searchOf = (
      at: Pick<SearchRecord, "model" | "run" | "claim" | "mutant">,
      states: number,
    ): SearchRecord => ({
      ...at,
      kind: at.mutant ? "fails" : "holds",
      measures: {
        states,
        depth: 352,
        memoryMb: 3_900.4,
        reduced: true,
        warnings: [],
      },
      seconds: 389.4,
    });
    for (const model of MODELS) {
      for (const mutant of model.mutants) {
        const run = mutant.flags.join(" ");
        for (const property of mutant.breaks) {
          const at = { model: model.name, run, mutant: true };
          outcomes.push({ ...at, property, kind: "mutantFails" });
          searches.push(searchOf({ ...at, claim: property }, 30));
        }
      }
      for (const run of model.runs) {
        const at = { model: model.name, run: run.name };
        for (const property of propertiesOf(textOf(model.name))) {
          const known = run.knownFailures.includes(property);
          outcomes.push({
            ...at,
            property,
            kind: known ? "knownFails" : "holds",
          });
        }
        searches.push(
          searchOf({ ...at, claim: GATE_CLAIM, mutant: false }, 155_204_180),
        );
      }
    }
    return { outcomes, searches };
  }

  /** When and how the run ended. */
  const facts = {
    ended: new Date("2026-12-25T21:40:00Z"),
    seconds: 1_260,
    budgetMb: 32 * 1024,
    stopped: false,
  };

  test("fits its word limit with nothing cut: every search and every known race in full", () => {
    const { outcomes, searches } = fullRun();
    const paragraphs = summaryOf(outcomes, facts, searches);
    const all = paragraphs.join(" ");
    assert.ok(wordCount(all) <= MAX_WORDS, `${wordCount(all)} words`);
    assert.match(all, /Everything is as expected\./);
    assert.match(all, /The searches: /);
    assert.doesNotMatch(all, /The largest search: |more known races?: /);
    for (const run of MODELS.flatMap((model) => model.runs)) {
      for (const known of run.knownFailures) {
        assert.ok(
          paragraphs.includes(RACES[known] ?? "no words"),
          `${known}'s race is cut from the summary: shorten the races`,
        );
      }
    }
    assert.equal(paragraphs.at(-1), "Details: spec/README.md.");
  });

  test("says how many rules were switched off, and how many properties that broke", () => {
    const { outcomes, searches } = fullRun();
    const all = summaryOf(outcomes, facts, searches).join(" ");
    const rules = everyMutant().length;
    const broken = everyMutant().reduce(
      (sum, [, mutant]) => sum + mutant.breaks.length,
      0,
    );
    assert.ok(
      all.includes(
        `Each of the ${rules} design rules, switched off, broke what it ` +
          `guards: ${broken} properties failed, as they must, in searches ` +
          "of at most 30 states.",
      ),
      all,
    );
  });
});

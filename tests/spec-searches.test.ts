/**
 * Tests of what the summary of `npm run spec` says of the searches
 * themselves (`scripts/spec/summary-searches.ts`): each configuration's
 * search in full, how the searches were made, the largest search alone
 * when all of them would pass the summary's word limit, and the mutants
 * in brief, with the properties no mutant checks yet.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  count,
  mutantsInBrief,
  searchesInBrief,
  searchesInFull,
} from "../scripts/spec/summary-searches.ts";
import {
  MAX_WORDS,
  summaryOf,
  wordCount,
  type Outcome,
  type RunFacts,
  type SearchRecord,
} from "../scripts/spec/summary.ts";
import { GATE_CLAIM } from "../scripts/spec/verdict.ts";

/** A run's facts, for its summary. */
const FACTS: RunFacts = {
  ended: new Date("2026-12-25T12:00:00Z"),
  seconds: 5,
  budgetMb: 32 * 1024,
  stopped: false,
};

/** What the summary says when every search was reduced and none warned. */
const AS_USUAL =
  "Partial order reduction was on in every search. No search warned of " +
  "anything unexpected.";

/**
 * One search of the toy model, as the summary takes it.
 *
 * @param run - The configuration's name, or a mutant's flags.
 * @param states - The states it stored.
 * @param extra - What differs from a configuration's search that holds.
 * @returns The search.
 */
function record(
  run: string,
  states: number,
  extra: {
    readonly mutant?: boolean;
    readonly reduced?: boolean;
    readonly warnings?: ReadonlyArray<string>;
    readonly model?: string;
  } = {},
): SearchRecord {
  const mutant = extra.mutant ?? false;
  return {
    model: extra.model ?? "toy",
    run,
    claim: GATE_CLAIM,
    mutant,
    kind: mutant ? "fails" : "holds",
    measures: {
      states,
      depth: 9,
      memoryMb: 144.2,
      reduced: extra.reduced ?? true,
      warnings: extra.warnings ?? [],
    },
    seconds: 0.4,
  };
}

/**
 * One property's outcome in the toy model.
 *
 * @param run - The configuration's name, or a mutant's flags.
 * @param property - The property.
 * @param kind - How its checks ended.
 * @returns The outcome, marked as a mutant's when its kind is one.
 */
function result(run: string, property: string, kind: Outcome["kind"]): Outcome {
  const mutant = kind === "mutantFails" || kind === "mutantHolds";
  return {
    model: "toy",
    run,
    property,
    kind,
    ...(mutant ? { mutant: true } : {}),
  };
}

describe("counting in words", () => {
  test("uses the noun for one, and the other for more, or none", () => {
    assert.equal(
      count(1, "configuration", "configurations"),
      "1 configuration",
    );
    assert.equal(
      count(3, "configuration", "configurations"),
      "3 configurations",
    );
    assert.equal(count(0, "property", "properties"), "0 properties");
  });
});

describe("each configuration's search, in full", () => {
  test("gives its states, depth, RAM and time, then how the searches were made", () => {
    assert.equal(
      searchesInFull([record("current design", 120)]),
      "The searches: toy (current design): 120 states, depth 9, 144 MB, " +
        `0.4 s. ${AS_USUAL}`,
    );
  });

  test("gives one search for each configuration, in the order run", () => {
    assert.equal(
      searchesInFull([
        record("current design", 387_360_960),
        record("three requests", 1_119),
        record("current design", 92, { model: "other" }),
      ]),
      "The searches: toy (current design): 387,360,960 states, depth 9, " +
        "144 MB, 0.4 s; toy (three requests): 1,119 states, depth 9, 144 " +
        `MB, 0.4 s; other (current design): 92 states, depth 9, 144 MB, 0.4 s. ${AS_USUAL}`,
    );
  });

  test("gives a configuration's largest search, when it made several", () => {
    const text = searchesInFull([
      record("current design", 30),
      record("current design", 120),
      record("current design", 45),
    ]);
    assert.match(text, /^The searches: toy \(current design\): 120 states, /);
    assert.doesNotMatch(text, /\b(?:30|45) states/);
  });

  test("leaves the mutants' searches out", () => {
    assert.equal(
      searchesInFull([
        record("-DRULE=0", 500, { mutant: true }),
        record("current design", 120),
      ]),
      "The searches: toy (current design): 120 states, depth 9, 144 MB, " +
        `0.4 s. ${AS_USUAL}`,
    );
  });

  test("is nothing when no configuration was searched", () => {
    assert.equal(searchesInFull([]), "");
    assert.equal(
      searchesInFull([record("-DRULE=0", 30, { mutant: true })]),
      "",
    );
  });
});

describe("how the searches were made", () => {
  test("names each search without partial order reduction, a mutant's too", () => {
    const text = searchesInFull([
      record("-DRULE=0", 30, { mutant: true, reduced: false }),
      record("current design", 120),
      record("three requests", 130, { reduced: false }),
      record("three requests", 20, { reduced: false }),
    ]);
    assert.ok(
      text.endsWith(
        "Partial order reduction was OFF in toy (-DRULE=0), toy (three " +
          "requests). No search warned of anything unexpected.",
      ),
      text,
    );
  });

  test("names each search pan warned in, and sends the reader to the log", () => {
    const text = searchesInFull([
      record("current design", 120, { warnings: ["warning: one"] }),
      record("three requests", 130),
    ]);
    assert.ok(
      text.endsWith(
        "Partial order reduction was on in every search. pan WARNED in toy " +
          "(current design): the log gives each warning.",
      ),
      text,
    );
  });
});

describe("the largest search alone", () => {
  test("is the configuration that stored the most states", () => {
    assert.equal(
      searchesInBrief([
        record("current design", 120),
        record("three requests", 1_119),
        record("-DRULE=0", 9_000, { mutant: true }),
        record("two requests", 45),
      ]),
      "The largest search: toy (three requests): 1,119 states, depth 9, " +
        `144 MB, 0.4 s; the log gives every search. ${AS_USUAL}`,
    );
  });

  test("still says how every search was made", () => {
    const text = searchesInBrief([
      record("current design", 120, { reduced: false }),
      record("three requests", 1_119, { warnings: ["warning: one"] }),
    ]);
    assert.ok(
      text.endsWith(
        "the log gives every search. Partial order reduction was OFF in " +
          "toy (current design). pan WARNED in toy (three requests): the " +
          "log gives each warning.",
      ),
      text,
    );
  });

  test("is nothing when no configuration was searched", () => {
    assert.equal(searchesInBrief([]), "");
    assert.equal(
      searchesInBrief([record("-DRULE=0", 30, { mutant: true })]),
      "",
    );
  });
});

describe("the mutants, in brief", () => {
  test("one rule that broke the one property it guards", () => {
    assert.equal(
      mutantsInBrief(
        [result("-DRULE=0", "first", "mutantFails")],
        [record("-DRULE=0", 30, { mutant: true })],
      ),
      "The one design rule checked, switched off, broke what it guards: 1 " +
        "property failed, as it must, in searches of at most 30 states.",
    );
  });

  test("several rules that each broke what they guard, by their largest search", () => {
    assert.equal(
      mutantsInBrief(
        [
          result("-DRULE=0", "first", "mutantFails"),
          result("-DOTHER=0 -DN=2", "first", "mutantFails"),
          result("-DOTHER=0 -DN=2", "second", "mutantFails"),
        ],
        [
          record("-DRULE=0", 30, { mutant: true }),
          record("-DOTHER=0 -DN=2", 1_045, { mutant: true }),
          record("-DOTHER=0 -DN=2", 12, { mutant: true }),
          record("current design", 90_000),
        ],
      ),
      "Each of the 2 design rules, switched off, broke what it guards: 3 " +
        "properties failed, as they must, in searches of at most 1,045 " +
        "states.",
    );
  });

  test("a rule that left a property holding: how many broke, the others named above", () => {
    assert.equal(
      mutantsInBrief(
        [
          result("-DRULE=0", "first", "mutantHolds"),
          result("-DOTHER=0 -DN=2", "first", "mutantFails"),
          result("-DOTHER=0 -DN=2", "second", "mutantFails"),
        ],
        [],
      ),
      "With 2 design rules switched off, 2 of the 3 properties they guard " +
        "failed, as they must; the others are named above.",
    );
  });

  test("a mutant's search that did not settle is not counted as broken", () => {
    const text = mutantsInBrief(
      [
        result("-DRULE=0", "first", "mutantFails"),
        { ...result("-DOTHER=0", "second", "unsettled"), mutant: true },
      ],
      [],
    );
    assert.match(text, /^With 2 design rules switched off, 1 of the 2 /);
  });

  test("says how many properties no mutant checks yet", () => {
    const outcomes = [
      result("-DRULE=0", "first", "mutantFails"),
      result("current design", "first", "holds"),
      result("current design", "second", "holds"),
      result("three requests", "second", "holds"),
    ];
    assert.ok(
      mutantsInBrief(outcomes, []).endsWith(
        "states. No mutant checks 1 property yet: no rule guarding it can " +
          "be switched off.",
      ),
    );
    assert.ok(
      mutantsInBrief(
        [...outcomes, result("current design", "third", "holds")],
        [],
      ).endsWith(
        "states. No mutant checks 2 properties yet: no rule guarding them " +
          "can be switched off.",
      ),
    );
  });

  test("a mutant in one model does not guard a property of that name in another", () => {
    const text = mutantsInBrief(
      [
        result("-DRULE=0", "first", "mutantFails"),
        result("current design", "first", "holds"),
        { ...result("current design", "first", "holds"), model: "other" },
      ],
      [],
    );
    assert.match(text, /No mutant checks 1 property yet/);
  });

  test("is nothing when no mutant was checked", () => {
    assert.equal(
      mutantsInBrief([result("current design", "first", "holds")], []),
      "",
    );
  });
});

describe("the searches in a run's summary", () => {
  test("stand after what holds, the mutants after them", () => {
    const paragraphs = summaryOf(
      [
        result("-DRULE=0", "first", "mutantFails"),
        result("current design", "first", "holds"),
        result("current design", "second", "holds"),
      ],
      FACTS,
      [record("-DRULE=0", 30, { mutant: true }), record("current design", 120)],
    );
    assert.deepEqual(paragraphs.slice(1), [
      "What holds: first; and second.",
      "The searches: toy (current design): 120 states, depth 9, 144 MB, " +
        `0.4 s. ${AS_USUAL}`,
      "The one design rule checked, switched off, broke what it guards: 1 " +
        "property failed, as it must, in searches of at most 30 states. No " +
        "mutant checks 1 property yet: no rule guarding it can be switched " +
        "off.",
      "Details: spec/README.md.",
    ]);
    assert.match(
      paragraphs[0] ?? "",
      /: 3 checks of 2 properties, in 1 configuration of 1 model, in 5 s, /,
    );
  });

  test("give way to the largest search alone when all of them would pass the word limit", () => {
    const runs = Array.from({ length: 120 }, (_, n) => `configuration ${n}`);
    const outcomes = runs.map((run) => result(run, "first", "holds"));
    const searches = runs.map((run, n) => record(run, 1_000 + n));
    assert.ok(wordCount(searchesInFull(searches)) > MAX_WORDS);
    const text = summaryOf(outcomes, FACTS, searches).join(" ");
    assert.ok(wordCount(text) <= MAX_WORDS, `${wordCount(text)} words`);
    assert.ok(
      text.includes(
        "The largest search: toy (configuration 119): 1,119 states, depth " +
          "9, 144 MB, 0.4 s; the log gives every search.",
      ),
      text,
    );
    assert.ok(!text.includes("The searches:"));
    assert.match(text, /What holds: first\./);
  });
});

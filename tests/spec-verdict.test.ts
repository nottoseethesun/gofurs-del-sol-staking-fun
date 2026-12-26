/**
 * Tests of how `npm run spec` reads a model and pan's reports
 * (`scripts/spec/verdict.ts`). pan is the verifier Spin builds from a
 * model. The tests cover the properties a model's text declares, which
 * of them a search without cycle checks settles, and how the ones
 * expected to hold are joined into one. They cover each verdict a
 * report gives. A search that ran out of memory or depth, or gave no
 * result, is never read as a pass. They also cover a search's size, and
 * the warnings a report carries beside the one every search gives.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  EXPECTED_WARNING,
  GATE_CLAIM,
  claimsOf,
  isInvariant,
  joinedClaim,
  measuresOf,
  propertiesOf,
  verdictOf,
} from "../scripts/spec/verdict.ts";
import {
  FAILS,
  HOLDS,
  OUT_OF_MEMORY,
  TOO_DEEP,
  TOY_TEXT,
} from "./helpers/spec-fakes.ts";

describe("the properties a model declares", () => {
  test("each line that declares one is read, with its formula, in order", () => {
    assert.deepEqual(claimsOf(TOY_TEXT), [
      { name: "first", formula: "[] !bad" },
      { name: "second", formula: "[] !worse" },
    ]);
    assert.deepEqual(propertiesOf(TOY_TEXT), ["first", "second"]);
  });

  test("the spaces that line the declarations up are left out", () => {
    const model = "ltl oneRead               { [] !twoReads }   \n";
    assert.deepEqual(claimsOf(model), [
      { name: "oneRead", formula: "[] !twoReads" },
    ]);
  });

  test("a model that declares none has no properties", () => {
    assert.deepEqual(claimsOf("init { skip }"), []);
    assert.deepEqual(propertiesOf("init { skip }"), []);
  });
});

describe("an invariant", () => {
  test("is always p, with no other temporal operator in p", () => {
    for (const formula of [
      "[] !bad",
      "[] (a || b)",
      "[] (finished < GUESSES + 1 || checking == 0)",
      "[] (!quiet || held[FIRST] == held[SECOND])",
      "[]!bad",
    ]) {
      assert.equal(isInvariant({ name: "p", formula }), true, formula);
    }
  });

  test("is no formula with eventually, until, next, or a second always", () => {
    for (const formula of [
      "<> done",
      "[] (asked -> <> answered)",
      "[] (a U b)",
      "[] (a W b)",
      "[] (a V b)",
      "[] X p",
      "[] [] p",
      "!bad",
    ]) {
      assert.equal(isInvariant({ name: "p", formula }), false, formula);
    }
  });
});

describe("the properties expected to hold, joined into one", () => {
  test("invariants join under one always", () => {
    assert.equal(
      joinedClaim(claimsOf(TOY_TEXT)),
      `ltl ${GATE_CLAIM} { [] ((!bad) && (!worse)) }`,
    );
  });

  test("any other formulas are joined as they are", () => {
    assert.equal(
      joinedClaim([
        { name: "a", formula: "[] !bad" },
        { name: "b", formula: "<> done" },
      ]),
      `ltl ${GATE_CLAIM} { ([] !bad) && (<> done) }`,
    );
  });

  test("the joined property's name is none a model would use", () => {
    assert.equal(GATE_CLAIM, "allExpectedToHold");
    assert.deepEqual(propertiesOf(joinedClaim(claimsOf(TOY_TEXT))), [
      GATE_CLAIM,
    ]);
  });
});

describe("a search's verdict", () => {
  test("no error, in a search that finished, holds", () => {
    assert.deepEqual(verdictOf(HOLDS), { kind: "holds", states: 120 });
  });

  test("an error fails, though the search stopped there", () => {
    assert.deepEqual(verdictOf(FAILS), { kind: "fails", states: 30 });
  });

  test("no error, in a search that ran out of memory, is not a pass", () => {
    assert.deepEqual(verdictOf(OUT_OF_MEMORY), {
      kind: "unfinished",
      states: 135_000_000,
      why: "it ran out of memory",
    });
  });

  test("no error, in a search cut off by its depth limit, is not a pass", () => {
    assert.deepEqual(verdictOf(TOO_DEEP), {
      kind: "unfinished",
      states: 400_000,
      why: "it reached its depth limit",
    });
  });

  test("no error, in a search pan did not complete, is not a pass", () => {
    const report = [
      "Warning: Search not completed",
      "State-vector 20 byte, depth reached 7, errors: 0",
      "       12 states, stored",
    ].join("\n");
    assert.deepEqual(verdictOf(report), {
      kind: "unfinished",
      states: 12,
      why: "the search did not finish",
    });
  });

  test("a report with no result is not a pass", () => {
    assert.deepEqual(verdictOf("Segmentation fault\n"), {
      kind: "unfinished",
      states: 0,
      why: "pan reported no result",
    });
    assert.equal(verdictOf("").kind, "unfinished");
  });

  test("an error found before the memory ran out still fails", () => {
    const report = OUT_OF_MEMORY.replace("errors: 0", "errors: 2");
    assert.deepEqual(verdictOf(report), {
      kind: "fails",
      states: 135_000_000,
    });
  });
});

describe("a search's size", () => {
  test("is the states, depth and RAM a report gives, and its reduction", () => {
    assert.deepEqual(measuresOf(HOLDS), {
      states: 120,
      depth: 5,
      memoryMb: 144.217,
      reduced: true,
      warnings: [],
    });
  });

  test("the warning every search gives is expected, and is left out", () => {
    assert.equal(
      EXPECTED_WARNING,
      "warning: never claim + accept labels requires -a flag to fully verify",
    );
    assert.ok(HOLDS.split("\n").includes(EXPECTED_WARNING));
    assert.deepEqual(measuresOf(HOLDS).warnings, []);
  });

  test("the warning a stopped search gives is left out too: its verdict says it", () => {
    assert.ok(FAILS.includes("Warning: Search not completed"));
    assert.deepEqual(measuresOf(FAILS), {
      states: 30,
      depth: 9,
      memoryMb: 144.217,
      reduced: true,
      warnings: [],
    });
  });

  test("any other warning is named, in either letter case", () => {
    const stutter =
      "warning: for p.o. reduction to be valid the never claim must be " +
      "stutter-invariant";
    const report = [
      EXPECTED_WARNING,
      `  ${stutter}`,
      "Warning: something else",
      "no warning: this line only mentions one",
      "State-vector 48 byte, depth reached 9, errors: 0",
      "       30 states, stored",
    ].join("\n");
    assert.deepEqual(measuresOf(report).warnings, [
      stutter,
      "Warning: something else",
    ]);
  });

  test("a search without partial order reduction is told apart", () => {
    const report = HOLDS.replace("\t+ Partial Order Reduction\n", "");
    assert.equal(measuresOf(report).reduced, false);
  });

  test("a count pan writes with an exponent is read as a whole number", () => {
    assert.equal(measuresOf(OUT_OF_MEMORY).states, 135_000_000);
    assert.equal(measuresOf(OUT_OF_MEMORY).memoryMb, 99.905);
  });

  test("a report that gives no size reads as none", () => {
    assert.deepEqual(measuresOf("Segmentation fault\n"), {
      states: 0,
      depth: 0,
      memoryMb: 0,
      reduced: false,
      warnings: [],
    });
  });
});

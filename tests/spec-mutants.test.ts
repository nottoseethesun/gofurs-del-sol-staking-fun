/**
 * Tests of the mutant checks of `npm run spec`
 * (`scripts/spec/check-mutants.ts`). A mutant is a model with one
 * design rule switched off. It must break each property that rule
 * guards. One that leaves a property holding is a rule nothing checks:
 * the model can no longer see the race the rule closes. The tests cover
 * each way a mutant's search ends, the verifier built for it, the trail
 * kept for a property asked for by name, a stop, and that a model's
 * mutants are checked before its configurations. Spin, the C compiler
 * and pan are fakes (`helpers/spec-fakes.ts`): no test starts Spin.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkModels, tallyOf } from "../scripts/spec/check.ts";
import { checkMutants } from "../scripts/spec/check-mutants.ts";
import { EXIT, exitFor } from "../scripts/spec/cli.ts";
import { MUTANT_MEMORY_MB, type Mutant } from "../scripts/spec/mutants.ts";
import type { Model } from "../scripts/spec/runs.ts";
import type { SearchRecord } from "../scripts/spec/summary.ts";
import { GATE_CLAIM } from "../scripts/spec/verdict.ts";
import {
  FAILS,
  HOLDS,
  MADE_IN,
  OUT_OF_MEMORY,
  SPEC_DIR,
  TOY_TEXT,
  builds,
  fakes,
  searched,
  tally,
  toy,
} from "./helpers/spec-fakes.ts";

/** The folder the fakes make for the first verifier of the toy model. */
const FOLDER = `${MADE_IN}/gofurs-spec-toy-1`;

/** The RAM budget of a machine with plenty, in MB. */
const PLENTY = { budgetMb: 4096 };

/** One rule switched off, which guards one property. */
const RULE: Mutant = { flags: ["-DRULE=0"], breaks: ["first"] };

/** Another rule switched off at a smaller size, which guards two. */
const OTHER: Mutant = {
  flags: ["-DOTHER=0", "-DN=2"],
  breaks: ["first", "second"],
};

/** The size of the search in the sample report of one that holds. */
const HELD = "120 states, depth 5, 144 MB, 0 s, partial order reduction on";

/** The size of the search in the sample report of one that fails. */
const FAILED = "30 states, depth 9, 144 MB, 0 s, partial order reduction on";

/**
 * The toy model with mutants.
 *
 * @param mutants - Its design rules, each switched off.
 * @returns The model.
 */
function guarded(...mutants: Array<Mutant>): Model {
  return { ...toy(), mutants };
}

describe("a mutant that breaks what its rule guards", () => {
  test("is built from the model as it is, with the rule's flag and no other", async () => {
    const { deps, seen } = fakes({ first: FAILS });
    await checkMutants(deps, guarded(RULE), PLENTY, []);
    assert.deepEqual(seen.read, [`${SPEC_DIR}/toy.pml`]);
    assert.deepEqual([...seen.written], [[`${FOLDER}/toy.pml`, TOY_TEXT]]);
    assert.deepEqual(seen.ran, [
      {
        program: "spin",
        args: ["-a", "-DRULE=0", `${FOLDER}/toy.pml`],
        cwd: FOLDER,
      },
      {
        program: "gcc",
        args: [
          "-O2",
          "-DSAFETY",
          "-DCOLLAPSE",
          `-DMEMLIM=${MUTANT_MEMORY_MB}`,
          "-o",
          "pan",
          "pan.c",
        ],
        cwd: FOLDER,
      },
      {
        program: "../pan",
        args: ["-m300000", "-N", "first"],
        cwd: `${FOLDER}/first`,
      },
    ]);
  });

  test("passes: the property fails, as it must", async () => {
    const { deps, seen } = fakes({ first: FAILS });
    const searches: Array<SearchRecord> = [];
    const outcomes = await checkMutants(deps, guarded(RULE), PLENTY, searches);
    assert.deepEqual(outcomes, [
      {
        model: "toy",
        run: "-DRULE=0",
        property: "first",
        kind: "mutantFails",
        mutant: true,
      },
    ]);
    assert.deepEqual(seen.log, [
      "[spec] toy (-DRULE=0): first fails, as it must with this rule " +
        `switched off, after ${FAILED}`,
    ]);
    assert.deepEqual(tallyOf(outcomes), tally({ mutantsFail: 1 }));
    assert.equal(exitFor(tallyOf(outcomes)), EXIT.ok);
    assert.deepEqual(seen.removed, [FOLDER]);
    assert.deepEqual(
      searches.map((each) => [each.run, each.claim, each.mutant, each.kind]),
      [["-DRULE=0", "first", true, "fails"]],
    );
  });

  test("has each property it guards searched alone, in its one verifier", async () => {
    const { deps, seen } = fakes({ first: FAILS, second: FAILS });
    const outcomes = await checkMutants(deps, guarded(OTHER), PLENTY, []);
    assert.deepEqual(searched(seen), ["first", "second"]);
    assert.deepEqual(
      builds(seen, "spin").map((each) => each.args),
      [["-a", "-DOTHER=0", "-DN=2", `${FOLDER}/toy.pml`]],
    );
    assert.deepEqual(
      outcomes.map((each) => [each.run, each.property, each.kind]),
      [
        ["-DOTHER=0 -DN=2", "first", "mutantFails"],
        ["-DOTHER=0 -DN=2", "second", "mutantFails"],
      ],
    );
    assert.match(
      seen.log[1] ?? "",
      /^\[spec\] toy \(-DOTHER=0 -DN=2\): second fails, /,
    );
  });
});

describe("a mutant that passes", () => {
  test("is reported as a rule nothing checks, and the run exits 2", async () => {
    const { deps, seen } = fakes({ first: HOLDS });
    const outcomes = await checkMutants(deps, guarded(RULE), PLENTY, []);
    assert.deepEqual(outcomes, [
      {
        model: "toy",
        run: "-DRULE=0",
        property: "first",
        kind: "mutantHolds",
        mutant: true,
      },
    ]);
    assert.deepEqual(seen.log, [
      "[spec] toy (-DRULE=0): first HOLDS with this rule switched off, " +
        `${HELD}: the model no longer sees the race the rule closes`,
    ]);
    assert.deepEqual(tallyOf(outcomes), tally({ mutantsHold: 1 }));
    assert.equal(exitFor(tallyOf(outcomes)), EXIT.changed);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("is told apart for each property: one broken, one left holding", async () => {
    const { deps } = fakes({ first: FAILS, second: HOLDS });
    const outcomes = await checkMutants(deps, guarded(OTHER), PLENTY, []);
    assert.deepEqual(
      outcomes.map((each) => [each.property, each.kind]),
      [
        ["first", "mutantFails"],
        ["second", "mutantHolds"],
      ],
    );
    assert.equal(exitFor(tallyOf(outcomes)), EXIT.changed);
  });
});

describe("a mutant's search that did not finish", () => {
  test("is not settled: neither broken as it must be, nor holding", async () => {
    const { deps, seen } = fakes({ first: OUT_OF_MEMORY });
    const outcomes = await checkMutants(deps, guarded(RULE), PLENTY, []);
    assert.deepEqual(outcomes, [
      {
        model: "toy",
        run: "-DRULE=0",
        property: "first",
        kind: "unsettled",
        why: "it ran out of memory",
        mutant: true,
      },
    ]);
    assert.deepEqual(seen.log, [
      "[spec] toy (-DRULE=0): first NOT SETTLED: it ran out of memory, " +
        "after 135,000,000 states, depth 422, 100 MB, 0 s, partial order " +
        "reduction on",
    ]);
    assert.deepEqual(tallyOf(outcomes), tally({ unsettled: 1 }));
    assert.equal(exitFor(tallyOf(outcomes)), EXIT.unsettled);
  });

  test("a pan that reported nothing settles nothing", async () => {
    const { deps } = fakes({});
    const outcomes = await checkMutants(deps, guarded(RULE), PLENTY, []);
    assert.deepEqual(
      outcomes.map((each) => [each.kind, each.why]),
      [["unsettled", "pan reported no result"]],
    );
  });
});

describe("a model's mutants", () => {
  test("are each built in a folder of its own, from the model read once", async () => {
    const { deps, seen } = fakes({ first: FAILS, second: FAILS });
    const outcomes = await checkMutants(deps, guarded(RULE, OTHER), PLENTY, []);
    const second = `${MADE_IN}/gofurs-spec-toy-2`;
    assert.deepEqual(seen.read, [`${SPEC_DIR}/toy.pml`]);
    assert.deepEqual(
      builds(seen, "spin").map((each) => each.cwd),
      [FOLDER, second],
    );
    assert.deepEqual(seen.removed, [FOLDER, second]);
    assert.deepEqual(tallyOf(outcomes), tally({ mutantsFail: 3 }));
  });

  test("when there are none, nothing is read or built", async () => {
    const { deps, seen } = fakes({ first: FAILS });
    assert.deepEqual(await checkMutants(deps, toy(), PLENTY, []), []);
    assert.deepEqual(seen.read, []);
    assert.deepEqual(seen.ran, []);
  });

  test("are checked before the model's configurations", async () => {
    const { deps, seen } = fakes({ first: FAILS, [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [guarded(RULE)], PLENTY);
    assert.deepEqual(searched(seen), ["first", GATE_CLAIM]);
    assert.deepEqual(
      results.outcomes.map((each) => [each.run, each.property, each.kind]),
      [
        ["-DRULE=0", "first", "mutantFails"],
        ["current design", "first", "holds"],
        ["current design", "second", "holds"],
      ],
    );
    assert.deepEqual(results.tally, tally({ mutantsFail: 1, holds: 2 }));
    assert.deepEqual(
      results.searches.map((each) => each.mutant),
      [true, false],
    );
    assert.equal(exitFor(results.tally), EXIT.ok);
  });

  test("one that passes fails the run though every configuration holds", async () => {
    const { deps } = fakes({ first: HOLDS, [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [guarded(RULE)], PLENTY);
    assert.deepEqual(results.tally, tally({ mutantsHold: 1, holds: 2 }));
    assert.equal(exitFor(results.tally), EXIT.changed);
  });
});

describe("the RAM a mutant's searches may use", () => {
  test("is the mutants' own limit on a machine with more", async () => {
    const { deps, seen } = fakes({ first: FAILS });
    await checkMutants(deps, guarded(RULE), { budgetMb: 4096 }, []);
    assert.ok(MUTANT_MEMORY_MB < 4096);
    assert.equal(
      builds(seen, "gcc")[0]?.args[3],
      `-DMEMLIM=${MUTANT_MEMORY_MB}`,
    );
  });

  test("is the machine's budget when that is less", async () => {
    const { deps, seen } = fakes({ first: FAILS });
    await checkMutants(deps, guarded(RULE), { budgetMb: 512 }, []);
    assert.equal(builds(seen, "gcc")[0]?.args[3], "-DMEMLIM=512");
  });
});

describe("a property asked for by name", () => {
  test("is the only one searched, and a mutant that does not guard it is not built", async () => {
    const { deps, seen } = fakes({ first: FAILS, second: FAILS });
    const outcomes = await checkMutants(
      deps,
      guarded(RULE, OTHER),
      { ...PLENTY, property: "second" },
      [],
    );
    assert.deepEqual(searched(seen), ["second"]);
    assert.deepEqual(
      builds(seen, "spin").map((each) => each.args),
      [["-a", "-DOTHER=0", "-DN=2", `${FOLDER}/toy.pml`]],
    );
    assert.deepEqual(
      outcomes.map((each) => [each.run, each.property]),
      [["-DOTHER=0 -DN=2", "second"]],
    );
  });

  test("keeps the trail of the race its rule closes, and the log says how to replay it", async () => {
    const { deps, seen } = fakes({ second: FAILS });
    const outcomes = await checkMutants(
      deps,
      guarded(OTHER),
      { ...PLENTY, property: "second" },
      [],
    );
    const trail = `${FOLDER}/second/toy.pml.trail`;
    assert.deepEqual(outcomes, [
      {
        model: "toy",
        run: "-DOTHER=0 -DN=2",
        property: "second",
        kind: "mutantFails",
        mutant: true,
        trail,
      },
    ]);
    assert.equal(
      seen.log.at(-1),
      `[spec] toy (-DOTHER=0 -DN=2): second's counterexample: ${trail}; ` +
        `replay it with: cd ${FOLDER}/second && spin -t -k toy.pml.trail ` +
        `-p -B -DOTHER=0 -DN=2 ${FOLDER}/toy.pml`,
    );
    assert.deepEqual(seen.removed, []);
  });

  test("that the mutant leaves holding has no trail to keep", async () => {
    const { deps, seen } = fakes({ second: HOLDS });
    const outcomes = await checkMutants(
      deps,
      guarded(OTHER),
      { ...PLENTY, property: "second" },
      [],
    );
    assert.equal(outcomes[0]?.kind, "mutantHolds");
    assert.equal(outcomes[0]?.trail, undefined);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("that no mutant guards has nothing built", async () => {
    const { deps, seen } = fakes({});
    const outcomes = await checkMutants(
      deps,
      guarded(RULE, OTHER),
      { ...PLENTY, property: "third" },
      [],
    );
    assert.deepEqual(outcomes, []);
    assert.deepEqual(seen.ran, []);
  });
});

describe("a mutant that cannot be built", () => {
  test("leaves each property it guards not settled, and the next mutant is still tried", async () => {
    const { deps, seen } = fakes(
      { first: FAILS, second: FAILS },
      { builds: { spin: { status: 1, output: "spin: no such flag\n" } } },
    );
    const outcomes = await checkMutants(deps, guarded(RULE, OTHER), PLENTY, []);
    const why = "not checked: spin failed: spin: no such flag";
    assert.deepEqual(outcomes, [
      {
        model: "toy",
        run: "-DRULE=0",
        property: "first",
        kind: "unsettled",
        why,
        mutant: true,
      },
      {
        model: "toy",
        run: "-DOTHER=0 -DN=2",
        property: "first",
        kind: "unsettled",
        why,
        mutant: true,
      },
      {
        model: "toy",
        run: "-DOTHER=0 -DN=2",
        property: "second",
        kind: "unsettled",
        why,
        mutant: true,
      },
    ]);
    assert.deepEqual(seen.log, [
      `[spec] toy (-DRULE=0): ${why}`,
      `[spec] toy (-DOTHER=0 -DN=2): ${why}`,
    ]);
    assert.deepEqual(searched(seen), []);
    assert.deepEqual(seen.removed, [FOLDER, `${MADE_IN}/gofurs-spec-toy-2`]);
    assert.equal(exitFor(tallyOf(outcomes)), EXIT.unsettled);
  });
});

describe("a stop asked for", () => {
  test("before a mutant is built: nothing is built, and its properties are not settled", async () => {
    const { deps, seen } = fakes({ first: FAILS }, { stopAfter: 0 });
    const outcomes = await checkMutants(deps, guarded(RULE, OTHER), PLENTY, []);
    assert.deepEqual(seen.ran, []);
    assert.deepEqual(
      outcomes.map((each) => [each.run, each.property, each.kind, each.why]),
      [
        ["-DRULE=0", "first", "unsettled", "stopped"],
        ["-DOTHER=0 -DN=2", "first", "unsettled", "stopped"],
        ["-DOTHER=0 -DN=2", "second", "unsettled", "stopped"],
      ],
    );
    assert.ok(outcomes.every((each) => each.mutant === true));
  });

  test("between a mutant's searches: the search under way counts, the rest are not settled", async () => {
    const { deps, seen } = fakes(
      { first: FAILS, second: FAILS },
      { stopAfter: 3 },
    );
    const outcomes = await checkMutants(deps, guarded(OTHER), PLENTY, []);
    assert.deepEqual(searched(seen), ["first"]);
    assert.deepEqual(
      outcomes.map((each) => [each.property, each.kind, each.why]),
      [
        ["first", "mutantFails", undefined],
        ["second", "unsettled", "stopped"],
      ],
    );
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("during the mutants: no configuration is checked after them", async () => {
    const { deps, seen } = fakes(
      { first: FAILS, [GATE_CLAIM]: HOLDS },
      { stopAfter: 3 },
    );
    const results = await checkModels(deps, [guarded(RULE)], PLENTY);
    assert.deepEqual(searched(seen), ["first"]);
    assert.deepEqual(results.tally, tally({ mutantsFail: 1 }));
  });
});

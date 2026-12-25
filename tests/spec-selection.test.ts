/**
 * Tests of which checks `npm run spec` makes
 * (`scripts/spec/check.ts`): every model and each of its
 * configurations, or the one model and the one property asked for by
 * name, and what a stop asked for part-way leaves unchecked. They also
 * cover the counts a run's outcomes add up to. Spin, the C compiler and
 * pan are fakes (`helpers/spec-fakes.ts`): no test starts Spin.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkModels, tallyOf } from "../scripts/spec/check.ts";
import { EXIT, exitFor } from "../scripts/spec/cli.ts";
import type { Model } from "../scripts/spec/runs.ts";
import type { Outcome, OutcomeKind } from "../scripts/spec/summary.ts";
import { GATE_CLAIM } from "../scripts/spec/verdict.ts";
import {
  FAILS,
  HOLDS,
  MADE_IN,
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

/** A second model, with the toy model's text. */
const OTHER: Model = { ...toy({ flags: [] }), name: "other" };

/** The toy model in two configurations. */
const TWICE: Model = {
  name: "toy",
  runs: [
    { name: "current design", flags: [], memoryMb: 100, knownFailures: [] },
    {
      name: "three requests",
      flags: ["-DNREQ=3", "-DFAILS=2"],
      memoryMb: 200,
      knownFailures: ["second"],
    },
  ],
  mutants: [],
};

describe("the models checked", () => {
  test("are all of them, in the order listed, each built in a folder of its own", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [toy(), OTHER], PLENTY);
    assert.deepEqual(seen.read, [
      `${SPEC_DIR}/toy.pml`,
      `${SPEC_DIR}/other.pml`,
    ]);
    assert.deepEqual(
      [...seen.written.keys()],
      [`${FOLDER}/toy.pml`, `${MADE_IN}/gofurs-spec-other-2/other.pml`],
    );
    assert.deepEqual(
      results.outcomes.map((each) => `${each.model}/${each.property}`),
      ["toy/first", "toy/second", "other/first", "other/second"],
    );
    assert.deepEqual(results.tally, tally({ holds: 4 }));
    assert.deepEqual(seen.removed, [FOLDER, `${MADE_IN}/gofurs-spec-other-2`]);
  });

  test("is the one asked for by name, and no other is read or built", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [toy(), OTHER], {
      ...PLENTY,
      model: "other",
    });
    assert.deepEqual(seen.read, [`${SPEC_DIR}/other.pml`]);
    assert.deepEqual(
      results.outcomes.map((each) => each.model),
      ["other", "other"],
    );
    assert.equal(builds(seen, "spin").length, 1);
  });

  test("a model that is not listed checks nothing", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [toy()], {
      ...PLENTY,
      model: "other",
    });
    assert.deepEqual(results, { tally: tally(), outcomes: [], searches: [] });
    assert.deepEqual(seen.read, []);
    assert.deepEqual(seen.ran, []);
  });
});

describe("each configuration of a model", () => {
  test("is built with its own flags and RAM limit, and checked against its own known failures", async () => {
    const { deps, seen } = fakes({
      [GATE_CLAIM]: HOLDS,
      first: HOLDS,
      second: FAILS,
    });
    const results = await checkModels(deps, [TWICE], PLENTY);
    const second = `${MADE_IN}/gofurs-spec-toy-2`;
    assert.deepEqual(
      builds(seen, "spin").map((each) => each.args),
      [
        ["-a", `${FOLDER}/toy.pml`],
        ["-a", "-DNREQ=3", "-DFAILS=2", `${second}/toy.pml`],
      ],
    );
    assert.deepEqual(
      builds(seen, "gcc").map((each) => each.args[3]),
      ["-DMEMLIM=100", "-DMEMLIM=200"],
    );
    assert.deepEqual(searched(seen), [GATE_CLAIM, "first", "second"]);
    assert.deepEqual(results.outcomes, [
      {
        model: "toy",
        run: "current design",
        property: "first",
        kind: "holds",
      },
      {
        model: "toy",
        run: "current design",
        property: "second",
        kind: "holds",
      },
      {
        model: "toy",
        run: "three requests",
        property: "first",
        kind: "holds",
      },
      {
        model: "toy",
        run: "three requests",
        property: "second",
        kind: "knownFails",
      },
    ]);
    assert.equal(
      seen.log.at(-1),
      "[spec] toy (three requests): second fails, as known, after 30 " +
        "states, depth 9, 144 MB, 0 s, partial order reduction on",
    );
    assert.deepEqual(seen.removed, [FOLDER, second]);
  });

  test("has each of its searches recorded, for the run's summary", async () => {
    const { deps } = fakes(
      { [GATE_CLAIM]: HOLDS, first: HOLDS, second: FAILS },
      { searchMs: 1_250 },
    );
    const { searches } = await checkModels(deps, [TWICE], PLENTY);
    assert.deepEqual(
      searches.map((each) => [each.run, each.claim, each.kind, each.seconds]),
      [
        ["current design", GATE_CLAIM, "holds", 1.3],
        ["three requests", "first", "holds", 1.3],
        ["three requests", "second", "fails", 1.3],
      ],
    );
    assert.deepEqual(searches[2], {
      model: "toy",
      run: "three requests",
      claim: "second",
      mutant: false,
      kind: "fails",
      measures: {
        states: 30,
        depth: 9,
        memoryMb: 144.217,
        reduced: true,
        warnings: [],
      },
      seconds: 1.3,
    });
  });
});

describe("a property asked for by name", () => {
  test("is the only one searched, alone, in a copy with nothing joined", async () => {
    const { deps, seen } = fakes({ first: HOLDS, second: HOLDS });
    const results = await checkModels(deps, [toy()], {
      ...PLENTY,
      property: "second",
    });
    assert.deepEqual(searched(seen), ["second"]);
    assert.equal(seen.written.get(`${FOLDER}/toy.pml`), TOY_TEXT);
    assert.deepEqual(results.outcomes, [
      {
        model: "toy",
        run: "current design",
        property: "second",
        kind: "holds",
      },
    ]);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("keeps its trail when it fails, though it is a known failure", async () => {
    const { deps, seen } = fakes({ second: FAILS });
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      { ...PLENTY, property: "second" },
    );
    const trail = `${FOLDER}/second/toy.pml.trail`;
    assert.deepEqual(results.outcomes, [
      {
        model: "toy",
        run: "current design",
        property: "second",
        kind: "knownFails",
        trail,
      },
    ]);
    assert.deepEqual(seen.removed, []);
    assert.equal(
      seen.log.at(-1),
      `[spec] toy (current design): second's counterexample: ${trail}; ` +
        `replay it with: cd ${FOLDER}/second && spin -t -k toy.pml.trail ` +
        `-p -B -DX=1 ${FOLDER}/toy.pml`,
    );
    assert.equal(exitFor(results.tally), EXIT.ok);
  });

  test("a known failure not asked for by name leaves no trail", async () => {
    const { deps, seen } = fakes({ first: HOLDS, second: FAILS });
    const { outcomes } = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      PLENTY,
    );
    assert.equal(outcomes[1]?.trail, undefined);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("that the model does not declare has nothing built and nothing searched", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [toy()], {
      ...PLENTY,
      property: "third",
    });
    assert.deepEqual(results, { tally: tally(), outcomes: [], searches: [] });
    assert.deepEqual(seen.ran, []);
    assert.equal(seen.written.size, 0);
  });
});

describe("a stop asked for", () => {
  test("before anything ran: no model is read, and nothing is built", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS }, { stopAfter: 0 });
    const results = await checkModels(deps, [toy(), OTHER], PLENTY);
    assert.deepEqual(results, { tally: tally(), outcomes: [], searches: [] });
    assert.deepEqual(seen.read, []);
    assert.deepEqual(seen.ran, []);
  });

  test("once a verifier is built: no search starts, and its properties are not settled", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS }, { stopAfter: 2 });
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      PLENTY,
    );
    assert.deepEqual(searched(seen), []);
    assert.deepEqual(
      results.outcomes.map((each) => [each.property, each.kind, each.why]),
      [
        ["first", "unsettled", "stopped"],
        ["second", "unsettled", "stopped"],
      ],
    );
    assert.deepEqual(seen.removed, [FOLDER]);
    assert.equal(exitFor(results.tally), EXIT.unsettled);
  });

  test("while the joined search runs: it finishes, and what it settled counts", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS }, { stopAfter: 3 });
    const results = await checkModels(deps, [toy(), OTHER], PLENTY);
    assert.deepEqual(searched(seen), [GATE_CLAIM]);
    assert.deepEqual(results.tally, tally({ holds: 2 }));
    assert.deepEqual(seen.read, [`${SPEC_DIR}/toy.pml`]);
  });

  test("after the joined search failed: no property is searched alone", async () => {
    const { deps, seen } = fakes(
      { [GATE_CLAIM]: FAILS, first: HOLDS, second: FAILS },
      { stopAfter: 3 },
    );
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(searched(seen), [GATE_CLAIM]);
    assert.deepEqual(
      results.outcomes.map((each) => [each.property, each.kind, each.why]),
      [
        ["first", "unsettled", "stopped"],
        ["second", "unsettled", "stopped"],
      ],
    );
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("between the searches of each property: the rest are not settled", async () => {
    const { deps, seen } = fakes(
      { [GATE_CLAIM]: FAILS, first: HOLDS, second: FAILS },
      { stopAfter: 4 },
    );
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(searched(seen), [GATE_CLAIM, "first"]);
    assert.deepEqual(
      results.outcomes.map((each) => [each.property, each.kind]),
      [
        ["first", "holds"],
        ["second", "unsettled"],
      ],
    );
  });

  test("before a known failure's search: it is not settled", async () => {
    const { deps, seen } = fakes(
      { first: HOLDS, second: FAILS },
      { stopAfter: 3 },
    );
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      PLENTY,
    );
    assert.deepEqual(searched(seen), ["first"]);
    assert.deepEqual(results.tally, tally({ holds: 1, unsettled: 1 }));
    assert.equal(results.outcomes[1]?.why, "stopped");
  });

  test("between two configurations: the second is not built", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS }, { stopAfter: 3 });
    const results = await checkModels(deps, [TWICE], PLENTY);
    assert.equal(builds(seen, "spin").length, 1);
    assert.deepEqual(
      results.outcomes.map((each) => each.run),
      ["current design", "current design"],
    );
  });
});

describe("the counts of a run", () => {
  /**
   * An outcome of a kind.
   *
   * @param kind - How the property's checks ended.
   * @returns The outcome.
   */
  function of(kind: OutcomeKind): Outcome {
    return { model: "toy", run: "current design", property: "first", kind };
  }

  test("are none when nothing was checked", () => {
    assert.deepEqual(tallyOf([]), tally());
  });

  test("count each outcome under how it ended", () => {
    const outcomes = [
      of("holds"),
      of("holds"),
      of("holds"),
      of("knownFails"),
      of("knownFails"),
      of("newFails"),
      of("nowHolds"),
      of("nowHolds"),
      of("nowHolds"),
      of("nowHolds"),
      of("mutantFails"),
      of("mutantFails"),
      of("mutantFails"),
      of("mutantFails"),
      of("mutantFails"),
      of("mutantHolds"),
      of("mutantHolds"),
      of("mutantHolds"),
      of("mutantHolds"),
      of("mutantHolds"),
      of("mutantHolds"),
      of("unsettled"),
      of("unsettled"),
      of("unsettled"),
      of("unsettled"),
      of("unsettled"),
      of("unsettled"),
      of("unsettled"),
    ];
    assert.deepEqual(tallyOf(outcomes), {
      holds: 3,
      knownFails: 2,
      newFails: 1,
      nowHold: 4,
      mutantsFail: 5,
      mutantsHold: 6,
      unsettled: 7,
    });
  });
});

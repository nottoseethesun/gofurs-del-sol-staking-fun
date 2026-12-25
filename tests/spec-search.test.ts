/**
 * Tests of one search of `npm run spec` (`scripts/spec/search.ts`): the
 * verifier Spin and the C compiler build in a folder of its own, the
 * search pan makes in a subfolder, the line that gives a search in full
 * in the log, with its time and any warning, the record kept for the
 * run's summary, and the folder kept for a trail or removed. Spin, the
 * C compiler and pan are fakes (`helpers/spec-fakes.ts`): no test
 * starts Spin.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkModels } from "../scripts/spec/check.ts";
import {
  buildVerifier,
  measuredAs,
  outcome,
  search,
  settleFolder,
  type Place,
  type Searched,
} from "../scripts/spec/search.ts";
import type { Outcome } from "../scripts/spec/summary.ts";
import { GATE_CLAIM, claimsOf } from "../scripts/spec/verdict.ts";
import {
  FAILS,
  HOLDS,
  MADE_IN,
  TOY_TEXT,
  fakes,
  toy,
} from "./helpers/spec-fakes.ts";

/** The folder the fakes make for the first verifier of the toy model. */
const FOLDER = `${MADE_IN}/gofurs-spec-toy-1`;

/**
 * A verifier's place, as the checks name one.
 *
 * @param extra - What differs from the toy model's configuration.
 * @returns The place.
 */
function place(extra: Partial<Place> = {}): Place {
  return {
    model: "toy",
    run: "current design",
    flags: ["-DX=1"],
    folder: FOLDER,
    label: "toy (current design)",
    mutant: false,
    searches: [],
    ...extra,
  };
}

/**
 * A search's results, as the log line takes them.
 *
 * @param measures - What differs from a small search with reduction on.
 * @param seconds - How long it took.
 * @returns The results.
 */
function searchedWith(
  measures: Partial<Searched["measures"]>,
  seconds = 0.4,
): Searched {
  return {
    verdict: { kind: "holds", states: 92 },
    measures: {
      states: 92,
      depth: 28,
      memoryMb: 144.217,
      reduced: true,
      warnings: [],
      ...measures,
    },
    seconds,
  };
}

describe("building a verifier", () => {
  test("joins the properties expected to hold, when there are two or more", async () => {
    const { deps, seen } = fakes({});
    const folder = await buildVerifier(
      deps,
      "toy",
      ["-DX=1"],
      TOY_TEXT,
      claimsOf(TOY_TEXT),
      256,
    );
    assert.equal(folder, FOLDER);
    assert.equal(
      seen.written.get(`${FOLDER}/toy.pml`),
      `${TOY_TEXT}\nltl ${GATE_CLAIM} { [] ((!bad) && (!worse)) }\n`,
    );
    assert.deepEqual(
      seen.ran.map((each) => [each.program, each.cwd]),
      [
        ["spin", FOLDER],
        ["gcc", FOLDER],
      ],
    );
    assert.ok(seen.ran[1]?.args.includes("-DMEMLIM=256"));
    assert.deepEqual(seen.removed, []);
  });

  test("leaves the model as it is for one property, or none", async () => {
    for (const expected of [claimsOf(TOY_TEXT).slice(0, 1), []]) {
      const { deps, seen } = fakes({});
      await buildVerifier(deps, "toy", [], TOY_TEXT, expected, 256);
      assert.equal(seen.written.get(`${FOLDER}/toy.pml`), TOY_TEXT);
    }
  });

  test("removes its folder and says which program failed, with what it wrote", async () => {
    const { deps, seen } = fakes(
      {},
      { builds: { gcc: { status: 1, output: "\n  pan.c:9: error\n\n" } } },
    );
    await assert.rejects(
      buildVerifier(deps, "toy", [], TOY_TEXT, [], 256),
      new Error("gcc failed: pan.c:9: error"),
    );
    assert.deepEqual(seen.removed, [FOLDER]);
  });
});

describe("one search", () => {
  test("runs pan in a subfolder named for the property, where its trail lands", async () => {
    const { deps, seen } = fakes({ first: HOLDS });
    await search(deps, place(), "first");
    assert.deepEqual(seen.subfolders, [`${FOLDER}/first`]);
    assert.deepEqual(seen.ran, [
      {
        program: "../pan",
        args: ["-m300000", "-N", "first"],
        cwd: `${FOLDER}/first`,
      },
    ]);
  });

  test("gives the verdict, the size and the time, to a tenth of a second", async () => {
    const { deps } = fakes({ first: FAILS }, { searchMs: 2_340 });
    assert.deepEqual(await search(deps, place(), "first"), {
      verdict: { kind: "fails", states: 30 },
      measures: {
        states: 30,
        depth: 9,
        memoryMb: 144.217,
        reduced: true,
        warnings: [],
      },
      seconds: 2.3,
    });
  });

  test("is recorded under its model and configuration, for the summary", async () => {
    const { deps } = fakes({ first: HOLDS }, { searchMs: 60 });
    const at = place({ run: "-DRULE=0", mutant: true });
    await search(deps, at, "first");
    assert.deepEqual(at.searches, [
      {
        model: "toy",
        run: "-DRULE=0",
        claim: "first",
        mutant: true,
        kind: "holds",
        measures: {
          states: 120,
          depth: 5,
          memoryMb: 144.217,
          reduced: true,
          warnings: [],
        },
        seconds: 0.1,
      },
    ]);
  });
});

describe("a search's line in the log", () => {
  test("gives its states, depth, RAM in whole MB, time and reduction", () => {
    assert.equal(
      measuredAs(searchedWith({})),
      "92 states, depth 28, 144 MB, 0.4 s, partial order reduction on",
    );
  });

  test("groups the digits of large counts", () => {
    assert.equal(
      measuredAs(
        searchedWith(
          { states: 155_204_180, depth: 352, memoryMb: 19_311.6 },
          389.4,
        ),
      ),
      "155,204,180 states, depth 352, 19,312 MB, 389.4 s, partial order " +
        "reduction on",
    );
  });

  test("says when partial order reduction was off", () => {
    assert.equal(
      measuredAs(searchedWith({ reduced: false })),
      "92 states, depth 28, 144 MB, 0.4 s, partial order reduction OFF",
    );
  });

  test("ends with each warning pan gave", () => {
    assert.equal(
      measuredAs(
        searchedWith({ warnings: ["warning: one", "Warning: another"] }),
      ),
      "92 states, depth 28, 144 MB, 0.4 s, partial order reduction on; " +
        "pan WARNED: warning: one; Warning: another",
    );
  });

  test("carries an unexpected warning and a lost reduction into the run's log", async () => {
    const report =
      HOLDS.replace("\t+ Partial Order Reduction\n", "") +
      "warning: something unexpected\n";
    const { deps, seen } = fakes({ [GATE_CLAIM]: report }, { searchMs: 700 });
    await checkModels(deps, [toy()], { budgetMb: 1_000 });
    assert.deepEqual(seen.log, [
      "[spec] toy (current design): 2 properties hold, in one search of " +
        "120 states, depth 5, 144 MB, 0.7 s, partial order reduction OFF; " +
        "pan WARNED: warning: something unexpected: first, second",
    ]);
  });
});

describe("an outcome", () => {
  test("names its model, configuration and property, and how it ended", () => {
    assert.deepEqual(outcome(place(), "first", "holds"), {
      model: "toy",
      run: "current design",
      property: "first",
      kind: "holds",
    });
  });

  test("says why, when its search did not settle", () => {
    assert.deepEqual(outcome(place(), "first", "unsettled", "stopped"), {
      model: "toy",
      run: "current design",
      property: "first",
      kind: "unsettled",
      why: "stopped",
    });
  });

  test("is marked as a mutant's when a rule was switched off", () => {
    assert.deepEqual(
      outcome(place({ run: "-DRULE=0", mutant: true }), "first", "mutantFails"),
      {
        model: "toy",
        run: "-DRULE=0",
        property: "first",
        kind: "mutantFails",
        mutant: true,
      },
    );
  });
});

describe("a verifier's folder, once its searches are done", () => {
  /** Two outcomes in the toy model's configuration. */
  const outcomes: ReadonlyArray<Outcome> = [
    outcome(place(), "first", "holds"),
    outcome(place(), "second", "newFails"),
  ];

  test("is removed when no trail is to be kept", async () => {
    const { deps, seen } = fakes({});
    const settled = await settleFolder(deps, place(), outcomes, new Set());
    assert.deepEqual(settled, outcomes);
    assert.deepEqual(seen.removed, [FOLDER]);
    assert.deepEqual(seen.log, []);
  });

  test("is kept for a trail: the outcome names it, and the log says how to replay it", async () => {
    const { deps, seen } = fakes({});
    const settled = await settleFolder(
      deps,
      place({ flags: ["-DX=1", "-DN=2"] }),
      outcomes,
      new Set(["second"]),
    );
    const trail = `${FOLDER}/second/toy.pml.trail`;
    assert.deepEqual(settled, [outcomes[0], { ...outcomes[1], trail }]);
    assert.deepEqual(seen.removed, []);
    assert.deepEqual(seen.log, [
      `[spec] toy (current design): second's counterexample: ${trail}; ` +
        `replay it with: cd ${FOLDER}/second && spin -t -k toy.pml.trail ` +
        `-p -B -DX=1 -DN=2 ${FOLDER}/toy.pml`,
    ]);
  });
});

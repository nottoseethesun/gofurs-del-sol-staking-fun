/**
 * Tests of the model checks behind `npm run spec`
 * (`scripts/spec/check.ts`), on one configuration of a toy model. Spin,
 * the C compiler and pan are fakes (`helpers/spec-fakes.ts`): no test
 * starts Spin. The tests cover the verifier that is built, the one
 * search that settles every property expected to hold, and the search
 * of each alone when that one fails. They cover each verdict: a
 * property that holds, one that fails, and a search that did not
 * finish, which is never counted as a pass. They also cover known
 * failures, a verifier that cannot be built, a property no search here
 * settles, the RAM a search may use, and the exit code each run gives.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkModels } from "../scripts/spec/check.ts";
import { EXIT, exitFor } from "../scripts/spec/cli.ts";
import { GATE_CLAIM } from "../scripts/spec/verdict.ts";
import {
  FAILS,
  HOLDS,
  MADE_IN,
  OUT_OF_MEMORY,
  SPEC_DIR,
  TOO_DEEP,
  TOY_TEXT,
  builds,
  fakes,
  searched,
  tally,
  toy,
} from "./helpers/spec-fakes.ts";

/** The folder the fakes make for the toy model's first verifier. */
const FOLDER = `${MADE_IN}/gofurs-spec-toy-1`;

/** How every log line of the toy model's configuration begins. */
const LABEL = "[spec] toy (current design)";

/** The size of the search in the sample report of one that holds. */
const HELD = "120 states, depth 5, 144 MB, 0 s, partial order reduction on";

/** The size of the search in the sample report of one that fails. */
const FAILED = "30 states, depth 9, 144 MB, 0 s, partial order reduction on";

/** The size of the search in the sample report of one out of memory. */
const NO_MEMORY =
  "135,000,000 states, depth 422, 100 MB, 0 s, partial order reduction on";

/** The RAM budget of a machine with plenty, in MB. */
const PLENTY = { budgetMb: 4096 };

/**
 * One property's outcome in the toy model's configuration.
 *
 * @param property - The property.
 * @param kind - How its checks ended.
 * @param extra - Why it was not settled, or its trail.
 * @returns The outcome.
 */
function outcomeOf(
  property: string,
  kind: string,
  extra: Readonly<Record<string, string>> = {},
): Readonly<Record<string, string>> {
  return { model: "toy", run: "current design", property, kind, ...extra };
}

describe("a configuration whose properties are all expected to hold", () => {
  test("is built by Spin and the C compiler from a copy with the properties joined", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(seen.read, [`${SPEC_DIR}/toy.pml`]);
    assert.deepEqual(
      [...seen.written],
      [
        [
          `${FOLDER}/toy.pml`,
          `${TOY_TEXT}\nltl ${GATE_CLAIM} { [] ((!bad) && (!worse)) }\n`,
        ],
      ],
    );
    assert.deepEqual(seen.ran.slice(0, 2), [
      {
        program: "spin",
        args: ["-a", "-DX=1", `${FOLDER}/toy.pml`],
        cwd: FOLDER,
      },
      {
        program: "gcc",
        args: [
          "-O2",
          "-DSAFETY",
          "-DCOLLAPSE",
          "-DMEMLIM=100",
          "-o",
          "pan",
          "pan.c",
        ],
        cwd: FOLDER,
      },
    ]);
  });

  test("one search settles them all when it holds", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(seen.ran.slice(2), [
      {
        program: "../pan",
        args: ["-m300000", "-N", GATE_CLAIM],
        cwd: `${FOLDER}/${GATE_CLAIM}`,
      },
    ]);
    assert.deepEqual(seen.subfolders, [`${FOLDER}/${GATE_CLAIM}`]);
    assert.deepEqual(seen.log, [
      `${LABEL}: 2 properties hold, in one search of ${HELD}: first, second`,
    ]);
    assert.deepEqual(results.outcomes, [
      outcomeOf("first", "holds"),
      outcomeOf("second", "holds"),
    ]);
    assert.deepEqual(results.tally, tally({ holds: 2 }));
    assert.equal(exitFor(results.tally), EXIT.ok);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("when that search fails, each property is searched alone, to name which", async () => {
    const { deps, seen } = fakes({
      [GATE_CLAIM]: FAILS,
      first: HOLDS,
      second: FAILS,
    });
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(searched(seen), [GATE_CLAIM, "first", "second"]);
    assert.deepEqual(seen.subfolders, [
      `${FOLDER}/${GATE_CLAIM}`,
      `${FOLDER}/first`,
      `${FOLDER}/second`,
    ]);
    assert.deepEqual(seen.log.slice(0, 2), [
      `${LABEL}: first holds, ${HELD}`,
      `${LABEL}: second FAILS, after ${FAILED}, and is not a known failure`,
    ]);
    assert.deepEqual(results.tally, tally({ holds: 1, newFails: 1 }));
    assert.equal(exitFor(results.tally), EXIT.changed);
  });

  test("a property that fails keeps the folder, and the log names its trail and how to replay it", async () => {
    const { deps, seen } = fakes({
      [GATE_CLAIM]: FAILS,
      first: HOLDS,
      second: FAILS,
    });
    const { outcomes } = await checkModels(deps, [toy()], PLENTY);
    const trail = `${FOLDER}/second/toy.pml.trail`;
    assert.deepEqual(outcomes, [
      outcomeOf("first", "holds"),
      outcomeOf("second", "newFails", { trail }),
    ]);
    assert.deepEqual(seen.removed, []);
    assert.equal(
      seen.log.at(-1),
      `${LABEL}: second's counterexample: ${trail}; replay it with: ` +
        `cd ${FOLDER}/second && spin -t -k toy.pml.trail -p -B -DX=1 ` +
        `${FOLDER}/toy.pml`,
    );
    assert.equal(seen.log.length, 3);
  });
});

describe("a search that did not finish is never counted as a pass", () => {
  test("out of memory: no property holds, and the run exits 3", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: OUT_OF_MEMORY });
    const results = await checkModels(deps, [toy()], PLENTY);
    const why = "it ran out of memory";
    assert.deepEqual(results.outcomes, [
      outcomeOf("first", "unsettled", { why }),
      outcomeOf("second", "unsettled", { why }),
    ]);
    assert.deepEqual(results.tally, tally({ unsettled: 2 }));
    assert.equal(exitFor(results.tally), EXIT.unsettled);
    assert.deepEqual(seen.log, [
      `${LABEL}: first, second NOT SETTLED: ${why}, after ${NO_MEMORY}`,
    ]);
    assert.deepEqual(searched(seen), [GATE_CLAIM]);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("cut off by the depth limit: no property holds", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: TOO_DEEP });
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(results.tally, tally({ unsettled: 2 }));
    assert.deepEqual(
      results.outcomes.map((each) => each.why),
      ["it reached its depth limit", "it reached its depth limit"],
    );
    assert.match(
      seen.log[0] ?? "",
      /first, second NOT SETTLED: it reached its depth limit, after 400,000 states, depth 299999, /,
    );
  });

  test("a pan that crashed, and reported nothing: no property holds", async () => {
    const { deps, seen } = fakes({});
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(results.tally, tally({ unsettled: 2 }));
    assert.deepEqual(seen.log, [
      `${LABEL}: first, second NOT SETTLED: pan reported no result, after ` +
        "0 states, depth 0, 0 MB, 0 s, partial order reduction OFF",
    ]);
  });

  test("a property searched alone that ran out of memory is not settled either", async () => {
    const { deps, seen } = fakes({
      [GATE_CLAIM]: FAILS,
      first: OUT_OF_MEMORY,
      second: FAILS,
    });
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(results.tally, tally({ newFails: 1, unsettled: 1 }));
    assert.deepEqual(results.outcomes[0], {
      ...outcomeOf("first", "unsettled"),
      why: "it ran out of memory",
    });
    assert.equal(
      seen.log[0],
      `${LABEL}: first NOT SETTLED: it ran out of memory, after ${NO_MEMORY}`,
    );
    assert.equal(exitFor(results.tally), EXIT.changed);
  });
});

describe("a known failure", () => {
  test("is searched alone, and passes while it still fails", async () => {
    const { deps, seen } = fakes({ first: HOLDS, second: FAILS });
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      PLENTY,
    );
    assert.deepEqual(searched(seen), ["first", "second"]);
    assert.equal(seen.written.get(`${FOLDER}/toy.pml`), TOY_TEXT);
    assert.deepEqual(seen.log, [
      `${LABEL}: first holds, ${HELD}`,
      `${LABEL}: second fails, as known, after ${FAILED}`,
    ]);
    assert.deepEqual(results.outcomes, [
      outcomeOf("first", "holds"),
      outcomeOf("second", "knownFails"),
    ]);
    assert.deepEqual(results.tally, tally({ holds: 1, knownFails: 1 }));
    assert.equal(exitFor(results.tally), EXIT.ok);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("that now holds is reported, to come off the list, and the run exits 2", async () => {
    const { deps, seen } = fakes({ first: HOLDS, second: HOLDS });
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      PLENTY,
    );
    assert.equal(
      seen.log[1],
      `${LABEL}: second now HOLDS, ${HELD}: take it off this ` +
        "configuration's known failures in scripts/spec/runs.ts",
    );
    assert.deepEqual(results.outcomes[1], outcomeOf("second", "nowHolds"));
    assert.deepEqual(results.tally, tally({ holds: 1, nowHold: 1 }));
    assert.equal(exitFor(results.tally), EXIT.changed);
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("whose search did not finish is not settled: neither failing still, nor fixed", async () => {
    const { deps, seen } = fakes({ first: HOLDS, second: TOO_DEEP });
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second"] })],
      PLENTY,
    );
    assert.deepEqual(results.outcomes[1], {
      ...outcomeOf("second", "unsettled"),
      why: "it reached its depth limit",
    });
    assert.match(
      seen.log[1] ?? "",
      /: second NOT SETTLED: it reached its depth limit, after 400,000 states, /,
    );
    assert.deepEqual(results.tally, tally({ holds: 1, unsettled: 1 }));
    assert.equal(exitFor(results.tally), EXIT.unsettled);
  });

  test("when every property is one, each is searched alone and none is joined", async () => {
    const { deps, seen } = fakes({ first: FAILS, second: FAILS });
    const results = await checkModels(
      deps,
      [toy({ knownFailures: ["second", "first"] })],
      PLENTY,
    );
    assert.deepEqual(searched(seen), ["first", "second"]);
    assert.equal(seen.written.get(`${FOLDER}/toy.pml`), TOY_TEXT);
    assert.deepEqual(results.tally, tally({ knownFails: 2 }));
  });
});

describe("a verifier that cannot be built", () => {
  test("Spin refusing the model leaves every property not settled, with what Spin said", async () => {
    const { deps, seen } = fakes(
      { [GATE_CLAIM]: HOLDS },
      {
        builds: {
          spin: {
            status: 1,
            output: "spin: toy.pml:3, Error: syntax error\n",
          },
        },
      },
    );
    const results = await checkModels(deps, [toy()], PLENTY);
    const why =
      "not checked: spin failed: spin: toy.pml:3, Error: syntax error";
    assert.deepEqual(results.outcomes, [
      outcomeOf("first", "unsettled", { why }),
      outcomeOf("second", "unsettled", { why }),
    ]);
    assert.deepEqual(seen.log, [`${LABEL}: ${why}`]);
    assert.deepEqual(
      seen.ran.map((each) => each.program),
      ["spin"],
    );
    assert.deepEqual(seen.removed, [FOLDER]);
    assert.equal(exitFor(results.tally), EXIT.unsettled);
  });

  test("the C compiler failing does the same, and no search starts", async () => {
    const { deps, seen } = fakes(
      { [GATE_CLAIM]: HOLDS },
      { builds: { gcc: { status: 1, output: "pan.c:9: fatal error\n" } } },
    );
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(seen.log, [
      `${LABEL}: not checked: gcc failed: pan.c:9: fatal error`,
    ]);
    assert.deepEqual(
      seen.ran.map((each) => each.program),
      ["spin", "gcc"],
    );
    assert.deepEqual(results.tally, tally({ unsettled: 2 }));
    assert.deepEqual(seen.removed, [FOLDER]);
  });

  test("a program that could not be started counts as failing", async () => {
    const { deps, seen } = fakes(
      { [GATE_CLAIM]: HOLDS },
      { builds: { spin: { status: null, output: "spawn spin ENOENT" } } },
    );
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(seen.log, [
      `${LABEL}: not checked: spin failed: spawn spin ENOENT`,
    ]);
    assert.deepEqual(results.tally, tally({ unsettled: 2 }));
    assert.deepEqual(builds(seen, "gcc"), []);
  });
});

describe("a property that is not an invariant", () => {
  /** The toy model, with a property only a search for cycles settles. */
  const text = `${TOY_TEXT}\nltl ends { <> done }`;

  /** Why no search here settles it. */
  const why =
    "it is not an invariant, [] p, so only a search with cycle checks " +
    "settles it, which the gate does not build";

  test("is not searched and not settled, while the others are checked", async () => {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS }, { text });
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(searched(seen), [GATE_CLAIM]);
    assert.deepEqual(results.outcomes, [
      outcomeOf("ends", "unsettled", { why }),
      outcomeOf("first", "holds"),
      outcomeOf("second", "holds"),
    ]);
    assert.equal(seen.log[0], `${LABEL}: ends NOT SETTLED: ${why}`);
    assert.doesNotMatch(seen.written.get(`${FOLDER}/toy.pml`) ?? "", /done\)/);
    assert.equal(exitFor(results.tally), EXIT.unsettled);
  });

  test("keeps its own reason when the verifier cannot be built", async () => {
    const { deps } = fakes(
      {},
      { text, builds: { gcc: { status: 2, output: "no compiler" } } },
    );
    const { outcomes } = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(
      outcomes.map((each) => each.why),
      [
        why,
        "not checked: gcc failed: no compiler",
        "not checked: gcc failed: no compiler",
      ],
    );
  });

  test("a model of such properties alone has nothing searched", async () => {
    const { deps, seen } = fakes({}, { text: "ltl ends { <> done }" });
    const results = await checkModels(deps, [toy()], PLENTY);
    assert.deepEqual(searched(seen), []);
    assert.deepEqual(results.outcomes, [
      outcomeOf("ends", "unsettled", { why }),
    ]);
    assert.deepEqual(results.searches, []);
  });
});

describe("the RAM a configuration's searches may use", () => {
  /**
   * The memory limit the verifier was compiled with.
   *
   * @param budgetMb - The machine's budget, in MB.
   * @param memoryMb - The configuration's own limit, in MB.
   * @returns The compiler's flag that sets it.
   */
  async function limit(
    budgetMb: number,
    memoryMb: number,
  ): Promise<string | undefined> {
    const { deps, seen } = fakes({ [GATE_CLAIM]: HOLDS });
    await checkModels(deps, [toy({ memoryMb })], { budgetMb });
    return builds(seen, "gcc")[0]?.args.find((arg) =>
      arg.startsWith("-DMEMLIM="),
    );
  }

  test("is the configuration's limit on a machine with more", async () => {
    assert.equal(await limit(4096, 100), "-DMEMLIM=100");
    assert.equal(await limit(4096, 4000), "-DMEMLIM=4000");
  });

  test("is the machine's budget when that is less", async () => {
    assert.equal(await limit(64, 100), "-DMEMLIM=64");
    assert.equal(await limit(2048, 4000), "-DMEMLIM=2048");
  });
});

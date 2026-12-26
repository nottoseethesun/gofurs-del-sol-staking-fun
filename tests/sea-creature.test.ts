/**
 * Tests of the Sea Creature sizes (`lib/prices/sea-creature.ts`): the
 * name `crypto-price-fetchers` gives a holding by the share it is of a
 * whole.
 *
 * The sizes and their bounds are the package's own. Its script names
 * each size with the share a holding must be below to have it: 0.05%
 * of a whole is a "Dabbing Dolphin", and a share of 1 or more is the
 * "Wide Ocean". The script is a file of the installed package, read
 * from this computer's disk and run in a worker thread: no test here
 * asks the network for anything.
 *
 * @module
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  openSeaCreatures,
  seaCreatureScript,
  seaCreaturesFrom,
  type OpenScript,
  type SeaCreatures,
} from "../lib/prices/sea-creature.ts";

/** A stand-in for a script the runner has opened. */
interface FakeScript {
  /** The script, as the module takes it. */
  readonly script: OpenScript;
  /** Each call made, as the function's name and its arguments. */
  readonly calls: Array<ReadonlyArray<unknown>>;
  /** How many times the script was stopped. */
  readonly closed: () => number;
}

/**
 * Makes a script that answers every call the same way.
 *
 * @param answer - What a call gives back.
 * @returns The script, and what was asked of it.
 */
function fakeScript(answer: () => Promise<unknown>): FakeScript {
  const calls: Array<ReadonlyArray<unknown>> = [];
  let closed = 0;
  return {
    script: {
      call: async (name, ...args) => {
        calls.push([name, ...args]);
        return answer();
      },
      close: async () => {
        closed += 1;
      },
    },
    calls,
    closed: () => closed,
  };
}

describe("seaCreatureScript", () => {
  test("the package's script is found from the address of its runner", () => {
    const script = seaCreatureScript(
      "file:///somewhere/node_modules/crypto-price-fetchers/apps-script-runner/index.js",
    );
    assert.equal(
      script.href,
      "file:///somewhere/node_modules/crypto-price-fetchers/crypto-price-fetchers/src/crypto-price-fetchers.gs",
    );
  });
});

describe("seaCreaturesFrom", () => {
  test("a share is named by the script's getSeaCreatureSize, asked with the share as it is", async () => {
    const fake = fakeScript(async () => "🐬 Dabbing Dolphin");
    const creatures = seaCreaturesFrom(fake.script);
    assert.equal(await creatures.sizeOf(0.0005), "🐬 Dabbing Dolphin");
    assert.equal(await creatures.sizeOf(0.8), "🐬 Dabbing Dolphin");
    assert.deepEqual(fake.calls, [
      ["getSeaCreatureSize", 0.0005],
      ["getSeaCreatureSize", 0.8],
    ]);
  });

  test("a share that is not a number above zero is asked as no share at all", async () => {
    const fake = fakeScript(async () => "🐚 Silent Shell");
    const creatures = seaCreaturesFrom(fake.script);
    for (const share of [
      0,
      -0.25,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      assert.equal(await creatures.sizeOf(share), "🐚 Silent Shell");
    }
    assert.deepEqual(
      fake.calls,
      Array.from({ length: 5 }, () => ["getSeaCreatureSize", 0]),
    );
  });

  test("an answer that is no name is an error, never shown as a size", async () => {
    for (const answer of [undefined, null, 7, ["🐬 Dabbing Dolphin"]]) {
      const creatures = seaCreaturesFrom(fakeScript(async () => answer).script);
      await assert.rejects(creatures.sizeOf(0.5), {
        name: "Error",
        message: "getSeaCreatureSize gave no size",
      });
    }
  });

  test("a failure of the script reaches the caller as it is", async () => {
    const failure = new Error("the worker thread has stopped");
    const creatures = seaCreaturesFrom(
      fakeScript(async () => {
        throw failure;
      }).script,
    );
    await assert.rejects(creatures.sizeOf(0.5), (thrown) => thrown === failure);
  });

  test("closing the namer stops the script, once", async () => {
    const fake = fakeScript(async () => "🐚 Silent Shell");
    const creatures = seaCreaturesFrom(fake.script);
    assert.equal(fake.closed(), 0);
    await creatures.close();
    assert.equal(fake.closed(), 1);
    assert.deepEqual(fake.calls, []);
  });
});

describe("openSeaCreatures, with the installed package's script", () => {
  /** The namer every test of this group asks, opened once. */
  const opened: Array<SeaCreatures> = [];

  /**
   * Names a share with the package's script.
   *
   * @param share - The share, as a fraction.
   * @returns The size.
   */
  async function sizeOf(share: number): Promise<string> {
    const [creatures] = opened;
    assert.ok(creatures !== undefined);
    return creatures.sizeOf(share);
  }

  before(async () => {
    opened.push(await openSeaCreatures());
  });

  after(async () => {
    for (const creatures of opened) {
      await creatures.close();
    }
  });

  test("0.05% of a whole is a Dabbing Dolphin, as the package's manual says", async () => {
    assert.equal(await sizeOf(0.0005), "🐬 Dabbing Dolphin");
  });

  test("each size is that of a share below its bound, from the Silent Shell to the Wide Ocean", async () => {
    /*- The package's bounds are ten times apart: a hundred-millionth
        of a whole, then a ten-millionth, up to the whole itself. */
    const sizes: Array<string> = [];
    for (const share of [
      0.000000005, 0.00000005, 0.0000005, 0.000005, 0.00005, 0.0005, 0.005,
      0.05, 0.5, 5,
    ]) {
      sizes.push(await sizeOf(share));
    }
    assert.deepEqual(sizes, [
      "🐚 Silent Shell",
      "🦐 Shy Shrimp",
      "🦀 Cool Crab",
      "🐢 Tinkering Turtle",
      "🦑 Swifty Squid",
      "🐬 Dabbing Dolphin",
      "🦈 Super Shark",
      "🐋 Winning Whale",
      "🔱 Prosperous Poseidon",
      "🌊 Wide Ocean",
    ]);
  });

  test("a share that reaches a bound has the next size", async () => {
    assert.equal(await sizeOf(0.001), "🦈 Super Shark");
    assert.equal(await sizeOf(0.1), "🔱 Prosperous Poseidon");
    assert.equal(await sizeOf(1), "🌊 Wide Ocean");
  });

  test("no share at all, and a share that cannot be worked out, are the smallest size", async () => {
    assert.equal(await sizeOf(0), "🐚 Silent Shell");
    assert.equal(await sizeOf(Number.NaN), "🐚 Silent Shell");
    assert.equal(await sizeOf(-1), "🐚 Silent Shell");
  });

  test("the pool's shares of the hand-worked stakers have the sizes of their percentages", async () => {
    /*- 80% and 15% of a pool are below the whole, 2.5% and 1.25% are
        below a tenth of it. */
    assert.equal(await sizeOf(0.8), "🔱 Prosperous Poseidon");
    assert.equal(await sizeOf(0.15), "🔱 Prosperous Poseidon");
    assert.equal(await sizeOf(0.025), "🐋 Winning Whale");
    assert.equal(await sizeOf(0.0125), "🐋 Winning Whale");
  });
});

/**
 * Tests of a transaction that is listed before its time is known, in
 * the pool's past (`lib/staking/history.ts`).
 *
 * An endpoint may list a new transaction some seconds before it knows
 * when the block was made. The activity map counts by day, so one with
 * no time has no day yet. The keeper leaves it out, and its next
 * reading lists it again. So it does with a final one too: another
 * endpoint may know its time. What is kept ends below it meanwhile.
 *
 * The pool's past is a list on a chain held in memory, each
 * transaction in a slot the test states.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SIGNATURES_PER_READ } from "../lib/chain/chain-client.ts";
import type { PoolHistory } from "../lib/staking/history.ts";
import { poolKeeper } from "./helpers/past-pool.ts";
import { listedAt as at, listedRun } from "./helpers/past-slots.ts";
import { utcSeconds as utc } from "./helpers/service-world.ts";

/** The newest slot the network has made final, when a test starts. */
const FINAL = 2_500n;

/** Two final transactions of one day, newest first. */
const OLD = [
  at(2_000n, "b", utc(2026, 10, 2, 9)),
  at(1_000n, "a", utc(2026, 10, 1)),
];

/** Each day of {@link OLD}. */
const OLD_DAYS = [
  { day: "2026-10-01", transactions: 1 },
  { day: "2026-10-02", transactions: 1 },
];

/** When the blocks of the newer transactions were made. */
const LATER = utc(2026, 10, 3, 12);

/**
 * How many transactions the map shows, over all its days.
 *
 * @param history - The keeper of the pool's past.
 * @returns The sum of the days' counts.
 */
function countedBy(history: PoolHistory): number {
  const days = history.activity()?.days ?? [];
  return days.reduce((sum, day) => sum + day.transactions, 0);
}

describe("createPoolHistory: a transaction listed before its time is known", () => {
  test("it is left out of the map, and counted once a later reading gives its time", async () => {
    const keeper = poolKeeper(OLD, { finalSlot: FINAL });
    const { history } = keeper;
    await history.catchUp(true);
    assert.deepEqual(history.activity()?.days, OLD_DAYS);
    keeper.put([at(5_000n, "new", null), ...OLD]);
    await history.catchUp(true);
    assert.deepEqual(history.activity()?.days, OLD_DAYS);
    keeper.put([at(5_000n, "new", LATER), ...OLD]);
    await history.catchUp(true);
    assert.deepEqual(history.activity()?.days, [
      ...OLD_DAYS,
      { day: "2026-10-03", transactions: 1 },
    ]);
    /*- Counted once, however often it is listed. */
    await history.catchUp(true);
    assert.equal(countedBy(history), 3);
  });

  test("the ones around it are counted once, though each reading lists them again until they are final", async () => {
    const keeper = poolKeeper(OLD, { finalSlot: FINAL });
    const { history, ranges } = keeper;
    await history.catchUp(true);
    const listed = (time: bigint | null) => [
      at(5_000n, "above", LATER),
      at(4_000n, "waits", time),
      at(3_000n, "below", LATER),
      ...OLD,
    ];
    keeper.put(listed(null));
    await history.catchUp(true);
    assert.equal(countedBy(history), 4);
    keeper.put(listed(LATER));
    await history.catchUp(true);
    assert.equal(ranges.at(-1)?.until, "b");
    assert.equal(countedBy(history), 5);
    /*- Once they are final, the newest of them is where a list stops. */
    keeper.makeFinal(5_500n);
    await history.catchUp(true);
    assert.equal(ranges.at(-1)?.until, "b");
    await history.catchUp(true);
    assert.equal(ranges.at(-1)?.until, "above");
    assert.equal(countedBy(history), 5);
  });

  test("the first reading counts it later too, though the endpoint listed nothing below it", async () => {
    const keeper = poolKeeper([at(5_000n, "only", null)], { finalSlot: FINAL });
    const { history } = keeper;
    await history.catchUp(true);
    assert.equal(countedBy(history), 0);
    assert.equal(history.openedAt(), null);
    keeper.put([at(5_000n, "only", LATER)]);
    await history.catchUp(true);
    assert.equal(countedBy(history), 1);
    assert.equal(history.openedAt(), LATER);
  });

  test("the first reading counts it later when it stood on the second page", async () => {
    const top = listedRun(SIGNATURES_PER_READ, "top", 9_000n, LATER);
    const keeper = poolKeeper([...top, at(5_000n, "waits", null), ...OLD], {
      finalSlot: FINAL,
    });
    const { history, ranges } = keeper;
    await history.catchUp(true);
    assert.equal(countedBy(history), SIGNATURES_PER_READ + 2);
    keeper.put([...top, at(5_000n, "waits", LATER), ...OLD]);
    await history.catchUp(true);
    assert.equal(ranges.at(-1)?.until, "b");
    assert.equal(countedBy(history), SIGNATURES_PER_READ + 3);
  });

  test("one that is final and has no time is listed again too, and what is kept ends below it", async () => {
    const newer = at(2_300n, "newer", LATER);
    const keeper = poolKeeper([newer, at(2_200n, "waits", null), ...OLD], {
      finalSlot: FINAL,
    });
    const { history, ranges, logs } = keeper;
    await history.catchUp(true);
    assert.match(logs.join("\n"), /without their time yet= 1, read in/);
    /*- The one above it is counted, and is final. But an edge that
        covered it would cover the one without a time as well. */
    assert.equal(countedBy(history), 3);
    assert.deepEqual(history.kept()?.edge, {
      slot: 2_000n,
      signatures: ["b"],
    });
    assert.deepEqual(history.kept()?.days, OLD_DAYS);
    /*- Another endpoint knows the time. */
    keeper.put([newer, at(2_200n, "waits", LATER), ...OLD]);
    await history.catchUp(true);
    assert.equal(ranges.at(-1)?.until, "b");
    assert.equal(countedBy(history), 4);
    assert.deepEqual(history.kept()?.edge, {
      slot: 2_300n,
      signatures: ["newer"],
    });
  });

  test("one that becomes final with no time is not let go", async () => {
    const past = [at(5_000n, "waits", null), ...OLD];
    const keeper = poolKeeper(past, { finalSlot: FINAL });
    const { history, ranges } = keeper;
    await history.catchUp(true);
    keeper.makeFinal(5_500n);
    await history.catchUp(true);
    await history.catchUp(true);
    assert.equal(ranges.at(-1)?.until, "b");
    assert.equal(countedBy(history), 2);
    keeper.put([at(5_000n, "waits", LATER), ...OLD]);
    await history.catchUp(true);
    assert.equal(countedBy(history), 3);
    assert.deepEqual(history.kept()?.edge, {
      slot: 5_000n,
      signatures: ["waits"],
    });
  });

  test("what is kept never covers one that still waits", async () => {
    const keeper = poolKeeper([at(5_000n, "waits", null), ...OLD], {
      finalSlot: FINAL,
    });
    const { history } = keeper;
    await history.catchUp(true);
    assert.deepEqual(history.kept()?.edge, {
      slot: 2_000n,
      signatures: ["b"],
    });
    keeper.put([at(5_000n, "waits", LATER), ...OLD]);
    keeper.makeFinal(5_500n);
    await history.catchUp(true);
    assert.deepEqual(history.kept()?.edge, {
      slot: 5_000n,
      signatures: ["waits"],
    });
    assert.equal(countedBy(history), 3);
  });
});

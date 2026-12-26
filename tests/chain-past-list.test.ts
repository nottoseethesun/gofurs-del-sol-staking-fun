/**
 * Tests of the reading of an address's list, page by page, back to
 * where an earlier reading stopped (`lib/chain/past-list.ts`).
 *
 * An endpoint does not say which page is the last. So most tests are of
 * where a reading ends: at the edge, at the address's first
 * transaction, or at a page that is far from full, and never at one
 * that is merely short.
 *
 * The list is held in memory. What answers for it gives a set number of
 * transactions at a time, and a test reads which pages were asked for.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  FEWEST_PER_READ,
  SIGNATURES_PER_READ,
  type SignatureInfo,
  type SignatureRange,
} from "../lib/chain/chain-client.ts";
import {
  listNewer,
  type ListAsk,
  type PastList,
} from "../lib/chain/past-list.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { listedAt, listedRun } from "./helpers/past-slots.ts";

/** When every transaction of these tests was: seconds since 1970. */
const AT = 1_790_000_000n;

/** The address whose list is read. */
const ADDRESS = dummyAddress(5);

/** What a reading found, and what it asked for. */
interface Listed {
  /** What it found. */
  readonly found: PastList;
  /** The range of each page it asked for, in order. */
  readonly ranges: ReadonlyArray<SignatureRange>;
}

/**
 * Reads a list.
 *
 * @param all - The list, newest first.
 * @param ask - Where the reading is to stop; the whole list, with its
 *   first transaction not known, when omitted.
 * @param sizes - How many transactions each page holds at most, in the
 *   order the pages are asked for; a full page after those.
 * @returns What the reading found, and what it asked for.
 */
async function read(
  all: ReadonlyArray<SignatureInfo>,
  ask: Partial<ListAsk> = {},
  sizes: ReadonlyArray<number> = [],
): Promise<Listed> {
  const ranges: Array<SignatureRange> = [];
  const placeOf = (signature: string | null): number =>
    all.findIndex((entry) => entry.signature === signature);
  const found = await listNewer(
    {
      signatures: async (_address, range) => {
        const size = sizes[ranges.length] ?? SIGNATURES_PER_READ;
        ranges.push(range);
        const from = placeOf(range.before) + 1;
        const stop = placeOf(range.until);
        return all
          .slice(from, stop < 0 ? undefined : Math.max(from, stop))
          .slice(0, size);
      },
    },
    { address: ADDRESS, edge: null, first: null, maxPages: 5, ...ask },
  );
  return { found, ranges };
}

/**
 * Makes a list of transactions, each in a slot of its own.
 *
 * @param length - How many.
 * @returns The list, newest first: `tx-0` is the newest.
 */
function run(length: number): Array<SignatureInfo> {
  return listedRun(length, "tx", 90_000n, AT);
}

describe("listNewer: the end of a list whose first transaction is not known", () => {
  test("is a page far from full, an empty one too", async () => {
    for (const length of [0, 1, FEWEST_PER_READ - 1]) {
      const all = run(length);
      const { found, ranges } = await read(all);
      assert.deepEqual(found, { entries: all, whole: true });
      assert.deepEqual(ranges, [{ before: null, until: null }]);
    }
  });

  test("is not a page that is short: the endpoint is asked for what comes after it", async () => {
    const all = run(1_100);
    const { found, ranges } = await read(all, {}, [FEWEST_PER_READ, 600]);
    assert.deepEqual(found, { entries: all, whole: true });
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: `tx-${FEWEST_PER_READ - 2}`, until: null },
      { before: "tx-1097", until: null },
    ]);
  });

  test("is the empty page after a full one", async () => {
    const all = run(SIGNATURES_PER_READ);
    const { found, ranges } = await read(all);
    assert.deepEqual(found, { entries: all, whole: true });
    assert.equal(ranges.length, 2);
  });
});

describe("listNewer: a whole list whose first transaction is known", () => {
  test("ends with that transaction, and asks for no page after it", async () => {
    const all = run(SIGNATURES_PER_READ + 5);
    const { found, ranges } = await read(all, { first: "tx-1004" });
    assert.deepEqual(found, { entries: all, whole: true });
    assert.equal(ranges.length, 2);
    const full = run(SIGNATURES_PER_READ);
    const one = await read(full, { first: "tx-999" });
    assert.deepEqual(one.found, { entries: full, whole: true });
    assert.equal(one.ranges.length, 1);
  });

  test("goes on after any page that lacks it, however short", async () => {
    const all = run(40);
    const { found, ranges } = await read(all, { first: "tx-39" }, [3, 2, 9]);
    assert.deepEqual(found, { entries: all, whole: true });
    assert.equal(ranges.length, 4);
  });

  test("is refused when the endpoint has no more, and never gave it", async () => {
    await assert.rejects(read(run(7), { first: "gone" }), {
      message:
        `the list of ${ADDRESS} ended after 7 transactions, and does not ` +
        "hold its first",
    });
    await assert.rejects(read([], { first: "gone" }), {
      message: /ended after 0 transactions, and does not hold its first$/,
    });
  });
});

describe("listNewer: what is newer than an edge", () => {
  const all = run(3_000);
  const edge = { slot: all[1_400]?.slot ?? 0n, signatures: ["tx-1400"] };

  test("stops where the endpoint does, at the edge's first transaction", async () => {
    const { found, ranges } = await read(all, { edge });
    assert.deepEqual(found, { entries: all.slice(0, 1_400), whole: true });
    assert.deepEqual(ranges, [
      { before: null, until: "tx-1400" },
      { before: "tx-998", until: "tx-1400" },
    ]);
  });

  test("needs no page when nothing is newer but the one that says so", async () => {
    const { found, ranges } = await read(all.slice(1_400), { edge });
    assert.deepEqual(found, { entries: [], whole: true });
    assert.equal(ranges.length, 1);
  });

  test("goes on after a page that is short before the edge is reached", async () => {
    const { found, ranges } = await read(all, { edge }, [800]);
    assert.deepEqual(found, { entries: all.slice(0, 1_400), whole: true });
    assert.deepEqual(ranges[1], { before: "tx-798", until: "tx-1400" });
  });

  test("ends at the first transaction below the edge, where the endpoint lists on past it", async () => {
    const unknown = { slot: edge.slot, signatures: ["elsewhere", "tx-1400"] };
    const { found, ranges } = await read(all, { edge: unknown });
    /*- The one of the edge's slot that the edge names is passed over. */
    assert.deepEqual(found, { entries: all.slice(0, 1_400), whole: true });
    assert.equal(ranges.length, 2);
  });

  test("takes one of the edge's own slot that the edge does not name", async () => {
    const late = listedAt(edge.slot, "late", AT);
    const list = [...all.slice(0, 1_400), late, ...all.slice(1_400)];
    const { found } = await read(list, { edge });
    assert.deepEqual(found, {
      entries: [...all.slice(0, 1_400), late],
      whole: true,
    });
  });

  test("does not look for the address's first transaction", async () => {
    const { found } = await read(all.slice(1_390), { edge, first: "gone" });
    assert.deepEqual(found, { entries: all.slice(1_390, 1_400), whole: true });
  });
});

describe("listNewer: pages", () => {
  test("a transaction two pages both hold is taken once", async () => {
    /*- Three slots of 400: each page ends inside one, and the next page
        lists that slot again, whole. */
    const all = run(1_200).map((entry, at) => ({
      ...entry,
      slot: 9_000n - BigInt(Math.floor(at / 400)),
    }));
    const { found, ranges } = await read(all);
    assert.deepEqual(found, { entries: all, whole: true });
    assert.deepEqual(ranges[1], { before: "tx-799", until: null });
  });

  test("a list longer than the pages allowed is not whole, and says so", async () => {
    const all = run(3 * SIGNATURES_PER_READ);
    const { found, ranges } = await read(all, { maxPages: 2 });
    assert.equal(found.whole, false);
    assert.equal(ranges.length, 2);
    assert.deepEqual(found.entries, all.slice(0, 1_999));
  });

  test("a failure is handed on, and the signal goes to each request", async () => {
    const { signal } = new AbortController();
    const signals: Array<AbortSignal | undefined> = [];
    const down = new Error("the endpoint is down");
    await assert.rejects(
      listNewer(
        {
          signatures: async (_address, _range, given) => {
            signals.push(given);
            throw down;
          },
        },
        { address: ADDRESS, edge: null, first: null, maxPages: 5, signal },
      ),
      down,
    );
    assert.deepEqual(signals, [signal]);
  });
});

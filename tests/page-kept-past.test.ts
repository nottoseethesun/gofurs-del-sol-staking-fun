/**
 * Tests of what the page works out before it keeps the chain's past in
 * its browser (`app/staking/ui/kept-past.ts`): reading what the
 * storage held, finding a wallet's past in it, putting a wallet's past
 * first, cutting a store down to its budget, and adding what the app
 * gives to what the storage holds.
 *
 * The page reads of a kept past only what it is of, how far each part
 * reaches, and when it was read. A stored value of any other shape
 * counts as nothing kept, and is never mended. The wallets' pasts stand
 * the most recently seen first, and what does not fit is let go from
 * the end. Two readings of one past are joined part by part, and the
 * part that reaches further stays.
 *
 * A store's size is its length as JSON. The sizes here are counted by
 * hand: a store that keeps nothing is `{"pool":null,"wallets":[]}`, 26
 * characters, and a wallet's past of the tests is such as
 * `{"wallet":"a","at":1}`, 21 characters.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  KEPT_KEY,
  fitted,
  merged,
  storeOf,
  walletIn,
  withWallet,
  type Kept,
  type KeptLimits,
  type KeptOfWallet,
  type KeptStore,
} from "../app/staking/ui/kept-past.ts";
import { LAST_MOMENT } from "../lib/staking/kept-join.ts";
import type { KeptNumber } from "../lib/staking/kept-past.ts";
import type { KeptView } from "../lib/staking/view-types.ts";
import { keptPool, keptView, keptWallet } from "./helpers/page-kept.ts";

/** A store that keeps nothing. */
const NOTHING: KeptStore = { pool: null, wallets: [] };

/** Three wallets' pasts, each 21 characters long as JSON. */
const A: KeptOfWallet = { wallet: "a", at: 1 };
const B: KeptOfWallet = { wallet: "b", at: 2 };
const C: KeptOfWallet = { wallet: "c", at: 3 };

/** A fourth wallet's past. */
const D: KeptOfWallet = { wallet: "d", at: 4 };

/** The pool's past, 8 characters long as JSON: `{"at":7}`. */
const POOL: Kept = { at: 7 };

/** The present moment of these tests: after every reading in them. */
const NOW = 1_000;

/** Limits no store of these tests reaches. */
const ROOMY: KeptLimits = { wallets: 20, characters: 100_000 };

/**
 * Lists whose pasts a store keeps, in its order.
 *
 * @param store - The store.
 * @returns Each wallet.
 */
function walletsOf(store: KeptStore): Array<string> {
  return store.wallets.map(({ wallet }) => wallet);
}

describe("KEPT_KEY", () => {
  test("names the app, so that no other page's key is taken for it", () => {
    assert.equal(KEPT_KEY, "gofurs-del-sol-staking:past");
  });
});

describe("storeOf", () => {
  test("gives the store for a value that keeps nothing", () => {
    assert.deepEqual(storeOf({ pool: null, wallets: [] }), NOTHING);
  });

  test("gives the store for a value of the store's shape, with all that each past holds", () => {
    const value = {
      pool: { at: 5, genesis: "made-up", counts: [1, 0, 2] },
      wallets: [
        { wallet: "a", at: 9, numbers: [{ number: 0 }] },
        { wallet: "b", at: 4, numbers: [] },
      ],
    };
    assert.deepEqual(storeOf(structuredClone(value)), value);
  });

  test("gives the store for the whole shapes the app gives to keep", () => {
    const value = { pool: keptPool(5), wallets: [keptWallet(1, 9)] };
    assert.deepEqual(storeOf(structuredClone(value)), value);
  });

  test("takes every moment the app takes of a kept past", () => {
    for (const at of [0, 1, LAST_MOMENT]) {
      const value = { pool: { at }, wallets: [{ wallet: "a", at }] };
      assert.deepEqual(storeOf(value), value, String(at));
    }
  });

  test("takes a value that is no object for nothing kept", () => {
    for (const value of [null, undefined, 7, "kept", true, [], [A]]) {
      assert.deepEqual(storeOf(value), NOTHING, JSON.stringify(value));
    }
  });

  test("takes a value with a key the store does not have for nothing kept", () => {
    for (const value of [
      { pool: POOL, wallets: [A], version: 2 },
      { pool: null, wallets: [], at: 5 },
    ]) {
      assert.deepEqual(storeOf(value), NOTHING, JSON.stringify(value));
    }
  });

  test("takes a value that lacks the pool's place or the wallets' for nothing kept", () => {
    for (const value of [{}, { wallets: [A] }, { pool: POOL }]) {
      assert.deepEqual(storeOf(value), NOTHING, JSON.stringify(value));
    }
  });

  test("takes a pool's past that does not say when it was read, as a moment the app takes, for nothing kept", () => {
    for (const pool of [
      {},
      { counts: [1] },
      { at: "5" },
      { at: 1.5 },
      { at: null },
      { at: Number.NaN },
      { at: LAST_MOMENT + 1 },
      { at: -1 },
      [5],
      "pool",
      5,
    ]) {
      const value = { pool, wallets: [A] };
      assert.deepEqual(storeOf(value), NOTHING, JSON.stringify(value));
    }
  });

  test("takes wallets that are no list for nothing kept", () => {
    for (const wallets of [null, {}, "a", 3, { 0: A, length: 1 }]) {
      const value = { pool: POOL, wallets };
      assert.deepEqual(storeOf(value), NOTHING, JSON.stringify(value));
    }
  });

  test("takes a wallet's past that names no wallet, or not when it was read, for nothing kept", () => {
    for (const entry of [
      { at: 1 },
      { wallet: 7, at: 1 },
      { wallet: null, at: 1 },
      { wallet: "a" },
      { wallet: "a", at: "1" },
      { wallet: "a", at: 0.5 },
      null,
      "a",
      [A],
    ]) {
      const value = { pool: POOL, wallets: [entry] };
      assert.deepEqual(storeOf(value), NOTHING, JSON.stringify(value));
    }
  });

  test("never mends a value: one part of another shape, and nothing of it is kept", () => {
    const badWallet = { pool: POOL, wallets: [A, { wallet: "b" }, C] };
    const badPool = { pool: { read: 7 }, wallets: [A, B] };
    assert.deepEqual(storeOf(badWallet), NOTHING);
    assert.deepEqual(storeOf(badPool), NOTHING);
  });

  test("changes nothing of the value it reads", () => {
    const value = { pool: { at: 5 }, wallets: [{ wallet: "a", at: 1 }] };
    const before = structuredClone(value);
    storeOf(value);
    assert.deepEqual(value, before);
  });
});

describe("walletIn", () => {
  test("finds a wallet's past among the wallets'", () => {
    const store = { pool: POOL, wallets: [A, B, C] };
    assert.equal(walletIn(store, "b"), B);
    assert.equal(walletIn(store, "a"), A);
  });

  test("gives null for a wallet whose past is not kept", () => {
    assert.equal(walletIn({ pool: POOL, wallets: [A, B] }, "c"), null);
    assert.equal(walletIn(NOTHING, "a"), null);
  });

  test("takes a wallet by its whole name alone", () => {
    const store = { pool: null, wallets: [{ wallet: "ab", at: 1 }] };
    assert.equal(walletIn(store, "a"), null);
    assert.equal(walletIn(store, "AB"), null);
  });
});

describe("withWallet", () => {
  test("puts the wallet's past first, and keeps the others in their order", () => {
    const store = { pool: POOL, wallets: [A, B] };
    assert.deepEqual(withWallet(store, C, 5), {
      pool: POOL,
      wallets: [C, A, B],
    });
  });

  test("starts the list in a store that keeps no wallet's past", () => {
    assert.deepEqual(withWallet(NOTHING, A, 5), { pool: null, wallets: [A] });
  });

  test("puts the wallet's past in place of the one kept for the same wallet", () => {
    const later: KeptOfWallet = { wallet: "b", at: 8, numbers: [1] };
    const store = withWallet({ pool: null, wallets: [A, B, C] }, later, 5);
    assert.deepEqual(store.wallets, [later, A, C]);
  });

  test("keeps no more wallets' pasts than allowed: those seen longest ago are let go", () => {
    const store = { pool: null, wallets: [A, B, C] };
    assert.deepEqual(walletsOf(withWallet(store, D, 4)), ["d", "a", "b", "c"]);
    assert.deepEqual(walletsOf(withWallet(store, D, 3)), ["d", "a", "b"]);
    assert.deepEqual(walletsOf(withWallet(store, D, 2)), ["d", "a"]);
    assert.deepEqual(walletsOf(withWallet(store, D, 1)), ["d"]);
  });

  test("counts a wallet once when its past takes the place of an older one", () => {
    const later: KeptOfWallet = { wallet: "c", at: 8 };
    const store = withWallet({ pool: null, wallets: [A, B, C] }, later, 3);
    assert.deepEqual(store.wallets, [later, A, B]);
  });

  test("leaves the pool's past as it is, and changes nothing of the store it was given", () => {
    const store = { pool: POOL, wallets: [A, B] };
    const before = structuredClone(store);
    assert.equal(withWallet(store, C, 2).pool, POOL);
    assert.deepEqual(store, before);
  });
});

describe("fitted", () => {
  /** Three wallets' pasts and no pool's: 91 characters as JSON. */
  const THREE: KeptStore = { pool: null, wallets: [A, B, C] };

  /** The same with the pool's past: 95 characters as JSON. */
  const POOLED: KeptStore = { pool: POOL, wallets: [A, B, C] };

  test("the stores of these tests have the sizes counted by hand", () => {
    assert.equal(JSON.stringify(NOTHING).length, 26);
    assert.equal(JSON.stringify(A).length, 21);
    assert.equal(JSON.stringify(THREE).length, 26 + 3 * 21 + 2);
    assert.equal(JSON.stringify(POOLED).length, 95);
  });

  test("leaves a store that fits as it is, to the last character", () => {
    assert.deepEqual(fitted(THREE, 91), THREE);
    assert.deepEqual(fitted(THREE, 100_000), THREE);
    assert.deepEqual(fitted(NOTHING, 26), NOTHING);
  });

  test("lets go of the wallet seen longest ago when one character is lacking", () => {
    assert.deepEqual(fitted(THREE, 90), { pool: null, wallets: [A, B] });
  });

  test("lets go of as many wallets as it takes, from the end", () => {
    assert.deepEqual(walletsOf(fitted(THREE, 69)), ["a", "b"]);
    assert.deepEqual(walletsOf(fitted(THREE, 68)), ["a"]);
    assert.deepEqual(walletsOf(fitted(THREE, 47)), ["a"]);
    assert.deepEqual(fitted(THREE, 46), NOTHING);
  });

  test("keeps the pool's past for as long as it fits alone", () => {
    assert.deepEqual(fitted(POOLED, 94), { pool: POOL, wallets: [A, B] });
    assert.deepEqual(fitted(POOLED, 30), { pool: POOL, wallets: [] });
  });

  test("keeps nothing when even the pool's past alone is too long", () => {
    assert.deepEqual(fitted(POOLED, 29), NOTHING);
    assert.deepEqual(fitted({ pool: POOL, wallets: [] }, 29), NOTHING);
  });

  test("changes nothing of the store it was given", () => {
    const store = { pool: POOL, wallets: [A, B, C] };
    const before = structuredClone(store);
    fitted(store, 60);
    assert.deepEqual(store, before);
  });
});

describe("merged", () => {
  test("takes the pool's past where none is stored", () => {
    const pool = keptPool(9);
    assert.deepEqual(merged(NOTHING, keptView(pool), ROOMY, NOW), {
      pool,
      wallets: [],
    });
  });

  test("keeps the reading of the pool that reaches further, the app's", () => {
    const stored = { pool: keptPool(5, [1]), wallets: [A] };
    const later = keptPool(9, [1, 4]);
    assert.deepEqual(merged(stored, keptView(later), ROOMY, NOW), {
      pool: later,
      wallets: [A],
    });
  });

  test("leaves the stored reading of the pool alone when it reaches further, or the app gives the same", () => {
    const stored = { pool: keptPool(9, [1, 4]), wallets: [A] };
    for (const given of [keptPool(5, [1]), keptPool(9, [1, 4])]) {
      const next = merged(stored, keptView(given), ROOMY, NOW);
      assert.deepEqual(next, stored, `a reading at ${given.at}`);
    }
  });

  test("a later reading of the pool that reaches less far takes nothing away, and tells when the past was last read", () => {
    const stored = { pool: keptPool(9, [1, 4]), wallets: [] };
    const later = { ...keptPool(5, [1]), at: 30 };
    assert.deepEqual(merged(stored, keptView(later), ROOMY, NOW).pool, {
      ...stored.pool,
      at: 30,
    });
  });

  test("a stored moment still to come, from a clock that was wrong, counts as the present one", () => {
    const stored = {
      pool: { ...keptPool(5, [1]), at: 5_000 },
      wallets: [{ ...keptWallet(1, 5), at: 7_000 }],
    };
    const view = keptView(keptPool(9, [1, 4]), keptWallet(1, 9));
    assert.deepEqual(merged(stored, view, ROOMY, NOW), {
      pool: { ...keptPool(9, [1, 4]), at: NOW },
      wallets: [{ ...keptWallet(1, 9), at: NOW }],
    });
  });

  test("a stored past of another pool or network, or that does not say how far it reaches, gives way to the app's", () => {
    const given = keptPool(5);
    const further = keptPool(9);
    const { edge: _left, ...endless } = further;
    for (const pool of [
      { ...further, genesis: "another" },
      { ...further, stakePool: "another" },
      { ...further, edge: null },
      { ...further, edge: { slot: "509", signatures: [] } },
      { ...further, edge: { slot: 509 } },
      endless,
    ]) {
      const next = merged({ pool, wallets: [] }, keptView(given), ROOMY, NOW);
      assert.deepEqual(next.pool, given, JSON.stringify(pool));
    }
  });

  test("puts a wallet's past first where none is stored for it", () => {
    const stored = { pool: POOL, wallets: [keptWallet(1, 3)] };
    const read = keptWallet(2, 6);
    assert.deepEqual(merged(stored, keptView(null, read), ROOMY, NOW), {
      pool: POOL,
      wallets: [read, keptWallet(1, 3)],
    });
  });

  test("puts a reading of a wallet that reaches further in place of the one stored, and first", () => {
    const stored = {
      pool: null,
      wallets: [keptWallet(1, 3), keptWallet(2, 4), keptWallet(3, 5)],
    };
    const later = keptWallet(2, 8);
    const next = merged(stored, keptView(null, later), ROOMY, NOW);
    assert.deepEqual(next.wallets, [later, keptWallet(1, 3), keptWallet(3, 5)]);
  });

  test("keeps a wallet's stored past when the app's reading reaches no further, and puts it first", () => {
    const stored = {
      pool: null,
      wallets: [keptWallet(1, 3), keptWallet(2, 4)],
    };
    for (const at of [2, 4]) {
      const view = keptView(null, keptWallet(2, at));
      assert.deepEqual(merged(stored, view, ROOMY, NOW).wallets, [
        keptWallet(2, 4),
        keptWallet(1, 3),
      ]);
    }
  });

  /**
   * Makes a wallet's past of several stake numbers.
   *
   * @param at - When it was read.
   * @param slots - How far each number's part reaches, by number.
   * @returns The past, with the numbers in the order they are given.
   */
  const walletOf = (
    at: number,
    slots: ReadonlyArray<readonly [number, number]>,
  ) => ({
    ...keptWallet(1, at),
    numbers: slots.map(([number, slot]): KeptNumber => ({
      number,
      edge: { slot, signatures: [`in slot ${slot}`] },
      stakes: [],
    })),
  });

  test("joins two readings of a wallet number by number: the part that reaches further stays", () => {
    /*- The app's reading is the later one. A provider had no record of
        a transaction of number 0, which the app read less far, nor of
        any of number 3. */
    const stored = walletOf(3, [
      [0, 700],
      [1, 400],
      [3, 650],
    ]);
    const given = walletOf(8, [
      [0, 500],
      [1, 600],
      [2, 550],
    ]);
    const next = merged(
      { pool: null, wallets: [stored] },
      keptView(null, given),
      ROOMY,
      NOW,
    );
    assert.deepEqual(next.wallets, [
      walletOf(8, [
        [0, 700],
        [1, 600],
        [2, 550],
        [3, 650],
      ]),
    ]);
  });

  test("lists the numbers of a joined past in rising order, as the app wants them back", () => {
    const stored = walletOf(3, [[0, 700]]);
    const given = walletOf(8, [
      [1, 600],
      [2, 550],
    ]);
    const next = merged(
      { pool: null, wallets: [stored] },
      keptView(null, given),
      ROOMY,
      NOW,
    );
    assert.deepEqual(next.wallets, [
      walletOf(8, [
        [0, 700],
        [1, 600],
        [2, 550],
      ]),
    ]);
  });

  test("a wallet's stored past that is of something else, or of another shape, gives way to the app's", () => {
    const given = walletOf(8, [[0, 500]]);
    const further = walletOf(3, [[0, 700]]);
    for (const [name, stored] of [
      ["another network", { ...further, genesis: "another" }],
      ["another pool", { ...further, stakePool: "another" }],
      ["other reward vaults", { ...further, rewardVaults: ["another"] }],
      ["no list of numbers", { ...further, numbers: { 0: 1 } }],
      ["a number without a place", { ...further, numbers: [{ number: 0 }] }],
      [
        "a place without a number",
        { ...further, numbers: [{ edge: { slot: 700, signatures: [] } }] },
      ],
    ] as const) {
      const store = { pool: null, wallets: [stored] };
      const next = merged(store, keptView(null, given), ROOMY, NOW);
      assert.deepEqual(next.wallets, [given], name);
    }
  });

  test("takes both parts of one answer", () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    const view = keptView(keptPool(9), keptWallet(1, 9));
    assert.deepEqual(merged(stored, view, ROOMY, NOW), {
      pool: view.pool,
      wallets: [view.wallet],
    });
  });

  test("ignores a part the app does not give", () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    assert.deepEqual(merged(stored, keptView(null), ROOMY, NOW), stored);
    const read = keptWallet(2, 6);
    assert.deepEqual(
      merged(stored, keptView(null, read), ROOMY, NOW).pool,
      keptPool(5),
    );
    assert.deepEqual(
      merged(stored, keptView(keptPool(9)), ROOMY, NOW).wallets,
      [keptWallet(1, 3)],
    );
  });

  test("never takes a part of another shape, which would make all that is stored count as nothing kept", () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    const undated = { ...keptPool(9), at: "9" };
    const unnamed = { ...keptWallet(2, 9), wallet: null };
    const view = { pool: undated, wallet: unnamed } as unknown as KeptView;
    const next = merged(stored, view, ROOMY, NOW);
    assert.deepEqual(next, stored);
    assert.deepEqual(storeOf(structuredClone(next)), stored);
  });

  test("keeps no more wallets' pasts than the limit, the most recently seen first", () => {
    const stored = {
      pool: null,
      wallets: [keptWallet(1, 3), keptWallet(2, 4)],
    };
    const read = keptWallet(3, 6);
    const limits = { wallets: 2, characters: 100_000 };
    const next = merged(stored, keptView(null, read), limits, NOW);
    assert.deepEqual(next.wallets, [read, keptWallet(1, 3)]);
  });

  test("keeps no more characters than the limit: the wallet seen longest ago is let go first", () => {
    const stored = {
      pool: keptPool(5),
      wallets: [keptWallet(1, 3), keptWallet(2, 4)],
    };
    const read = keptWallet(3, 6);
    const two = { pool: keptPool(5), wallets: [read, keptWallet(1, 3)] };
    const room = JSON.stringify(two).length;
    const view = keptView(null, read);
    const roomFor = (characters: number) => ({ wallets: 20, characters });
    assert.deepEqual(merged(stored, view, roomFor(room), NOW), two);
    assert.deepEqual(merged(stored, view, roomFor(room - 1), NOW), {
      pool: keptPool(5),
      wallets: [read],
    });
  });

  test("cuts what is stored down to the characters allowed even when the app gives nothing new", () => {
    const stored = { pool: null, wallets: [A, B, C] };
    const limits = { wallets: 20, characters: 69 };
    const next = merged(stored, keptView(null), limits, NOW);
    assert.deepEqual(next, { pool: null, wallets: [A, B] });
  });

  test("cuts what is stored down to the wallets allowed even when the app gives no wallet's past", () => {
    const stored = { pool: null, wallets: [A, B, C] };
    const limits = { wallets: 2, characters: 100_000 };
    assert.deepEqual(merged(stored, keptView(null), limits, NOW).wallets, [
      A,
      B,
    ]);
    const pooled = merged(stored, keptView(keptPool(9)), limits, NOW);
    assert.deepEqual(pooled, { pool: keptPool(9), wallets: [A, B] });
  });

  test("changes neither what is stored nor what the app gave", () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    const view = keptView(keptPool(9), keptWallet(2, 6));
    const before = structuredClone({ stored, view });
    merged(stored, view, { wallets: 1, characters: 100_000 }, NOW);
    assert.deepEqual({ stored, view }, before);
  });
});

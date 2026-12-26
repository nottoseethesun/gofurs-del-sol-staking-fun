/**
 * Tests of the check of what a browser kept of the chain's past
 * (`lib/staking/kept-schema.ts`), before the app uses any of it.
 *
 * What the page hands back sat in the browser's local storage, where
 * the person, the browser or another program can change it. So it is
 * checked like any request: the shape is closed, every address,
 * signature and amount is held to its form, and every list to a
 * length. A value that does not fit counts as nothing kept: the checker
 * answers `null`, mends nothing, and never throws.
 *
 * Each case starts from a past as the app itself writes it
 * (`helpers/kept-samples.ts`), with one thing changed.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { keptPoolOf, keptWalletOf } from "../lib/staking/kept-past.ts";
import { keptChecker } from "../lib/staking/kept-schema.ts";
import {
  dummySignature,
  sampleOf,
  samplePoolPast,
  sampleWalletKept,
  storedPool,
  storedWallet,
} from "./helpers/kept-samples.ts";
import { model } from "./helpers/staking-model.ts";

/** One place in a kept past where an object stands. */
interface Place {
  /** What a failed check calls the place. */
  readonly name: string;
  /** The object that stands there, in a past the app wrote. */
  readonly object: object;
  /** Writes the whole kept past, with another value in the place. */
  readonly put: (value: unknown) => unknown;
  /** The check the whole kept past is put to. */
  readonly check: (kept: unknown) => unknown;
  /** The keys the object must have. */
  readonly required: ReadonlyArray<string>;
}

/** Each place in the two kept pasts where an object stands. */
interface Places {
  /** The pool's past. */
  readonly pool: Place;
  /** How far the pool's list was taken. */
  readonly poolEdge: Place;
  /** A wallet's past. */
  readonly wallet: Place;
  /** The wallet's stake number 0. */
  readonly number: Place;
  /** How far that number's list was taken. */
  readonly numberEdge: Place;
  /** The first stake of that number, which was unstaked. */
  readonly stake: Place;
}

/**
 * One field of a kept past: the place it is in, its key, and, for a
 * field that is a list, what turns a value into the list.
 */
type Field = readonly [
  place: Place,
  key: string,
  wrap?: (value: unknown) => unknown,
];

/**
 * Finds each place of the sample pasts, as a browser keeps them.
 *
 * @returns The places.
 */
function places(): Places {
  const checker = keptChecker();
  const pool = storedPool();
  const wallet = storedWallet();
  const [zero, two] = wallet.numbers;
  assert.ok(zero !== undefined && two !== undefined);
  const [ended, open] = zero.stakes;
  assert.ok(ended !== undefined && open !== undefined);
  const number = (value: unknown): unknown => ({
    ...wallet,
    numbers: [value, two],
  });
  return {
    pool: {
      name: "the pool's past",
      object: pool,
      put: (value) => value,
      check: checker.pool,
      required: ["genesis", "stakePool", "at", "edge", "from", "counts"],
    },
    poolEdge: {
      name: "the pool's edge",
      object: pool.edge,
      put: (edge) => ({ ...pool, edge }),
      check: checker.pool,
      required: ["slot", "signatures"],
    },
    wallet: {
      name: "a wallet's past",
      object: wallet,
      put: (value) => value,
      check: checker.wallet,
      required: [
        "genesis",
        "stakePool",
        "rewardVaults",
        "wallet",
        "at",
        "numbers",
      ],
    },
    number: {
      name: "a stake number",
      object: zero,
      put: number,
      check: checker.wallet,
      required: ["number", "edge", "stakes"],
    },
    numberEdge: {
      name: "a stake number's edge",
      object: zero.edge,
      put: (edge) => number({ ...zero, edge }),
      check: checker.wallet,
      required: ["slot", "signatures"],
    },
    stake: {
      name: "a stake",
      object: ended,
      put: (stake) => number({ ...zero, stakes: [stake, open] }),
      check: checker.wallet,
      required: ["amount", "lockup", "from", "by", "paid", "claims"],
    },
  };
}

/**
 * Tells whether a kept past is taken with one key of one object set.
 *
 * @param place - The object's place.
 * @param key - The key.
 * @param value - What the key holds.
 * @returns Whether the check took the whole kept past.
 */
function taken(place: Place, key: string, value: unknown): boolean {
  return place.check(place.put({ ...place.object, [key]: value })) !== null;
}

/**
 * Checks that each of some fields takes every value of one list, and
 * none of another.
 *
 * @param fields - The fields.
 * @param good - Values each field takes.
 * @param bad - Values no field takes.
 */
function assertHeld(
  fields: ReadonlyArray<Field>,
  good: ReadonlyArray<unknown>,
  bad: ReadonlyArray<unknown>,
): void {
  for (const [
    place,
    key,
    wrap = (value: unknown): unknown => value,
  ] of fields) {
    const said = (value: unknown): string =>
      `${place.name}: ${key} = ${String(JSON.stringify(value)).slice(0, 60)}`;
    for (const value of good) {
      assert.equal(taken(place, key, wrap(value)), true, said(value));
    }
    for (const value of bad) {
      assert.equal(taken(place, key, wrap(value)), false, said(value));
    }
  }
}

/**
 * Copies an object without some of its keys.
 *
 * @param object - The object.
 * @param keys - The keys to leave out.
 * @returns The copy.
 */
function lacking(
  object: object,
  ...keys: ReadonlyArray<string>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(object).filter(([name]) => !keys.includes(name)),
  );
}

/**
 * Puts a value in a list of its own.
 *
 * @param value - The value.
 * @returns The list.
 */
function alone(value: unknown): unknown {
  return [value];
}

/**
 * Makes a list of one item, many times over.
 *
 * @param length - How many.
 * @param item - The item.
 * @returns The list.
 */
function listOf<T>(length: number, item: T): Array<T> {
  return Array.from({ length }, () => item);
}

describe("a past as the app writes it", () => {
  test("is taken, and handed back as it is: the pool's and a wallet's", async () => {
    const checker = keptChecker();
    const pool = keptPoolOf(samplePoolPast(), sampleOf());
    assert.equal(checker.pool(pool), pool);
    const wallet = keptWalletOf(
      model().wallet,
      await sampleWalletKept(),
      sampleOf(),
    );
    assert.ok(wallet !== null);
    assert.equal(checker.wallet(wallet), wallet);
  });

  test("is taken once it has been a text, as a browser stores it", () => {
    const checker = keptChecker();
    const pool: unknown = JSON.parse(JSON.stringify(storedPool()));
    assert.deepEqual(checker.pool(pool), storedPool());
    const wallet: unknown = JSON.parse(JSON.stringify(storedWallet()));
    assert.deepEqual(checker.wallet(wallet), storedWallet());
  });

  test("is taken with a fact left out, or null in its place: when the pool opened, and a stake's end", () => {
    const at = places();
    const unopened = lacking(storedPool(), "opened");
    assert.deepEqual(at.pool.check(unopened), unopened);
    assert.equal(taken(at.pool, "opened", null), true);
    const open = lacking(at.stake.object, "to", "end");
    assert.ok(at.stake.check(at.stake.put(open)) !== null);
    assert.ok(
      at.stake.check(at.stake.put({ ...open, to: null, end: null })) !== null,
    );
  });

  test("is checked by each checker alike: each call compiles its own", () => {
    const first = keptChecker();
    const second = keptChecker();
    assert.notEqual(first.pool, second.pool);
    assert.deepEqual(first.pool(storedPool()), second.pool(storedPool()));
    assert.equal(first.wallet({ stray: 1 }), null);
    assert.equal(second.wallet({ stray: 1 }), null);
  });
});

describe("a value of another shape counts as nothing kept", () => {
  test("anything but an object", () => {
    const checker = keptChecker();
    const values = [null, undefined, "text", 42, true, [], [storedPool()]];
    for (const value of values) {
      assert.equal(checker.pool(value), null, String(value));
      assert.equal(checker.wallet(value), null, String(value));
    }
  });

  test("the pool's past where a wallet's is wanted, and the reverse", () => {
    const checker = keptChecker();
    assert.equal(checker.wallet(storedPool()), null);
    assert.equal(checker.pool(storedWallet()), null);
  });

  test("an object with a key the stored shape does not have, wherever it stands", () => {
    for (const place of Object.values(places())) {
      assert.ok(place.check(place.put(place.object)) !== null, place.name);
      assert.equal(taken(place, "stray", 1), false, place.name);
    }
  });

  test("an object that lacks a key it must have, wherever it stands", () => {
    for (const place of Object.values(places())) {
      for (const key of place.required) {
        assert.equal(
          place.check(place.put(lacking(place.object, key))),
          null,
          `${place.name} without ${key}`,
        );
      }
    }
  });

  test("an object where a list is wanted, and a list where an object is", () => {
    const at = places();
    assert.equal(taken(at.pool, "counts", { 0: 3 }), false);
    assert.equal(taken(at.pool, "edge", [at.poolEdge.object]), false);
    assert.equal(taken(at.wallet, "numbers", at.number.object), false);
    assert.equal(taken(at.number, "stakes", at.stake.object), false);
    assert.equal(taken(at.stake, "paid", "0"), false);
  });
});

describe("each value is held to its form", () => {
  test("an address is base58, 32 to 44 characters long", () => {
    const at = places();
    assertHeld(
      [
        [at.pool, "genesis"],
        [at.pool, "stakePool"],
        [at.wallet, "genesis"],
        [at.wallet, "stakePool"],
        [at.wallet, "wallet"],
        [at.wallet, "rewardVaults", alone],
      ],
      ["1".repeat(32), "z".repeat(44)],
      [
        "1".repeat(31),
        "1".repeat(45),
        "0".repeat(32),
        "O".repeat(32),
        "I".repeat(32),
        "l".repeat(32),
        `${"1".repeat(31)} `,
        `${"1".repeat(32)}\n`,
        "",
        32,
        null,
      ],
    );
  });

  test("a transaction's signature is base58, 64 to 88 characters long", () => {
    const at = places();
    assertHeld(
      [
        [at.poolEdge, "signatures", alone],
        [at.numberEdge, "signatures", alone],
        [at.stake, "by"],
        [at.stake, "end"],
      ],
      ["1".repeat(64), "z".repeat(88)],
      [
        "1".repeat(63),
        "1".repeat(89),
        "0".repeat(64),
        `${"1".repeat(63)}-`,
        "made-stake-0",
        "",
        64,
      ],
    );
  });

  test("an amount is digits alone, 30 at most: no sign, no decimal point, and never a number", () => {
    const at = places();
    assertHeld(
      [
        [at.stake, "amount"],
        [at.stake, "lockup"],
        [at.stake, "paid", alone],
      ],
      ["0", "18446744073709551615", "9".repeat(30)],
      [
        "",
        "-5",
        "+5",
        "1.5",
        "1e3",
        " 1",
        "1 ",
        "0x10",
        "1,000",
        "9".repeat(31),
        5,
        null,
      ],
    );
  });

  test("a slot is a whole number from 0 that a JSON number holds exactly", () => {
    const at = places();
    assertHeld(
      [
        [at.poolEdge, "slot"],
        [at.numberEdge, "slot"],
      ],
      [0, 2_600, Number.MAX_SAFE_INTEGER],
      [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, "2600", null],
    );
  });

  test("a moment in seconds is a whole number from 0 to a hundred thousand million", () => {
    const at = places();
    assertHeld(
      [
        [at.pool, "opened"],
        [at.stake, "from"],
        [at.stake, "to"],
      ],
      [0, 1_750_000_000, 100_000_000_000],
      [-1, 1.5, 100_000_000_001, "1750000000"],
    );
  });

  test("a moment in milliseconds is a whole number from 0 to a hundred million million", () => {
    const at = places();
    assertHeld(
      [
        [at.pool, "at"],
        [at.wallet, "at"],
      ],
      [0, 1_750_400_000_000, 100_000_000_000_000],
      [-1, 0.5, 100_000_000_000_001, "1750400000000", null],
    );
  });

  test("a count is a whole number within its limit: the first day, a day's transactions, a stake's claims and a stake's number", () => {
    const at = places();
    assertHeld([[at.pool, "from"]], [0, 1_000_000], [-1, 0.5, 1_000_001, "0"]);
    assertHeld(
      [[at.pool, "counts", alone]],
      [0, 100_000_000],
      [-1, 0.5, 100_000_001, "3", null],
    );
    assertHeld(
      [[at.stake, "claims"]],
      [0, 1_000_000],
      [-1, 0.5, 1_000_001, "0", null],
    );
    assertHeld(
      [[at.number, "number"]],
      [0, 10_000],
      [-1, 0.5, 10_001, "0", null],
    );
  });
});

describe("each list is held to a length", () => {
  test("an edge names one transaction at least, and 64 at most", () => {
    const at = places();
    const signature = dummySignature(5);
    assertHeld(
      [
        [at.poolEdge, "signatures"],
        [at.numberEdge, "signatures"],
      ],
      [[signature], listOf(64, signature)],
      [[], listOf(65, signature)],
    );
  });

  test("a pool has 32 reward vaults at most, and a stake is paid by as many", () => {
    const at = places();
    const { tokenRewards } = model();
    assertHeld(
      [[at.wallet, "rewardVaults"]],
      [[], listOf(32, tokenRewards)],
      [listOf(33, tokenRewards)],
    );
    assertHeld([[at.stake, "paid"]], [[], listOf(32, "7")], [listOf(33, "7")]);
  });

  test("a wallet's past has 10,001 numbers at most, and a number 10,000 stakes", () => {
    const at = places();
    assertHeld(
      [[at.wallet, "numbers"]],
      [[], listOf(10_001, at.number.object)],
      [listOf(10_002, at.number.object)],
    );
    assertHeld(
      [[at.number, "stakes"]],
      [[], listOf(10_000, at.stake.object)],
      [listOf(10_001, at.stake.object)],
    );
  });

  test("the pool's past counts 40,000 days at most", () => {
    const at = places();
    assertHeld(
      [[at.pool, "counts"]],
      [[], listOf(40_000, 1)],
      [listOf(40_001, 1)],
    );
  });
});

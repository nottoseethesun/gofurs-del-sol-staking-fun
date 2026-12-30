/**
 * Tests of what the Stored History dialog says of what the browser
 * keeps (`keptWords` of `app/staking/ui/kept-dialog.ts`).
 *
 * The dialog says what is stored and why, or why nothing is. It gives
 * three figures: when the pool's history that is stored was read, how
 * many wallets' past stakes are stored, and how many characters all of
 * it takes. Each of the last two stands beside the most the settings
 * allow. After a write that the browser had no room for, or refused,
 * it says so.
 *
 * A moment is written in UTC and in the person's own zone. The tests
 * hand in a writer of their own, so that what they expect is the same
 * on every machine. The dialog itself is not opened here: there is no
 * page. Its markup is checked in `page-stored-history.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { keptWords } from "../app/staking/ui/kept-dialog.ts";
import type { KeptFacts } from "../app/staking/ui/kept-past.ts";

/** When the pool's history of these tests was read. */
const READ_AT = Date.UTC(2026, 11, 25, 15, 42, 7);

/**
 * Makes up what a browser keeps, in figures: nothing yet, in a
 * browser that lets the page store.
 *
 * @param changes - The figures a test sets itself.
 * @returns The figures.
 */
function factsOf(changes: Partial<KeptFacts> = {}): KeptFacts {
  return {
    available: true,
    poolAt: null,
    wallets: 0,
    characters: 0,
    limits: { wallets: 3, characters: 50_000 },
    outcome: null,
    deleted: false,
    ...changes,
  };
}

/**
 * Writes a moment the same way on every machine.
 *
 * @param ms - The moment, in ms since 1970.
 * @returns The moment, in brackets.
 */
function when(ms: number): string {
  return `[${new Date(ms).toISOString()}]`;
}

describe("keptWords", () => {
  test("says what the browser stores, why, and that it holds no key", () => {
    assert.equal(
      keptWords(factsOf(), when).about,
      "For faster loading, this browser stores the part of the history that can no longer change: the pool's transactions counted by day, and the past stakes of the wallets you connected here. It holds no key.",
    );
  });

  test("says that nothing is stored yet, beside the most that may be", () => {
    const words = keptWords(factsOf(), when);
    assert.equal(words.pool, "Not stored yet.");
    assert.equal(words.wallets, "0 stored, of at most 3.");
    assert.equal(words.space, "0 characters, of at most 50,000.");
    assert.equal(words.trouble, "");
  });

  test("says when the stored history of the pool was read, how many wallets are stored and how much space it takes", () => {
    const facts = factsOf({
      poolAt: READ_AT,
      wallets: 2,
      characters: 12_345,
      limits: { wallets: 20, characters: 2_000_000 },
      outcome: "kept",
    });
    assert.deepEqual(keptWords(facts, when), {
      about: keptWords(factsOf(), when).about,
      pool: "Stored, as read [2026-12-25T15:42:07.000Z].",
      wallets: "2 stored, of at most 20.",
      space: "12,345 characters, of at most 2,000,000.",
      trouble: "",
    });
  });

  test("writes the moment in UTC and in the person's own zone, when it is handed no writer", () => {
    assert.match(
      keptWords(factsOf({ poolAt: READ_AT })).pool,
      /^Stored, as read 2026-12-25 15:42 UTC\u00a0· \d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+\.$/,
    );
  });

  test("counts wallets' pasts where no pool's history is stored", () => {
    const words = keptWords(factsOf({ wallets: 1, characters: 980 }), when);
    assert.equal(words.pool, "Not stored yet.");
    assert.equal(words.wallets, "1 stored, of at most 3.");
    assert.equal(words.space, "980 characters, of at most 50,000.");
  });

  test("says why nothing is stored where the browser keeps nothing for the page", () => {
    assert.deepEqual(keptWords(factsOf({ available: false }), when), {
      about:
        "Nothing is stored: this browser does not let the app store data, or the app is set to store none. The history is read from the network at each visit.",
      pool: "Not stored yet.",
      wallets: "0 stored, of at most 3.",
      space: "0 characters, of at most 50,000.",
      trouble: "",
    });
  });

  test("says that the stored history was deleted, and that nothing more is stored, once it was", () => {
    const deleted =
      "The stored history was deleted. The app stores nothing more in this tab until you reload it. Another open tab of the app runs by itself, and can store the history again.";
    assert.deepEqual(keptWords(factsOf({ deleted: true }), when), {
      about: deleted,
      pool: "Not stored yet.",
      wallets: "0 stored, of at most 3.",
      space: "0 characters, of at most 50,000.",
      trouble: "",
    });
  });

  test("says that the browser had no room, after a write it had no room for", () => {
    assert.equal(
      keptWords(factsOf({ outcome: "full" }), when).trouble,
      "The browser had no room left the last time the app stored the history, so less of it is stored.",
    );
  });

  test("says that the browser refused, after a write it refused", () => {
    assert.equal(
      keptWords(factsOf({ outcome: "refused" }), when).trouble,
      "The browser refused the last time the app tried to store the history.",
    );
  });

  test("says nothing of the last write when it went well, or when none was made", () => {
    assert.equal(keptWords(factsOf({ outcome: "kept" }), when).trouble, "");
    assert.equal(keptWords(factsOf({ outcome: null }), when).trouble, "");
  });

  test("says what is stored whatever the last write came to", () => {
    const stored = { poolAt: READ_AT, wallets: 2, characters: 12_345 };
    const well = keptWords(factsOf({ ...stored, outcome: "kept" }), when);
    for (const outcome of ["full", "refused"] as const) {
      const words = keptWords(factsOf({ ...stored, outcome }), when);
      assert.deepEqual({ ...words, trouble: "" }, well, outcome);
    }
  });
});

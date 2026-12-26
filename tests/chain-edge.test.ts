/**
 * Tests of the edge: how far an address's past transactions have been
 * taken, for good (`lib/chain/edge.ts`).
 *
 * An edge is the newest final slot taken, with each transaction taken
 * in that slot. A listed transaction is new when its slot is above the
 * edge's, or is the edge's and the edge does not name it. Only a
 * transaction at or below the newest slot the network has made final
 * moves an edge. A list of more than one page is read a whole slot at
 * a time.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  edgeAfter,
  isBelow,
  isTaken,
  nextPage,
  type Edge,
  type Listed,
} from "../lib/chain/edge.ts";

/** An edge at slot 20, which names the one transaction `d`. */
const EDGE: Edge = { slot: 20n, signatures: ["d"] };

/**
 * A listed transaction.
 *
 * @param slot - The slot of its block.
 * @param signature - Its signature: any name a test tells it by.
 * @returns The transaction, as an edge looks at it.
 */
function listed(slot: bigint, signature: string): Listed {
  return { slot, signature };
}

describe("isBelow", () => {
  test("nothing lies below an edge that has taken nothing", () => {
    assert.equal(isBelow(null, listed(0n, "a")), false);
    assert.equal(isBelow(null, listed(20n, "d")), false);
  });

  test("a transaction lies below the edge when its slot is under the edge's", () => {
    assert.equal(isBelow(EDGE, listed(19n, "c")), true);
    assert.equal(isBelow(EDGE, listed(0n, "a")), true);
  });

  test("a transaction of the edge's own slot does not lie below it, named or not", () => {
    assert.equal(isBelow(EDGE, listed(20n, "d")), false);
    assert.equal(isBelow(EDGE, listed(20n, "e")), false);
  });

  test("a transaction of a slot above the edge's does not lie below it", () => {
    assert.equal(isBelow(EDGE, listed(21n, "f")), false);
  });
});

describe("nextPage", () => {
  test("the page after one begins above the slot that one ended in, however much of the slot it held", () => {
    const above = [listed(30n, "f"), listed(20n, "e"), listed(20n, "d")];
    assert.equal(nextPage([...above, listed(10n, "c")]), "d");
    const several = [listed(10n, "c"), listed(10n, "b"), listed(10n, "a")];
    assert.equal(nextPage([...above, ...several]), "d");
  });

  test("a page that is all of one slot can only be followed from its last", () => {
    assert.equal(nextPage([listed(10n, "b"), listed(10n, "a")]), "a");
    assert.equal(nextPage([listed(10n, "a")]), "a");
  });

  test("nothing follows an empty page", () => {
    assert.equal(nextPage([]), null);
  });
});

describe("isTaken", () => {
  test("nothing is taken when nothing has been", () => {
    assert.equal(isTaken(null, listed(0n, "a")), false);
    assert.equal(isTaken(null, listed(20n, "d")), false);
  });

  test("a transaction below the edge is taken, whatever its signature", () => {
    assert.equal(isTaken(EDGE, listed(19n, "c")), true);
    assert.equal(isTaken(EDGE, listed(0n, "a")), true);
  });

  test("a transaction of the edge's slot is taken only when the edge names it", () => {
    assert.equal(isTaken(EDGE, listed(20n, "d")), true);
    assert.equal(isTaken(EDGE, listed(20n, "e")), false);
    const both: Edge = { slot: 20n, signatures: ["d", "e"] };
    assert.equal(isTaken(both, listed(20n, "e")), true);
  });

  test("a transaction of a slot above the edge's is new", () => {
    assert.equal(isTaken(EDGE, listed(21n, "f")), false);
  });
});

describe("edgeAfter: from nothing taken", () => {
  test("the edge is set at the newest final slot listed", () => {
    const entries = [listed(30n, "f"), listed(20n, "d"), listed(10n, "b")];
    assert.deepEqual(edgeAfter(null, entries, 25n), {
      slot: 20n,
      signatures: ["d"],
    });
  });

  test("every transaction of that slot is named, the newest listed first", () => {
    const entries = [
      listed(30n, "f"),
      listed(20n, "e"),
      listed(20n, "d"),
      listed(10n, "b"),
    ];
    assert.deepEqual(edgeAfter(null, entries, 25n), {
      slot: 20n,
      signatures: ["e", "d"],
    });
  });

  test("a transaction in the final slot itself is final, and one a slot above it is not", () => {
    const entries = [listed(26n, "f"), listed(25n, "e")];
    assert.deepEqual(edgeAfter(null, entries, 25n), {
      slot: 25n,
      signatures: ["e"],
    });
  });

  test("nothing is taken when nothing listed is final, or nothing is listed", () => {
    assert.equal(edgeAfter(null, [listed(30n, "f")], 25n), null);
    assert.equal(edgeAfter(null, [], 25n), null);
  });

  test("a transaction that two pages both list is named once", () => {
    const entries = [listed(20n, "d"), listed(20n, "d"), listed(10n, "b")];
    assert.deepEqual(edgeAfter(null, entries, 25n), {
      slot: 20n,
      signatures: ["d"],
    });
  });
});

describe("edgeAfter: from an edge", () => {
  test("a transaction above the final slot never moves the edge", () => {
    const entries = [listed(40n, "g"), listed(30n, "f")];
    assert.deepEqual(edgeAfter(EDGE, entries, 25n), EDGE);
  });

  test("a newer final slot takes the place of the edge", () => {
    assert.deepEqual(edgeAfter(EDGE, [listed(24n, "e")], 25n), {
      slot: 24n,
      signatures: ["e"],
    });
  });

  test("of several newer final slots, the newest is the edge", () => {
    const entries = [listed(30n, "g"), listed(24n, "f"), listed(22n, "e")];
    assert.deepEqual(edgeAfter(EDGE, entries, 25n), {
      slot: 24n,
      signatures: ["f"],
    });
  });

  test("a second transaction in the edge's own slot is added to those it names", () => {
    assert.deepEqual(edgeAfter(EDGE, [listed(20n, "e")], 25n), {
      slot: 20n,
      signatures: ["d", "e"],
    });
  });

  test("a transaction the edge names is not taken twice", () => {
    const entries = [listed(20n, "d")];
    assert.deepEqual(edgeAfter(EDGE, entries, 25n), EDGE);
  });

  test("transactions below the edge are passed over", () => {
    const entries = [listed(19n, "c"), listed(10n, "b")];
    assert.deepEqual(edgeAfter(EDGE, entries, 25n), EDGE);
  });

  test("the edge stays as it was when nothing listed is both final and new", () => {
    const entries = [listed(30n, "f"), listed(20n, "d"), listed(10n, "b")];
    assert.deepEqual(edgeAfter(EDGE, entries, 25n), EDGE);
    assert.deepEqual(edgeAfter(EDGE, [], 25n), EDGE);
  });

  test("the edge handed in is not changed, whether it is added to or replaced", () => {
    const edge: Edge = { slot: 20n, signatures: ["d"] };
    edgeAfter(edge, [listed(20n, "e")], 25n);
    edgeAfter(edge, [listed(24n, "f"), listed(20n, "e")], 25n);
    assert.deepEqual(edge, { slot: 20n, signatures: ["d"] });
  });
});

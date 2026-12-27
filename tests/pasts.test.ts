/**
 * Tests of what the app holds of the chain's past, apart for each list
 * of providers it was read through (`lib/staking/pasts.ts`).
 *
 * Whoever sets no list of their own shares one state. A person's own
 * list has a state of its own, so what a provider of one person's
 * choosing says is no part of the others'. A state goes with its list.
 * The pool's past is brought up to date once for each read of the
 * figures, and holds them up only so long.
 *
 * The lists are stand-ins, each told apart by the first name in it. The
 * lists the app uses are tested in `chain-past-lists.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EndingReads } from "../lib/chain/past-chain.ts";
import type { OwnSettings } from "../lib/config/own-settings.ts";
import {
  createPasts,
  type HeldPast,
  type PastState,
  type Pasts,
} from "../lib/staking/pasts.ts";
import { heldReads, type HeldReads } from "./helpers/base-held-reads.ts";
import { settleAll } from "./helpers/fake-clock.ts";

/** A list of providers of the past, as these tests stand in for one. */
interface MadeUpList {
  /** The reads through it. */
  readonly reads: EndingReads;
  /** Lets the list go. */
  readonly letGo: () => void;
}

/** What was opened for one list. */
interface Opened {
  /** The reads it was opened for. */
  readonly past: EndingReads;
  /** The reads of the pool's past: a test ends each. */
  readonly catchUps: HeldReads<void>;
  /** The wallets whose kept read was forgotten, in order. */
  readonly forgotten: Array<string>;
}

/** The states under test, and what stands in for the rest. */
interface Bench {
  /** The states. */
  readonly pasts: Pasts;
  /** What was opened, in order. */
  readonly opened: ReadonlyArray<Opened>;
  /** Lets go the list a person set. */
  readonly letGo: (own: OwnSettings) => void;
}

/** Whoever set no list of their own. */
const NOBODYS: OwnSettings = {};

/** A person's own list. */
const ONES: OwnSettings = { historyProviders: [{ name: "One" }] };

/** Another person's own list. */
const ANOTHERS: OwnSettings = { historyProviders: [{ name: "Another" }] };

/** The part of a list no test here calls. */
const unused = (): never => {
  throw new Error("the states read nothing of the chain by themselves");
};

/**
 * Makes a list of providers.
 *
 * @returns The list, in use.
 */
function madeUpList(): MadeUpList {
  const ending = new AbortController();
  return {
    reads: {
      signatures: unused,
      transaction: unused,
      tip: unused,
      reach: unused,
      ended: ending.signal,
    },
    letGo: () => {
      ending.abort();
    },
  };
}

/**
 * Makes what is held of one list's reads: a pool's past a test brings
 * up to date by hand, and wallets that keep what they forget.
 *
 * @param opened - What the test reads of it.
 * @returns The state, as the app would open one.
 */
function heldOf(opened: Opened): HeldPast {
  return {
    history: {
      openedAt: () => null,
      activity: () => null,
      catchUp: opened.catchUps.load,
      seed: unused,
      kept: unused,
    },
    wallets: {
      read: unused,
      seed: unused,
      progress: unused,
      kept: unused,
      forget: (wallet) => {
        opened.forgotten.push(wallet);
      },
    },
    exchange: { give: unused, take: unused },
  };
}

/**
 * Builds the states over lists that stand in for the app's.
 *
 * @param statsWaitMs - How long the figures wait for the pool's past.
 * @returns The states, and the test's hold on the rest.
 */
function bench(statsWaitMs = 60_000): Bench {
  const lists = new Map<string, MadeUpList>();
  const opened: Array<Opened> = [];
  const nameOf = (own: OwnSettings): string =>
    own.historyProviders?.[0]?.name ?? "";
  const listOf = (name: string): MadeUpList => {
    const known = lists.get(name) ?? madeUpList();
    lists.set(name, known);
    return known;
  };
  return {
    pasts: createPasts({
      lists: {
        use: async (own, work) =>
          work(listOf(nameOf({ historyProviders: own })).reads),
      },
      open: (past) => {
        const one = { past, catchUps: heldReads<void>(), forgotten: [] };
        opened.push(one);
        return heldOf(one);
      },
      statsWaitMs,
    }),
    opened,
    letGo: (own) => {
      const name = nameOf(own);
      listOf(name).letGo();
      lists.delete(name);
    },
  };
}

/**
 * Asks for what is held for a person's list.
 *
 * @param pasts - The states.
 * @param own - What the person set.
 * @returns The state.
 */
async function stateOf(pasts: Pasts, own: OwnSettings): Promise<PastState> {
  return pasts.use(own, (state) => Promise.resolve(state));
}

describe("what is held of the past", () => {
  test("is one state for whoever set no list of their own, opened once", async () => {
    const { pasts, opened } = bench();
    const first = await stateOf(pasts, NOBODYS);
    const pricesOnly = await stateOf(pasts, { usdPriceMinutes: 5 });
    assert.equal(first, pricesOnly);
    assert.equal(opened.length, 1);
  });

  test("is apart for a person's own list, so what its providers say is no part of the others'", async () => {
    const { pasts, opened } = bench();
    const shared = await stateOf(pasts, NOBODYS);
    const ones = await stateOf(pasts, ONES);
    const anothers = await stateOf(pasts, ANOTHERS);
    assert.equal(new Set([shared, ones, anothers]).size, 3);
    assert.equal(await stateOf(pasts, ONES), ones);
    assert.equal(new Set(opened.map(({ past }) => past)).size, 3);
  });

  test("goes with its list, and the next use of the list starts anew", async () => {
    const { pasts, opened, letGo } = bench();
    const shared = await stateOf(pasts, NOBODYS);
    const before = await stateOf(pasts, ONES);
    letGo(ONES);
    const after = await stateOf(pasts, ONES);
    assert.notEqual(after, before);
    assert.equal(opened.length, 3);
    assert.equal(await stateOf(pasts, NOBODYS), shared);
  });

  test("gives back what the work with it gives, and throws what it throws", async () => {
    const { pasts } = bench();
    assert.equal(await pasts.use(ONES, () => Promise.resolve(7)), 7);
    await assert.rejects(
      pasts.use(ONES, () => Promise.reject(new Error("no such wallet"))),
      { message: "no such wallet" },
    );
  });
});

describe("a settled transaction", () => {
  test("has the kept read of its wallet's past forgotten in every state, whoever's list it was read through", async () => {
    const { pasts, opened } = bench();
    for (const own of [NOBODYS, ONES, ANOTHERS]) {
      await stateOf(pasts, own);
    }
    pasts.forget("a wallet");
    assert.deepEqual(
      opened.map(({ forgotten }) => forgotten),
      [["a wallet"], ["a wallet"], ["a wallet"]],
    );
  });

  test("is no news to a state that is gone", async () => {
    const { pasts, opened, letGo } = bench();
    await stateOf(pasts, ONES);
    letGo(ONES);
    pasts.forget("a wallet");
    assert.deepEqual(opened[0]?.forgotten, []);
  });
});

describe("the pool's past, kept up with the figures", () => {
  /**
   * Watches a wait.
   *
   * @param wait - The wait.
   * @returns Tells whether it is over.
   */
  function watched(wait: Promise<void>): () => boolean {
    let isOver = false;
    void wait.then(() => {
      isOver = true;
    });
    return () => isOver;
  }

  test("is brought up to date once for each read of the figures, and requests that come together share the wait", async () => {
    const { pasts, opened } = bench();
    const state = await stateOf(pasts, NOBODYS);
    const catchUps = opened[0]?.catchUps;
    assert.ok(catchUps !== undefined);
    const waits = [watched(state.keepUp(1)), watched(state.keepUp(1))];
    await settleAll();
    assert.equal(catchUps.begun(), 1);
    assert.deepEqual(
      waits.map((isOver) => isOver()),
      [false, false],
    );
    catchUps.end(0);
    await settleAll();
    assert.deepEqual(
      waits.map((isOver) => isOver()),
      [true, true],
    );
    await state.keepUp(1);
    assert.equal(catchUps.begun(), 1);
    const next = watched(state.keepUp(2));
    await settleAll();
    assert.equal(catchUps.begun(), 2);
    assert.equal(next(), false);
    catchUps.end(1);
    await settleAll();
    assert.equal(next(), true);
  });

  test("is not read before the first read of the figures", async () => {
    const { pasts, opened } = bench();
    const state = await stateOf(pasts, NOBODYS);
    await state.keepUp(0);
    assert.equal(opened[0]?.catchUps.begun(), 0);
  });

  test("holds the figures up only so long, and goes on afterward", async () => {
    const { pasts, opened } = bench(1);
    const state = await stateOf(pasts, NOBODYS);
    await state.keepUp(1);
    assert.equal(opened[0]?.catchUps.begun(), 1);
    await state.keepUp(1);
    assert.equal(opened[0].catchUps.begun(), 1);
  });

  test("is each list's own: a slow provider of one person holds no one else's figures up", async () => {
    const { pasts, opened } = bench();
    const shared = await stateOf(pasts, NOBODYS);
    const ones = await stateOf(pasts, ONES);
    const waits = [watched(shared.keepUp(1)), watched(ones.keepUp(1))];
    opened[0]?.catchUps.end(0);
    await settleAll();
    assert.deepEqual(
      waits.map((isOver) => isOver()),
      [true, false],
    );
    opened[1]?.catchUps.end(0);
    await settleAll();
    assert.equal(waits[1]?.(), true);
  });
});

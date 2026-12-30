/**
 * Tests of what the app holds of the chain's past, apart for each list
 * of providers it was read through (`lib/staking/pasts.ts`).
 *
 * Every request that brings no list shares one state. A list that a
 * request brings has a state of its own, so what a provider of one
 * person's choosing says is no part of the others'. A state goes with
 * its list.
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
  type Pasts,
} from "../lib/staking/pasts.ts";
import { underWay } from "./helpers/service-fakes.ts";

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
  /** The wallets whose kept read was forgotten, in order. */
  readonly forgotten: Array<string>;
}

/** The states under test, and what stands in for the rest. */
interface Bench {
  /** The states. */
  readonly pasts: Pasts;
  /** What was opened, in order. */
  readonly opened: ReadonlyArray<Opened>;
  /** The signal of each request that used a list, in order. */
  readonly signals: ReadonlyArray<AbortSignal>;
  /** Lets go the list a person set. */
  readonly letGo: (own: OwnSettings) => void;
}

/** What a request brings that has no list of its own. */
const NONE: OwnSettings = {};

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
 * Makes what is held of one list's reads: wallets that note what they
 * forget.
 *
 * @param opened - What the test reads of it.
 * @returns The state, as the app would open one.
 */
function heldOf(opened: Opened): HeldPast {
  return {
    history: {
      openedAt: () => null,
      activity: () => null,
      catchUp: unused,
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
    exchange: { takePool: unused, takeWallet: unused, give: unused },
  };
}

/**
 * Builds the states over lists that stand in for the app's.
 *
 * @returns The states, and the test's hold on the rest.
 */
function bench(): Bench {
  const lists = new Map<string, MadeUpList>();
  const opened: Array<Opened> = [];
  const signals: Array<AbortSignal> = [];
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
        use: async (own, over, work) => {
          signals.push(over);
          return work(listOf(nameOf({ historyProviders: own })).reads);
        },
      },
      open: (past) => {
        const one = { past, forgotten: [] };
        opened.push(one);
        return heldOf(one);
      },
    }),
    opened,
    signals,
    letGo: (own) => {
      const name = nameOf(own);
      listOf(name).letGo();
      lists.delete(name);
    },
  };
}

/**
 * Asks for what is held for a request's list.
 *
 * @param pasts - The states.
 * @param own - What the person set.
 * @returns The state.
 */
async function stateOf(pasts: Pasts, own: OwnSettings): Promise<HeldPast> {
  return pasts.use(own, underWay(), (state) => Promise.resolve(state));
}

describe("what is held of the past", () => {
  test("is one state for every request that brings no list, opened once", async () => {
    const { pasts, opened } = bench();
    const first = await stateOf(pasts, NONE);
    const pricesOnly = await stateOf(pasts, { usdPriceMinutes: 5 });
    assert.equal(first, pricesOnly);
    assert.equal(opened.length, 1);
  });

  test("is apart for a list that a request brings, so what its providers say is no part of the others'", async () => {
    const { pasts, opened } = bench();
    const shared = await stateOf(pasts, NONE);
    const ones = await stateOf(pasts, ONES);
    const anothers = await stateOf(pasts, ANOTHERS);
    assert.equal(new Set([shared, ones, anothers]).size, 3);
    assert.equal(await stateOf(pasts, ONES), ones, "its list is still open");
    assert.equal(new Set(opened.map(({ past }) => past)).size, 3);
  });

  test("goes with its list, and the next use of the list starts with nothing", async () => {
    const { pasts, opened, letGo } = bench();
    const shared = await stateOf(pasts, NONE);
    const before = await stateOf(pasts, ONES);
    letGo(ONES);
    const after = await stateOf(pasts, ONES);
    assert.notEqual(after, before);
    assert.equal(opened.length, 3);
    assert.equal(await stateOf(pasts, NONE), shared);
  });

  test("is used for a request, whose signal goes to the lists", async () => {
    const { pasts, signals } = bench();
    const over = underWay();
    await pasts.use(ONES, over, () => Promise.resolve());
    assert.deepEqual(signals, [over]);
  });

  test("gives back what the work with it gives, and throws what it throws", async () => {
    const { pasts } = bench();
    assert.equal(
      await pasts.use(ONES, underWay(), () => Promise.resolve(7)),
      7,
    );
    await assert.rejects(
      pasts.use(ONES, underWay(), () =>
        Promise.reject(new Error("no such wallet")),
      ),
      { message: "no such wallet" },
    );
  });
});

describe("a settled transaction", () => {
  test("has the kept read of its wallet's past forgotten in every state, whoever's list it was read through", async () => {
    const { pasts, opened } = bench();
    for (const own of [NONE, ONES, ANOTHERS]) {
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

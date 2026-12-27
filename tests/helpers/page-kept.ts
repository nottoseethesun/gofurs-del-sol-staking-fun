/**
 * Test helper: what a browser keeps of the chain's past, made up for
 * the tests of the page's keeping (`app/staking/ui/kept-past.ts`): the
 * pool's past, a wallet's past, and a browser's store on no page.
 *
 * A made-up past has the whole shape the app gives to keep
 * (`lib/staking/kept-past.ts`), though the page reads of it only what
 * it is of, how far each part reaches, and when it was read. One that
 * was read later reaches further, by a slot for each millisecond. Every
 * address is a dummy one (`addresses.ts`).
 *
 * The store stands in for one of the page's values in the browser's
 * local storage (`lib/ui/browser-store.ts`). It holds the value as JSON
 * text, as the browser does. So what the page reads back is a copy,
 * and never the object it wrote. A test looks into it, writes to it
 * and empties it as another tab of the page would, with the browser's
 * news of that at once, later or never, and says how each write ends.
 * The news says whether what is stored by then is the page's own write.
 *
 * A keeping is the page's own (`createPastKeeper`), built over such a
 * store. A stand-in answers for the app (`page-requests.ts`).
 *
 * @module
 */
import {
  createPastKeeper,
  type Kept,
  type KeptLimits,
  type KeptOfWallet,
  type PastKeeper,
  type PastKeeperDeps,
} from "../../app/staking/ui/kept-past.ts";
import type { KeptPool, KeptWallet } from "../../lib/staking/kept-past.ts";
import type { KeptView } from "../../lib/staking/view-types.ts";
import type { BrowserStore, StoreOutcome } from "../../lib/ui/browser-store.ts";
import { dummyAddress } from "./addresses.ts";
import { pageAnswer, type PageServer } from "./page-requests.ts";

/** Limits that no store of the tests reaches. */
export const ROOMY_LIMITS: KeptLimits = { wallets: 5, characters: 100_000 };

/** One write the page asked a made-up store for. */
export interface StoreWrite {
  /** The value, as the storage would hold it. */
  readonly value: unknown;
  /** Whose pasts the value held, from the first to the last. */
  readonly wallets: ReadonlyArray<unknown>;
  /** How the write ended. */
  readonly outcome: StoreOutcome;
}

/** A browser's store on no page, and what a test does to it. */
export interface MadeUpStore {
  /** The store, as the page's code takes it. */
  readonly store: BrowserStore;
  /** What it holds now, as parsed; `null` when it holds nothing. */
  readonly held: () => unknown;
  /** Puts a value in it, as another tab of the page would. */
  readonly put: (value: unknown) => void;
  /**
   * Empties it, as another tab of the page would: whoever listens for
   * that is told.
   */
  readonly emptyElsewhere: () => void;
  /**
   * Empties it, as another tab of the page would, while the browser's
   * news of that is still on its way: nobody is told.
   */
  readonly emptyUnheard: () => void;
  /**
   * Tells whoever listens that another tab emptied it, and leaves in
   * it what it holds: the news of an emptying that came before that.
   */
  readonly hearEmptied: () => void;
  /** Each write the page asked for, in order, with how it ended. */
  readonly writes: ReadonlyArray<StoreWrite>;
  /** How many times the page asked for it to be emptied. */
  readonly clears: () => number;
}

/** A keeping of the past on no page, and what a test reads of it. */
export interface MadeUpKeeping {
  /** The keeping. */
  readonly keeper: PastKeeper;
  /** The browser's storage it keeps in. */
  readonly browser: MadeUpStore;
  /** How each write ended, as the keeping told it. */
  readonly told: ReadonlyArray<StoreOutcome>;
}

/** What a keeping uses in place of the tests' own. */
export type KeepingChanges = Partial<
  Pick<PastKeeperDeps, "available" | "limits" | "settings">
>;

/** How a made-up store behaves. */
export interface MadeUpStoreOptions {
  /** What it holds at first; nothing when left out. */
  readonly held?: unknown;
  /**
   * How a write ends, given how many wallets' pasts the value holds.
   * Every write is kept when left out.
   */
  readonly ends?: (wallets: number) => StoreOutcome;
  /** How emptying it ends; `kept` when left out. */
  readonly clearEnds?: StoreOutcome;
}

/**
 * Makes up the pool's past, as the app gives it to keep.
 *
 * @param at - When it was read, in ms since 1970.
 * @param counts - The transactions of each day counted.
 * @returns The pool's past, which a store can hold as it is.
 */
export function keptPool(
  at: number,
  counts: ReadonlyArray<number> = [3, 0, 1],
): KeptPool & Kept {
  return {
    genesis: "made-up-genesis-hash",
    stakePool: dummyAddress(40),
    at,
    edge: { slot: 500 + at, signatures: ["made-up-pool-signature"] },
    opened: 1_728_000_000,
    from: 20_000,
    counts,
  };
}

/**
 * Makes up a wallet's past, as the app gives it to keep.
 *
 * @param n - Which dummy address the wallet has.
 * @param at - When it was read, in ms since 1970.
 * @returns The wallet's past, which a store can hold as it is: one
 *   stake number, with one stake that was unstaked.
 */
export function keptWallet(n: number, at: number): KeptWallet & KeptOfWallet {
  return {
    genesis: "made-up-genesis-hash",
    stakePool: dummyAddress(40),
    rewardVaults: [dummyAddress(41), dummyAddress(42)],
    wallet: dummyAddress(n),
    at,
    numbers: [
      {
        number: 0,
        edge: { slot: 400 + at, signatures: ["made-up-receipt-signature"] },
        stakes: [
          {
            amount: "1500000000",
            lockup: "7776000",
            from: 1_780_000_000,
            by: "made-up-deposit",
            to: 1_790_000_000,
            end: "made-up-withdraw",
            paid: ["7000000", "0"],
            claims: 2,
          },
        ],
      },
    ],
  };
}

/**
 * Lists whose pasts a written value holds.
 *
 * @param value - The value, as the storage would hold it.
 * @returns The wallet of each past, from the first to the last; none
 *   for a value that lists no wallets' pasts.
 */
function walletsIn(value: unknown): Array<unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    !("wallets" in value) ||
    !Array.isArray(value.wallets)
  ) {
    return [];
  }
  return value.wallets.map((kept: unknown) =>
    typeof kept === "object" && kept !== null && "wallet" in kept
      ? kept.wallet
      : undefined,
  );
}

/**
 * Makes a browser's store on no page.
 *
 * @param options - What it holds at first, and how its writes end.
 * @returns The store, with the test's handles on it.
 */
export function madeUpStore(options: MadeUpStoreOptions = {}): MadeUpStore {
  const ends = options.ends ?? ((): StoreOutcome => "kept");
  const writes: Array<StoreWrite> = [];
  let text: string | null =
    options.held === undefined ? null : JSON.stringify(options.held);
  /*- Whether what it holds is the page's own write. */
  let isOwn = false;
  let clears = 0;
  const listeners: Array<(isCrossed: boolean) => void> = [];
  const hearEmptied = (): void => {
    const isCrossed = isOwn;
    listeners.forEach((heard) => {
      heard(isCrossed);
    });
  };
  const changeElsewhere = (next: string | null): void => {
    text = next;
    isOwn = false;
  };
  const parsed = (): unknown => {
    const value: unknown = text === null ? null : JSON.parse(text);
    return value;
  };
  return {
    store: {
      read: parsed,
      write: (value) => {
        const written = JSON.stringify(value);
        const copy: unknown = JSON.parse(written);
        const wallets = walletsIn(copy);
        const outcome = ends(wallets.length);
        if (outcome === "kept") {
          text = written;
          isOwn = true;
        }
        writes.push({ value: copy, wallets, outcome });
        return outcome;
      },
      clear: () => {
        const outcome = options.clearEnds ?? "kept";
        clears += 1;
        if (outcome === "kept") {
          text = null;
          isOwn = false;
        }
        return outcome;
      },
      onCleared: (heard) => {
        listeners.push(heard);
      },
    },
    held: parsed,
    put: (value) => {
      changeElsewhere(JSON.stringify(value));
    },
    emptyElsewhere: () => {
      changeElsewhere(null);
      hearEmptied();
    },
    emptyUnheard: () => {
      changeElsewhere(null);
    },
    hearEmptied,
    writes,
    clears: () => clears,
  };
}

/**
 * Builds a keeping of the past over a store a test already has, as a
 * page does each time it is opened: in a browser that lets the page
 * store, with {@link ROOMY_LIMITS}, for a person who set nothing.
 *
 * @param browser - The store.
 * @param changes - What the keeping uses, where a test sets it.
 * @returns The keeping, its store, and what it told of its writes.
 */
export function keepingOver(
  browser: MadeUpStore,
  changes: KeepingChanges = {},
): MadeUpKeeping {
  const told: Array<StoreOutcome> = [];
  const keeper = createPastKeeper({
    store: browser.store,
    available: true,
    limits: ROOMY_LIMITS,
    settings: { along: () => ({}) },
    wrote: (outcome) => {
      told.push(outcome);
    },
    ...changes,
  });
  return { keeper, browser, told };
}

/**
 * Builds a keeping of the past over a made-up store of its own, as
 * {@link keepingOver} does over one a test has.
 *
 * @param options - What the store holds, and how its writes end.
 * @param changes - What the keeping uses, where a test sets it.
 * @returns The keeping, its store, and what it told of its writes.
 */
export function madeUpKeeping(
  options: MadeUpStoreOptions = {},
  changes: KeepingChanges = {},
): MadeUpKeeping {
  return keepingOver(madeUpStore(options), changes);
}

/**
 * Makes up what the app gives to keep.
 *
 * @param pool - The pool's past; `null` for none.
 * @param wallet - A wallet's past; `null` for none.
 * @returns The app's answer.
 */
export function keptView(
  pool: KeptView["pool"],
  wallet: KeptView["wallet"] = null,
): KeptView {
  return { pool, wallet };
}

/**
 * Makes an app that gives the pool's past to a request that names no
 * wallet, and a wallet's past to one that names a wallet.
 *
 * @param pool - The pool's past.
 * @param wallet - The wallet's past.
 * @returns The app.
 */
export function appGiving(
  pool: KeptView["pool"],
  wallet: KeptView["wallet"],
): PageServer {
  return ({ body }) =>
    Promise.resolve(
      pageAnswer(
        typeof body === "object" && body !== null && "wallet" in body
          ? keptView(null, wallet)
          : keptView(pool),
      ),
    );
}

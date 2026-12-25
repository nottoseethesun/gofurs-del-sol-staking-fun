/**
 * What this browser keeps of the chain's past, so that the next visit
 * reads only what is new.
 *
 * The app holds what it reads only while it runs. Its page keeps the
 * final part of the past in the browser's local storage: the pool's
 * transactions counted by day, and the past stakes of the wallets
 * that were connected (`lib/staking/kept-past.ts`).
 *
 * - **Handed over before each read.** Before the page asks for the
 *   Stats figures or for a wallet's stakes over time, it hands the
 *   app what it kept. The app takes it where it holds nothing yet, as
 *   after it was started again, and then lists only what is newer.
 * - **Kept only once a read is over.** When a read of the past has
 *   ended, the page asks the app what is worth keeping, and writes
 *   it. Nothing is written part of the way through a read.
 * - **The app's to check, not the page's.** The page reads of a kept
 *   past only whose it is and when it was read. The app checks the
 *   rest each time it is handed back. A stored value of any other
 *   shape counts as nothing kept, and the next write replaces it.
 * - **Small, by a budget.** The pasts of a set number of wallets are
 *   kept, the most recently seen first, and all of it within a set
 *   number of characters (`history.json`). What does not fit is let
 *   go, the wallet seen longest ago first. An app set to keep nothing
 *   removes what an earlier visit kept.
 * - **Another tab's writes are kept.** The storage is read again just
 *   before each write, and of two readings of one past the later one
 *   stays.
 * - **Deleted in one tab, deleted for all.** Once the person deletes
 *   what is kept, the page writes nothing more until it is opened
 *   again. A page hears of a deletion made in another tab, and then
 *   does the same.
 * - **Never needed.** With the storage full, switched off or emptied,
 *   the page works as before. The past is then read from the network.
 *
 * @module
 */
import { API_PATHS, type KeptBody } from "../../../lib/staking/api-paths.ts";
import type {
  HistoryView,
  KeptTakenView,
  KeptView,
} from "../../../lib/staking/view-types.ts";
import { getJson, isAbort, postJson } from "../../../lib/ui/api.ts";
import type {
  BrowserStore,
  StoreOutcome,
} from "../../../lib/ui/browser-store.ts";

/** The key the kept past stands under in the browser's storage. */
export const KEPT_KEY = "gofurs-del-sol-staking:past";

/** A kept past, as far as the page reads it. */
export type Kept = Readonly<Record<string, unknown>> & {
  /** When it was last brought up to date, in ms since 1970. */
  readonly at: number;
};

/** A wallet's kept past, as far as the page reads it. */
export type KeptOfWallet = Kept & {
  /** The wallet. */
  readonly wallet: string;
};

/** Everything this browser keeps of the chain's past. */
export interface KeptStore {
  /** The pool's past; `null` when none is kept. */
  readonly pool: Kept | null;
  /** The wallets' pasts, the most recently seen first. */
  readonly wallets: ReadonlyArray<KeptOfWallet>;
}

/** How much this browser may keep. */
export interface KeptLimits {
  /** How many wallets' pasts, the most recently seen. */
  readonly wallets: number;
  /** The most characters all of it may take; 0 keeps nothing. */
  readonly characters: number;
}

/** What is kept, in figures: for the person to see. */
export interface KeptFacts {
  /** Whether this browser lets the page keep anything. */
  readonly available: boolean;
  /** When the pool's kept past was read; `null` when none is kept. */
  readonly poolAt: number | null;
  /** How many wallets' pasts are kept. */
  readonly wallets: number;
  /** How many characters all of it takes. */
  readonly characters: number;
  /** How much may be kept. */
  readonly limits: KeptLimits;
  /**
   * How the last write ended; `null` when none was made. It is `full`
   * when the browser had no room for all of it, whether or not less
   * of it was then kept.
   */
  readonly outcome: StoreOutcome | null;
  /**
   * Whether what was kept has been deleted since the page was opened,
   * in this tab or in another, so that the page writes nothing more.
   */
  readonly deleted: boolean;
}

/** The keeping of the chain's past in this browser. */
export interface PastKeeper {
  /**
   * Hands the app what this browser kept: the pool's past, and the
   * named wallet's.
   *
   * @param wallet - The connected wallet; `null` when none is.
   * @param signal - Ends the call early.
   * @returns The wallet's stakes over time as the app holds them,
   *   with no read of the wallet's past; `null` when it holds none, or
   *   could not be asked. It rejects only when the call was ended.
   */
  readonly hand: (
    wallet: string | null,
    signal?: AbortSignal,
  ) => Promise<HistoryView | null>;
  /**
   * Keeps what a read of the past found, once the read is over.
   *
   * @param wallet - The wallet whose past was read; `null` when the
   *   pool's was.
   * @param readAt - When it was read. A reading that is kept already
   *   is not fetched again.
   */
  readonly keep: (wallet: string | null, readAt: number) => void;
  /**
   * Lets the page write to the browser's storage from now on, unless
   * what was kept has been deleted meanwhile.
   */
  readonly allow: () => void;
  /** What is kept, in figures: as the storage holds it now. */
  readonly facts: () => KeptFacts;
  /**
   * Deletes everything this browser keeps of the past. Nothing more
   * is written from then on, until the page is opened again:
   * otherwise the next read that ended would put it all back.
   */
  readonly forget: () => StoreOutcome;
}

/** What the keeping uses. */
export interface PastKeeperDeps {
  /** The value kept in the browser. */
  readonly store: BrowserStore;
  /** Whether the browser gives the page a storage at all. */
  readonly available: boolean;
  /** How much may be kept. */
  readonly limits: KeptLimits;
  /**
   * Told how each write ended: `full` when the browser had no room
   * for all of it, whether or not less of it was then kept.
   */
  readonly wrote: (outcome: StoreOutcome) => void;
}

/** A store that keeps nothing. */
const EMPTY: KeptStore = { pool: null, wallets: [] };

/** The keys of a store. A value with any other key is not one. */
const STORE_KEYS: ReadonlySet<string> = new Set(["pool", "wallets"]);

/**
 * Tells whether a value is an object with keys.
 *
 * @param value - Any value.
 * @returns Whether it is.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Tells whether a value may be a kept past: an object that says when
 * it was read.
 *
 * @param value - Any value.
 * @returns Whether it may be.
 */
function isKept(value: unknown): value is Kept {
  return isRecord(value) && Number.isSafeInteger(value["at"]);
}

/**
 * Tells whether a value may be a wallet's kept past.
 *
 * @param value - Any value.
 * @returns Whether it may be.
 */
function isKeptOfWallet(value: unknown): value is KeptOfWallet {
  return isKept(value) && typeof value["wallet"] === "string";
}

/**
 * Reads what the browser's storage held.
 *
 * @param value - The stored value, as parsed.
 * @returns The store. A value of any other shape is a store that
 *   keeps nothing: it is not mended.
 */
export function storeOf(value: unknown): KeptStore {
  if (
    !isRecord(value) ||
    !Object.keys(value).every((key) => STORE_KEYS.has(key))
  ) {
    return EMPTY;
  }
  const { pool, wallets } = value;
  if (
    !(pool === null || isKept(pool)) ||
    !Array.isArray(wallets) ||
    !wallets.every(isKeptOfWallet)
  ) {
    return EMPTY;
  }
  return { pool, wallets };
}

/**
 * Finds a wallet's kept past.
 *
 * @param store - The store.
 * @param wallet - The wallet.
 * @returns Its past; `null` when none is kept.
 */
export function walletIn(
  store: KeptStore,
  wallet: string,
): KeptOfWallet | null {
  return store.wallets.find((kept) => kept.wallet === wallet) ?? null;
}

/**
 * Tells whether a reading is later than the one kept.
 *
 * @param read - The reading.
 * @param kept - What is kept; `null` when nothing is.
 * @returns Whether it is.
 */
function isLater(read: Kept, kept: Kept | null): boolean {
  return kept === null || read.at > kept.at;
}

/**
 * Puts a wallet's past first in a store.
 *
 * @param store - The store.
 * @param kept - The wallet's past.
 * @param most - How many wallets' pasts are kept.
 * @returns The store with it, and no more wallets than allowed: those
 *   seen longest ago are let go.
 */
export function withWallet(
  store: KeptStore,
  kept: KeptOfWallet,
  most: number,
): KeptStore {
  return {
    pool: store.pool,
    wallets: [
      kept,
      ...store.wallets.filter(({ wallet }) => wallet !== kept.wallet),
    ].slice(0, Math.max(0, most)),
  };
}

/**
 * Cuts a store down to the characters allowed.
 *
 * @param store - The store.
 * @param characters - The most characters it may take, as JSON.
 * @returns The store without the wallets seen longest ago, as many as
 *   it takes; and without the pool's past, when even that is too much.
 */
export function fitted(store: KeptStore, characters: number): KeptStore {
  let cut = store;
  while (JSON.stringify(cut).length > characters && cut.wallets.length > 0) {
    cut = { pool: cut.pool, wallets: cut.wallets.slice(0, -1) };
  }
  return JSON.stringify(cut).length > characters ? EMPTY : cut;
}

/**
 * Adds what the app holds to what the storage holds now.
 *
 * @param stored - What the storage holds now.
 * @param view - What the app gives to keep.
 * @param limits - How much may be kept.
 * @returns The store to write, within the limits. Of two readings of
 *   one past, the later stays.
 */
export function merged(
  stored: KeptStore,
  view: KeptView,
  limits: KeptLimits,
): KeptStore {
  const pool = isKept(view.pool) && isLater(view.pool, stored.pool);
  const wallet =
    isKeptOfWallet(view.wallet) &&
    isLater(view.wallet, walletIn(stored, view.wallet.wallet));
  const next: KeptStore = {
    pool: pool && isKept(view.pool) ? view.pool : stored.pool,
    wallets: stored.wallets.slice(0, Math.max(0, limits.wallets)),
  };
  return fitted(
    wallet && isKeptOfWallet(view.wallet)
      ? withWallet(next, view.wallet, limits.wallets)
      : next,
    limits.characters,
  );
}

/**
 * Builds the keeping of the chain's past in this browser. It writes
 * nothing until it is allowed to. Where the app is set to keep
 * nothing, it removes at once what an earlier visit kept.
 *
 * @param deps - The browser's storage, and how much may be kept.
 * @returns The keeping.
 */
export function createPastKeeper(deps: PastKeeperDeps): PastKeeper {
  const { store, limits } = deps;
  const available = deps.available && limits.characters > 0;
  if (deps.available && !available) {
    store.clear();
  }
  /*- What the storage held when it was last read or written. */
  let held = available ? storeOf(store.read()) : EMPTY;
  let allowed = false;
  /*- Whether what was kept was deleted, in this tab or in another. */
  let deleted = false;
  let outcome: StoreOutcome | null = null;

  const stopKeeping = (): void => {
    held = EMPTY;
    allowed = false;
    deleted = true;
  };
  if (available) {
    store.onCleared(stopKeeping);
  }

  /*- Writes the store, with fewer wallets while the browser has no
      room for it. */
  const write = (next: KeptStore): void => {
    let cut = next;
    let ended = store.write(cut);
    const short = ended === "full";
    while (ended === "full" && cut.wallets.length > 0) {
      cut = { pool: cut.pool, wallets: cut.wallets.slice(0, -1) };
      ended = store.write(cut);
    }
    if (ended === "kept") {
      held = cut;
    }
    /*- A write that went through with less still had no room for
        all of it, and the person is told so. */
    outcome = ended === "kept" && short ? "full" : ended;
    deps.wrote(outcome);
  };

  const factsOf = (): KeptFacts => ({
    available,
    poolAt: held.pool === null ? null : held.pool.at,
    wallets: held.wallets.length,
    characters:
      held.pool === null && held.wallets.length === 0
        ? 0
        : JSON.stringify(held).length,
    limits,
    outcome,
    deleted,
  });

  const take = async (wallet: string | null): Promise<void> => {
    try {
      const view = await getJson<KeptView>(
        wallet === null
          ? API_PATHS.kept
          : `${API_PATHS.kept}?wallet=${encodeURIComponent(wallet)}`,
      );
      /*- The person may have deleted what was kept meanwhile. */
      if (!allowed) {
        return;
      }
      /*- One step with no wait in it: the storage is read, added to
          and written. So what another tab wrote meanwhile is kept. */
      const stored = storeOf(store.read());
      const next = merged(stored, view, limits);
      if (JSON.stringify(next) === JSON.stringify(stored)) {
        held = stored;
        return;
      }
      write(next);
    } catch {
      /*- Nothing is kept this time. The next read that ends tries
          again. */
    }
  };

  return {
    hand: async (wallet, signal) => {
      const past = wallet === null ? null : walletIn(held, wallet);
      if (held.pool === null && wallet === null) {
        return null;
      }
      const body: KeptBody = {
        ...(held.pool === null ? {} : { pool: held.pool }),
        ...(wallet === null ? {} : { wallet }),
        ...(past === null ? {} : { walletPast: past }),
      };
      try {
        const taken = await postJson<KeptTakenView>(
          API_PATHS.kept,
          body,
          signal,
        );
        return taken.history;
      } catch (error) {
        if (isAbort(error)) {
          throw error;
        }
        return null;
      }
    },
    keep: (wallet, readAt) => {
      const kept = wallet === null ? held.pool : walletIn(held, wallet);
      if (!allowed || !available || kept?.at === readAt) {
        return;
      }
      void take(wallet);
    },
    allow: () => {
      allowed = !deleted;
    },
    facts: () => {
      /*- Another tab may have written since. */
      held = available ? storeOf(store.read()) : EMPTY;
      return factsOf();
    },
    forget: () => {
      const ended = store.clear();
      if (ended === "kept") {
        stopKeeping();
      }
      return ended;
    },
  };
}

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
 *   Stats figures, for a wallet's stakes over time or for a calendar
 *   file, it hands the app what it kept. The app takes what reaches
 *   further than what it holds, as after it was started again, and
 *   then lists only what is newer.
 * - **Kept only once a read is over.** When a read of the past has
 *   ended, the page asks the app what is worth keeping, and writes
 *   it. Nothing is written part of the way through a read.
 * - **The app's to check, not the page's.** The page reads of a kept
 *   past only what it is of, how far each part reaches, and when it
 *   was read. The app checks the rest each time it is handed back. A
 *   stored value of any other shape counts as nothing kept, and the
 *   next write replaces it.
 * - **Small, by a budget.** The pasts of a set number of wallets are
 *   kept, the most recently seen first, and all of it within a set
 *   number of characters (`history.json`). What does not fit is let
 *   go, the wallet seen longest ago first. An app set to keep nothing
 *   removes what an earlier visit kept.
 * - **Nothing kept is lost to a poorer reading.** What the app gives is
 *   joined with what the storage holds, part by part: the one that
 *   reaches further stays (`lib/staking/kept-join.ts`). So a reading
 *   that a provider could not answer whole takes nothing away.
 * - **Another tab's writes are kept.** The storage is read again just
 *   before each write, and joined in the same way.
 * - **Deleted in one tab, deleted for all.** Once the person deletes
 *   what is kept, the page writes nothing more. A page hears of a
 *   deletion made in another tab, and then does the same. The
 *   browser's news of it can come a moment late. So a page that had a
 *   kept past, and finds none when it reads the storage again, takes
 *   it for deleted.
 * - **Taken back when a write crossed a deletion.** Until the news
 *   comes, a browser can also show the page the value that was
 *   deleted, and the page can write in that moment. So as it hears of
 *   a deletion, the page removes what the storage holds, if that is
 *   its own last write. What another page wrote is not its to remove.
 * - **Stopped for one page only.** That a page stopped is held in its
 *   memory, and never in the storage. So it ends with the page: once
 *   reloaded or opened again, the page keeps the past as before.
 * - **Never needed.** With the storage full, switched off or emptied,
 *   the page works as before. The past is then read from the network.
 * - **Never silent.** What was found, handed over, stored and deleted
 *   is in the page's log, tagged `[stored]`, and so is what failed.
 *
 * `spec/stored-history.pml` checks the rules of writing, deleting and
 * stopping in every order of events, in two tabs at once.
 *
 * @module
 */
import {
  API_PATHS,
  type HandKeptBody,
  type TakeKeptBody,
} from "../../../lib/staking/api-paths.ts";
import {
  LAST_MOMENT,
  further,
  laterOf,
  type Reaching,
} from "../../../lib/staking/kept-join.ts";
import type {
  HistoryView,
  KeptTakenView,
  KeptView,
} from "../../../lib/staking/view-types.ts";
import { isAbort, logFailed, postJson } from "../../../lib/ui/api.ts";
import type {
  BrowserStore,
  StoreOutcome,
} from "../../../lib/ui/browser-store.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import type { LocalSettings } from "./local-settings.ts";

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
   * in this tab or elsewhere in this browser, so that the page writes
   * nothing more.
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
   * is written from then on, until the page is reloaded or opened
   * again: otherwise the next read that ended would put it all back.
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
   * What the person set. The app holds the past apart for each list of
   * history providers, so each hand-over names the one that is set.
   */
  readonly settings: Pick<LocalSettings, "along">;
  /**
   * Told how each write ended: `full` when the browser had no room
   * for all of it, whether or not less of it was then kept.
   */
  readonly wrote: (outcome: StoreOutcome) => void;
}

/** A store that keeps nothing. */
const EMPTY: KeptStore = { pool: null, wallets: [] };

/** What the log says of a page that stores nothing more. */
const STOPPED = "this page stores nothing more until it is opened again";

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
  if (!isRecord(value)) {
    return false;
  }
  const { at } = value;
  return (
    typeof at === "number" &&
    Number.isSafeInteger(at) &&
    at >= 0 &&
    at <= LAST_MOMENT
  );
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
 * Tells whether a store keeps nothing.
 *
 * @param store - The store.
 * @returns Whether it keeps neither the pool's past nor a wallet's.
 */
function isEmpty(store: KeptStore): boolean {
  return store.pool === null && store.wallets.length === 0;
}

/**
 * Says what a store holds, for the log.
 *
 * @param store - The store.
 * @returns Such as `the pool's past as of 2026-12-26T12:00:00.000Z, the
 *   pasts of 2 wallets, 5625 characters`; `nothing` for an empty one.
 */
function storedText(store: KeptStore): string {
  if (isEmpty(store)) {
    return "nothing";
  }
  const { pool, wallets } = store;
  const ofPool =
    pool === null
      ? "no past of the pool"
      : `the pool's past as of ${new Date(pool.at).toISOString()}`;
  const ofWallets =
    wallets.length === 1
      ? "the past of 1 wallet"
      : `the pasts of ${wallets.length} wallets`;
  return `${ofPool}, ${ofWallets}, ${JSON.stringify(store).length} characters`;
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

/** What says which pool a kept past is of. */
const OF_POOL: ReadonlyArray<string> = ["genesis", "stakePool"];

/** What says which wallet's past it is, and what counts its payments. */
const OF_WALLET: ReadonlyArray<string> = [
  "genesis",
  "stakePool",
  "rewardVaults",
  "wallet",
];

/**
 * Tells whether two kept pasts are of the same thing.
 *
 * @param one - A kept past.
 * @param other - Another.
 * @param keys - What says what they are of.
 * @returns Whether they agree in all of it.
 */
function isAlike(one: Kept, other: Kept, keys: ReadonlyArray<string>): boolean {
  return keys.every(
    (key) => JSON.stringify(one[key]) === JSON.stringify(other[key]),
  );
}

/**
 * Tells whether a value says how far it reaches.
 *
 * @param value - Any value.
 * @returns Whether it does, as a part of a kept past.
 */
function isReaching(value: unknown): value is Reaching {
  if (!isRecord(value) || !isRecord(value["edge"])) {
    return false;
  }
  const { slot, signatures } = value["edge"];
  return Number.isSafeInteger(slot) && Array.isArray(signatures);
}

/** The part of a wallet's kept past that one stake number has. */
type KeptPart = Reaching & {
  /** The stake number. */
  readonly number: number;
};

/**
 * Tells whether a value may be a stake number's kept part.
 *
 * @param value - Any value.
 * @returns Whether it may be.
 */
function isKeptPart(value: unknown): value is KeptPart {
  return (
    isReaching(value) && "number" in value && Number.isSafeInteger(value.number)
  );
}

/**
 * Lists the parts of a wallet's kept past.
 *
 * @param kept - The wallet's past; `null` when none is kept.
 * @returns The part of each stake number. A list with a part of any
 *   other shape counts as none.
 */
function partsOf(kept: Kept | null): ReadonlyArray<KeptPart> {
  const numbers: unknown = kept?.["numbers"];
  return Array.isArray(numbers) && numbers.every(isKeptPart) ? numbers : [];
}

/**
 * Joins the pool's past as the app gives it with the stored one.
 *
 * @param given - What the app gives.
 * @param stored - What is stored; `null` when nothing is.
 * @param now - The present moment, in ms since 1970.
 * @returns The one that reaches further, as of the later of the two.
 */
function joinedPool(given: Kept, stored: Kept | null, now: number): Kept {
  if (
    stored === null ||
    !isAlike(given, stored, OF_POOL) ||
    !isReaching(given) ||
    !isReaching(stored)
  ) {
    return given;
  }
  const stays = further<Kept & Reaching>(given, stored) ?? given;
  return { ...stays, at: laterOf(given.at, stored.at, now) };
}

/**
 * Joins a wallet's past as the app gives it with the stored one.
 *
 * @param given - What the app gives.
 * @param stored - What is stored; `null` when nothing is.
 * @param now - The present moment, in ms since 1970.
 * @returns For each stake number the part that reaches further, in
 *   rising order of the numbers, as of the later of the two.
 */
function joinedWallet(
  given: KeptOfWallet,
  stored: KeptOfWallet | null,
  now: number,
): KeptOfWallet {
  const held =
    stored !== null && isAlike(given, stored, OF_WALLET) ? stored : null;
  const parts = new Map(partsOf(given).map((item) => [item.number, item]));
  /*- The given part comes first, so it stays where both reach as far. */
  for (const item of partsOf(held)) {
    parts.set(
      item.number,
      further(parts.get(item.number) ?? item, item) ?? item,
    );
  }
  return held === null
    ? given
    : {
        ...given,
        at: laterOf(given.at, held.at, now),
        numbers: [...parts.values()].sort(
          (one, other) => one.number - other.number,
        ),
      };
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
 * @param now - The present moment, in ms since 1970.
 * @returns The store to write, within the limits. Two readings of one
 *   past are joined, and the wallet the app gives stands first.
 */
export function merged(
  stored: KeptStore,
  view: KeptView,
  limits: KeptLimits,
  now: number,
): KeptStore {
  const next: KeptStore = {
    pool: isKept(view.pool)
      ? joinedPool(view.pool, stored.pool, now)
      : stored.pool,
    wallets: stored.wallets.slice(0, Math.max(0, limits.wallets)),
  };
  return fitted(
    isKeptOfWallet(view.wallet)
      ? withWallet(
          next,
          joinedWallet(view.wallet, walletIn(stored, view.wallet.wallet), now),
          limits.wallets,
        )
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
  const { store, limits, settings } = deps;
  const available = deps.available && limits.characters > 0;
  if (deps.available && !available) {
    store.clear();
    pageLog.info("[stored] the app is set to store nothing in this browser");
  }
  /*- What the storage held when it was last read or written. */
  let held = available ? storeOf(store.read()) : EMPTY;
  if (available) {
    pageLog.info(`[stored] found in this browser: ${storedText(held)}`);
  }
  /*- What this page wrote last; `null` when it wrote nothing. */
  let written: KeptStore | null = null;
  let allowed = false;
  /*- Whether what was kept was deleted, in this tab or elsewhere in
      this browser. It is never stored, so it ends with the page. */
  let deleted = false;
  let outcome: StoreOutcome | null = null;

  const stopKeeping = (): void => {
    held = EMPTY;
    allowed = false;
    deleted = true;
  };
  /*- The browser's news that another page deleted what was kept. A
      write of this page's may have crossed that deletion. */
  const hearDeletion = (): void => {
    if (
      written !== null &&
      JSON.stringify(store.read()) === JSON.stringify(written)
    ) {
      store.clear();
      pageLog.info("[stored] this page's write crossed a deletion: removed");
    }
    pageLog.info(`[stored] deleted by another page; ${STOPPED}`);
    stopKeeping();
  };
  if (available) {
    store.onCleared(hearDeletion);
  }

  /*- Reads the storage again. Where something was kept and nothing is
      there now, it was deleted, and the browser's news of that may
      still be on its way. */
  const readAgain = (): void => {
    const stored = store.read();
    if (stored === null && !isEmpty(held)) {
      pageLog.info(`[stored] found deleted; ${STOPPED}`);
      stopKeeping();
      return;
    }
    held = storeOf(stored);
  };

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
      written = cut;
      pageLog.info(`[stored] stored: ${storedText(cut)}`);
    } else {
      const why = ended === "full" ? "no room is left" : "it was refused";
      pageLog.warn(`[stored] nothing more was stored: ${why}`);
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
    characters: isEmpty(held) ? 0 : JSON.stringify(held).length,
    limits,
    outcome,
    deleted,
  });

  const take = async (wallet: string | null): Promise<void> => {
    try {
      const body: TakeKeptBody = {
        ...(wallet === null ? {} : { wallet }),
        ...settings.along(),
      };
      const view = await postJson<KeptView>(API_PATHS.takeKept, body);
      /*- One step with no wait in it: the storage is read, added to
          and written. So what another tab wrote meanwhile is kept. */
      readAgain();
      /*- The person may have deleted what was kept meanwhile. */
      if (!allowed) {
        return;
      }
      const next = merged(held, view, limits, Date.now());
      if (JSON.stringify(next) !== JSON.stringify(held)) {
        write(next);
      }
    } catch (error) {
      /*- Nothing is kept this time. The next read that ends tries
          again. */
      logFailed("[stored] nothing was stored this time", error);
    }
  };

  return {
    hand: async (wallet, signal) => {
      const past = wallet === null ? null : walletIn(held, wallet);
      if (held.pool === null && wallet === null) {
        return null;
      }
      const body: HandKeptBody = {
        ...(held.pool === null ? {} : { pool: held.pool }),
        ...(wallet === null ? {} : { wallet }),
        ...(past === null ? {} : { walletPast: past }),
        ...settings.along(),
      };
      try {
        pageLog.verbose(
          `[stored] handed to the app: ${storedText({
            pool: held.pool,
            wallets: past === null ? [] : [past],
          })}`,
        );
        const taken = await postJson<KeptTakenView>(
          API_PATHS.handKept,
          body,
          signal,
        );
        return taken.history;
      } catch (error) {
        if (isAbort(error)) {
          throw error;
        }
        logFailed("[stored] the app did not take what is stored", error);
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
      /*- Another tab may have written, or deleted, since. */
      if (available) {
        readAgain();
      }
      return factsOf();
    },
    forget: () => {
      const ended = store.clear();
      if (ended === "kept") {
        pageLog.info(`[stored] deleted by the person; ${STOPPED}`);
        stopKeeping();
      }
      return ended;
    },
  };
}

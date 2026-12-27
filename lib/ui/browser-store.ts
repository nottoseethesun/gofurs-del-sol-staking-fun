/**
 * The page's one way to its browser's storage. No other page code
 * keeps data in the browser (`eslint.config.ts` forbids it).
 *
 * A browser gives a site a small store that outlives the page: its
 * local storage, text kept under a key. The page keeps four values in
 * it, each as JSON under a key of its own: what the person set in the app
 * (`app/staking/ui/local-settings.ts`), the final part of the chain's
 * past (`app/staking/ui/kept-past.ts`), and the logos of the two tokens
 * (`app/staking/ui/token-logos.ts`).
 *
 * - **The storage is handed in.** The page's entry point asks the
 *   browser for it ({@link localStorageOrNull}) and passes it on, so
 *   nothing here touches the browser when the module is loaded, and a
 *   test hands in a storage of its own.
 * - **Every way it can fail has an answer, and none is thrown.** A
 *   browser may withhold its storage, refuse a write, or have no room
 *   left. A read then gives `null`, and a write says which of the
 *   three happened. The page works without its storage, only slower.
 *   What the browser threw is in the page's log, tagged `[stored]`.
 * - **A browser may empty its storage by itself.** Some do so for a
 *   site that has not been clicked, tapped or typed in for some days.
 *   {@link askToPersist} asks the browser not to. The browser alone
 *   decides, and may decide by itself without asking the person.
 * - **Another tab's deletion is heard.** A browser tells each page of
 *   a site what the site's other pages change in the storage
 *   ({@link storageNews}). So a value that one tab removes is known
 *   to be gone in every tab. The news can come late, and the page may
 *   have written meanwhile. So it is also told whether what is stored now
 *   is such a write of its own ({@link BrowserStore.onCleared}).
 *
 * @module
 */
import { reasonOf } from "../error-message.ts";
import { pageLog } from "./page-log.ts";

/** A browser's storage, as far as the page uses it. */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * How a write ended: `kept`; `full`, when the browser has no room
 * left for it; or `refused`, when the browser withholds its storage.
 */
export type StoreOutcome = "kept" | "full" | "refused";

/** A change another page of this site made to a storage. */
export interface StorageChange {
  /** The key that changed; `null` when the whole storage was emptied. */
  readonly key: string | null;
  /** The text under the key until then; `null` when there was none. */
  readonly oldValue: string | null;
  /** The text now under the key; `null` when there is none. */
  readonly newValue: string | null;
  /** The storage that changed. */
  readonly storageArea: unknown;
}

/**
 * Hears each change the site's other pages make to a storage. A page
 * is not told of its own changes.
 */
export type StorageNews = (heard: (change: StorageChange) => void) => void;

/** One value kept in the browser. */
export interface BrowserStore {
  /**
   * The kept value; `null` when there is none, when it is not JSON,
   * or when the browser withholds its storage.
   */
  readonly read: () => unknown;
  /** Keeps a value, in place of the one kept. */
  readonly write: (value: unknown) => StoreOutcome;
  /** Removes the kept value. */
  readonly clear: () => StoreOutcome;
  /**
   * Hears when another page of the site removes the kept value, or
   * empties the storage. Nothing is heard where the store was given
   * no news of the storage.
   *
   * `isCrossed` tells whether what is stored now is this page's own last
   * write, which came after that removal, as the news of it was still on
   * its way. A value that another page stored since is not, also when it
   * is the very same.
   */
  readonly onCleared: (heard: (isCrossed: boolean) => void) => void;
}

/** The names browsers give the error of a storage with no room left. */
const FULL_NAMES: ReadonlySet<string> = new Set([
  "QuotaExceededError",
  "NS_ERROR_DOM_QUOTA_REACHED",
]);

/**
 * Logs what the browser's storage did not do, and why.
 *
 * @param what - What went wrong, such as `the browser refused a write`.
 * @param error - What the browser threw.
 */
function logTrouble(what: string, error: unknown): void {
  pageLog.warn(`[stored] ${what}: ${reasonOf(error)}`);
}

/**
 * The browser's local storage.
 *
 * @returns The storage; `null` where the browser withholds it, as it
 *   does with its storage switched off.
 */
export function localStorageOrNull(): StorageLike | null {
  try {
    return window.localStorage;
  } catch (error) {
    logTrouble("the browser withholds its storage from the page", error);
    return null;
  }
}

/**
 * The browser's news of what the site's other pages change in a
 * storage: the window's `storage` event.
 *
 * @returns What a store hears those changes through.
 */
export function storageNews(): StorageNews {
  return (heard) => {
    window.addEventListener("storage", heard);
  };
}

/**
 * Tells whether an error says the storage has no room left.
 *
 * @param error - What the write threw.
 * @returns Whether it does.
 */
function isFull(error: unknown): boolean {
  return error instanceof DOMException && FULL_NAMES.has(error.name);
}

/**
 * Keeps one value in a browser's storage, as JSON.
 *
 * @param storage - The storage; `null` where the browser withholds it.
 * @param key - The key the value is kept under.
 * @param news - Hears what the site's other pages change in a
 *   storage; `null` where nothing tells of it.
 * @returns The value's keeper.
 */
export function browserStore(
  storage: StorageLike | null,
  key: string,
  news: StorageNews | null = null,
): BrowserStore {
  /*- The text this page wrote last, until another page's change took its
      place; `null` for none. */
  let mine: string | null = null;

  const isMine = (): boolean => {
    try {
      return mine !== null && storage?.getItem(key) === mine;
    } catch (error) {
      logTrouble("what is stored cannot be read", error);
      return false;
    }
  };

  const change = (work: (held: StorageLike) => void): StoreOutcome => {
    if (storage === null) {
      return "refused";
    }
    try {
      work(storage);
      return "kept";
    } catch (error) {
      if (isFull(error)) {
        logTrouble("the browser has no room left", error);
        return "full";
      }
      logTrouble("the browser refused a change of its storage", error);
      return "refused";
    }
  };
  return {
    read: () => {
      try {
        const text = storage === null ? null : storage.getItem(key);
        const value: unknown = text === null ? null : JSON.parse(text);
        return value;
      } catch (error) {
        logTrouble(
          "what is stored cannot be read, and counts as nothing",
          error,
        );
        return null;
      }
    },
    write: (value) =>
      change((held) => {
        const text = JSON.stringify(value);
        held.setItem(key, text);
        mine = text;
      }),
    clear: () =>
      change((held) => {
        held.removeItem(key);
      }),
    onCleared: (heard) => {
      if (storage === null || news === null) {
        return;
      }
      news((changed) => {
        /*- Emptying the whole storage names no key, and no old value. */
        const isEmptied = changed.key === null;
        if (changed.storageArea !== storage) {
          return;
        }
        if (!isEmptied && changed.key !== key) {
          return;
        }
        /*- The news comes in the order of the changes, and each says what
            it took the place of. */
        if (!isEmptied && changed.oldValue === mine) {
          mine = null;
        }
        if (changed.newValue !== null) {
          return;
        }
        const isCrossed = isMine();
        mine = null;
        heard(isCrossed);
      });
    },
  };
}

/** The part of a browser's storage manager the page asks. */
export type PersistAsk = Pick<StorageManager, "persist">;

/**
 * The browser's storage manager.
 *
 * @returns The manager; `null` in a browser that has none.
 */
export function storageManagerOrNull(): PersistAsk | null {
  return "storage" in navigator && "persist" in navigator.storage
    ? navigator.storage
    : null;
}

/**
 * Asks the browser to keep this site's data where it would otherwise
 * let it go by itself.
 *
 * @param manager - The browser's storage manager; `null` when it has
 *   none.
 * @returns Whether the browser agreed; `null` when it could not be
 *   asked.
 */
export async function askToPersist(
  manager: PersistAsk | null,
): Promise<boolean | null> {
  if (manager === null) {
    return null;
  }
  try {
    return await manager.persist();
  } catch (error) {
    logTrouble("the browser could not be asked to keep what is stored", error);
    return null;
  }
}

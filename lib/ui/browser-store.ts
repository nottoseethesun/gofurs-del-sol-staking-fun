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
 * - **Each tab runs by itself.** All open tabs use the same storage, and
 *   none is told what another one does to it.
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
 * @returns The value's keeper.
 */
export function browserStore(
  storage: StorageLike | null,
  key: string,
): BrowserStore {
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
        held.setItem(key, JSON.stringify(value));
      }),
    clear: () =>
      change((held) => {
        held.removeItem(key);
      }),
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

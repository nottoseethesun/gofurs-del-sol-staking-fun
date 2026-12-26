/**
 * The words of Settings → History Providers: the gist of the list, what
 * a row shows of its provider, and what is said of a move. None of them
 * has a provider's address or a key in it.
 *
 * @module
 */
import type {
  HistoryProviderView,
  HistoryProvidersView,
} from "../../../lib/rpc/history-providers.ts";
import {
  choiceTag,
  endpointWords,
  placeWord,
  type DotWords,
} from "./endpoint-words.ts";

/** What a row shows of a provider. */
export interface RowWords extends DotWords {
  /** Its rank among those that can be asked. */
  readonly tag: string;
  /** Whether it waits for the person's key. */
  readonly asksKey: boolean;
  /** What its last button takes away; `null` when nothing can be. */
  readonly takesAway: "Remove" | "Remove key" | null;
}

/**
 * The gist of the list: which provider the history is read through.
 *
 * @param view - The list, as the server gives it.
 * @returns The dot's class, and a sentence.
 */
export function providersGist(view: HistoryProvidersView): DotWords {
  if (view.holdRemainingMs > 0) {
    const minutes = Math.ceil(view.holdRemainingMs / 60_000);
    return {
      dot: "gofurs-dot-error",
      says:
        "No history provider answers. The app tries them again within " +
        `${minutes === 1 ? "a minute" : `${minutes} minutes`}. Only the ` +
        "history is missing meanwhile.",
    };
  }
  const inUse = view.providers.find(({ state }) => state === "in use");
  if (inUse === undefined) {
    return view.providers.some(({ state }) => state === "unchecked")
      ? { dot: "", says: "The history providers are being checked." }
      : {
          dot: "gofurs-dot-error",
          says: "No history provider can be used now.",
        };
  }
  if (inUse.why !== null) {
    return {
      dot: "gofurs-dot-warning",
      says:
        `The history is read through ${inUse.name}, which fails now. The ` +
        "app keeps trying.",
    };
  }
  const [leader] = askedOf(view);
  return leader === undefined || leader === inUse.name
    ? {
        dot: "gofurs-dot-good",
        says: `The history is read through ${inUse.name}.`,
      }
    : {
        dot: "gofurs-dot-warning",
        says:
          `The history is read through ${inUse.name}, which stands in ` +
          `for ${leader}.`,
      };
}

/**
 * Lists the providers that can be asked: those that lack nothing.
 *
 * @param view - The list.
 * @returns Their names, in the order they are asked.
 */
export function askedOf(view: HistoryProvidersView): ReadonlyArray<string> {
  return view.providers
    .filter(({ state }) => state !== "needs a key")
    .map(({ name }) => name);
}

/**
 * Says where a provider stands once its person has moved it.
 *
 * @param name - The provider's name.
 * @param view - The list in its new order.
 * @returns A sentence.
 */
export function movedWords(name: string, view: HistoryProvidersView): string {
  const at = view.providers.findIndex((provider) => provider.name === name);
  const asked = askedOf(view).indexOf(name);
  if (asked === at) {
    return `${name} is now asked ${placeWord(asked + 1)}.`;
  }
  const stands = `${name} is now ${placeWord(at + 1)} in the list.`;
  return asked === -1
    ? `${stands} The app asks it once it has your key.`
    : `${stands} The app asks it ${placeWord(asked + 1)}: a provider that ` +
        "has no key yet is passed over.";
}

/**
 * Words a provider's row.
 *
 * @param provider - The provider.
 * @param view - The list it is in.
 * @returns What the row shows, and which of its buttons serve.
 */
export function rowWords(
  provider: HistoryProviderView,
  view: HistoryProvidersView,
): RowWords {
  const asksKey = provider.state === "needs a key";
  return {
    ...endpointWords(provider),
    tag: asksKey
      ? "no key yet"
      : choiceTag(askedOf(view).indexOf(provider.name) + 1),
    asksKey,
    takesAway:
      provider.kind === "own"
        ? "Remove"
        : provider.kind === "keyed" && !asksKey
          ? "Remove key"
          : null,
  };
}

/**
 * How the page words and shows where an rpc endpoint stands: the color
 * of its dot, a sentence, and its rank.
 *
 * Two dialogs list endpoints: Network Connection, for the pool as it
 * is now, and History Providers, for the chain's past. An endpoint can
 * stand in the same ways in both (`lib/rpc/selection.ts`), and a person
 * ranks both lists. So what the two have in common is here once.
 *
 * @module
 */
import type { HistoryProviderView } from "../../../lib/rpc/history-providers.ts";
import { ApiError } from "../../../lib/ui/api.ts";
import { liveLine } from "../../../lib/ui/dom.ts";
import { part } from "../../../lib/ui/template.ts";

/** Where an endpoint can stand. */
export type EndpointState = HistoryProviderView["state"];

/** A dot, and what it stands for. */
export interface DotWords {
  /** The dot's class; empty for the plain dot, which judges nothing. */
  readonly dot: string;
  /** A sentence. */
  readonly says: string;
}

/** Where the page says how a list's endpoints stand as a whole. */
export interface GistPlaces {
  /** The line in the dialog. */
  readonly line: Element;
  /** The dot on the menu item that opens the dialog. */
  readonly dot: Element;
  /** The words beside that dot, for a screen reader. */
  readonly dotText: Element;
}

/** What is said once a person has given up a drag. */
export const GIVEN_UP = "The order stays as it was.";

/** The places of a list, in words: a list holds ten at most. */
const PLACES = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
] as const;

/** What is said of each state. */
const STATES: Readonly<Record<EndpointState, DotWords>> = {
  "in use": { dot: "gofurs-dot-good", says: "In use: it answers." },
  standby: { dot: "gofurs-dot-good", says: "Ready to take over." },
  failing: {
    dot: "gofurs-dot-warning",
    says: "Failing: too many of its answers were errors.",
  },
  down: {
    dot: "gofurs-dot-error",
    says: "Down: when last asked, it was out of reach or unwell.",
  },
  "other network": {
    dot: "gofurs-dot-error",
    says: "Left out: it serves another network.",
  },
  unchecked: { dot: "", says: "Not checked yet." },
  "needs a key": { dot: "", says: "Not used: it needs a key of your own." },
};

/**
 * Words where an endpoint stands.
 *
 * @param endpoint - Its state, and what was found wrong when it was
 *   last asked.
 * @returns The dot's class, and a sentence or more. What was found
 *   wrong is in them.
 */
export function endpointWords(endpoint: {
  readonly state: EndpointState;
  readonly why: string | null;
}): DotWords {
  const words = STATES[endpoint.state];
  if (endpoint.why === null) {
    return words;
  }
  /*- A provider's own message can end with a full stop, or not. */
  const why = endpoint.why.replace(/[\s.]+$/, "");
  return endpoint.state === "in use"
    ? {
        dot: "gofurs-dot-warning",
        says:
          `In use, but it fails now. When last asked: ${why}. The app ` +
          "keeps trying.",
      }
    : { ...words, says: `Down. When last asked: ${why}.` };
}

/**
 * Words how a list stands that could not be read.
 *
 * @param what - What is not known then, with its verb, such as `The
 *   history providers are`.
 * @param error - Why. The words of an answer of the server's, or of none
 *   at all, are for the person. Any other error is a fault of the page's
 *   own, which its log has.
 * @returns The dot's class, and what is not known, and why.
 */
export function unreadWords(what: string, error: unknown): DotWords {
  const why =
    error instanceof ApiError
      ? error.message
      : "Something went wrong in this tab. Reload it to try again.";
  return { dot: "gofurs-dot-warning", says: `${what} not known. ${why}` };
}

/**
 * Words a place in a list.
 *
 * @param place - The place; 1 is the first.
 * @returns Such as `first`; past the tenth, such as `number 11`.
 */
export function placeWord(place: number): string {
  return PLACES[place - 1] ?? `number ${place}`;
}

/**
 * Words the rank of an endpoint, for the tag on its row.
 *
 * @param place - Its place among those that can be asked.
 * @returns Such as `First Choice`.
 */
export function choiceTag(place: number): string {
  const word = placeWord(place);
  return `${word.charAt(0).toUpperCase()}${word.slice(1)} Choice`;
}

/**
 * Names the two buttons that move a row by what each of them moves.
 *
 * @param row - The row.
 * @param name - The name of the endpoint in it.
 */
export function nameMoves(row: Element, name: string): void {
  for (const way of ["up", "down"]) {
    const button = part(row, way, HTMLButtonElement);
    button.title = `Move ${name} ${way === "up" ? "Up" : "Down"}`;
    button.setAttribute("aria-label", button.title);
  }
}

/**
 * Shows a dot.
 *
 * @param dot - The dot's element.
 * @param words - What it stands for.
 */
export function showDot(dot: Element, words: DotWords): void {
  dot.className = `gofurs-dot ${words.dot}`.trim();
}

/**
 * Builds what shows how a list's endpoints stand as a whole: in the
 * dialog, and on the menu item that opens it.
 *
 * @param places - Where it is shown.
 * @returns Shows it.
 */
export function createGist(places: GistPlaces): (words: DotWords) => void {
  const say = liveLine(places.line);
  return (words) => {
    showDot(places.dot, words);
    places.dotText.textContent = ` (${words.says})`;
    say(words.says);
  };
}

/**
 * Names the endpoints whose rows are given.
 *
 * @param rows - Each endpoint's row, by its name.
 * @param items - The rows' elements, in the order they stand in.
 * @returns The names, in that order.
 */
export function namesOf(
  rows: ReadonlyMap<string, { readonly item: Element }>,
  items: ReadonlyArray<Element>,
): ReadonlyArray<string> {
  const names = new Map([...rows].map(([name, { item }]) => [item, name]));
  return items.flatMap((item) => names.get(item) ?? []);
}

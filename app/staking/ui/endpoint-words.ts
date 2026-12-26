/**
 * How the page words where an rpc endpoint stands: the color of its
 * dot, and a sentence.
 *
 * Two dialogs list endpoints: Network Connection, for the pool as it
 * is now, and History Providers, for the chain's past. An endpoint can
 * stand in the same ways in both (`lib/rpc/selection.ts`), so the words
 * are here once.
 *
 * @module
 */
import type { HistoryProviderView } from "../../../lib/rpc/history-providers.ts";

/** Where an endpoint can stand. */
export type EndpointState = HistoryProviderView["state"];

/** A dot, and what it stands for. */
export interface DotWords {
  /** The dot's class; empty for the plain dot, which judges nothing. */
  readonly dot: string;
  /** A sentence. */
  readonly says: string;
}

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
 * Shows a dot.
 *
 * @param dot - The dot's element.
 * @param words - What it stands for.
 */
export function showDot(dot: Element, words: DotWords): void {
  dot.className = `gofurs-dot ${words.dot}`.trim();
}

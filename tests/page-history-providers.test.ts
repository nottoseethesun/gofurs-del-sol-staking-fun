/**
 * Tests of the words of Settings, History Providers: where a provider
 * stands and which choice it is (`app/staking/ui/endpoint-words.ts`),
 * the gist of the list, what each row shows and offers, and what is said
 * of a move (`app/staking/ui/providers-words.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  choiceTag,
  endpointWords,
  placeWord,
} from "../app/staking/ui/endpoint-words.ts";
import {
  movedWords,
  providersGist,
  rowWords,
} from "../app/staking/ui/providers-words.ts";
import { MAX_ENDPOINTS } from "../lib/config/provider-shape.ts";
import type {
  HistoryProviderView,
  HistoryProvidersView,
} from "../lib/rpc/history-providers.ts";

/** Where a provider can stand. */
type State = HistoryProviderView["state"];

/** What the list's gist says while no provider answers, up to when. */
const HELD = "No history provider answers. The app tries them again within";

/** What it says after when. */
const ONLY = "Only the history is missing meanwhile.";

/**
 * Makes a provider's row, as the server gives it.
 *
 * @param name - Its name.
 * @param state - Where it stands.
 * @param kind - What it is; one that needs no key when omitted.
 * @returns The row.
 */
function provider(
  name: string,
  state: State,
  kind: HistoryProviderView["kind"] = "open",
): HistoryProviderView {
  return { name, state, kind, keyPage: null, why: null };
}

/**
 * Makes a list, as the server gives it.
 *
 * @param providers - The rows, in failover order.
 * @returns The list, with no hold.
 */
function listOf(
  ...providers: ReadonlyArray<HistoryProviderView>
): HistoryProvidersView {
  return { providers, holdRemainingMs: 0 };
}

describe("where an endpoint stands", () => {
  test("is a sentence for each state, with a dot whose color says the same", () => {
    const states: ReadonlyArray<readonly [State, string, string]> = [
      ["in use", "gofurs-dot-good", "In use: it answers."],
      ["standby", "gofurs-dot-good", "Ready to take over."],
      [
        "failing",
        "gofurs-dot-warning",
        "Failing: too many of its answers were errors.",
      ],
      [
        "down",
        "gofurs-dot-error",
        "Down: when last asked, it was out of reach or unwell.",
      ],
      [
        "other network",
        "gofurs-dot-error",
        "Left out: it serves another network.",
      ],
      ["unchecked", "", "Not checked yet."],
      ["needs a key", "", "Not used: it needs a key of your own."],
    ];
    for (const [state, dot, says] of states) {
      assert.deepEqual(endpointWords({ state, why: null }), { dot, says });
    }
  });

  test("names what was found wrong when it was last asked, and ends the sentence once", () => {
    for (const why of ["HTTP 503", "HTTP 503.", "HTTP 503. "]) {
      assert.deepEqual(endpointWords({ state: "down", why }), {
        dot: "gofurs-dot-error",
        says: "Down. When last asked: HTTP 503.",
      });
    }
  });

  test("the one in use is shown as failing while it does: a list of one has no other to move to", () => {
    assert.deepEqual(endpointWords({ state: "in use", why: "HTTP 503" }), {
      dot: "gofurs-dot-warning",
      says:
        "In use, but it fails now. When last asked: HTTP 503. The app keeps " +
        "trying.",
    });
  });
});

describe("a place in the list", () => {
  test("has a word of its own up to the most a list holds", () => {
    const words = Array.from({ length: MAX_ENDPOINTS }, (_, at) =>
      placeWord(at + 1),
    );
    assert.equal(new Set(words).size, MAX_ENDPOINTS);
    assert.deepEqual(
      [words[0], words[1], words.at(-1)],
      ["first", "second", "tenth"],
    );
    assert.equal(placeWord(MAX_ENDPOINTS + 1), "number 11");
  });

  test("names the choice an endpoint is", () => {
    assert.equal(choiceTag(1), "First Choice");
    assert.equal(choiceTag(3), "Third Choice");
  });
});

describe("the gist of the list", () => {
  test("names the provider in use", () => {
    assert.deepEqual(
      providersGist(listOf(provider("A", "in use"), provider("B", "standby"))),
      {
        dot: "gofurs-dot-good",
        says: "The history is read through A.",
      },
    );
  });

  test("warns while the one in use fails, whichever choice it is", () => {
    const failing = { ...provider("A", "in use"), why: "HTTP 503" };
    const warning = {
      dot: "gofurs-dot-warning",
      says:
        "The history is read through A, which fails now. The app keeps " +
        "trying.",
    };
    assert.deepEqual(providersGist(listOf(failing)), warning);
    assert.deepEqual(
      providersGist(listOf(provider("B", "down"), failing)),
      warning,
    );
  });

  test("says that one stands in for the first choice, which is the first that lacks no key", () => {
    assert.deepEqual(
      providersGist(
        listOf(
          provider("Keyless", "needs a key", "keyed"),
          provider("A", "down"),
          provider("B", "in use"),
        ),
      ),
      {
        dot: "gofurs-dot-warning",
        says: "The history is read through B, which stands in for A.",
      },
    );
    assert.equal(
      providersGist(
        listOf(
          provider("Keyless", "needs a key", "keyed"),
          provider("A", "in use"),
        ),
      ).dot,
      "gofurs-dot-good",
    );
  });

  test("says when none answers, and when they are tried again: in whole minutes, rounded up", () => {
    const held = (holdRemainingMs: number): string => {
      const { dot, says } = providersGist({
        ...listOf(provider("A", "down")),
        holdRemainingMs,
      });
      assert.equal(dot, "gofurs-dot-error");
      return says;
    };
    assert.equal(held(1), `${HELD} a minute. ${ONLY}`);
    assert.equal(held(60_000), `${HELD} a minute. ${ONLY}`);
    assert.equal(held(60_001), `${HELD} 2 minutes. ${ONLY}`);
  });

  test("says that they are being checked while one is unchecked, and else that none can be used", () => {
    assert.deepEqual(
      providersGist(listOf(provider("A", "unchecked"), provider("B", "down"))),
      { dot: "", says: "The history providers are being checked." },
    );
    assert.deepEqual(
      providersGist(listOf(provider("A", "down"), provider("B", "down"))),
      {
        dot: "gofurs-dot-error",
        says: "No history provider can be used now.",
      },
    );
  });
});

describe("a provider's row", () => {
  test("tells where the provider stands, and which choice it is", () => {
    const first = provider("A", "in use");
    const second = provider("B", "standby");
    const view = listOf(first, second);
    assert.deepEqual(rowWords(first, view), {
      dot: "gofurs-dot-good",
      says: "In use: it answers.",
      tag: "First Choice",
      asksKey: false,
      takesAway: null,
    });
    assert.deepEqual(rowWords(second, view), {
      dot: "gofurs-dot-good",
      says: "Ready to take over.",
      tag: "Second Choice",
      asksKey: false,
      takesAway: null,
    });
  });

  test("counts the choices among the providers that can be asked: one that lacks its key is none", () => {
    const rows = [
      provider("Keyless", "needs a key", "keyed"),
      provider("A", "in use"),
      provider("Keyless too", "needs a key", "keyed"),
      provider("B", "down"),
    ];
    assert.deepEqual(
      rows.map((row) => rowWords(row, listOf(...rows)).tag),
      ["No Key Yet", "First Choice", "No Key Yet", "Second Choice"],
    );
  });

  test("of a service that lacks its key asks for one, and offers nothing else", () => {
    const keyless = provider("Keyless", "needs a key", "keyed");
    const row = rowWords(keyless, listOf(provider("A", "in use"), keyless));
    assert.equal(row.tag, "No Key Yet");
    assert.equal(row.asksKey, true);
    assert.equal(row.takesAway, null);
  });

  test("offers to remove a provider the person added, and to remove the key of a service that has one", () => {
    const own = provider("Mine", "in use", "own");
    const keyed = provider("Keyed", "standby", "keyed");
    const view = listOf(own, keyed, provider("Open", "standby"));
    assert.equal(rowWords(own, view).takesAway, "Remove");
    assert.equal(rowWords(keyed, view).takesAway, "Remove Key");
  });
});

describe("what is said once a provider was moved", () => {
  const keyless = provider("Keyless", "needs a key", "keyed");
  const [a, b] = [provider("A", "in use"), provider("B", "standby")];

  test("names its place, when that is also when it is asked", () => {
    assert.equal(movedWords("B", listOf(b, a)), "B is now asked first.");
    assert.equal(movedWords("A", listOf(b, a)), "A is now asked second.");
  });

  test("tells its place from when it is asked, when providers with no key stand before it", () => {
    assert.equal(
      movedWords("A", listOf(keyless, a, b)),
      "A is now second in the list. The app asks it first: a provider " +
        "that has no key yet is passed over.",
    );
  });

  test("says of one that lacks its key when it will be asked", () => {
    assert.equal(
      movedWords("Keyless", listOf(keyless, a, b)),
      "Keyless is now first in the list. The app asks it once it has your " +
        "key.",
    );
  });
});

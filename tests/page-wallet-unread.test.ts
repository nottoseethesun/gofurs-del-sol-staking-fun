/**
 * Tests of what the page says in the place of a wallet's figures while
 * it has none (`app/staking/ui/wallet-unread.ts`).
 *
 * There are three reasons for it: no wallet is connected, the
 * connected one is still being read, or it could not be read. Only in
 * the first does the page ask the person to connect a wallet. In the
 * other two they have done so already, and every part of the page
 * speaks of the wallet that is connected.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  UNREAD_WORDS,
  whyUnread,
  type UnreadWords,
  type WalletUnread,
} from "../app/staking/ui/wallet-unread.ts";
import { dummyAddress } from "./helpers/addresses.ts";

/** The states in which a wallet is connected. */
const CONNECTED: ReadonlyArray<WalletUnread> = ["reading", "failed"];

/**
 * Lists what the parts of the page say in a state.
 *
 * @param why - Why there are no figures.
 * @returns Each part's words that are not empty, by the part's name.
 */
function saidIn(why: WalletUnread): Array<[string, string]> {
  const words: UnreadWords = UNREAD_WORDS[why];
  return Object.entries(words).filter(([, said]) => said !== "");
}

describe("whyUnread", () => {
  test("with no wallet connected, that is the reason, whatever read failed", () => {
    assert.equal(whyUnread(null, false), "none");
    assert.equal(whyUnread(null, true), "none");
  });

  test("a connected wallet is being read until a read of it fails", () => {
    const address = dummyAddress(30);
    assert.equal(whyUnread(address, false), "reading");
    assert.equal(whyUnread(address, true), "failed");
  });
});

describe("the words in the place of a wallet's figures", () => {
  test("ask for a wallet while none is connected", () => {
    const said = saidIn("none");
    assert.deepEqual(
      said.map(([part]) => part),
      ["amount", "button", "size", "timeline"],
    );
    for (const [part, words] of said) {
      assert.match(words, /^connect a wallet to /i, part);
    }
  });

  for (const why of CONNECTED) {
    test(`ask for none while one is connected, and say something in every part: ${why}`, () => {
      const said = saidIn(why);
      assert.equal(said.length, Object.keys(UNREAD_WORDS[why]).length);
      for (const [part, words] of said) {
        assert.doesNotMatch(words, /connect a wallet/i, part);
      }
    });
  }

  test("say what is being read, and what could not be", () => {
    const { button: read, ...reading } = UNREAD_WORDS.reading;
    for (const [part, words] of Object.entries(reading)) {
      assert.match(words, /\bread(?:ing)?\b/i, part);
      assert.doesNotMatch(words, /could not/, part);
    }
    const { button: failed, ...rest } = UNREAD_WORDS.failed;
    for (const [part, words] of Object.entries(rest)) {
      assert.match(words, /could not be read|until this wallet is read/, part);
    }
    /*- The button keeps its name: its action is the same. */
    assert.deepEqual([read, failed], ["Stake", "Stake"]);
  });

  test("say, where a read failed, that the page tries again by itself", () => {
    const { card, stake, timeline } = UNREAD_WORDS.failed;
    for (const words of [card, stake, timeline]) {
      assert.match(words, /The page tries again by itself\.$/);
    }
  });
});

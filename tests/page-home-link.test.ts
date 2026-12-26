/**
 * Tests of the way back to the start of the app
 * (`app/staking/ui/home-link.ts`): which press of the header's link the
 * page answers itself, and what it then does.
 *
 * A stand-in takes the page's place. It notes each address the page is
 * told to show, and each time it is told to scroll to the top. So no
 * browser is used, and loading the module starts nothing.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  goHome,
  isPlainPress,
  type HomePage,
  type LinkPress,
} from "../app/staking/ui/home-link.ts";

/** The app's own address. */
const HOME = "http://127.0.0.1:4747/";

/** A press of the main button, with no key held down. */
const PLAIN: LinkPress = {
  altKey: false,
  button: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

/** A page that is on no screen, and what was asked of it. */
interface StandIn {
  /** The page, as the module takes it. */
  readonly page: HomePage;
  /** What was asked of it, in order. */
  readonly asked: ReadonlyArray<string>;
}

/**
 * Makes a page that shows an address.
 *
 * @param address - The address.
 * @returns The page, and the notes of what is asked of it.
 */
function pageAt(address: string): StandIn {
  const asked: Array<string> = [];
  let shown = address;
  return {
    asked,
    page: {
      address: () => shown,
      show: (next) => {
        shown = next;
        asked.push(`show ${next}`);
      },
      toTop: () => {
        asked.push("to the top");
      },
    },
  };
}

describe("a press of the header's link", () => {
  test("is the page's to answer when nothing more than the link is asked for", () => {
    assert.equal(isPlainPress(PLAIN), true);
  });

  test("is left to the browser when a key or another button asks for a new tab, a new window or a download", () => {
    const others: ReadonlyArray<Partial<LinkPress>> = [
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { button: 1 },
      { button: 2 },
    ];
    for (const other of others) {
      assert.equal(
        isPlainPress({ ...PLAIN, ...other }),
        false,
        JSON.stringify(other),
      );
    }
  });
});

describe("the way back to the start", () => {
  test("shows the app's own address in place of one that names a place in the page, and goes to the top", () => {
    const { page, asked } = pageAt(`${HOME}#gofurs-main`);
    goHome(HOME, page);
    assert.deepEqual(asked, [`show ${HOME}`, "to the top"]);
  });

  test("only goes to the top where the address is the app's own already, so that the history gets no second entry", () => {
    const { page, asked } = pageAt(HOME);
    goHome(HOME, page);
    goHome(HOME, page);
    assert.deepEqual(asked, ["to the top", "to the top"]);
  });
});

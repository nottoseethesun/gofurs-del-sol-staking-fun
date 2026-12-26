/**
 * Tests of what the page logs of the chain's past that its browser
 * stores (`createPastKeeper`, `app/staking/ui/kept-past.ts`): what it
 * found, wrote and handed to the app, each deletion, and why nothing
 * was written or taken. The person sees no notice of most of these, so
 * the log is where a failure shows.
 *
 * The browser's storage is a made-up one (`helpers/page-kept.ts`), a
 * stand-in answers for the app (`helpers/page-requests.ts`), and
 * another takes the lines (`helpers/page-log.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { NOT_ANSWERING } from "../lib/ui/api.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  appGiving,
  keptPool,
  keptView,
  keptWallet,
  madeUpKeeping,
  type MadeUpKeeping,
} from "./helpers/page-kept.ts";
import { pageLogged, troubleIn, type PageLine } from "./helpers/page-log.ts";
import {
  pageAnswering,
  pageServed,
  pageSilent,
  pageUnreachable,
  type PageServer,
} from "./helpers/page-requests.ts";

/** What the storage of these tests holds. */
const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

/** How a line describes {@link STORED}. */
const STORED_TEXT =
  "the pool's past as of 1970-01-01T00:00:00.005Z, the past of 1 wallet, " +
  `${JSON.stringify(STORED).length} characters`;

/** What a line says of a page that writes no more. */
const STOPPED = "this page stores nothing more until it is opened again";

/** Why an app that cannot be reached did not answer. */
const UNREACHED = `${NOT_ANSWERING.slice(0, -1)}: fetch failed`;

/** What the page logged in the test under way. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/**
 * Lists the lines on what is stored.
 *
 * @returns Each line's level and text, in order.
 */
function onStored(): Array<readonly [string, string]> {
  return lines
    .filter(({ line }) => line.startsWith("[stored] "))
    .map(({ level, line }) => [level, line.replace("[stored] ", "")]);
}

/**
 * Lets a read of the pool's past end.
 *
 * @param made - The keeping told of it.
 * @param app - The app it then asks.
 */
async function readEnds(made: MadeUpKeeping, app: PageServer): Promise<void> {
  made.keeper.allow();
  await pageServed(app, async () => {
    made.keeper.keep(null, 9);
    await settleAll();
  });
}

describe("the page's log of what its browser stores, as the page opens", () => {
  test("says what was found: when the pool's past was read, how many wallets', and its size", () => {
    madeUpKeeping({ held: STORED });
    assert.deepEqual(onStored(), [
      ["log", `found in this browser: ${STORED_TEXT}`],
    ]);
  });

  test("says that nothing was found, and that there is no past of the pool", () => {
    const wallets = [keptWallet(1, 3), keptWallet(2, 4)];
    const held = { pool: null, wallets };
    madeUpKeeping();
    madeUpKeeping({ held });
    assert.deepEqual(onStored(), [
      ["log", "found in this browser: nothing"],
      [
        "log",
        "found in this browser: no past of the pool, the pasts of 2 " +
          `wallets, ${JSON.stringify(held).length} characters`,
      ],
    ]);
  });

  test("says that the app is set to store nothing, and nothing where the page has no storage", () => {
    const limits = { wallets: 5, characters: 0 };
    madeUpKeeping({ held: STORED }, { limits });
    madeUpKeeping({ held: STORED }, { available: false });
    assert.deepEqual(onStored(), [
      ["log", "the app is set to store nothing in this browser"],
    ]);
  });
});

describe("the page's log of what its browser stores, once a read ends", () => {
  test("says what was written", async () => {
    await readEnds(madeUpKeeping(), appGiving(keptPool(9), null));
    const written = { pool: keptPool(9), wallets: [] };
    assert.deepEqual(onStored().at(-1), [
      "log",
      "stored: the pool's past as of 1970-01-01T00:00:00.009Z, the pasts " +
        `of 0 wallets, ${JSON.stringify(written).length} characters`,
    ]);
    assert.deepEqual(troubleIn(lines), []);
  });

  test("warns when nothing could be written, and says why", async () => {
    for (const [ends, why] of [
      ["full", "no room is left"],
      ["refused", "it was refused"],
    ] as const) {
      const made = madeUpKeeping({ ends: () => ends });
      await readEnds(made, appGiving(keptPool(9), null));
      assert.deepEqual(onStored().at(-1), [
        "warn",
        `WARN nothing more was stored: ${why}`,
      ]);
    }
  });

  test("warns when the app gave nothing to store, and says why", async () => {
    await readEnds(madeUpKeeping(), pageUnreachable());
    await readEnds(
      madeUpKeeping(),
      pageAnswering({ error: "Still starting." }, 503),
    );
    assert.deepEqual(troubleIn(lines), [
      `[stored] WARN nothing was stored this time: ${UNREACHED}`,
      "[stored] WARN nothing was stored this time: Still starting.",
    ]);
  });
});

describe("the page's log of what it hands back to the app", () => {
  test("says what was handed, as a small step", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    await pageServed(pageAnswering({ history: null }), async () => {
      await keeper.hand(dummyAddress(1));
    });
    assert.deepEqual(onStored().at(-1), [
      "debug",
      `handed to the app: ${STORED_TEXT}`,
    ]);
  });

  test("warns when the app did not take it, and says why", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    await pageServed(pageUnreachable(), async () => {
      await keeper.hand(null);
    });
    assert.deepEqual(troubleIn(lines), [
      `[stored] WARN the app did not take what is stored: ${UNREACHED}`,
    ]);
  });

  test("has no trouble in a call the page ended itself", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    await pageServed(pageSilent(), async () => {
      const ending = new AbortController();
      const handed = keeper.hand(null, ending.signal);
      ending.abort();
      await assert.rejects(handed);
    });
    assert.deepEqual(troubleIn(lines), []);
  });
});

describe("the page's log of a deletion", () => {
  test("says that the person deleted it here", () => {
    madeUpKeeping({ held: STORED }).keeper.forget();
    assert.deepEqual(onStored().at(-1), [
      "log",
      `deleted by the person; ${STOPPED}`,
    ]);
  });

  test("says that another page did, by the browser's news of it", () => {
    madeUpKeeping({ held: STORED }).browser.emptyElsewhere();
    assert.deepEqual(onStored().at(-1), [
      "log",
      `deleted by another page; ${STOPPED}`,
    ]);
  });

  test("says that it was found deleted, before the browser's news of it", () => {
    const { keeper, browser } = madeUpKeeping({ held: STORED });
    browser.emptyUnheard();
    keeper.facts();
    keeper.facts();
    assert.deepEqual(onStored().slice(1), [
      ["log", `found deleted; ${STOPPED}`],
    ]);
  });

  test("says that a write of the page's own had crossed it", async () => {
    const made = madeUpKeeping({ held: STORED });
    await readEnds(made, appGiving(keptPool(9), null));
    made.browser.hearEmptied();
    assert.deepEqual(onStored().slice(-2), [
      ["log", "this page's write crossed a deletion: removed"],
      ["log", `deleted by another page; ${STOPPED}`],
    ]);
  });

  test("says nothing of a deletion that the browser refused", () => {
    const made = madeUpKeeping({ held: STORED, clearEnds: "refused" });
    made.keeper.forget();
    assert.equal(onStored().length, 1);
  });

  test("names no wallet, whatever is stored", async () => {
    const wallet = dummyAddress(2);
    const made = madeUpKeeping({ held: STORED });
    made.keeper.allow();
    await pageServed(
      pageAnswering(keptView(null, keptWallet(2, 6))),
      async () => {
        made.keeper.keep(wallet, 6);
        await settleAll();
        await made.keeper.hand(wallet);
      },
    );
    assert.equal(
      lines.some(({ line }) => line.includes(wallet)),
      false,
    );
  });
});

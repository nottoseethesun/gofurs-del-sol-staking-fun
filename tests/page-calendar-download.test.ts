/**
 * Tests of the calendar files of a wallet's unlock dates
 * (`app/staking/ui/calendar-download.ts`): how the page asks for one
 * (`askForFile`), and what it says once one is saved (`savedText`).
 *
 * The client hands over what its browser kept of the past before it
 * asks. It names the format and its own time zone, and sends along what
 * the person set in this browser. The sentence names the
 * file and how many stakes it holds, and says what to do with it. When
 * the network's past did not give up the transaction that made a stake,
 * the sentence says how many entries lack it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { askForFile, savedText } from "../app/staking/ui/calendar-download.ts";
import type { OwnSettings } from "../lib/config/own-settings.ts";
import type { OwnBody } from "../lib/staking/api-paths.ts";
import type { CalendarFileView } from "../lib/staking/view-types.ts";
import { ApiError, isAbort } from "../lib/ui/api.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { keptWallet, madeUpKeeping } from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";
import {
  pageAnswer,
  pageAnswering,
  pageServed,
  pageSilent,
  type PageServer,
} from "./helpers/page-requests.ts";

/** What the sentence ends with when an entry lacks its transaction. */
const LACKING =
  " the transaction that made the stake, which the network's past did not give up just now.";

/**
 * Makes up a calendar file.
 *
 * @param stakes - How many stakes it holds.
 * @param withoutTransaction - How many of them lack the transaction
 *   that made them.
 * @returns The file, as the server gives it.
 */
function fileOf(stakes: number, withoutTransaction = 0): CalendarFileView {
  return {
    filename: "test-unlocks.ics",
    type: "text/calendar",
    content: "BEGIN:VCALENDAR",
    stakes,
    withoutTransaction,
  };
}

describe("askForFile", () => {
  /** The connected wallet of these tests. */
  const WALLET = dummyAddress(2);

  /** What the browser of these tests kept: that wallet's past. */
  const STORED = { pool: null, wallets: [keptWallet(2, 4)] };

  /** A person who set nothing. */
  const NOTHING_SET = { along: (): OwnBody => ({}) };

  /** The zone this machine is in, as the client names it. */
  const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

  /** The request that hands over what the browser kept. */
  const HANDED = "POST /api/kept/hand";

  /** The request for the file. */
  const ASKED = "POST /api/calendar";

  /**
   * An app that takes what it is handed, and gives a file.
   *
   * @param handed - The status of its answer to the hand-over.
   * @returns The app.
   */
  const giving =
    (handed = 200): PageServer =>
    ({ line }) =>
      Promise.resolve(
        line === HANDED
          ? pageAnswer({ history: null }, handed)
          : pageAnswer(fileOf(3)),
      );

  beforeEach(() => {
    pageLogged();
  });

  afterEach(() => {
    mock.restoreAll();
  });

  test("hands over what the browser kept of the wallet's past, then asks for the file by wallet, format and zone", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    const { signal } = new AbortController();
    await pageServed(giving(), async (sent) => {
      const ask = { wallet: WALLET, format: "google-csv" } as const;
      assert.deepEqual(
        await askForFile(keeper, NOTHING_SET, ask, signal),
        fileOf(3),
      );
      assert.deepEqual(
        sent.map(({ line, body }) => [line, body]),
        [
          [HANDED, { wallet: WALLET, walletPast: keptWallet(2, 4) }],
          [ASKED, { wallet: WALLET, format: "google-csv", zone: ZONE }],
        ],
      );
    });
  });

  test("sends along what the person set, since the wallet's past is read through their own list", async () => {
    const { keeper } = madeUpKeeping();
    const own: OwnSettings = { historyProviders: [{ name: "A provider" }] };
    const { signal } = new AbortController();
    await pageServed(giving(), async (sent) => {
      const ask = { wallet: WALLET, format: "ics" } as const;
      await askForFile(keeper, { along: () => ({ own }) }, ask, signal);
      assert.deepEqual(sent.at(-1)?.body, {
        wallet: WALLET,
        format: "ics",
        zone: ZONE,
        own,
      });
    });
  });

  test("asks for the file though the hand-over failed", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    const { signal } = new AbortController();
    await pageServed(giving(500), async (sent) => {
      const ask = { wallet: WALLET, format: "ics" } as const;
      assert.deepEqual(
        await askForFile(keeper, NOTHING_SET, ask, signal),
        fileOf(3),
      );
      assert.equal(sent.length, 2);
    });
  });

  test("a file the app could not make is a failure with the app's words", async () => {
    const { keeper } = madeUpKeeping();
    const { signal } = new AbortController();
    const refusing = pageAnswering({ error: "Not just now." }, 503);
    await pageServed(refusing, async () => {
      await assert.rejects(
        askForFile(
          keeper,
          NOTHING_SET,
          { wallet: WALLET, format: "ics" },
          signal,
        ),
        (error: unknown) =>
          error instanceof ApiError && error.message === "Not just now.",
      );
    });
  });

  test("a call the client has ended asks for no file", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    await pageServed(pageSilent(), async (sent) => {
      await assert.rejects(
        askForFile(
          keeper,
          NOTHING_SET,
          { wallet: WALLET, format: "ics" },
          AbortSignal.abort(),
        ),
        isAbort,
      );
      assert.equal(
        sent.some(({ line }) => line === ASKED),
        false,
      );
    });
  });
});

describe("savedText", () => {
  test("names the file and its stakes, and says what to do with it", () => {
    assert.equal(
      savedText(fileOf(3)),
      "Saved test-unlocks.ics, with 3 stakes. Import it in your calendar.",
    );
  });

  test("writes one stake in the singular", () => {
    assert.equal(
      savedText(fileOf(1)),
      "Saved test-unlocks.ics, with 1 stake. Import it in your calendar.",
    );
  });

  test("names the file the server named, whatever its format", () => {
    const file = { ...fileOf(2), filename: "other-unlocks.csv" };
    assert.equal(
      savedText(file),
      "Saved other-unlocks.csv, with 2 stakes. Import it in your calendar.",
    );
  });

  test("says that one entry lacks the transaction that made its stake", () => {
    assert.equal(
      savedText(fileOf(3, 1)),
      `Saved test-unlocks.ics, with 3 stakes. Import it in your calendar. One entry lacks${LACKING}`,
    );
  });

  test("says how many entries lack it when more than one does", () => {
    assert.equal(
      savedText(fileOf(3, 2)),
      `Saved test-unlocks.ics, with 3 stakes. Import it in your calendar. 2 entries lack${LACKING}`,
    );
    assert.equal(
      savedText(fileOf(1, 1)),
      `Saved test-unlocks.ics, with 1 stake. Import it in your calendar. One entry lacks${LACKING}`,
    );
  });
});

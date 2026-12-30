/**
 * Tests of the calendar files of a wallet's unlock dates
 * (`app/staking/ui/calendar-download.ts`): how the page asks for one
 * (`askForFile`), and what it says once one is saved (`savedText`).
 *
 * The client names the wallet, the format and its own time zone. What its
 * browser kept of the wallet's past goes along, and so does what the person
 * set in this browser. The sentence names the file and how many stakes it
 * holds, and says what to do with it. When the network's past did not give
 * up the transaction that made a stake, the sentence says how many entries
 * lack it.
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
  pageAnswering,
  pageServed,
  pageSilent,
} from "./helpers/page-requests.ts";
import { underWay } from "./helpers/service-fakes.ts";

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

  /** The request for the file. */
  const ASKED = "POST /api/calendar";

  /** An app that gives a file. */
  const GIVING = pageAnswering(fileOf(3));

  beforeEach(() => {
    pageLogged();
  });

  afterEach(() => {
    mock.restoreAll();
  });

  test("asks for the file by wallet, format and zone, in one request, with what the browser kept of the wallet's past", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    await pageServed(GIVING, async (sent) => {
      const ask = { wallet: WALLET, format: "google-csv" } as const;
      assert.deepEqual(
        await askForFile(keeper, NOTHING_SET, ask, underWay()),
        fileOf(3),
      );
      const body = {
        wallet: WALLET,
        format: "google-csv",
        zone: ZONE,
        walletPast: keptWallet(2, 4),
      };
      assert.deepEqual(
        sent.map((request) => [request.line, request.body]),
        [[ASKED, body]],
      );
    });
  });

  test("sends along what the person set, since the wallet's past is read through their own list", async () => {
    const { keeper } = madeUpKeeping();
    const own: OwnSettings = { historyProviders: [{ name: "A provider" }] };
    await pageServed(GIVING, async (sent) => {
      const ask = { wallet: WALLET, format: "ics" } as const;
      await askForFile(keeper, { along: () => ({ own }) }, ask, underWay());
      assert.deepEqual(sent.at(-1)?.body, {
        wallet: WALLET,
        format: "ics",
        zone: ZONE,
        own,
      });
    });
  });

  test("a file the app could not make is a failure with the app's words", async () => {
    const { keeper } = madeUpKeeping();
    const refusing = pageAnswering({ error: "Not just now." }, 503);
    await pageServed(refusing, async () => {
      await assert.rejects(
        askForFile(
          keeper,
          NOTHING_SET,
          { wallet: WALLET, format: "ics" },
          underWay(),
        ),
        (error: unknown) =>
          error instanceof ApiError && error.message === "Not just now.",
      );
    });
  });

  test("a call that the client has ended gives no file", async () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    await pageServed(pageSilent(), async () => {
      await assert.rejects(
        askForFile(
          keeper,
          NOTHING_SET,
          { wallet: WALLET, format: "ics" },
          AbortSignal.abort(),
        ),
        isAbort,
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

/**
 * Tests for the note every calendar entry carries, for the count a
 * calendar file comes with, and for what a calendar file refuses
 * (`lib/staking/calendar.ts`).
 *
 * The note is read from the iCalendar file, as RFC 5545 says
 * (`helpers/staking-calendar.ts`). What it must give is what the User
 * Manual lists under "Calendar Files of Your Unlock Dates": the
 * blockchain and the network, the token and its contract address, the
 * amount staked and the lock-up in days, when the stake was made and
 * when it unlocks, each in UTC and in the page's zone, the weight and
 * the shares, the staking tokens to return, the stake's number and its
 * receipt, the transaction that made the stake, and the wallet.
 *
 * Each date below is worked out by hand. Chicago is 6 hours behind UTC
 * in January, and 5 hours behind from March to November. Kolkata is 5
 * hours and 30 minutes ahead all year.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CALENDAR_FORMATS } from "../lib/staking/api-paths.ts";
import {
  assertZone,
  calendarFile,
  type CalendarInput,
} from "../lib/staking/calendar.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  calendarInput,
  calendarStake,
  icsCalendar,
  icsText,
  madeUpSignature,
  noteFacts,
  partsOf,
  summerStake,
  valueOf,
} from "./helpers/staking-calendar.ts";
import { model } from "./helpers/staking-model.ts";
import { refusal } from "./helpers/staking-refusal.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/** What every note ends with. */
const CHECK_FIRST =
  "Check the app before you act: the chain decides when a stake unlocks.";

/**
 * The note of each entry of the iCalendar file written from the sample
 * wallet, as a person reads it.
 *
 * @param changes - What differs from the sample.
 * @returns Each entry's note, in the file's order.
 */
function notesOf(changes: Partial<CalendarInput> = {}): ReadonlyArray<string> {
  const file = calendarFile("ics", calendarInput(changes));
  return partsOf(icsCalendar(file.content), "VEVENT").map((entry) =>
    icsText(valueOf(entry, "DESCRIPTION")),
  );
}

/**
 * The note of the first entry of the file written from the sample
 * wallet.
 *
 * @param changes - What differs from the sample.
 * @returns The note's text.
 */
function firstNote(changes: Partial<CalendarInput> = {}): string {
  const [first] = notesOf(changes);
  assert.ok(first !== undefined);
  return first;
}

describe("an entry's note", () => {
  test("it gives the stake's facts, each on a line of its own", () => {
    assert.equal(
      firstNote(),
      [
        "A stake of 12.5 GOPHER unlocks at this moment, by the chain's " +
          "clock. From then on it can be withdrawn.",
        "",
        "Blockchain: Burrow (Burrow Testnet)",
        "Token: Gopher Gold (GOPHER)",
        `Token Contract Address: ${AT.token.mint}`,
        "Amount Staked: 12.5 GOPHER",
        "Lock-up: 365 days",
        "Staked: 2026-01-05 14:03 UTC / 2026-01-05 08:03 America/Chicago",
        "Unlocks: Tuesday, 2027-01-05 14:03 UTC / " +
          "Tuesday, 2027-01-05 08:03 America/Chicago",
        "Weight: 1.2947",
        "Shares: 16.183574",
        "Staking Tokens to Return: 16.18357 sGOPHER",
        "Stake Number: 1",
        `Stake Receipt: ${dummyAddress(100)}`,
        `Staking Transaction: ${madeUpSignature(1)}`,
        `Wallet: ${AT.wallet}`,
        "",
        "Written by Gopher Staking on 2026-06-15 09:30 UTC / 2026-06-15 " +
          "04:30 America/Chicago. A reminder is set 6 hours before. " +
          CHECK_FIRST,
      ].join("\n"),
    );
  });

  test("each stake's note is its own", () => {
    const [, second] = notesOf();
    assert.ok(second !== undefined);
    assert.deepEqual(
      [...noteFacts(second)],
      [
        ["Blockchain", "Burrow (Burrow Testnet)"],
        ["Token", "Gopher Gold (GOPHER)"],
        ["Token Contract Address", AT.token.mint],
        ["Amount Staked", "250 GOPHER"],
        ["Lock-up", "60 days"],
        /*- 03:30 UTC is 22:30 the day before in Chicago's summer. */
        ["Staked", "2026-05-11 03:30 UTC / 2026-05-10 22:30 America/Chicago"],
        [
          "Unlocks",
          "Friday, 2026-07-10 03:30 UTC / " +
            "Thursday, 2026-07-09 22:30 America/Chicago",
        ],
        ["Weight", "1.0000"],
        ["Shares", "250"],
        ["Staking Tokens to Return", "250 sGOPHER"],
        ["Stake Number", "5"],
        ["Stake Receipt", dummyAddress(104)],
        ["Staking Transaction", madeUpSignature(5)],
        ["Wallet", AT.wallet],
      ],
    );
    assert.match(second, /^A stake of 250 GOPHER unlocks at this /);
  });

  test("a date is given in UTC and in the page's zone", () => {
    /*- Kolkata: 14:03 + 5:30 = 19:33, and 09:30 + 5:30 = 15:00. */
    const note = firstNote({ zone: "Asia/Kolkata" });
    const facts = noteFacts(note);
    assert.equal(
      facts.get("Staked"),
      "2026-01-05 14:03 UTC / 2026-01-05 19:33 Asia/Kolkata",
    );
    assert.equal(
      facts.get("Unlocks"),
      "Tuesday, 2027-01-05 14:03 UTC / Tuesday, 2027-01-05 19:33 Asia/Kolkata",
    );
    assert.ok(
      note.includes(
        "Written by Gopher Staking on 2026-06-15 09:30 UTC / 2026-06-15 " +
          "15:00 Asia/Kolkata. ",
      ),
      note,
    );
  });

  test("midnight in the page's zone is 00:00 of the new day", () => {
    /*- 18:30 UTC + 5:30 = 24:00, which is 00:00 on 10 July. */
    const stake = summerStake({ unlocksAt: Date.UTC(2026, 6, 9, 18, 30) });
    const note = firstNote({ stakes: [stake], zone: "Asia/Kolkata" });
    assert.equal(
      noteFacts(note).get("Unlocks"),
      "Thursday, 2026-07-09 18:30 UTC / Friday, 2026-07-10 00:00 Asia/Kolkata",
    );
  });

  test("with the page in UTC, a date is given once", () => {
    const note = firstNote({ zone: "UTC" });
    const facts = noteFacts(note);
    assert.equal(facts.get("Staked"), "2026-01-05 14:03 UTC");
    assert.equal(facts.get("Unlocks"), "Tuesday, 2027-01-05 14:03 UTC");
    assert.ok(
      note.endsWith(
        "\n\nWritten by Gopher Staking on 2026-06-15 09:30 UTC. A reminder " +
          `is set 6 hours before. ${CHECK_FIRST}`,
      ),
      note,
    );
  });

  test("where the transaction that made a stake is not known, --- stands in its place", () => {
    const stakes = [calendarStake(0, {}, null), summerStake()];
    const [first, second] = notesOf({ stakes });
    assert.ok(first !== undefined && second !== undefined);
    assert.equal(noteFacts(first).get("Staking Transaction"), "---");
    assert.equal(
      noteFacts(second).get("Staking Transaction"),
      madeUpSignature(5),
    );
  });

  test("a lock-up is given in days, to one decimal place when it is not whole", () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [5_184_000, "60 days"],
      /*- 60 days and 12 hours. */
      [5_227_200, "60.5 days"],
      [94_608_000, "1095 days"],
    ];
    for (const [lockupSeconds, words] of cases) {
      const stakes = [calendarStake(0, { lockupSeconds })];
      assert.equal(noteFacts(firstNote({ stakes })).get("Lock-up"), words);
    }
  });

  test("amounts are written in whole tokens, with no digit lost", () => {
    const stake = calendarStake(0, {
      amount: "1250000500001",
      shares: "1618358638393",
      stakeTokens: "161835863839",
    });
    const facts = noteFacts(firstNote({ stakes: [stake] }));
    assert.equal(facts.get("Amount Staked"), "1,250,000.500001 GOPHER");
    assert.equal(facts.get("Shares"), "1,618,358.638393");
    assert.equal(
      facts.get("Staking Tokens to Return"),
      "1,618,358.63839 sGOPHER",
    );
    const least = calendarStake(0, { amount: "1" });
    assert.equal(
      noteFacts(firstNote({ stakes: [least] })).get("Amount Staked"),
      "0.000001 GOPHER",
    );
  });

  test("each token is written by its own number of decimal places", () => {
    const facts = noteFacts(
      firstNote({
        token: { ...AT.token, symbol: "ACORN", name: "Acorns", decimals: 2 },
        stakeToken: { ...AT.stakeToken, symbol: "sACORN", decimals: 0 },
      }),
    );
    assert.equal(facts.get("Token"), "Acorns (ACORN)");
    assert.equal(facts.get("Amount Staked"), "125,000 ACORN");
    assert.equal(facts.get("Shares"), "161,835.74");
    assert.equal(facts.get("Staking Tokens to Return"), "1,618,357 sACORN");
  });

  test("the weight is given to four decimal places", () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [1, "1.0000"],
      [1.29468599, "1.2947"],
      [2, "2.0000"],
    ];
    for (const [weight, words] of cases) {
      const stakes = [calendarStake(0, { weight })];
      assert.equal(noteFacts(firstNote({ stakes })).get("Weight"), words);
    }
  });
});

describe("the count a calendar file comes with", () => {
  test("it counts the stakes, and those whose transaction is not known", () => {
    const all = calendarFile("ics", calendarInput());
    assert.equal(all.stakes, 2);
    assert.equal(all.withoutTransaction, 0);
    const stakes = [
      calendarStake(0, {}, null),
      summerStake(),
      calendarStake(7, {}, null),
    ];
    for (const format of CALENDAR_FORMATS) {
      const file = calendarFile(format, calendarInput({ stakes }));
      assert.equal(file.stakes, 3);
      assert.equal(file.withoutTransaction, 2);
    }
  });
});

describe("a calendar file that cannot be written", () => {
  test("a wallet with no stake is told so, in every format", () => {
    for (const format of CALENDAR_FORMATS) {
      assert.throws(
        () => calendarFile(format, calendarInput({ stakes: [] })),
        refusal("This wallet has no stake to put in a calendar.", 422),
      );
    }
  });

  test("a time zone this computer does not know is refused, in every format", () => {
    for (const format of CALENDAR_FORMATS) {
      assert.throws(
        () => calendarFile(format, calendarInput({ zone: "Mars/Olympus" })),
        refusal("The calendar file needs a time zone the app knows.", 400),
      );
    }
  });
});

describe("a time zone's name", () => {
  test("a zone this computer knows is taken", () => {
    for (const zone of [
      "UTC",
      "America/Chicago",
      "Asia/Kolkata",
      "Pacific/Auckland",
      "Europe/Berlin",
    ]) {
      assert.doesNotThrow(() => {
        assertZone(zone);
      }, zone);
    }
  });

  test("a name that is no time zone is refused, gently", () => {
    for (const zone of [
      "",
      " ",
      "Mars/Olympus",
      "America/Chicagoo",
      "Chicago",
      "half past nine",
      "America/Chicago\nBEGIN:VEVENT",
    ]) {
      assert.throws(
        () => {
          assertZone(zone);
        },
        refusal("The calendar file needs a time zone the app knows.", 400),
        JSON.stringify(zone),
      );
    }
  });
});

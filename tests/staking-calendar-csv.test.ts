/**
 * Tests for the two CSV calendar files of a wallet's unlock dates
 * (`lib/staking/calendar.ts`): Google Calendar's table and Outlook's.
 *
 * Each file is read back as RFC 4180 says
 * (`helpers/staking-calendar.ts`). The columns are the ones each
 * calendar imports. A CSV row cannot name a time zone, so its dates
 * and times are those of the clock in the page's zone: the date month
 * first, as in `01/05/2027`, and the time by the 12-hour clock, as in
 * `08:03 AM`. Google's table has no column for a reminder, so each
 * stake has a second row there, at the reminder's moment.
 *
 * Each date below is worked out by hand. Chicago is 6 hours behind UTC
 * in winter and 5 hours behind in summer. In 2026 its clocks went
 * forward on 8 March. Kolkata is 5 hours and 30 minutes ahead all
 * year.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CALENDAR_FORMATS } from "../lib/staking/api-paths.ts";
import {
  calendarFile,
  type CalendarInput,
  type CalendarStake,
} from "../lib/staking/calendar.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  HOUR_MS,
  calendarInput,
  calendarStake,
  csvRows,
  icsCalendar,
  icsText,
  madeUpSignature,
  noteFacts,
  partsOf,
  valueOf,
} from "./helpers/staking-calendar.ts";
import { model } from "./helpers/staking-model.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/** The two CSV formats. */
type CsvFormat = "google-csv" | "outlook-csv";

/** Where each table keeps an entry's note, counted from 0. */
const NOTE_AT = { "google-csv": 6, "outlook-csv": 9 } as const;

/** The columns of the table Google Calendar imports. */
const GOOGLE_COLUMNS = [
  "Subject",
  "Start Date",
  "Start Time",
  "End Date",
  "End Time",
  "All Day Event",
  "Description",
  "Location",
  "Private",
];

/** The columns of the table Outlook imports. */
const OUTLOOK_COLUMNS = [
  "Subject",
  "Start Date",
  "Start Time",
  "End Date",
  "End Time",
  "All day event",
  "Reminder on/off",
  "Reminder Date",
  "Reminder Time",
  "Description",
  "Location",
  "Private",
];

/**
 * The records of a CSV file written from the sample wallet, without
 * the header's.
 *
 * @param format - Which table.
 * @param changes - What differs from the sample.
 * @returns Each record's cells.
 */
function recordsOf(
  format: CsvFormat,
  changes: Partial<CalendarInput> = {},
): ReadonlyArray<ReadonlyArray<string>> {
  const file = calendarFile(format, calendarInput(changes));
  return csvRows(file.content).slice(1);
}

/**
 * The records with each note left out, so that a row can be read at a
 * glance.
 *
 * @param format - Which table.
 * @param changes - What differs from the sample.
 * @returns Each record's other cells, in the columns' order.
 */
function briefly(
  format: CsvFormat,
  changes: Partial<CalendarInput> = {},
): ReadonlyArray<ReadonlyArray<string>> {
  return recordsOf(format, changes).map((row) =>
    row.filter((_cell, at) => at !== NOTE_AT[format]),
  );
}

/**
 * The notes of a CSV file written from the sample wallet.
 *
 * @param format - Which table.
 * @param changes - What differs from the sample.
 * @returns Each record's note.
 */
function notesOf(
  format: CsvFormat,
  changes: Partial<CalendarInput> = {},
): ReadonlyArray<string> {
  return recordsOf(format, changes).map((row) => row[NOTE_AT[format]] ?? "");
}

/**
 * A stake that unlocks at a moment of its own.
 *
 * @param unlocksAt - The moment, in milliseconds since 1970.
 * @returns The stake.
 */
function unlockingAt(unlocksAt: number): CalendarStake {
  return calendarStake(0, { unlocksAt });
}

describe("Google Calendar's CSV file", () => {
  test("it is named for the token and the calendar, and is a CSV file", () => {
    const file = calendarFile("google-csv", calendarInput());
    assert.equal(file.filename, "gopher-stake-unlocks-google.csv");
    assert.equal(file.type, "text/csv;charset=utf-8");
    assert.equal(file.stakes, 2);
    assert.equal(file.withoutTransaction, 0);
  });

  test("its first record names the columns Google Calendar imports", () => {
    const { content } = calendarFile("google-csv", calendarInput());
    assert.deepEqual(csvRows(content)[0], GOOGLE_COLUMNS);
  });

  test("each stake has two rows: its reminder's, then its unlock's", () => {
    /*- Stake 1 unlocks at 14:03 UTC on 5 January: 08:03 in Chicago's
        winter. Six hours before is 02:03, and 45 minutes end each.
        Stake 5 unlocks at 03:30 UTC on 10 July: 22:30 on 9 July in
        Chicago's summer. Six hours before is 16:30. */
    assert.deepEqual(briefly("google-csv"), [
      [
        "Reminder: 12.5 GOPHER stake unlocks in 6 hours (stake 1)",
        "01/05/2027",
        "02:03 AM",
        "01/05/2027",
        "02:48 AM",
        "False",
        "",
        "True",
      ],
      [
        "Unlock: 12.5 GOPHER stake (stake 1)",
        "01/05/2027",
        "08:03 AM",
        "01/05/2027",
        "08:48 AM",
        "False",
        "",
        "True",
      ],
      [
        "Reminder: 250 GOPHER stake unlocks in 6 hours (stake 5)",
        "07/09/2026",
        "04:30 PM",
        "07/09/2026",
        "05:15 PM",
        "False",
        "",
        "True",
      ],
      [
        "Unlock: 250 GOPHER stake (stake 5)",
        "07/09/2026",
        "10:30 PM",
        "07/09/2026",
        "11:15 PM",
        "False",
        "",
        "True",
      ],
    ]);
  });

  test("a reminder of 24 hours is a row one day before", () => {
    const [reminder, unlock] = briefly("google-csv", {
      reminderMs: 24 * HOUR_MS,
      stakes: [calendarStake(0)],
    });
    assert.deepEqual(reminder?.slice(0, 5), [
      "Reminder: 12.5 GOPHER stake unlocks in 1 day (stake 1)",
      "01/04/2027",
      "08:03 AM",
      "01/04/2027",
      "08:48 AM",
    ]);
    assert.deepEqual(unlock?.slice(0, 3), [
      "Unlock: 12.5 GOPHER stake (stake 1)",
      "01/05/2027",
      "08:03 AM",
    ]);
  });

  test("both of a stake's rows carry its note, and the reminder's says how much later the stake unlocks", () => {
    const [reminder, unlock, , other] = notesOf("google-csv");
    const ofReminder =
      'A stake of 12.5 GOPHER unlocks in 6 hours, at the time beside "Unlocks" below, by the ';
    assert.ok(reminder?.startsWith(ofReminder), reminder);
    assert.equal(
      reminder?.replace(
        ofReminder,
        "A stake of 12.5 GOPHER unlocks at this moment, by the ",
      ),
      unlock,
    );
    assert.notEqual(other, unlock);
  });

  test("a note names the zone of its row's times", () => {
    const [, unlock] = notesOf("google-csv");
    assert.ok(
      unlock?.endsWith(
        "\n\nWritten by Gopher Staking on 2026-06-15 09:30 UTC / 2026-06-15 " +
          "04:30 America/Chicago. A reminder is set 6 hours before. This " +
          "entry's times are in America/Chicago. Check the app before you " +
          "act: the chain decides when a stake unlocks.",
      ),
      unlock,
    );
  });

  test("a note gives the stake's facts, each on a line of its own", () => {
    const [, unlock] = notesOf("google-csv");
    assert.ok(unlock !== undefined);
    assert.deepEqual(
      [...noteFacts(unlock)],
      [
        ["Blockchain", "Burrow (Burrow Testnet)"],
        ["Token", "Gopher Gold (GOPHER)"],
        ["Token Contract Address", AT.token.mint],
        ["Amount Staked", "12.5 GOPHER"],
        ["Lock-up", "365 days"],
        ["Staked", "2026-01-05 14:03 UTC / 2026-01-05 08:03 America/Chicago"],
        [
          "Unlocks",
          "Tuesday, 2027-01-05 14:03 UTC / " +
            "Tuesday, 2027-01-05 08:03 America/Chicago",
        ],
        ["Weight", "1.2947"],
        ["Shares", "16.183574"],
        ["Staking Tokens to Return", "16.18357 sGOPHER"],
        ["Stake Number", "1"],
        ["Stake Receipt", dummyAddress(100)],
        ["Staking Transaction", madeUpSignature(1)],
        ["Wallet", AT.wallet],
      ],
    );
    assert.match(unlock, /^A stake of 12\.5 GOPHER unlocks at this moment, /);
  });

  test("where a stake's transaction is not known, its rows have --- for it", () => {
    const stakes = [calendarStake(0, {}, null)];
    const file = calendarFile("google-csv", calendarInput({ stakes }));
    assert.equal(file.withoutTransaction, 1);
    for (const note of notesOf("google-csv", { stakes })) {
      assert.equal(noteFacts(note).get("Staking Transaction"), "---");
    }
  });
});

describe("the dates and times of a CSV file", () => {
  test("a time is given by the 12-hour clock", () => {
    const cases: ReadonlyArray<readonly [number, number, string]> = [
      [0, 10, "12:10 AM"],
      [1, 0, "01:00 AM"],
      [9, 7, "09:07 AM"],
      [11, 59, "11:59 AM"],
      [12, 0, "12:00 PM"],
      [12, 30, "12:30 PM"],
      [13, 5, "01:05 PM"],
      [23, 59, "11:59 PM"],
    ];
    for (const [hour, minute, words] of cases) {
      const stakes = [unlockingAt(Date.UTC(2026, 8, 20, hour, minute))];
      const [row] = briefly("outlook-csv", { stakes, zone: "UTC" });
      assert.deepEqual(row?.slice(1, 3), ["09/20/2026", words]);
    }
  });

  test("a time is the minute the clock shows, its seconds left out", () => {
    const stakes = [unlockingAt(Date.UTC(2026, 8, 20, 9, 7, 59))];
    const [row] = briefly("outlook-csv", { stakes, zone: "UTC" });
    assert.deepEqual(row?.slice(1, 5), [
      "09/20/2026",
      "09:07 AM",
      "09/20/2026",
      "09:52 AM",
    ]);
  });

  test("they are those of the clock in the page's zone", () => {
    /*- 14:03 UTC is 19:33 in Kolkata, and 03:03 the next day in
        Auckland's summer, 13 hours ahead. */
    const stakes = [calendarStake(0)];
    const inKolkata = briefly("outlook-csv", { stakes, zone: "Asia/Kolkata" });
    assert.deepEqual(inKolkata[0]?.slice(1, 5), [
      "01/05/2027",
      "07:33 PM",
      "01/05/2027",
      "08:18 PM",
    ]);
    const zone = "Pacific/Auckland";
    const inAuckland = briefly("outlook-csv", { stakes, zone });
    assert.deepEqual(inAuckland[0]?.slice(1, 5), [
      "01/06/2027",
      "03:03 AM",
      "01/06/2027",
      "03:48 AM",
    ]);
    const [note] = notesOf("outlook-csv", { stakes, zone });
    assert.match(note ?? "", / This entry's times are in Pacific\/Auckland\. /);
  });

  test("an entry that runs past midnight ends on the next day", () => {
    /*- 23:40 on 31 December 2026 + 0:45 = 00:25 on 1 January 2027. */
    const stakes = [unlockingAt(Date.UTC(2026, 11, 31, 23, 40))];
    const [reminder, unlock] = briefly("google-csv", { stakes, zone: "UTC" });
    assert.deepEqual(unlock?.slice(1, 5), [
      "12/31/2026",
      "11:40 PM",
      "01/01/2027",
      "12:25 AM",
    ]);
    assert.deepEqual(reminder?.slice(1, 5), [
      "12/31/2026",
      "05:40 PM",
      "12/31/2026",
      "06:25 PM",
    ]);
  });

  test("a reminder before New Year's Day falls in the old year", () => {
    /*- 00:10 on 1 January 2028, less six hours: 18:10 on 31 December. */
    const stakes = [unlockingAt(Date.UTC(2028, 0, 1, 0, 10))];
    const [reminder] = briefly("google-csv", { stakes, zone: "UTC" });
    assert.deepEqual(reminder?.slice(1, 5), [
      "12/31/2027",
      "06:10 PM",
      "12/31/2027",
      "06:55 PM",
    ]);
    const [row] = briefly("outlook-csv", { stakes, zone: "UTC" });
    assert.deepEqual(row?.slice(7, 9), ["12/31/2027", "06:10 PM"]);
  });

  test("a reminder is its hours before, also when the clocks change in between", () => {
    /*- 12:00 UTC on 8 March 2026 was 07:00 in Chicago, whose clocks
        went forward that morning. Twenty-four hours before was 12:00
        UTC on 7 March, which was 06:00 there. */
    const stakes = [unlockingAt(Date.UTC(2026, 2, 8, 12))];
    const changes = { stakes, reminderMs: 24 * HOUR_MS };
    const [reminder, unlock] = briefly("google-csv", changes);
    assert.deepEqual(unlock?.slice(1, 3), ["03/08/2026", "07:00 AM"]);
    assert.deepEqual(reminder?.slice(1, 3), ["03/07/2026", "06:00 AM"]);
    const [row] = briefly("outlook-csv", changes);
    assert.deepEqual(row?.slice(7, 9), ["03/07/2026", "06:00 AM"]);
  });

  test("with the page in UTC, the note says the times are in UTC", () => {
    const [note] = notesOf("google-csv", { zone: "UTC" });
    assert.ok(
      note?.endsWith(
        "\n\nWritten by Gopher Staking on 2026-06-15 09:30 UTC. A reminder " +
          "is set 6 hours before. This entry's times are in UTC. Check the " +
          "app before you act: the chain decides when a stake unlocks.",
      ),
      note,
    );
  });
});

describe("Outlook's CSV file", () => {
  test("it is named for the token and the calendar, and is a CSV file", () => {
    const file = calendarFile("outlook-csv", calendarInput());
    assert.equal(file.filename, "gopher-stake-unlocks-outlook.csv");
    assert.equal(file.type, "text/csv;charset=utf-8");
    assert.equal(file.stakes, 2);
    assert.equal(file.withoutTransaction, 0);
  });

  test("its first record names the columns Outlook imports", () => {
    const { content } = calendarFile("outlook-csv", calendarInput());
    assert.deepEqual(csvRows(content)[0], OUTLOOK_COLUMNS);
  });

  test("each stake has one row, with its reminder switched on and set", () => {
    assert.deepEqual(briefly("outlook-csv"), [
      [
        "Unlock: 12.5 GOPHER stake (stake 1)",
        "01/05/2027",
        "08:03 AM",
        "01/05/2027",
        "08:48 AM",
        "False",
        "True",
        "01/05/2027",
        "02:03 AM",
        "",
        "True",
      ],
      [
        "Unlock: 250 GOPHER stake (stake 5)",
        "07/09/2026",
        "10:30 PM",
        "07/09/2026",
        "11:15 PM",
        "False",
        "True",
        "07/09/2026",
        "04:30 PM",
        "",
        "True",
      ],
    ]);
  });

  test("a reminder of 24 hours is set one day before", () => {
    const [row] = briefly("outlook-csv", { reminderMs: 24 * HOUR_MS });
    assert.deepEqual(row?.slice(7, 9), ["01/04/2027", "08:03 AM"]);
    const [note] = notesOf("outlook-csv", { reminderMs: 24 * HOUR_MS });
    assert.match(note ?? "", / A reminder is set 1 day before\. /);
  });

  test("a row's note is the one Google's table gives, zone and all", () => {
    assert.deepEqual(notesOf("outlook-csv"), [
      notesOf("google-csv")[1],
      notesOf("google-csv")[3],
    ]);
  });
});

describe("the text of a CSV file", () => {
  test("every record ends with a carriage return and a line feed", () => {
    for (const format of ["google-csv", "outlook-csv"] as const) {
      const { content } = calendarFile(format, calendarInput());
      assert.ok(content.endsWith("\r\n"));
      /*- A note's own line breaks are line feeds alone, inside its
          cell: so each carriage return ends a record. */
      const records = format === "google-csv" ? 5 : 3;
      assert.equal(content.split("\r\n").length - 1, records);
      assert.equal(csvRows(content).length, records);
    }
  });

  test("every record has a cell for each column", () => {
    assert.ok(recordsOf("google-csv").every((row) => row.length === 9));
    assert.ok(recordsOf("outlook-csv").every((row) => row.length === 12));
  });

  test("a comma or a quotation mark in a cell does not break its row", () => {
    const token = { ...AT.token, name: 'Gopher "Gold", the coin' };
    const stakes = [calendarStake(0, { amount: "1250000500000" })];
    for (const format of ["google-csv", "outlook-csv"] as const) {
      const changes = { token, stakes };
      const { content } = calendarFile(format, calendarInput(changes));
      assert.ok(content.includes('Token: Gopher ""Gold"", the coin (GOPHER)'));
      const columns = format === "google-csv" ? 9 : 12;
      const records = recordsOf(format, changes);
      assert.ok(records.every((row) => row.length === columns));
      assert.equal(
        records.at(-1)?.[0],
        "Unlock: 1,250,000.5 GOPHER stake (stake 1)",
      );
      const facts = noteFacts(notesOf(format, changes).at(-1) ?? "");
      assert.equal(facts.get("Token"), 'Gopher "Gold", the coin (GOPHER)');
      assert.equal(facts.get("Amount Staked"), "1,250,000.5 GOPHER");
    }
  });
});

describe("one stake in the three formats", () => {
  test("its note gives the same facts in each", () => {
    const { content } = calendarFile("ics", calendarInput());
    const entries = partsOf(icsCalendar(content), "VEVENT");
    const fromIcs = entries.map((entry) => [
      ...noteFacts(icsText(valueOf(entry, "DESCRIPTION"))),
    ]);
    const fromOutlook = notesOf("outlook-csv").map((note) => [
      ...noteFacts(note),
    ]);
    assert.equal(fromIcs.length, 2);
    assert.deepEqual(fromOutlook, fromIcs);
  });

  test("only a CSV file's note names a zone for its times", () => {
    const { content } = calendarFile("ics", calendarInput());
    for (const entry of partsOf(icsCalendar(content), "VEVENT")) {
      assert.doesNotMatch(
        icsText(valueOf(entry, "DESCRIPTION")),
        /This entry's times are in/,
      );
    }
    for (const format of ["google-csv", "outlook-csv"] as const) {
      for (const note of notesOf(format)) {
        assert.match(note, / This entry's times are in America\/Chicago\. /);
      }
    }
  });
});

describe("a calendar file's name", () => {
  test("it is made of the token's ticker in small letters, digits and hyphens", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["GOPHER", "gopher"],
      ["sGOPHER2", "sgopher2"],
      ["s$GOPHER v2", "s-gopher-v2"],
      ["../GoPher", "gopher"],
      /*- A token no setting names is known by the start of its mint. */
      [`${AT.token.mint.slice(0, 4)}…`, AT.token.mint.slice(0, 4)],
    ];
    for (const [symbol, stem] of cases) {
      const input = calendarInput({ token: { ...AT.token, symbol } });
      assert.deepEqual(
        CALENDAR_FORMATS.map((format) => calendarFile(format, input).filename),
        [
          `${stem}-stake-unlocks.ics`,
          `${stem}-stake-unlocks-google.csv`,
          `${stem}-stake-unlocks-outlook.csv`,
        ],
      );
    }
  });

  test("whatever the ticker, the name holds nothing a file's name should not", () => {
    for (const symbol of ["a/b\\c", "..", "GO PHER\n", "<gopher>", "ÀÉ"]) {
      const input = calendarInput({ token: { ...AT.token, symbol } });
      for (const format of CALENDAR_FORMATS) {
        assert.match(
          calendarFile(format, input).filename,
          /^[a-z0-9-]+\.(?:ics|csv)$/,
        );
      }
    }
  });
});

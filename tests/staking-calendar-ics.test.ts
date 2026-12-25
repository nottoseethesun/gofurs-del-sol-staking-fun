/**
 * Tests for the iCalendar file of a wallet's unlock dates
 * (`lib/staking/calendar.ts`).
 *
 * The file is read back as RFC 5545 says (`helpers/staking-calendar.ts`).
 * What it must hold is what the User Manual promises under "Calendar
 * files of your unlock dates": one entry for each stake at the moment
 * it unlocks, in UTC, lasting as long as the settings say, with a
 * reminder before it as an alarm. The note each entry carries has its
 * own tests, in `staking-calendar-note.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { calendarFile, type CalendarInput } from "../lib/staking/calendar.ts";
import {
  HOUR_MS,
  MINUTE_MS,
  calendarInput,
  calendarStake,
  durationSeconds,
  icsCalendar,
  icsText,
  madeUpSignature,
  noteFacts,
  partsOf,
  physicalLines,
  summerStake,
  unfolded,
  valueOf,
  type IcsPart,
} from "./helpers/staking-calendar.ts";
import { model } from "./helpers/staking-model.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/**
 * The entries of the iCalendar file written from the sample wallet.
 *
 * @param changes - What differs from the sample.
 * @returns Each `VEVENT`, in the file's order.
 */
function entriesOf(
  changes: Partial<CalendarInput> = {},
): ReadonlyArray<IcsPart> {
  const file = calendarFile("ics", calendarInput(changes));
  return partsOf(icsCalendar(file.content), "VEVENT");
}

/**
 * An entry's note, as a person reads it.
 *
 * @param entry - The `VEVENT`.
 * @returns The note's text.
 */
function noteOf(entry: IcsPart): string {
  return icsText(valueOf(entry, "DESCRIPTION"));
}

/**
 * The note of the first entry of the file written from the sample
 * wallet.
 *
 * @param changes - What differs from the sample.
 * @returns The note's text.
 */
function firstNote(changes: Partial<CalendarInput> = {}): string {
  const [first] = entriesOf(changes);
  assert.ok(first !== undefined);
  return noteOf(first);
}

/**
 * A property of each entry of a file.
 *
 * @param entries - The entries.
 * @param name - The property's name.
 * @returns Its raw value in each entry, in order.
 */
function each(
  entries: ReadonlyArray<IcsPart>,
  name: string,
): ReadonlyArray<string> {
  return entries.map((entry) => valueOf(entry, name));
}

describe("the iCalendar file of a wallet's unlock dates", () => {
  test("it is named for the token, and is a calendar file", () => {
    const file = calendarFile("ics", calendarInput());
    assert.equal(file.filename, "gopher-stake-unlocks.ics");
    assert.equal(file.type, "text/calendar;charset=utf-8");
  });

  test("it is one calendar of version 2.0, which names the app that wrote it", () => {
    const { content } = calendarFile("ics", calendarInput());
    const calendar = icsCalendar(content);
    assert.equal(physicalLines(content)[0], "BEGIN:VCALENDAR");
    assert.equal(unfolded(content).at(-1), "END:VCALENDAR");
    assert.equal(valueOf(calendar, "VERSION"), "2.0");
    assert.match(valueOf(calendar, "PRODID"), /Gopher Staking/);
  });

  test("the calendar is named for the token, and says whose stakes it holds", () => {
    const calendar = icsCalendar(calendarFile("ics", calendarInput()).content);
    assert.equal(valueOf(calendar, "X-WR-CALNAME"), "GOPHER stake unlocks");
    assert.equal(
      icsText(valueOf(calendar, "X-WR-CALDESC")),
      `When the GOPHER stakes of ${AT.wallet} unlock, on Burrow.`,
    );
  });

  test("it holds one entry for each stake, in the order given", () => {
    assert.deepEqual(each(entriesOf(), "SUMMARY").map(icsText), [
      "Unlock: 12.5 GOPHER stake (stake 1)",
      "Unlock: 250 GOPHER stake (stake 5)",
    ]);
    assert.equal(entriesOf({ stakes: [summerStake()] }).length, 1);
    const three = [summerStake(), calendarStake(7), calendarStake(0)];
    assert.deepEqual(
      each(entriesOf({ stakes: three }), "SUMMARY").map(icsText),
      [
        "Unlock: 250 GOPHER stake (stake 5)",
        "Unlock: 12.5 GOPHER stake (stake 8)",
        "Unlock: 12.5 GOPHER stake (stake 1)",
      ],
    );
  });

  test("an entry starts at the second its stake unlocks, in UTC", () => {
    assert.deepEqual(each(entriesOf(), "DTSTART"), [
      "20270105T140327Z",
      "20260710T033000Z",
    ]);
  });

  test("the page's zone does not move an entry", () => {
    for (const zone of ["UTC", "Asia/Kolkata", "Pacific/Auckland"]) {
      assert.deepEqual(each(entriesOf({ zone }), "DTSTART"), [
        "20270105T140327Z",
        "20260710T033000Z",
      ]);
    }
  });

  test("an entry lasts as long as the settings say", () => {
    /*- 45 minutes: 14:03:27 + 0:45 = 14:48:27, and 03:30 + 0:45 = 04:15. */
    assert.deepEqual(each(entriesOf(), "DTEND"), [
      "20270105T144827Z",
      "20260710T041500Z",
    ]);
    /*- 21 hours: 03:30 on 10 July + 21:00 = 00:30 on 11 July. */
    assert.deepEqual(each(entriesOf({ eventMs: 21 * HOUR_MS }), "DTEND"), [
      "20270106T110327Z",
      "20260711T003000Z",
    ]);
    assert.deepEqual(each(entriesOf({ eventMs: 5 * MINUTE_MS }), "DTEND"), [
      "20270105T140827Z",
      "20260710T033500Z",
    ]);
  });

  test("an entry is stamped with the moment the file was written", () => {
    assert.deepEqual(each(entriesOf(), "DTSTAMP"), [
      "20260615T093015Z",
      "20260615T093015Z",
    ]);
  });

  test("an entry carries one alarm, shown on the screen, the reminder's time before", () => {
    const alarms = entriesOf().map((entry) => partsOf(entry, "VALARM"));
    assert.deepEqual(
      alarms.map((found) => found.length),
      [1, 1],
    );
    const found = alarms.flat();
    assert.deepEqual(each(found, "ACTION"), ["DISPLAY", "DISPLAY"]);
    /*- Six hours before: 6 × 3,600 = 21,600 seconds. A time before is
        counted from the entry's start unless the line says otherwise. */
    assert.deepEqual(
      each(found, "TRIGGER").map(durationSeconds),
      [-21_600, -21_600],
    );
    const { content } = calendarFile("ics", calendarInput());
    assert.deepEqual(
      unfolded(content).filter((line) => line.startsWith("TRIGGER;")),
      [],
    );
    assert.deepEqual(each(found, "DESCRIPTION").map(icsText), [
      "Reminder: 12.5 GOPHER stake unlocks in 6 hours (stake 1)",
      "Reminder: 250 GOPHER stake unlocks in 6 hours (stake 5)",
    ]);
  });

  test("a reminder of 24 hours is an alarm one day before", () => {
    const [first] = entriesOf({ reminderMs: 24 * HOUR_MS });
    assert.ok(first !== undefined);
    const [alarm, ...others] = partsOf(first, "VALARM");
    assert.ok(alarm !== undefined);
    assert.equal(others.length, 0);
    assert.equal(durationSeconds(valueOf(alarm, "TRIGGER")), -86_400);
    assert.equal(
      icsText(valueOf(alarm, "DESCRIPTION")),
      "Reminder: 12.5 GOPHER stake unlocks in 1 day (stake 1)",
    );
    assert.match(noteOf(first), / A reminder is set 1 day before\. /);
  });

  test("the reminder's time is said in hours, or in days when it is whole days", () => {
    const cases: ReadonlyArray<readonly [number, number, string]> = [
      [1, -3_600, "1 hour"],
      [2, -7_200, "2 hours"],
      [36, -129_600, "36 hours"],
      [48, -172_800, "2 days"],
      [720, -2_592_000, "30 days"],
    ];
    for (const [hours, seconds, words] of cases) {
      const [first] = entriesOf({ reminderMs: hours * HOUR_MS });
      assert.ok(first !== undefined);
      const [alarm] = partsOf(first, "VALARM");
      assert.ok(alarm !== undefined);
      assert.equal(durationSeconds(valueOf(alarm, "TRIGGER")), seconds);
      assert.equal(
        icsText(valueOf(alarm, "DESCRIPTION")),
        `Reminder: 12.5 GOPHER stake unlocks in ${words} (stake 1)`,
      );
      assert.ok(
        noteOf(first).includes(` A reminder is set ${words} before. `),
        noteOf(first),
      );
    }
  });

  test("a stake that is unlocked already has its entry too, at the moment it unlocked", () => {
    /*- Made on 1 February 2026 for 60 days: 27 days to 28 February, 31
        more to 31 March, 2 more to 2 April. The file is written in
        June. */
    const depositedAt = Date.UTC(2026, 1, 1);
    const past = calendarStake(2, {
      lockupSeconds: 5_184_000,
      depositedAt,
      unlocksAt: Date.UTC(2026, 3, 2),
      unlocked: true,
    });
    const entries = entriesOf({ stakes: [past, summerStake()] });
    assert.deepEqual(each(entries, "DTSTART"), [
      "20260402T000000Z",
      "20260710T033000Z",
    ]);
  });

  test("each entry has an id of its own, the same in every file of that stake", () => {
    const ids = each(entriesOf(), "UID");
    assert.equal(new Set(ids).size, 2);
    const later = entriesOf({
      generatedAt: Date.UTC(2026, 5, 30, 18),
      zone: "Asia/Kolkata",
      reminderMs: 24 * HOUR_MS,
      eventMs: 5 * MINUTE_MS,
    });
    assert.deepEqual(each(later, "UID"), ids);
  });

  test("a new stake under a number used before is another entry", () => {
    /*- A stake's number is free again once it is unstaked, and the next
        stake under it has the same receipt address. */
    const again = calendarStake(0, {
      depositedAt: Date.UTC(2027, 1, 1),
      unlocksAt: Date.UTC(2028, 1, 1),
    });
    const [before] = each(entriesOf(), "UID");
    const [after] = each(entriesOf({ stakes: [again] }), "UID");
    assert.ok(before !== undefined && after !== undefined);
    assert.notEqual(after, before);
  });
});

describe("the lines of the iCalendar file", () => {
  test("no line is longer than 75 octets, and a longer one is folded", () => {
    const { content } = calendarFile("ics", calendarInput());
    const lines = physicalLines(content);
    for (const line of lines) {
      assert.ok(Buffer.byteLength(line, "utf8") <= 75, line);
    }
    assert.ok(lines.some((line) => line.startsWith(" ")));
    assert.ok(unfolded(content).length < lines.length);
    /*- Unfolded, a signature of 88 characters is whole again. */
    assert.equal(
      noteFacts(firstNote()).get("Staking transaction"),
      madeUpSignature(1),
    );
  });

  test("a line with letters of more than one octet is folded within 75 too", () => {
    /*- A token no setting names is known by the start of its mint and
        an ellipsis, which is three octets long. */
    const symbol = `${AT.token.mint.slice(0, 4)}…`;
    const token = { ...AT.token, symbol, name: "Göpher Gøld 𝔾" };
    const { content } = calendarFile("ics", calendarInput({ token }));
    for (const line of physicalLines(content)) {
      assert.ok(Buffer.byteLength(line, "utf8") <= 75, line);
    }
    const facts = noteFacts(firstNote({ token }));
    assert.equal(facts.get("Token"), `Göpher Gøld 𝔾 (${symbol})`);
    assert.equal(facts.get("Amount staked"), `12.5 ${symbol}`);
  });

  test("every line break is a carriage return and a line feed", () => {
    const { content } = calendarFile("ics", calendarInput());
    assert.doesNotMatch(content.replaceAll("\r\n", ""), /[\r\n]/);
  });

  test("a comma, a semicolon, a backslash and a line break in a text are escaped", () => {
    const token = { ...AT.token, name: "Gopher Gold, Series; A\\B" };
    const [first] = entriesOf({ token });
    assert.ok(first !== undefined);
    const raw = valueOf(first, "DESCRIPTION");
    assert.ok(raw.includes("Gopher Gold\\, Series\\; A\\\\B (GOPHER)"), raw);
    assert.ok(raw.includes("\\nBlockchain: Burrow (Burrow Testnet)\\n"), raw);
    assert.doesNotMatch(raw, /\n/);
    assert.equal(
      noteFacts(noteOf(first)).get("Token"),
      "Gopher Gold, Series; A\\B (GOPHER)",
    );
  });

  test("an amount's thousands marks do not break its line", () => {
    const big = calendarStake(0, { amount: "1250000500000" });
    const [first] = entriesOf({ stakes: [big] });
    assert.ok(first !== undefined);
    assert.equal(
      valueOf(first, "SUMMARY"),
      "Unlock: 1\\,250\\,000.5 GOPHER stake (stake 1)",
    );
    assert.equal(
      icsText(valueOf(first, "SUMMARY")),
      "Unlock: 1,250,000.5 GOPHER stake (stake 1)",
    );
  });
});

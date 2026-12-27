/**
 * The calendar files of a wallet's unlock dates: one entry for each
 * stake, at the moment its lock-up ends, with a reminder before it.
 *
 * Three formats are written, so that a person can bring the dates into
 * the calendar they use:
 *
 * - **iCalendar** (`.ics`), which Apple Calendar, Google Calendar,
 *   Outlook and most other calendars read. It is written by the
 *   `ical-generator` package. Each entry carries an alarm.
 * - **Google Calendar CSV**, written by `csv-stringify`. Google's
 *   format has no column for a reminder, so each stake has a second
 *   row: an entry of its own at the reminder's moment, whose note says
 *   that the stake unlocks later.
 * - **Outlook CSV**, written by `csv-stringify`, with Outlook's own
 *   reminder columns.
 *
 * An iCalendar entry names its moment in UTC, which every calendar
 * turns into its own time. A CSV row cannot name a time zone: the
 * calendar reads its times as its own. So the CSV files are written in
 * the zone the page names, which is the browser's.
 *
 * Each entry's note says everything the chain holds about the stake.
 * Every date in it is given in UTC and in the page's zone.
 *
 * @module
 */
import { stringify } from "csv-stringify/sync";
import ical, { ICalAlarmType } from "ical-generator";
import { formatAmount } from "../format-amount.ts";
import { UserError } from "../user-error.ts";
import { weekdayOf } from "../weekday.ts";
import type { CalendarFormat } from "./api-paths.ts";
import type { CalendarFileView, StakeView, TokenView } from "./view-types.ts";

/** A stake, and the transaction that made it. */
export interface CalendarStake {
  /** The stake. */
  readonly stake: StakeView;
  /** The signature of the transaction that made it; `null` when unknown. */
  readonly signature: string | null;
}

/** What a calendar file is written from. */
export interface CalendarInput {
  /** The app's name. */
  readonly app: string;
  /** The blockchain's name, such as `Solana`. */
  readonly blockchain: string;
  /** What the page calls the network. */
  readonly network: string;
  /** The token that is staked. */
  readonly token: TokenView;
  /** The token a staker receives for a stake. */
  readonly stakeToken: TokenView;
  /** The wallet the stakes belong to. */
  readonly wallet: string;
  /** The wallet's stakes. */
  readonly stakes: ReadonlyArray<CalendarStake>;
  /** The time zone local times are given in: an IANA name. */
  readonly zone: string;
  /** How long before a stake unlocks its reminder is set, in ms. */
  readonly reminderMs: number;
  /** How long each entry lasts, in ms. */
  readonly eventMs: number;
  /** When the file is written, in milliseconds since 1970. */
  readonly generatedAt: number;
}

/** What stands where a fact is not known. */
const MISSING = "---";

/** Milliseconds in an hour. */
const HOUR_MS = 3_600_000;

/** Seconds in a day. */
const DAY_SECONDS = 86_400;

/** The columns of Google Calendar's CSV, in its order. */
const GOOGLE_COLUMNS: ReadonlyArray<string> = [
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

/** The columns of Outlook's CSV, in its order. */
const OUTLOOK_COLUMNS: ReadonlyArray<string> = [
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

/** A moment, as a clock in one time zone shows it. */
interface Clock {
  readonly year: string;
  readonly month: string;
  readonly day: string;
  /** The hour, from 00 to 23. */
  readonly hour: string;
  readonly minute: string;
}

/**
 * Checks that this computer knows a time zone.
 *
 * @param zone - The zone's name, such as `America/Chicago`.
 * @throws {UserError} When the name is no time zone.
 */
export function assertZone(zone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0);
  } catch {
    throw new UserError(
      "The calendar file needs a time zone the app knows.",
      400,
    );
  }
}

/**
 * Reads a moment off a time zone's clock.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @param zone - The time zone.
 * @returns The clock's reading.
 */
function clockAt(at: number, zone: string): Clock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "00";
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
  };
}

/**
 * Writes a moment in UTC and in the page's zone.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @param zone - The page's time zone.
 * @param options - `weekday` puts the day of the week in front of each.
 * @returns Both, such as `2027-01-05 14:03 UTC / 2027-01-05 08:03
 *   America/Chicago`.
 */
function bothTimes(
  at: number,
  zone: string,
  { weekday = false }: { readonly weekday?: boolean } = {},
): string {
  const written = (name: string) => {
    const clock = clockAt(at, name);
    return (
      (weekday ? `${weekdayOf(at, name)}, ` : "") +
      `${clock.year}-${clock.month}-${clock.day} ` +
      `${clock.hour}:${clock.minute} ${name}`
    );
  };
  return zone === "UTC"
    ? written("UTC")
    : `${written("UTC")} / ${written(zone)}`;
}

/**
 * Writes a date as a CSV calendar file gives it.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @param zone - The time zone.
 * @returns The date, such as `01/05/2027`.
 */
function csvDate(at: number, zone: string): string {
  const clock = clockAt(at, zone);
  return `${clock.month}/${clock.day}/${clock.year}`;
}

/**
 * Writes a time of day as a CSV calendar file gives it.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @param zone - The time zone.
 * @returns The time, such as `08:03 AM`.
 */
function csvTime(at: number, zone: string): string {
  const clock = clockAt(at, zone);
  const hour = Number(clock.hour);
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return (
    `${String(twelve).padStart(2, "0")}:${clock.minute} ` +
    (hour < 12 ? "AM" : "PM")
  );
}

/**
 * Says how long before a stake unlocks its reminder is.
 *
 * @param reminderMs - The time before, in milliseconds.
 * @returns The time, such as `1 day` or `6 hours`.
 */
function before(reminderMs: number): string {
  const hours = Math.round(reminderMs / HOUR_MS);
  if (hours % 24 !== 0) {
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  return hours === 24 ? "1 day" : `${hours / 24} days`;
}

/**
 * Writes a lock-up for a person.
 *
 * @param seconds - The lock-up, in seconds.
 * @returns The lock-up in days, such as `365 days`.
 */
function lockupOf(seconds: number): string {
  const days = seconds / DAY_SECONDS;
  return `${Number.isInteger(days) ? days : days.toFixed(1)} days`;
}

/**
 * A stake's amount, with its token.
 *
 * @param entry - The stake.
 * @param input - The tokens.
 * @returns The amount, such as `12.5 GOFURS`.
 */
function amountOf(entry: CalendarStake, input: CalendarInput): string {
  return (
    `${formatAmount(BigInt(entry.stake.amount), input.token.decimals)} ` +
    input.token.symbol
  );
}

/**
 * The line a calendar shows for a stake.
 *
 * @param entry - The stake.
 * @param input - The tokens.
 * @returns The line.
 */
function summaryOf(entry: CalendarStake, input: CalendarInput): string {
  return `Unlock: ${amountOf(entry, input)} stake (stake ${entry.stake.nonce + 1})`;
}

/**
 * The line a calendar shows for a stake's reminder.
 *
 * @param entry - The stake.
 * @param input - The tokens, and how long before the reminder is.
 * @returns The line.
 */
function reminderOf(entry: CalendarStake, input: CalendarInput): string {
  return (
    `Reminder: ${amountOf(entry, input)} stake unlocks in ` +
    `${before(input.reminderMs)} (stake ${entry.stake.nonce + 1})`
  );
}

/**
 * A stake's note: everything the chain holds about it.
 *
 * @param entry - The stake, and the transaction that made it.
 * @param input - The names, the tokens and the zone.
 * @param timesIn - The zone a CSV row's own times are in; `null` for a
 *   format that names its moments in UTC.
 * @param isReminder - Whether the note is of a row for the reminder,
 *   which comes before the stake unlocks.
 * @returns The note.
 */
function noteOf(
  entry: CalendarStake,
  input: CalendarInput,
  timesIn: string | null,
  isReminder = false,
): string {
  const { stake } = entry;
  const { token, stakeToken, zone } = input;
  const when = isReminder
    ? `in ${before(input.reminderMs)}, at the time beside "Unlocks" below,`
    : "at this moment,";
  return [
    `A stake of ${amountOf(entry, input)} unlocks ${when} by the chain's ` +
      "clock. From then on it can be withdrawn.",
    "",
    `Blockchain: ${input.blockchain} (${input.network})`,
    `Token: ${token.name} (${token.symbol})`,
    `Token Contract Address: ${token.mint}`,
    `Amount Staked: ${amountOf(entry, input)}`,
    `Lock-up: ${lockupOf(stake.lockupSeconds)}`,
    `Staked: ${bothTimes(stake.depositedAt, zone)}`,
    `Unlocks: ${bothTimes(stake.unlocksAt, zone, { weekday: true })}`,
    `Weight: ${stake.weight.toFixed(4)}`,
    `Shares: ${formatAmount(BigInt(stake.shares), token.decimals)}`,
    "Staking Tokens to Return: " +
      `${formatAmount(BigInt(stake.stakeTokens), stakeToken.decimals)} ` +
      stakeToken.symbol,
    `Stake Number: ${stake.nonce + 1}`,
    `Stake Receipt: ${stake.receipt}`,
    `Staking Transaction: ${entry.signature ?? MISSING}`,
    `Wallet: ${input.wallet}`,
    "",
    `Written by ${input.app} on ${bothTimes(input.generatedAt, zone)}. ` +
      `A reminder is set ${before(input.reminderMs)} before. ` +
      (timesIn === null ? "" : `This entry's times are in ${timesIn}. `) +
      "Check the app before you act: the chain decides when a stake " +
      "unlocks.",
  ].join("\n");
}

/**
 * Writes the iCalendar file.
 *
 * @param input - The stakes and the names.
 * @returns The file's text.
 */
function icsText(input: CalendarInput): string {
  const calendar = ical({
    name: `${input.token.symbol} stake unlocks`,
    description:
      `When the ${input.token.symbol} stakes of ${input.wallet} unlock, ` +
      `on ${input.blockchain}.`,
    prodId: { company: input.app, product: "stake unlocks", language: "EN" },
  });
  for (const entry of input.stakes) {
    const { stake } = entry;
    calendar.createEvent({
      id: `${stake.receipt}-${stake.depositedAt}@stake-unlock`,
      start: new Date(stake.unlocksAt),
      end: new Date(stake.unlocksAt + input.eventMs),
      stamp: new Date(input.generatedAt),
      summary: summaryOf(entry, input),
      description: noteOf(entry, input, null),
      alarms: [
        {
          type: ICalAlarmType.display,
          trigger: input.reminderMs / 1_000,
          description: reminderOf(entry, input),
        },
      ],
    });
  }
  return calendar.toString();
}

/**
 * Writes rows as a CSV file a calendar imports.
 *
 * @param columns - The columns, in order.
 * @param rows - Each row's cells, in the columns' order.
 * @returns The file's text.
 */
function csvText(
  columns: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
): string {
  return stringify(
    rows.map((row) => [...row]),
    {
      header: true,
      columns: [...columns],
      quoted_string: true,
      record_delimiter: "windows",
    },
  );
}

/**
 * Writes Google Calendar's CSV: a row for each unlock, and a row for
 * each reminder.
 *
 * @param input - The stakes, the names and the zone.
 * @returns The file's text.
 */
function googleText(input: CalendarInput): string {
  const { zone, eventMs } = input;
  const row = (subject: string, at: number, note: string) => [
    subject,
    csvDate(at, zone),
    csvTime(at, zone),
    csvDate(at + eventMs, zone),
    csvTime(at + eventMs, zone),
    "False",
    note,
    "",
    "True",
  ];
  return csvText(
    GOOGLE_COLUMNS,
    input.stakes.flatMap((entry) => {
      const { unlocksAt } = entry.stake;
      return [
        row(
          reminderOf(entry, input),
          unlocksAt - input.reminderMs,
          noteOf(entry, input, zone, true),
        ),
        row(summaryOf(entry, input), unlocksAt, noteOf(entry, input, zone)),
      ];
    }),
  );
}

/**
 * Writes Outlook's CSV: a row for each unlock, with its reminder.
 *
 * @param input - The stakes, the names and the zone.
 * @returns The file's text.
 */
function outlookText(input: CalendarInput): string {
  const { zone, eventMs, reminderMs } = input;
  return csvText(
    OUTLOOK_COLUMNS,
    input.stakes.map((entry) => {
      const { unlocksAt } = entry.stake;
      return [
        summaryOf(entry, input),
        csvDate(unlocksAt, zone),
        csvTime(unlocksAt, zone),
        csvDate(unlocksAt + eventMs, zone),
        csvTime(unlocksAt + eventMs, zone),
        "False",
        "True",
        csvDate(unlocksAt - reminderMs, zone),
        csvTime(unlocksAt - reminderMs, zone),
        noteOf(entry, input, zone),
        "",
        "True",
      ];
    }),
  );
}

/**
 * A file's name, from the token's symbol.
 *
 * @param symbol - The token's symbol.
 * @param ending - What follows, such as `.ics`.
 * @returns The name, of small letters, digits and hyphens.
 */
function fileName(symbol: string, ending: string): string {
  const stem = symbol.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
  return `${stem.replaceAll(/^-+|-+$/g, "")}-stake-unlocks${ending}`;
}

/**
 * Writes a calendar file of a wallet's unlock dates.
 *
 * @param format - Which calendar format.
 * @param input - The stakes, the names, the zone and the reminder.
 * @returns The file: its name, its type and its text.
 * @throws {UserError} When the wallet has no stake, or the zone is none
 *   this computer knows.
 */
export function calendarFile(
  format: CalendarFormat,
  input: CalendarInput,
): CalendarFileView {
  if (input.stakes.length === 0) {
    throw new UserError("This wallet has no stake to put in a calendar.", 422);
  }
  assertZone(input.zone);
  const counts = {
    stakes: input.stakes.length,
    withoutTransaction: input.stakes.filter((entry) => entry.signature === null)
      .length,
  };
  const { symbol } = input.token;
  if (format === "ics") {
    return {
      filename: fileName(symbol, ".ics"),
      type: "text/calendar;charset=utf-8",
      content: icsText(input),
      ...counts,
    };
  }
  return {
    filename: fileName(symbol, `-${format.replace("-csv", "")}.csv`),
    type: "text/csv;charset=utf-8",
    content: format === "google-csv" ? googleText(input) : outlookText(input),
    ...counts,
  };
}

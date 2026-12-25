/**
 * For the tests of the calendar files (`lib/staking/calendar.ts`): a
 * made-up wallet's stakes to write a file from, and readers of what
 * was written.
 *
 * The readers follow the formats' own rules and nothing of the code
 * under test. An iCalendar file is read as RFC 5545 says: its lines
 * unfolded, its components nested, its text unescaped, a duration
 * turned into seconds. A CSV file is read as RFC 4180 says. A reader
 * throws on text its format does not allow, so a file a calendar could
 * not read fails its test.
 *
 * @module
 */
import assert from "node:assert/strict";
import type {
  CalendarInput,
  CalendarStake,
} from "../../lib/staking/calendar.ts";
import type { StakeView } from "../../lib/staking/view-types.ts";
import { dummyAddress } from "./addresses.ts";
import { model } from "./staking-model.ts";

/** Milliseconds in an hour. */
export const HOUR_MS = 3_600_000;

/** Milliseconds in a minute. */
export const MINUTE_MS = 60_000;

/** Seconds in a day. */
const DAY_SECONDS = 86_400;

/**
 * A made-up transaction signature, as long as a real one.
 *
 * @param number - A number to tell it from the others.
 * @returns 88 characters that end with the number.
 */
export function madeUpSignature(number: number): string {
  return String(number).padStart(88, "5");
}

/**
 * One of the made-up wallet's stakes, with the transaction that made
 * it. Left as it is, the stake is 12.5 tokens, made at 14:03:27 UTC on
 * 5 January 2026 for 365 days. So it unlocks at 14:03:27 UTC on
 * 5 January 2027.
 *
 * @param nonce - The stake's number among the wallet's, from 0.
 * @param changes - What differs from that stake.
 * @param signature - The transaction's signature; `null` for unknown.
 * @returns The stake.
 */
export function calendarStake(
  nonce: number,
  changes: Partial<StakeView> = {},
  signature: string | null = madeUpSignature(nonce + 1),
): CalendarStake {
  const depositedAt = Date.UTC(2026, 0, 5, 14, 3, 27);
  const lockupSeconds = 365 * DAY_SECONDS;
  return {
    stake: {
      nonce,
      receipt: dummyAddress(100 + nonce),
      amount: "12500000",
      /*- 12.5 tokens at weight 1.294685990: 16.183574875, cut to the
          token's six decimal places. */
      shares: "16183574",
      weight: 1.29468599,
      lockupSeconds,
      depositedAt,
      unlocksAt: depositedAt + lockupSeconds * 1_000,
      unlocked: false,
      /*- The shares, cut to the staking token's five places. */
      stakeTokens: "1618357",
      poolShare: 0.016183574,
      claimable: ["0", "0"],
      ...changes,
    },
    signature,
  };
}

/**
 * The made-up wallet's fifth stake: 250 tokens, made at 03:30:00 UTC
 * on 11 May 2026 for 60 days, the shortest lock-up, at weight 1. So it
 * unlocks at 03:30:00 UTC on 10 July 2026, which is still 9 July in
 * Chicago.
 *
 * @param changes - What differs from that stake.
 * @returns The stake.
 */
export function summerStake(changes: Partial<StakeView> = {}): CalendarStake {
  const depositedAt = Date.UTC(2026, 4, 11, 3, 30, 0);
  const lockupSeconds = 60 * DAY_SECONDS;
  return calendarStake(4, {
    amount: "250000000",
    shares: "250000000",
    weight: 1,
    lockupSeconds,
    depositedAt,
    unlocksAt: depositedAt + lockupSeconds * 1_000,
    stakeTokens: "25000000",
    poolShare: 0.25,
    ...changes,
  });
}

/**
 * What a calendar file of the made-up wallet is written from. Left as
 * it is: its first and its fifth stake, a page in Chicago's time zone,
 * a reminder six hours before, entries of 45 minutes, and a file
 * written at 09:30:15 UTC on 15 June 2026. None of the names is a
 * shipped one.
 *
 * @param changes - What differs.
 * @returns The input.
 */
export function calendarInput(
  changes: Partial<CalendarInput> = {},
): CalendarInput {
  const at = model();
  return {
    app: "Gopher Staking",
    blockchain: "Burrow",
    network: "Burrow Testnet",
    token: at.token,
    stakeToken: at.stakeToken,
    wallet: at.wallet,
    stakes: [calendarStake(0), summerStake()],
    zone: "America/Chicago",
    reminderMs: 6 * HOUR_MS,
    eventMs: 45 * MINUTE_MS,
    generatedAt: Date.UTC(2026, 5, 15, 9, 30, 15),
    ...changes,
  };
}

/**
 * The lines of an iCalendar file as they stand in it, folded.
 *
 * @param text - The file's text.
 * @returns Each line, without its line break.
 */
export function physicalLines(text: string): ReadonlyArray<string> {
  return text.split("\r\n");
}

/**
 * The content lines of an iCalendar file. A long content line is
 * folded: broken by a line break that a space or a tab follows.
 *
 * @param text - The file's text.
 * @returns Each content line, whole.
 */
export function unfolded(text: string): ReadonlyArray<string> {
  return text
    .replaceAll(/\r\n[ \t]/g, "")
    .split("\r\n")
    .filter((line) => line !== "");
}

/** A component of an iCalendar file, such as a `VEVENT`. */
export interface IcsPart {
  /** Its name, as its `BEGIN` line gives it. */
  readonly kind: string;
  /** Its own properties, in order: each one's name and raw value. */
  readonly lines: ReadonlyArray<readonly [string, string]>;
  /** The components inside it, in order. */
  readonly parts: ReadonlyArray<IcsPart>;
}

/** A component while it is being read. */
interface OpenPart {
  readonly kind: string;
  readonly lines: Array<readonly [string, string]>;
  readonly parts: Array<OpenPart>;
}

/**
 * Splits a content line into its name and its value. A property's
 * parameters, between the two, are left out.
 *
 * @param line - The content line, unfolded.
 * @returns The name and the raw value.
 */
function contentLine(line: string): readonly [string, string] {
  let quoted = false;
  for (let at = 0; at < line.length; at += 1) {
    if (line[at] === '"') {
      quoted = !quoted;
    } else if (line[at] === ":" && !quoted) {
      const [name = ""] = line.slice(0, at).split(";");
      if (/^[A-Za-z0-9-]+$/u.test(name)) {
        return [name, line.slice(at + 1)];
      }
      break;
    }
  }
  throw new Error(`iCalendar: not a content line: ${line}`);
}

/**
 * Reads an iCalendar file into its one calendar.
 *
 * @param text - The file's text.
 * @returns The `VCALENDAR`, with every component inside it.
 * @throws {Error} When a component is not closed by its own `END`, or
 *   the file is not one calendar.
 */
export function icsCalendar(text: string): IcsPart {
  const root: OpenPart = { kind: "", lines: [], parts: [] };
  const open: Array<OpenPart> = [root];
  for (const line of unfolded(text)) {
    const [name, value] = contentLine(line);
    const top = open.at(-1) ?? root;
    if (name === "BEGIN") {
      const part: OpenPart = { kind: value, lines: [], parts: [] };
      top.parts.push(part);
      open.push(part);
    } else if (name !== "END") {
      top.lines.push([name, value]);
    } else if (top.kind === value && open.length > 1) {
      open.pop();
    } else {
      throw new Error(`iCalendar: END:${value} closes ${top.kind}`);
    }
  }
  const [calendar, ...others] = root.parts;
  const whole = open.length === 1 && root.lines.length === 0;
  if (!whole || calendar?.kind !== "VCALENDAR" || others.length > 0) {
    throw new Error("iCalendar: the file is not one whole calendar");
  }
  return calendar;
}

/**
 * The components of one kind inside another.
 *
 * @param part - The component to look in.
 * @param kind - The kind, such as `VEVENT`.
 * @returns Those components, in order.
 */
export function partsOf(part: IcsPart, kind: string): ReadonlyArray<IcsPart> {
  return part.parts.filter((inner) => inner.kind === kind);
}

/**
 * The raw value of a property a component must have exactly once.
 *
 * @param part - The component.
 * @param name - The property's name, such as `DTSTART`.
 * @returns The value, as written.
 */
export function valueOf(part: IcsPart, name: string): string {
  const values = part.lines
    .filter(([lineName]) => lineName === name)
    .map(([, value]) => value);
  const [value] = values;
  assert.equal(values.length, 1, `${part.kind} has ${name} once`);
  assert.ok(value !== undefined);
  return value;
}

/**
 * Reads a text value: a backslash before a comma, a semicolon or a
 * backslash is dropped, and `\n` is a line break.
 *
 * @param raw - The value, as written.
 * @returns The text.
 */
export function icsText(raw: string): string {
  return raw.replaceAll(/\\([\\;,nN])/g, (_whole, escaped: string) =>
    escaped.toLowerCase() === "n" ? "\n" : escaped,
  );
}

/** The seconds in each unit of a duration, in the order they come in. */
const UNIT_SECONDS: ReadonlyArray<readonly [string, number]> = [
  ["W", 7 * DAY_SECONDS],
  ["D", DAY_SECONDS],
  ["H", 3_600],
  ["M", 60],
  ["S", 1],
];

/**
 * Reads a duration, such as `-P1D` or `PT6H30M`: weeks and days, then
 * a `T` and the hours, minutes and seconds, each unit once at most.
 *
 * @param raw - The duration, as written.
 * @returns It in seconds: below zero for a time before.
 * @throws {Error} When the text is no duration.
 */
export function durationSeconds(raw: string): number {
  const body = raw.replace(/^[+-]/u, "");
  const found = [...body.matchAll(/(\d+)([WDHMS])/gu)];
  const places = found.map(([, , unit]) =>
    UNIT_SECONDS.findIndex(([name]) => name === unit),
  );
  const ordered = places.every(
    (place, at) => at === 0 || place > (places[at - 1] ?? place),
  );
  const firstTime = places.findIndex((place) => place >= 2);
  const dateUnits = firstTime < 0 ? found.length : firstTime;
  const text = (units: ReadonlyArray<RegExpExecArray>): string =>
    units.map(([whole]) => whole).join("");
  const written =
    `P${text(found.slice(0, dateUnits))}` +
    (firstTime < 0 ? "" : `T${text(found.slice(firstTime))}`);
  if (found.length === 0 || !ordered || written !== body) {
    throw new Error(`iCalendar: not a duration: ${raw}`);
  }
  const total = found.reduce(
    (sum, [, digits], at) =>
      sum + Number(digits) * (UNIT_SECONDS[places[at] ?? 0]?.[1] ?? 0),
    0,
  );
  return raw.startsWith("-") ? -total : total;
}

/**
 * Reads a CSV file. A cell in double quotes may hold commas and line
 * breaks, and a double quote in it is written twice. A record ends
 * with a carriage return and a line feed, which the last may lack.
 *
 * @param text - The file's text.
 * @returns Each record's cells, the header's first.
 * @throws {Error} When the text is not CSV.
 */
export function csvRows(text: string): ReadonlyArray<ReadonlyArray<string>> {
  const cell = /"((?:[^"]|"")*)"|([^",\r\n]*)/uy;
  const rows: Array<Array<string>> = [];
  let row: Array<string> = [];
  let at = 0;
  while (at < text.length) {
    cell.lastIndex = at;
    const [whole, quoted, plain] = cell.exec(text) ?? [];
    row.push(quoted?.replaceAll('""', '"') ?? plain ?? "");
    at += whole?.length ?? 0;
    if (text.startsWith("\r\n", at)) {
      rows.push(row);
      row = [];
      at += 2;
    } else if (text[at] === ",") {
      at += 1;
      if (at === text.length) {
        row.push("");
      }
    } else if (at < text.length) {
      throw new Error(`CSV: a cell does not end at character ${at}`);
    }
  }
  return row.length > 0 ? [...rows, row] : rows;
}

/**
 * The facts of an entry's note. A note is three paragraphs: what the
 * entry is, the facts, each on a line of its own as `Name: value`, and
 * when the file was written.
 *
 * @param note - The note.
 * @returns Each fact's value, by its name, in the note's order.
 * @throws {Error} When the note is not three paragraphs, or a line of
 *   the second is no fact.
 */
export function noteFacts(note: string): ReadonlyMap<string, string> {
  const paragraphs = note.split("\n\n");
  const [, second] = paragraphs;
  if (paragraphs.length !== 3 || second === undefined) {
    throw new Error(`a note of ${paragraphs.length} paragraphs`);
  }
  const facts = new Map<string, string>();
  for (const line of second.split("\n")) {
    const cut = line.indexOf(": ");
    if (cut <= 0 || facts.has(line.slice(0, cut))) {
      throw new Error(`a note's line that is no fact of its own: ${line}`);
    }
    facts.set(line.slice(0, cut), line.slice(cut + 2));
  }
  return facts;
}

/**
 * Log lines, as the terminal shows them and as a file keeps them. Every
 * console writer in the project goes through this module. So a line
 * looks the same from any app or tool:
 *
 * ```text
 * 2026-10-07T12:00:00.000Z [rpc] WARN PublicNode: unreachable
 * ```
 *
 * Each line comes after the time it was written, in UTC. Its category
 * is its leading tag, such as `[rpc]`. The words `WARN` and `ERROR`
 * mark the lines that tell of trouble, so that a search finds them.
 * Below an error comes its stack, each line of it set in by four
 * spaces.
 *
 * In the terminal, each category has colors of its own, named in
 * `colors.ts`: those LP Ranger gives the lines of the same role. They
 * color the whole line. The word that marks trouble has its own, and so
 * has the rest of a line that no one should scroll past
 * ({@link HIGHLIGHTS}). A line with any other tag, or none, is left as
 * it is. A file holds no colors.
 *
 * Every line is cleaned on its way out ({@link cleanLine}). A log line
 * can carry text from outside. That text may be a token's name read
 * from the chain. It may be an RPC node's error, or a request's URL. A
 * terminal acts on the control characters in what it prints, also when
 * it prints a file. So such text could clear the screen, or move the
 * cursor to overwrite earlier lines. It could also write the clipboard,
 * or start a forged line of its own. Color codes and tabs pass to the
 * terminal. Every other control character is shown as its code instead,
 * such as `\x1b`.
 *
 * @module
 */
import { RESET, styleOf, type TextStyle } from "./ansi.ts";
import {
  AZURE_BLUE,
  BLACK,
  DARK_FOREST_GREEN,
  DARK_WHITE,
  DEEP_AZURE,
  DIRTY_WHITE,
  DOLLAR_BILL_GREEN,
  DULL_RED,
  LAWN_GREEN,
  LIGHT_BROWN,
  LIGHT_GRAY,
  LIGHT_PURPLE,
  ROAD_SIGN_YELLOW,
  WHITE,
  YELLOW,
} from "./colors.ts";
import type { LogEntry, LogLevel } from "./log.ts";

/** Each category's colors, by its tag. */
export const CATEGORY_COLORS: Readonly<Record<string, TextStyle>> = {
  /* The app itself: starting, listening, stopping. */
  staking: { foreground: AZURE_BLUE },
  /* The installed command, which starts the app. */
  launcher: { foreground: AZURE_BLUE },
  /* The rpc decider: endpoints, retries and holds. */
  rpc: { foreground: LIGHT_PURPLE },
  /* A transaction's life: prepared, signed, sent, landed. */
  tx: { foreground: BLACK, background: DOLLAR_BILL_GREEN },
  /* The reads of the chain's past. */
  history: { foreground: LIGHT_BROWN },
  /* The figures of the Stats section. */
  stats: { foreground: DARK_WHITE },
  /* What a wallet has in the pool. */
  wallet: { foreground: LIGHT_GRAY, background: DARK_FOREST_GREEN },
  /* The prices in US dollars. */
  prices: { foreground: LAWN_GREEN },
  /* The page's requests. */
  http: { foreground: "magenta", background: WHITE },
  /* The check for a newer version. */
  updates: { foreground: DIRTY_WHITE },
};

/** The colors of a warning's mark, and of what no one should miss. */
const ROAD_SIGN: TextStyle = {
  foreground: BLACK,
  background: ROAD_SIGN_YELLOW,
  bold: true,
};

/** The word that marks a line of trouble, and its colors. */
const MARKS: Readonly<
  Partial<
    Record<LogLevel, { readonly word: string; readonly style: TextStyle }>
  >
> = {
  warn: { word: "WARN", style: ROAD_SIGN },
  error: {
    word: "ERROR",
    style: { foreground: YELLOW, background: DULL_RED, bold: true },
  },
};

/**
 * What colors a line from where it stands to the line's end, whatever
 * the category.
 */
const HIGHLIGHTS: ReadonlyArray<{
  readonly from: RegExp;
  readonly style: TextStyle;
}> = [
  /* Every request to the chain waits. A page whose figures stand still
     would otherwise look like one that hangs. */
  { from: /\bALL \d+ RPC ENDPOINT/, style: ROAD_SIGN },
  /* A transaction that landed. */
  {
    from: /(?<=^\[tx\] .*)\blanded\b/,
    style: { foreground: LIGHT_PURPLE, background: DEEP_AZURE },
  },
];

/** What each line of a stack is set in by. */
const SET_IN = "    ";

/** The escape character, which starts every terminal command. */
const ESC = "\x1b";

/*- A run that may be a color code (SGR). The run is a control
 *  character, `[`, digits and semicolons, then `m`. Only one that
 *  starts with ESC is one. The pattern names control characters by
 *  their Unicode category. So no control character is written into the
 *  pattern. */
const MAYBE_COLOR_CODE = /(\p{Cc}\[[0-9;]*m)/u;

/** Any control character: C0, DEL, or C1. */
const CONTROL = /\p{Cc}/gu;

/** A line's leading tag. */
const TAG = /^\[([a-z0-9_-]+)\]/;

/**
 * Shows each control character in text as its code, such as `\x1b`,
 * except a tab.
 *
 * @param text - Text with no color codes in it.
 * @returns The text, safe to print.
 */
function escapeControls(text: string): string {
  return text.replace(CONTROL, (character) =>
    character === "\t"
      ? character
      : `\\x${character.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}

/**
 * Makes a line safe to print, and does as told with its color codes.
 *
 * @param line - A log line, with or without colors.
 * @param colorCode - What becomes of each color code.
 * @returns The line, whose other control characters are tabs alone.
 */
function cleaned(line: string, colorCode: (code: string) => string): string {
  return line
    .split(MAYBE_COLOR_CODE)
    .map((part, index) =>
      index % 2 === 1 && part.startsWith(ESC)
        ? colorCode(part)
        : escapeControls(part),
    )
    .join("");
}

/**
 * Makes a line safe to print in a terminal. The line's color codes and
 * tabs pass. Every other control character is shown as its code.
 *
 * @param line - A log line, with or without colors.
 * @returns The line, whose only control characters are colors and tabs.
 */
export function cleanLine(line: string): string {
  return cleaned(line, (code) => code);
}

/**
 * Reads a line's category from its leading tag.
 *
 * @param line - A log line, such as `[rpc] using PublicNode`.
 * @returns The tag's name, such as `rpc`, or `null` when there is none.
 */
export function categoryOf(line: string): string | null {
  return TAG.exec(line)?.[1] ?? null;
}

/**
 * Colors a line from its highlight on, if it has one.
 *
 * @param line - The line, cleaned.
 * @returns The line, colored from there to its end.
 */
function highlighted(line: string): string {
  for (const { from, style } of HIGHLIGHTS) {
    const at = line.search(from);
    if (at !== -1) {
      return `${line.slice(0, at)}${styleOf(style)}${line.slice(at)}${RESET}`;
    }
  }
  return line;
}

/**
 * Formats a line for the terminal. The time goes before the line, in
 * UTC, as ISO 8601. The whole line is in its category's colors.
 *
 * Text inside the line may end its own colors, as the word that marks
 * trouble does. The line's colors resume after that text, to the end of
 * the line. The line is cleaned first ({@link cleanLine}).
 *
 * @param line - The line, starting with its tag.
 * @param time - When it was written.
 * @returns The line, ready to write.
 */
export function formatLine(line: string, time: Date): string {
  const text = `${time.toISOString()} ${highlighted(cleanLine(line))}`;
  const category = categoryOf(line);
  /*- Only a category of its own: `constructor` is a name every object
      has, and is no category. */
  const colors =
    category !== null && Object.hasOwn(CATEGORY_COLORS, category)
      ? CATEGORY_COLORS[category]
      : undefined;
  if (colors === undefined) {
    return text;
  }
  const style = styleOf(colors);
  return `${style}${text.replaceAll(RESET, `${RESET}${style}`)}${RESET}`;
}

/**
 * Puts the word that marks trouble after a line's tag.
 *
 * @param line - The line, starting with its tag.
 * @param word - The word; `null` for a line that tells of no trouble.
 * @returns The line, marked.
 */
function marked(line: string, word: string | null): string {
  if (word === null) {
    return line;
  }
  const tag = TAG.exec(line)?.[0] ?? "";
  const rest = line.slice(tag.length).trimStart();
  return tag === "" ? `${word} ${rest}` : `${tag} ${word} ${rest}`;
}

/**
 * Puts an entry's stack below its line, each line of it cleaned and set
 * in. So text in an error's message cannot pass for a line of the log.
 *
 * @param line - The entry's line, formatted.
 * @param trace - Its stack, if any.
 * @returns Both.
 */
function withTrace(line: string, trace: string | null): string {
  if (trace === null) {
    return line;
  }
  const below = trace
    .split(/\r?\n/)
    .map((part) => `${SET_IN}${cleaned(part, () => "")}`);
  return [line, ...below].join("\n");
}

/**
 * Formats an entry of the log for the terminal.
 *
 * @param entry - The entry.
 * @returns Its line in colors, and its stack below it, if any.
 */
export function formatEntry(entry: LogEntry): string {
  const mark = MARKS[entry.level];
  const word =
    mark === undefined ? null : `${styleOf(mark.style)}${mark.word}${RESET}`;
  return withTrace(
    formatLine(marked(entry.line, word), entry.time),
    entry.trace,
  );
}

/**
 * Formats an entry of the log for a file.
 *
 * @param entry - The entry.
 * @returns Its line without a color, and its stack below it, if any.
 */
export function plainEntry(entry: LogEntry): string {
  const word = MARKS[entry.level]?.word ?? null;
  const line = cleaned(marked(entry.line, word), () => "");
  return withTrace(`${entry.time.toISOString()} ${line}`, entry.trace);
}

/**
 * Writes a line to standard output, after the time, in its category's
 * colors. That is what a tool logs, which keeps no file and has nothing
 * to tell apart by level.
 *
 * @param line - The line, starting with its tag.
 */
export function writeLine(line: string): void {
  console.log(formatLine(line, new Date()));
}

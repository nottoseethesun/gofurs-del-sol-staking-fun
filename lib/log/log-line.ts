/**
 * Log lines, as the terminal shows them. Every console writer in the
 * project goes through this module. So a line looks the same from any
 * app or tool. Each line comes after the time it was written, in UTC.
 * Each is in its category's colors.
 *
 * A line's category is its leading tag, such as `[rpc]`. Each category
 * has a text color on a background color, named in `colors.ts`. Its
 * theme is in the comment beside it. The category colors the whole
 * line. A line with any other tag, or none, is left as it is.
 *
 * Every line is cleaned on its way out ({@link cleanLine}). A log line
 * can carry text from outside. That text may be a token's name read
 * from the chain. It may be an RPC node's error, or a request's URL. A
 * terminal acts on the control characters in what it prints. So such
 * text could clear the screen, or move the cursor to overwrite earlier
 * lines. It could also write the clipboard, or start a forged line of
 * its own. Color codes and tabs pass. Every other control character is
 * shown as its code instead, such as `\x1b`.
 *
 * @module
 */
import { RESET, styleOf, type ColorPair } from "./ansi.ts";
import {
  AZURE,
  BRIGHT_AQUA,
  CONDUIT_CHARCOAL,
  DEEP_TEAL,
  DEEP_VIOLET,
  MINT_GREEN,
  NIGHT_PURPLE,
  PALE_LILAC,
  SLATE,
  SUN_GOLD,
} from "./colors.ts";

/** Each category's colors, by its tag. */
export const CATEGORY_COLORS: Readonly<Record<string, ColorPair>> = {
  /* The app itself: starting, listening, stopping. */
  staking: { foreground: MINT_GREEN, background: NIGHT_PURPLE },
  /* The rpc decider: endpoints, retries and holds. */
  rpc: { foreground: AZURE, background: CONDUIT_CHARCOAL },
  /* A transaction's life: built, sent, landed. */
  tx: { foreground: PALE_LILAC, background: DEEP_VIOLET },
  /* The Stats section's reads of the chain. */
  stats: { foreground: BRIGHT_AQUA, background: DEEP_TEAL },
  /* Requests the server could not answer. */
  http: { foreground: SUN_GOLD, background: SLATE },
};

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
 * Makes a line safe to print in a terminal. The line's color codes and
 * tabs pass. Every other control character is shown as its code.
 *
 * @param line - A log line, with or without colors.
 * @returns The line, whose only control characters are colors and tabs.
 */
export function cleanLine(line: string): string {
  return line
    .split(MAYBE_COLOR_CODE)
    .map((part, index) =>
      index % 2 === 1 && part.startsWith(ESC) ? part : escapeControls(part),
    )
    .join("");
}

/**
 * Reads a line's category from its leading tag.
 *
 * @param line - A log line, such as `[nft] created …`.
 * @returns The tag's name, such as `nft`, or `null` when there is none.
 */
export function categoryOf(line: string): string | null {
  return /^\[([a-z0-9_-]+)\]/.exec(line)?.[1] ?? null;
}

/**
 * Formats a line for the terminal. The time goes before the line, in
 * UTC, as ISO 8601. The whole line is in its category's colors.
 *
 * Text inside the line may end its own colors, as an emoji fingerprint
 * does. The line's colors resume after that text, to the end of the
 * line. The line is cleaned first ({@link cleanLine}).
 *
 * @param line - The line, starting with its tag.
 * @param time - When it was written.
 * @returns The line, ready to write.
 */
export function formatLine(line: string, time: Date): string {
  const text = `${time.toISOString()} ${cleanLine(line)}`;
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
 * Writes a line to standard output, after the time, in its category's
 * colors. That is what every app and tool logs.
 *
 * @param line - The line, starting with its tag.
 */
export function writeLine(line: string): void {
  console.log(formatLine(line, new Date()));
}

/**
 * Writes a line another process already formatted: a service's log
 * line. It is shown in the terminal as the service wrote it, time and
 * colors included. A log file also holds what a process wrote without
 * this module. An example is Node's own report of a crash. So the line
 * is cleaned again here ({@link cleanLine}).
 *
 * @param line - The line, without its line break.
 */
export function relayLine(line: string): void {
  process.stdout.write(`${cleanLine(line)}\n`);
}

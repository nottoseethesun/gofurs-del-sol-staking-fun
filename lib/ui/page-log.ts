/**
 * The page's own log, in its browser's console. No other page code
 * writes there (`eslint.config.ts` forbids it).
 *
 * It is a log like any other of the app (`lib/log/log.ts`): the same
 * four levels, the same tags, and lines of the same shape. So a line of
 * the page and one of the server can be read side by side. The app's
 * name goes before each, in brackets:
 *
 * ```text
 * [gofurs-del-sol-staking-fun] 2026-10-07T12:00:00.000Z [tx] landed, …
 * ```
 *
 * A console also shows the lines of the person's browser extensions. By
 * that name the page's own can be told apart, and the console's filter
 * shows them alone.
 *
 * Each level is one of the console's. A `verbose` line is a `debug`
 * line there, which a browser hides until the person asks for it. In
 * Chrome that is the level "Verbose".
 *
 * Most tags have colors of their own, named in `lib/log/colors.ts`:
 * those LP Ranger's page gives the lines of the same role. A warning and
 * an error keep the browser's colors, which already set them apart.
 *
 * The log never holds a key, what a person typed, or the bytes of a
 * transaction. It stays in the browser: the page sends it nowhere.
 *
 * @module
 */
import { APP_PACKAGE } from "../app-name.ts";
import type { HexColor } from "../log/ansi.ts";
import {
  AMBER,
  AQUA,
  BLACK,
  CERULEAN,
  DARK_BROWN,
  DEEP_NAVY,
  INK_BLUE,
  LAVENDER,
  LIGHT_GRAY,
  LIME,
  MIDNIGHT_BLUE,
  PALE_LIME,
  PALE_SKY_BLUE,
} from "../log/colors.ts";
import { categoryOf, plainEntry } from "../log/log-line.ts";
import { createLog, type Log, type LogEntry } from "../log/log.ts";

/** The colors of a category's lines. */
interface PageColors {
  readonly text: HexColor;
  /** The color behind the text; the console's own when omitted. */
  readonly behind?: HexColor;
}

/** Each category's colors, by its tag. */
export const PAGE_COLORS: Readonly<Record<string, PageColors>> = {
  /* The page itself: opened, started, a fault no one caught. */
  page: { text: LIGHT_GRAY, behind: BLACK },
  /* Each read of the pool and the connected wallet. */
  overview: { text: PALE_SKY_BLUE, behind: MIDNIGHT_BLUE },
  /* A transaction's life, as the page follows it. */
  tx: { text: LIME, behind: INK_BLUE },
  /* The browser wallets: found, connected, switched. */
  wallet: { text: AQUA, behind: DEEP_NAVY },
  /* The connected wallet's stakes over time. */
  history: { text: CERULEAN },
  /* What this browser stores of the chain's past. */
  stored: { text: PALE_LIME },
  /* The figures of the Stats section. */
  stats: { text: AMBER, behind: DARK_BROWN },
  /* The person's choices: providers, prices, updates, calendar files. */
  rpc: { text: LAVENDER },
  prices: { text: LAVENDER },
  updates: { text: LAVENDER },
  calendar: { text: LAVENDER },
};

/**
 * Writes a line's style for the console.
 *
 * @param entry - The entry.
 * @returns The style, as CSS; `null` for a line in the browser's own.
 */
function styleOf(entry: LogEntry): string | null {
  const category = categoryOf(entry.line);
  if (
    entry.level === "warn" ||
    entry.level === "error" ||
    category === null ||
    !Object.hasOwn(PAGE_COLORS, category)
  ) {
    return null;
  }
  const colors = PAGE_COLORS[category];
  if (colors === undefined) {
    return null;
  }
  return colors.behind === undefined
    ? `color:${colors.text}`
    : `color:${colors.text};background:${colors.behind};` +
        "padding:1px 4px;border-radius:2px";
}

/**
 * Lays an entry out for the console. Its text is handed over as a value
 * of the format, so a `%` in it means nothing.
 *
 * @param entry - The entry.
 * @returns What the console is called with: the format, then its values.
 */
export function consoleParts(entry: LogEntry): ReadonlyArray<string> {
  const text = `[${APP_PACKAGE}] ${plainEntry(entry)}`;
  const style = styleOf(entry);
  return style === null ? ["%s", text] : ["%c%s", style, text];
}

/**
 * Shows an entry in the browser's console, at the console's own level.
 *
 * @param entry - The entry.
 */
function browserConsole(entry: LogEntry): void {
  const parts = consoleParts(entry);
  if (entry.level === "error") {
    console.error(...parts);
  } else if (entry.level === "warn") {
    console.warn(...parts);
  } else if (entry.level === "verbose") {
    console.debug(...parts);
  } else {
    console.log(...parts);
  }
}

/**
 * Makes the log of the page this runs in. A web address in a line ends
 * with its host, but for the page's own: a stack names the lines of the
 * page's script by it, and the console makes links of them.
 *
 * @returns The log.
 */
function ofThisPage(): Log {
  return createLog({
    places: [browserConsole],
    verbose: true,
    own: typeof location === "undefined" ? undefined : location.origin,
  });
}

/** The page's log. */
export const pageLog: Log = {
  info: (line) => {
    ofThisPage().info(line);
  },
  warn: (line) => {
    ofThisPage().warn(line);
  },
  error: (line, thrown) => {
    ofThisPage().error(line, thrown);
  },
  verbose: (line) => {
    ofThisPage().verbose(line);
  },
};

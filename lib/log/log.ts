/**
 * What every part of a program logs through: one line at a time, at one
 * of four levels, sent to every place the log is kept.
 *
 * The level says what a line is for:
 *
 * | Level     | What a line of it says                                     |
 * | --------- | ---------------------------------------------------------- |
 * | `info`    | What the program does, and what came of it.                |
 * | `warn`    | Something went wrong that the program deals with, or that  |
 * |           | a person can put right.                                    |
 * | `error`   | Something went wrong that the program was not built for,   |
 * |           | or that ended it.                                          |
 * | `verbose` | Each small step, such as one request. It is written only   |
 * |           | when the person asked for it.                              |
 *
 * So the lines to look at first, when something is wrong, are those of
 * `error`, then those of `warn`. An `error` also takes what was thrown,
 * and the log keeps its stack.
 *
 * A place is where the lines end up: the terminal, or a file
 * (`places.ts`). A module never knows the places. It is given a
 * {@link Log}, so a test gives it one that only collects the lines.
 *
 * A log is kept, and may be sent to someone who helps. An rpc service
 * puts a person's key into the address it is asked at. So a web address
 * in a line, or in a stack, ends with its host in every place. The code
 * names an endpoint in the first place, and never its address
 * (`lib/rpc/`). This is the second wall, for an error of someone else's
 * making. A page's own address is left whole: a stack names the lines of
 * its script by it.
 *
 * @module
 */
import { traceOf } from "../error-message.ts";

/** What a line is for. */
export type LogLevel = "error" | "info" | "verbose" | "warn";

/** One line of the log, before any place has formatted it. */
export interface LogEntry {
  readonly level: LogLevel;
  /** The line, starting with its tag, such as `[rpc]`. */
  readonly line: string;
  /** When it was written. */
  readonly time: Date;
  /** The stack of what was thrown; `null` when the line has none. */
  readonly trace: string | null;
}

/** What a module logs through. */
export interface Log {
  /** What the program does, and what came of it. */
  readonly info: (line: string) => void;
  /** Trouble that the program deals with, or a person can put right. */
  readonly warn: (line: string) => void;
  /**
   * Trouble the program was not built for, or that ended it. What was
   * thrown comes along, and its stack is kept. A sentence written for a
   * person needs none.
   */
  readonly error: (line: string, thrown?: unknown) => void;
  /** One small step, for the person who asked to see each. */
  readonly verbose: (line: string) => void;
}

/** A place the log is kept, given each line in turn. */
export type LogPlace = (entry: LogEntry) => void;

/** How a log is made. */
export interface LogOptions {
  /** Where each line goes, in this order. */
  readonly places: ReadonlyArray<LogPlace>;
  /** Whether the `verbose` lines are written; not when omitted. */
  readonly verbose?: boolean;
  /**
   * The origin of the page that logs, such as `http://127.0.0.1:4747`.
   * An address there is left whole. None is when this is omitted.
   */
  readonly own?: string;
  /** The time, for a test; the clock's when omitted. */
  readonly now?: () => Date;
}

/** A web address: its scheme, then all that belongs to it. */
const WEB_ADDRESS = /\b(https?|wss?):\/\/([^\s"'<>]+)/gi;

/**
 * Cuts each web address in a text after its host. A name and a password
 * that stand before the host go too.
 *
 * @param text - A line, or a stack.
 * @param own - The origin whose addresses are left whole, if any.
 * @returns The text, with `/…` where more of an address stood.
 */
function cutAddresses(text: string, own: string | undefined): string {
  return text.replace(WEB_ADDRESS, (whole, scheme: string, address: string) => {
    const [authority = ""] = address.split(/[/?#]/, 1);
    if (`${scheme}://${authority}` === own) {
      return whole;
    }
    const host = authority.slice(authority.lastIndexOf("@") + 1);
    const rest = address.slice(authority.length);
    return `${scheme}://${host}${rest === "" || rest === "/" ? "" : "/…"}`;
  });
}

/**
 * Makes a log.
 *
 * @param options - Where the lines go, and which of them are written.
 * @returns The log.
 */
export function createLog(options: LogOptions): Log {
  const { places, verbose = false, own, now = () => new Date() } = options;
  const write = (level: LogLevel, line: string, trace: string | null): void => {
    const entry: LogEntry = {
      level,
      line: cutAddresses(line, own),
      time: now(),
      trace: trace === null ? null : cutAddresses(trace, own),
    };
    for (const place of places) {
      place(entry);
    }
  };
  return {
    info: (line) => {
      write("info", line, null);
    },
    warn: (line) => {
      write("warn", line, null);
    },
    error: (line, thrown) => {
      write("error", line, thrown === undefined ? null : traceOf(thrown));
    },
    verbose: (line) => {
      if (verbose) {
        write("verbose", line, null);
      }
    },
  };
}

/**
 * Makes a log that hands each line on to another, changed on its way.
 *
 * @param log - The log it writes to.
 * @param change - Gives each line as it is to be written; `null` for a
 *   line that is not.
 * @returns The log.
 */
export function throughLog(
  log: Log,
  change: (line: string) => string | null,
): Log {
  const pass = (line: string, write: (changed: string) => void): void => {
    const changed = change(line);
    if (changed !== null) {
      write(changed);
    }
  };
  return {
    info: (line) => {
      pass(line, log.info);
    },
    warn: (line) => {
      pass(line, log.warn);
    },
    error: (line, thrown) => {
      pass(line, (changed) => {
        log.error(changed, thrown);
      });
    },
    verbose: (line) => {
      pass(line, log.verbose);
    },
  };
}

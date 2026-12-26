/**
 * The errors of a page that nothing caught. Without this a page would
 * only stop working, and the person would not know that it did.
 *
 * A browser tells a page of two kinds: an error that a piece of script
 * threw, and a promise that failed with no one to hear it. Each is
 * written to the page's log (`page-log.ts`).
 *
 * A page also runs script that is not its own: a wallet's extension puts
 * some into every page. So the page's own errors are told from the rest,
 * by the script that made them: the one at the top of the error's stack.
 * The page's script may well stand lower in the stack of another's
 * error, since the page is what calls a wallet. An error of the page's
 * own is logged with its stack, and the person is told. Any other is
 * logged as a warning, and no more: the person can do nothing about it
 * here.
 *
 * The browser writes each of these errors to its console too, as it
 * would by itself.
 *
 * @module
 */
import { reasonOf, withCauses } from "../error-message.ts";
import { pageLog } from "./page-log.ts";

/** What tells of the errors: the browser's window. */
export type ErrorHost = Pick<Window, "addEventListener">;

/** What the page does with its own errors. */
export interface UncaughtDeps {
  /** The browser's window. */
  readonly host: ErrorHost;
  /**
   * The address of the page's own script, such as
   * `http://127.0.0.1:4747/app.js`.
   */
  readonly script: string;
  /** Tells the person that something on the page went wrong. */
  readonly tell: () => void;
}

/** How a line of a stack begins in Chrome, Edge and Brave. */
const FRAME = /^\s*at\s/;

/**
 * Tells whether a script made an error: whether its address is in the
 * first line of the error's stack that has one. A line of the browser's
 * own code has none, and is passed over.
 *
 * @param error - The error.
 * @param script - The script's address.
 * @returns Whether the script made it.
 */
function isMadeBy(error: unknown, script: string): boolean {
  const lines = error instanceof Error ? (error.stack ?? "").split("\n") : [];
  /*- Those browsers put the error's own words before the lines of the
      stack, and the words may hold an address. Firefox and Safari give
      the stack alone. */
  const framed = lines.filter((line) => FRAME.test(line));
  const top = (framed.length > 0 ? framed : lines).find((line) =>
    line.includes("://"),
  );
  return top?.includes(script) ?? false;
}

/**
 * Hears every error that nothing on the page caught. Call once, when the
 * page starts.
 *
 * @param deps - The window, the page's script, and how to tell of it.
 */
export function watchUncaught(deps: UncaughtDeps): void {
  const { host, script, tell } = deps;
  const hear = (what: string, thrown: unknown, place: string): void => {
    const why = `${what}: ${reasonOf(thrown)}`;
    /*- An error of the page's may be the cause of another's. */
    const isOwn = withCauses(thrown).some((error) => isMadeBy(error, script));
    if (place === script || isOwn) {
      pageLog.error(`[page] ${why}`, thrown);
      tell();
    } else {
      pageLog.warn(`[page] outside the app's own script, ${why}`);
    }
  };
  host.addEventListener("error", (event) => {
    /*- Some errors have no value, only words: the browser's own, and
        those of a script it may not look into. */
    const thrown: unknown = event.error;
    hear("an error no one caught", thrown ?? event.message, event.filename);
  });
  host.addEventListener("unhandledrejection", (event) => {
    hear("a failure no one heard", event.reason, "");
  });
}

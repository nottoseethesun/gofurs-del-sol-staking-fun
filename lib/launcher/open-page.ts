/**
 * Opens the app's page in the person's browser, for the option
 * `--open`, which the desktop icon gives.
 *
 * The page opens in the computer's default browser. A page can be
 * opened as soon as the app has its port: until the app is ready, the
 * page says that it is starting, and goes on by itself. An icon opened
 * while the app runs starts no second copy. It opens the page of the
 * one that runs (`one-copy.ts`).
 *
 * A browser that does not open stops nothing. The log then says which
 * address to open by hand, and why it did not open.
 *
 * @module
 */
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";

/** The program that opens the browser, as far as this module needs it. */
export interface BrowserStart {
  /** Its exit code; `null` while it runs, or when a signal ended it. */
  readonly exitCode: number | null;
  /** The signal that ended it; `null` when none did. */
  readonly signalCode: NodeJS.Signals | null;
  /** Hears it end. */
  readonly once: (
    event: "exit",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ) => unknown;
}

/** Opens an address in the default browser, as the `open` package does. */
export type OpenAddress = (address: string) => Promise<BrowserStart>;

/**
 * Opens a page in the default browser, and says so in the log.
 *
 * @param address - The page's address.
 * @param open - Opens it.
 * @param log - Where it is said, and where a failure is.
 * @param tag - The app's log tag, such as `staking`.
 * @returns Whether it opened. That is known once the program that opens
 *   the browser has ended, which can take as long as the browser runs.
 */
export async function openPage(
  address: string,
  open: OpenAddress,
  log: Log,
  tag: string,
): Promise<boolean> {
  const notOpened = (why: string): false => {
    log.warn(
      `[${tag}] the browser did not open by itself (${why}). Open ` +
        `${address} in it yourself.`,
    );
    return false;
  };
  const judge = (
    code: number | null,
    signal: NodeJS.Signals | null,
  ): boolean => {
    if (code === 0) {
      return true;
    }
    return notOpened(
      code === null
        ? `what opens it was ended by ${signal ?? "the system"}`
        : `what opens it gave exit code ${code}`,
    );
  };
  log.info(
    `[${tag}] opening ${address} in your default browser. If your wallet ` +
      "is in another browser, open that address there.",
  );
  let started: BrowserStart;
  try {
    started = await open(address);
  } catch (error) {
    return notOpened(messageOf(error));
  }
  const { exitCode, signalCode } = started;
  if (exitCode !== null || signalCode !== null) {
    return judge(exitCode, signalCode);
  }
  return new Promise<boolean>((resolve) => {
    started.once("exit", (code, signal) => {
      resolve(judge(code, signal));
    });
  });
}

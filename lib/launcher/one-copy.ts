/**
 * One copy of the app at a time.
 *
 * Two copies would be in each other's way. Both would write into the same
 * logs, and both would ask the same endpoints, whose limits count for the
 * whole computer. So a start that finds a copy running says so in the
 * log, leaves that copy as it is, and ends. The start that the desktop
 * icon makes opens that copy's page first.
 *
 * The copy that runs is found in two ways:
 *
 * - **By its record** (`lib/storage/run-record.ts`), whatever port it
 *   has. A start looks for one before it does anything else.
 * - **By the port.** A copy that left no record where this start looks,
 *   such as one of another account, may have the port this start would
 *   take. Then what has the port is asked for its name.
 *
 * Neither is believed by itself: what is at the address is asked for
 * the app's name. A copy answers with it from the moment it has its
 * port (`app/staking/server/starting.ts`). So a record that a killed
 * copy left behind stops no start.
 *
 * Two starts at one moment, as from two double-clicks, both find
 * nothing. Then one gets the port, and the other asks what has it. With
 * two ports, both go on to make the record. One makes it, and the other
 * finds it there, and gives its port back.
 *
 * A copy can be there and give no answer, as when Ctrl+Z has paused it.
 * Its process still runs, so no second copy starts beside it. The start
 * says which process to end.
 *
 * A copy that was asked to stop gives up its port at once, and may take
 * a while to answer what it was asked before. A person who closes the
 * window and opens the icon again starts the app in that time. That
 * start waits until the copy has ended ({@link STOPPING_MS}).
 *
 * @module
 */
import { setTimeout as pause } from "node:timers/promises";
import type { ServerSettings } from "../config/settings.ts";
import { messageOf } from "../error-message.ts";
import { authorityOf } from "../http/authority.ts";
import {
  AddressInUseError,
  closeServer,
  type Reserved,
} from "../http/node-adapter.ts";
import type { Log } from "../log/log.ts";
import { settledWithin } from "../settled-within.ts";
import type { RunRecord, RunRecordFile } from "../storage/run-record.ts";
import { UserError } from "../user-error.ts";
import { openPage, type OpenAddress } from "./open-page.ts";

/** Asks an address, as `fetch` does. */
export type AskAddress = (
  address: string,
  init: { readonly signal: AbortSignal },
) => Promise<Pick<Response, "json">>;

/** The app, as its copies tell of themselves. */
export interface CopiedApp {
  /** Its name, which its own API gives. */
  readonly name: string;
  /** Its log tag, such as `staking`. */
  readonly tag: string;
  /** This start's process, by the system's number for it. */
  readonly pid: number;
}

/** The copy of the app that runs already. */
export interface RunningCopy {
  /** Where its page is. */
  readonly address: string;
  /** What its record says; `null` when it was found by its port. */
  readonly record: RunRecord | null;
}

/** What comes of taking the app's place. */
export type Taken =
  { readonly port: Reserved } | { readonly other: RunningCopy };

/** What finding the copy that runs uses. */
export interface OneCopyDeps {
  /** The app. */
  readonly app: CopiedApp;
  /** The path of the API's answer that names the app. */
  readonly namedAt: string;
  /** The record of the copy that runs. */
  readonly file: RunRecordFile;
  /** Where trouble with the record is told. */
  readonly log: Log;
  /** Asks an address; `fetch` itself, but in tests. */
  readonly ask?: AskAddress;
  /** Tells whether a process runs; the system's word, but in tests. */
  readonly alive?: (pid: number) => boolean;
  /** Waits, in ms; a timer, but in tests. */
  readonly wait?: (ms: number) => Promise<unknown>;
  /** The time, in ms since 1970; the clock's, but in tests. */
  readonly now?: () => number;
}

/** The one place there is for a running copy of the app. */
export interface OneCopy {
  /**
   * Finds the copy that runs, by its record.
   *
   * @returns The copy; `null` when there is none.
   * @throws {UserError} When a copy runs and gives no answer.
   */
  readonly find: () => Promise<RunningCopy | null>;
  /**
   * Takes the place, unless a copy has it.
   *
   * @param listen - The address and port to take.
   * @param reserve - Takes them. From then on they must answer with the
   *   app's name.
   * @returns The port, and the record is made; or the copy that has the
   *   place, and the port is free again.
   * @throws {UserError} When something else has the port, or when a
   *   copy runs and gives no answer.
   */
  readonly take: (
    listen: ServerSettings,
    reserve: () => Promise<Reserved>,
  ) => Promise<Taken>;
  /** Removes this copy's record, as its process ends. */
  readonly leave: () => void;
}

/** What is at an address. */
type Standing = "a copy" | "no copy" | "silent";

/** How long what is at an address has to answer, in ms. */
const ANSWER_MS = 3_000;

/**
 * The longest a start waits for a copy that is stopping, in ms. That is
 * longer than the longest answer such a copy waits for, one of an rpc
 * endpoint (`timeoutMs` in `config/defaults/rpc.json`).
 */
export const STOPPING_MS = 30_000;

/** How often a start looks whether that copy has ended, in ms. */
const LOOK_MS = 100;

/** How long another start may take to write its record, in ms. */
const WRITING_MS = 200;

/** How often a record is tried to be made. */
const MOST_TRIES = 10;

/** How long to wait for word of the browser before a start ends, in ms. */
const BROWSER_MS = 5_000;

/** The exit code of a start that was to open the page, and did not. */
export const NOT_OPENED = 1;

/**
 * Tells whether a process of this account runs.
 *
 * @param pid - The system's number for it.
 * @returns Whether it does.
 */
function isAlive(pid: number): boolean {
  try {
    /*- The signal 0 is never sent. It only asks whether one could be. */
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * The address of a copy, as a browser takes it.
 *
 * @param listen - The address and port it listens on.
 * @returns Such as `http://127.0.0.1:4747`.
 */
function addressOf(listen: ServerSettings): string {
  return `http://${authorityOf(listen)}`;
}

/**
 * Tells what is at an address. Every answer to {@link OneCopyDeps.namedAt}
 * names the app, also while the app is starting.
 *
 * @param address - The address to ask, with its path.
 * @param name - The app's name.
 * @param ask - Sends the question.
 * @returns What is there. Something that takes the question and gives no
 *   answer in time is `silent`.
 */
async function standingAt(
  address: string,
  name: string,
  ask: AskAddress,
): Promise<Standing> {
  try {
    const answer = await ask(address, {
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    const body: unknown = await answer.json();
    return typeof body === "object" &&
      body !== null &&
      "name" in body &&
      body.name === name
      ? "a copy"
      : "no copy";
  } catch (error) {
    return error instanceof DOMException && error.name === "TimeoutError"
      ? "silent"
      : "no copy";
  }
}

/**
 * Builds the one place for a running copy of the app.
 *
 * @param deps - The app, its record, and how an address is asked.
 * @returns The place.
 */
export function oneCopy(deps: OneCopyDeps): OneCopy {
  const { app, file, log, ask = fetch, alive = isAlive } = deps;
  const { now = Date.now, wait = pause } = deps;
  /*- The text of this copy's own record; `null` before it is made. */
  let own: string | null = null;
  /*- The process that this start has waited for; `null` for none. */
  let waitedFor: number | null = null;

  const standing = (listen: ServerSettings): Promise<Standing> =>
    standingAt(`${addressOf(listen)}${deps.namedAt}`, app.name, ask);

  /*- What the record's file holds. Trouble with it is told once this
      start makes its own. */
  const recorded = (): RunRecord | null => {
    try {
      return file.read()?.record ?? null;
    } catch {
      return null;
    }
  };

  /*- Waits for the end of a copy that has given up its port. The record
      is the last thing it removes. A killed copy's record may name a
      process that is another program by now. Then the wait is in vain,
      and is made once. */
  const stopped = async ({ pid }: RunRecord): Promise<void> => {
    if (waitedFor === pid || !alive(pid)) {
      return;
    }
    waitedFor = pid;
    log.info(
      `[${app.tag}] the copy of ${app.name} that ran until now, process ` +
        `${pid}, is still stopping. This start waits for its end, ` +
        `${STOPPING_MS / 1000} seconds at most.`,
    );
    const until = now() + STOPPING_MS;
    while (now() < until && alive(pid) && recorded()?.pid === pid) {
      await wait(LOOK_MS);
    }
  };

  /*- The copy that a record names, if it still runs. */
  const copyOf = async (record: RunRecord): Promise<RunningCopy | null> => {
    const address = addressOf(record);
    const found = await standing(record);
    if (found === "silent" && alive(record.pid)) {
      throw new UserError(
        `${app.name} runs already, as process ${record.pid}, but gives no ` +
          `answer at ${address}. End that process, then start the app again.`,
        500,
      );
    }
    if (found === "a copy") {
      return { address, record };
    }
    await stopped(record);
    return null;
  };

  /*- Makes this copy's record, or finds the copy that has one. */
  const claim = async (listen: ServerSettings): Promise<RunningCopy | null> => {
    const mine: RunRecord = {
      pid: app.pid,
      host: listen.host,
      port: listen.port,
      since: new Date(now()).toISOString(),
    };
    /*- Text that is no record, once it was seen. */
    let unread: string | null = null;
    for (let tries = 0; tries < MOST_TRIES; tries += 1) {
      own = file.create(mine);
      if (own !== null) {
        return null;
      }
      const found = file.read();
      if (found === null) {
        continue;
      }
      const { text, record } = found;
      if (record === null && text !== unread) {
        /*- Another start may be writing it at this moment. */
        unread = text;
        await wait(WRITING_MS);
        continue;
      }
      /*- This start has its port. So a record of the same port is one
          that an earlier copy left behind. */
      if (record !== null && addressOf(record) !== addressOf(listen)) {
        const other = await copyOf(record);
        if (other !== null) {
          return other;
        }
      }
      file.remove(text);
    }
    throw new Error("something keeps changing it");
  };

  /*- A record that cannot be kept stops no start: the app itself works
      without it. */
  const claimed = async (
    listen: ServerSettings,
  ): Promise<RunningCopy | null> => {
    try {
      return await claim(listen);
    } catch (error) {
      if (error instanceof UserError) {
        throw error;
      }
      log.warn(
        `[${app.tag}] the record of the copy that runs, ${file.path}, cannot ` +
          `be kept: ${messageOf(error)}. The app goes on without it. A ` +
          "second copy that is given another port would not find this one.",
      );
      return null;
    }
  };

  return {
    find: async () => {
      const record = recorded();
      return record === null ? null : copyOf(record);
    },
    take: async (listen, reserve) => {
      let port: Reserved;
      try {
        port = await reserve();
      } catch (error) {
        if (
          error instanceof AddressInUseError &&
          (await standing(listen)) === "a copy"
        ) {
          const record = recorded();
          const address = addressOf(listen);
          const same = record !== null && addressOf(record) === address;
          return { other: { address, record: same ? record : null } };
        }
        throw error;
      }
      let other: RunningCopy | null;
      try {
        other = await claimed(listen);
      } catch (error) {
        await closeServer(port.server);
        throw error;
      }
      if (other !== null) {
        await closeServer(port.server);
        return { other };
      }
      return { port };
    },
    leave: () => {
      if (own === null) {
        return;
      }
      try {
        file.remove(own);
      } catch (error) {
        /*- It stops no later start, which finds no one at its address. */
        log.warn(
          `[${app.tag}] the record ${file.path} could not be removed: ` +
            messageOf(error),
        );
      }
      own = null;
    },
  };
}

/**
 * Says of a copy that it runs, and where.
 *
 * @param copy - The copy.
 * @param name - The app's name.
 * @returns A sentence.
 */
export function runsAlready(
  { address, record }: RunningCopy,
  name: string,
): string {
  const which =
    record === null ? "" : `, as process ${record.pid} since ${record.since}`;
  return `${name} runs already, at ${address}${which}.`;
}

/**
 * Ends a start that found a copy of the app running. The log says so.
 * When the page was asked for, as the desktop icon does, that copy's
 * page is opened: whoever opens the icon wants to see the app, whether
 * or not it runs already.
 *
 * @param copy - The copy that runs.
 * @param app - The app, and this start's process.
 * @param open - Opens an address in the browser; `null` when the page
 *   was not asked for.
 * @param log - The app's log.
 * @returns The exit code: 0, or {@link NOT_OPENED} when the page did not
 *   open. The icon's window then stays, and shows which address to open
 *   (`lib/launcher/launch.ts`).
 */
export async function deferTo(
  copy: RunningCopy,
  app: CopiedApp,
  open: OpenAddress | null,
  log: Log,
): Promise<number> {
  const { address } = copy;
  log.info(
    `[${app.tag}] ${runsAlready(copy, app.name)} One copy runs at a time, ` +
      `so this start, process ${app.pid}, ends here.`,
  );
  if (open === null) {
    log.info(`[${app.tag}] open ${address} in your browser to see the app`);
    return 0;
  }
  const opening = openPage(address, open, log, app.tag);
  /*- What opens the browser may stay for as long as the browser does. */
  return (await settledWithin(opening, BROWSER_MS)) && !(await opening)
    ? NOT_OPENED
    : 0;
}

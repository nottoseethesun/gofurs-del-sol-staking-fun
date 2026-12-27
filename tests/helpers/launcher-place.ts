/**
 * Test helper: what the one place for a running copy of the app is
 * tested with (`lib/launcher/one-copy.ts`). The record of a copy is held
 * in memory, and each address is answered by the test. The ports are
 * real ones, on 127.0.0.1.
 *
 * @module
 */
import type { ServerSettings } from "../../lib/config/settings.ts";
import {
  closeServer,
  reserve,
  type Reserved,
} from "../../lib/http/node-adapter.ts";
import { json } from "../../lib/http/respond.ts";
import type {
  AskAddress,
  CopiedApp,
  OneCopyDeps,
} from "../../lib/launcher/one-copy.ts";
import {
  recordOf,
  type RunRecord,
  type RunRecordFile,
} from "../../lib/storage/run-record.ts";
import { noLog } from "./base-log.ts";
import { portOf } from "./http-listening.ts";

/** This start of the app. */
export const APP: CopiedApp = { name: "The App", tag: "app", pid: 5678 };

/** The copy that runs, as its record has it. */
export const RUNS: RunRecord = {
  pid: 1234,
  host: "127.0.0.1",
  port: 5050,
  since: "2026-12-26T08:00:00.000Z",
};

/** Where a copy names the app. */
const NAMED_AT = "/api/app";

/** The time of every start here. */
export const NOW = Date.parse("2026-12-26T09:00:00.000Z");

/** A record's file, held in memory. */
export interface HeldFile extends RunRecordFile {
  /** What it holds; `null` when it is not there. */
  text: string | null;
}

/**
 * Makes a record's file.
 *
 * @param record - What it holds at first; `null` for no file.
 * @returns The file.
 */
export function held(record: RunRecord | null): HeldFile {
  const file: HeldFile = {
    path: "/home/me/data/running.json",
    text: record === null ? null : `${JSON.stringify(record)}\n`,
    read: () =>
      file.text === null
        ? null
        : { text: file.text, record: recordOf(file.text) },
    create: (made) => {
      if (file.text !== null) {
        return null;
      }
      file.text = `${JSON.stringify(made)}\n`;
      return file.text;
    },
    remove: (text) => {
      if (file.text === text) {
        file.text = null;
      }
    },
  };
  return file;
}

/** What answers at an address. */
export type Answers = Readonly<Record<string, () => unknown>>;

/** Gives no answer in the time there is. */
export function silent(): never {
  throw new DOMException("the time is up", "TimeoutError");
}

/**
 * Answers as a copy of the app does while it starts.
 *
 * @returns The answer's JSON.
 */
export function theApp(): unknown {
  return { name: APP.name, error: "still starting" };
}

/**
 * Asks addresses that a test answers. At any other, nothing listens.
 *
 * @param answers - What answers at each address.
 * @param asked - Takes each address that was asked.
 * @returns What asks.
 */
export function asking(
  answers: Answers,
  asked: Array<string> = [],
): AskAddress {
  return async (address) => {
    asked.push(address);
    const answer = answers[address];
    if (answer === undefined) {
      throw new TypeError("fetch failed");
    }
    return { json: async () => answer() };
  };
}

/**
 * Makes what a start of the app reaches in these tests.
 *
 * @param file - The record of the copy that runs.
 * @param answers - What answers at each address.
 * @param more - What a test sets itself.
 * @returns What the start works with.
 */
export function parts(
  file: RunRecordFile,
  answers: Answers = {},
  more: Partial<OneCopyDeps> = {},
): OneCopyDeps {
  return {
    app: APP,
    namedAt: NAMED_AT,
    file,
    log: noLog(),
    ask: asking(answers),
    alive: () => false,
    now: () => NOW,
    ...more,
  };
}

/** A port that this test holds, and where it is. */
export interface Held {
  readonly listen: ServerSettings;
  readonly port: Reserved;
}

/**
 * Takes a free port, which answers as the app does while it starts.
 *
 * @returns The port.
 */
export async function freePort(): Promise<Held> {
  const host = "127.0.0.1";
  const port = await reserve({ host, port: 0 }, noLog(), async () =>
    json(503, { name: APP.name }),
  );
  return { port, listen: { host, port: portOf(port.server) } };
}

/**
 * Gives a port back that the code under test may have given back
 * already. One left open would keep this file's process from its end,
 * and the gate from its own.
 *
 * @param port - The port.
 */
export async function giveBack({ server }: Reserved): Promise<void> {
  if (server.listening) {
    await closeServer(server);
  }
}

/**
 * Finds the address at which a copy of the app says its name.
 *
 * @param listen - Where the copy listens, on this computer.
 * @returns The address.
 */
export function namedAt(listen: ServerSettings): string {
  return `http://127.0.0.1:${listen.port}${NAMED_AT}`;
}

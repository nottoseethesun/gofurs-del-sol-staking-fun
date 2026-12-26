/**
 * The new computer of the install test: a container of a stock Linux
 * system, with a person at its keyboard.
 *
 * Everything the test does there goes through a {@link Computer}. It
 * types a text and waits for its end, asks a small question, or opens a
 * terminal in which a program goes on running. Each is an `lxc exec` of
 * LXD, whose arguments `person.ts` writes. `lxc` itself is handed in. So
 * the gate's tests hand in one of their own, and need no LXD.
 *
 * Each step is told as it begins, by its name. A step that fails throws
 * an {@link InstallFault}. Its message begins with that name, and with it
 * come the last lines the step wrote.
 *
 * @module
 */
import {
  lastLines,
  type ProgramEnd,
} from "crypto-price-fetchers/lib/lxd-system-test";
import { asPerson, typing, type HowRun } from "./person.ts";

/** A step of the test that failed, or a check that did not hold. */
export class InstallFault extends Error {
  /** The last lines a program wrote, which say more of it; or none. */
  readonly wrote: ReadonlyArray<string>;

  /**
   * @param message - What failed, in one line.
   * @param output - What a program wrote, if one did.
   * @param options - What caused it, if anything.
   */
  constructor(message: string, output = "", options?: ErrorOptions) {
    super(message, options);
    this.wrote = output.trim() === "" ? [] : lastLines(output).split(/\r?\n/);
  }
}

/** A terminal that a program runs in, with the test at its keyboard. */
export interface Terminal {
  /** Presses keys. */
  readonly press: (keys: string) => void;
  /** Everything the program has written so far. */
  readonly screen: () => string;
  /** Resolves with the program's exit code once it has ended. */
  readonly ended: Promise<number | null>;
  /** Takes the terminal away, whatever runs in it. */
  readonly close: () => void;
}

/** What reaches the container. */
export interface ContainerTools {
  /** Runs `lxc`, and ends it at the limit. */
  readonly lxc: (
    args: ReadonlyArray<string>,
    limitMs: number,
  ) => Promise<ProgramEnd>;
  /** Starts `lxc`, and holds its keyboard and its screen. */
  readonly openTerminal: (args: ReadonlyArray<string>) => Terminal;
}

/** The new computer. */
export interface Computer {
  /**
   * Has the person type a text, and waits for its end. Resolves with
   * what it wrote, without its errors.
   */
  readonly type: (what: string, text: string, how?: HowRun) => Promise<string>;
  /** Has the person type a text whose program goes on running. */
  readonly open: (what: string, text: string, how?: HowRun) => Terminal;
  /** Runs a small text as the person, whatever comes of it. */
  readonly ask: (text: string, how?: HowRun) => Promise<ProgramEnd>;
  /** Runs a program as root: what the test sets up, and no one types. */
  readonly setUp: (
    what: string,
    command: ReadonlyArray<string>,
  ) => Promise<void>;
  /** Gives the container a device of LXD's. */
  readonly addDevice: (
    what: string,
    device: ReadonlyArray<string>,
  ) => Promise<void>;
}

/** How long what a person types may take, in ms: an install, say. */
const TYPED_MS = 5 * 60_000;

/** How long anything smaller may take, in ms. */
const SMALL_MS = 2 * 60_000;

/**
 * Tells of a step that failed.
 *
 * @param what - The step's name.
 * @param end - How it ended.
 * @returns The fault.
 */
function failed(what: string, { status, output }: ProgramEnd): InstallFault {
  const how =
    status === null
      ? "took too long, or could not be started"
      : `failed with exit code ${status}`;
  return new InstallFault(`${what} ${how}`, output);
}

/**
 * Takes a container as a computer.
 *
 * @param container - The container's name.
 * @param tools - What reaches it.
 * @param begin - Tells of a step as it begins.
 * @param goOn - Throws when a stop was asked for. It is called before
 *   every step, also one that is not told of.
 * @returns The computer.
 */
export function computerIn(
  container: string,
  { lxc, openTerminal }: ContainerTools,
  begin: (what: string) => void,
  goOn: () => void,
): Computer {
  const must = async (
    what: string,
    args: ReadonlyArray<string>,
    limitMs: number,
  ): Promise<string> => {
    goOn();
    const end = await lxc(args, limitMs);
    if (end.status !== 0) {
      throw failed(what, end);
    }
    return end.stdout;
  };
  return {
    type: async (what, text, how) => {
      begin(what);
      return must(what, typing(container, text, how), TYPED_MS);
    },
    open: (what, text, how) => {
      begin(what);
      return openTerminal(typing(container, text, { ...how, terminal: true }));
    },
    ask: async (text, how) =>
      lxc(asPerson(container, ["bash", "-c", text], how), SMALL_MS),
    setUp: async (what, command) => {
      await must(what, ["exec", container, "--", ...command], SMALL_MS);
    },
    addDevice: async (what, device) => {
      const [name = "", ...rest] = device;
      await must(
        what,
        ["config", "device", "add", container, name, ...rest],
        SMALL_MS,
      );
    },
  };
}

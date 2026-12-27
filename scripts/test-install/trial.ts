/**
 * What each part of the install test is given: the new computer and its
 * system, what the app must be there, how to tell of what it does, and
 * the clock.
 *
 * @module
 */
import type { Computer } from "./computer.ts";
import type { LinuxSystem } from "./systems.ts";

/** What the installed app must be. */
export interface ExpectedApp {
  /** Its name. */
  readonly name: string;
  /**
   * Its version; `null` for one that npm or GitHub hands out, whose
   * version only they know.
   */
  readonly version: string | null;
  /** The address it opens at, such as `http://127.0.0.1:4747`. */
  readonly address: string;
  /** The versions of Node.js it runs on, as `package.json` has them. */
  readonly node: string;
}

/** The test of one install, while it runs. */
export interface Trial {
  /** The new computer. */
  readonly computer: Computer;
  /** Its system. */
  readonly system: LinuxSystem;
  /** What the app must be there. */
  readonly expected: ExpectedApp;
  /**
   * Tells of a step as it begins. It throws once a stop was asked for,
   * so that no step begins after that.
   */
  readonly begin: (what: string) => void;
  /** Tells what a check found. */
  readonly found: (what: string) => void;
  /** Waits. */
  readonly pause: (ms: number) => Promise<void>;
  /** The time, in ms. */
  readonly now: () => number;
}

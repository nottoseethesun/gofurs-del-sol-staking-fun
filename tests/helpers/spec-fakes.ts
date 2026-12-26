/**
 * Test helper: fakes of what `npm run spec` reaches
 * (`scripts/spec/search.ts`). They stand in for Spin, the C compiler
 * and pan, the verifier Spin builds from a model. So no test starts
 * Spin, and none makes a folder. pan's report is given for each
 * property searched. A toy model of two properties comes with the
 * fakes. So do samples of what pan writes for each way a search ends.
 *
 * Time is a fake clock's (`fake-clock.ts`). It moves only while pan
 * "runs", by as long as a test says a search takes.
 *
 * @module
 */
import type { Tally } from "../../scripts/spec/check.ts";
import type { Model, ModelRun } from "../../scripts/spec/runs.ts";
import type { Ran, SpecDeps } from "../../scripts/spec/search.ts";
import { fakeClock } from "./fake-clock.ts";

/** Where the fakes say the model files are. */
export const SPEC_DIR = "/repo/spec";

/** The folder the fakes say each verifier's folder is made in. */
export const MADE_IN = "/made";

/** The toy model's text: two properties, and one in a comment. */
export const TOY_TEXT = [
  "bool bad, worse;",
  "ltl first { [] !bad }",
  "/* ltl commented { [] true } */",
  "ltl second{ [] !worse }",
].join("\n");

/** What pan writes first in every search of a property. */
const OPENING = [
  "warning: never claim + accept labels requires -a flag to fully verify",
  "pan: ltl formula first",
];

/** What pan writes of how it searched. */
const HOW_SEARCHED = [
  "(Spin Version 6.5.2 -- 6 December 2019)",
  "\t+ Partial Order Reduction",
  "\t+ Compression",
  "",
  "Full statespace search for:",
  "\tnever claim         \t+ (first)",
  "\tassertion violations\t+ (if within scope of claim)",
  "\tcycle checks       \t- (disabled by -DSAFETY)",
  "\tinvalid end states\t- (disabled by never claim)",
  "",
];

/** What pan writes of the memory it used. */
const MEMORY_USED = [
  "Stats on memory usage (in Megabytes):",
  "    0.289\tactual memory usage for states",
  "  128.000\tmemory used for hash table (-w24)",
  "   16.022\tmemory used for DFS stack (-m300000)",
  "  144.217\ttotal actual memory usage",
  "",
];

/** pan's report of a search that finished and found no error. */
export const HOLDS = [
  ...OPENING,
  "",
  ...HOW_SEARCHED,
  "State-vector 20 byte, depth reached 5, errors: 0",
  "      120 states, stored",
  "       35 states, matched",
  "      155 transitions (= stored+matched)",
  "",
  ...MEMORY_USED,
].join("\n");

/** pan's report of a search that found an error, and stopped there. */
export const FAILS = [
  ...OPENING,
  "pan:1: assertion violated  !( !( !(bad))) (at depth 8)",
  "pan: wrote toy.pml.trail",
  "",
  "(Spin Version 6.5.2 -- 6 December 2019)",
  "Warning: Search not completed",
  ...HOW_SEARCHED.slice(1),
  "State-vector 20 byte, depth reached 9, errors: 1",
  "       30 states, stored",
  "        4 states, matched",
  "       34 transitions (= stored+matched)",
  "",
  ...MEMORY_USED,
].join("\n");

/** pan's report of a search that ran out of the memory it may use. */
export const OUT_OF_MEMORY = [
  ...OPENING,
  "pan: reached -DMEMLIM bound",
  "\t1.04858e+08 bytes used",
  "\t102400 bytes more needed",
  "\t1.04858e+08 bytes limit",
  "",
  "(Spin Version 6.5.2 -- 6 December 2019)",
  "Warning: Search not completed",
  ...HOW_SEARCHED.slice(1),
  "State-vector 216 byte, depth reached 422, errors: 0",
  " 1.35e+08 states, stored",
  "",
  "   99.905\ttotal actual memory usage",
  "",
].join("\n");

/** pan's report of a search cut off by its depth limit. */
export const TOO_DEEP = [
  ...OPENING,
  "error: max search depth too small",
  "",
  ...HOW_SEARCHED,
  "State-vector 20 byte, depth reached 299999, errors: 0",
  "   400000 states, stored",
  "",
  ...MEMORY_USED,
].join("\n");

/**
 * A toy model, in one configuration.
 *
 * @param run - What the configuration changes.
 * @returns The model, with no mutants.
 */
export function toy(run: Partial<ModelRun> = {}): Model {
  return {
    name: "toy",
    runs: [
      {
        name: "current design",
        flags: ["-DX=1"],
        memoryMb: 100,
        knownFailures: [],
        ...run,
      },
    ],
    mutants: [],
  };
}

/** One program the fakes "ran". */
export interface RanProgram {
  readonly program: string;
  readonly args: ReadonlyArray<string>;
  /** The folder it ran in. */
  readonly cwd: string;
}

/** What the fakes recorded. */
export interface Recorded {
  /** Each line logged. */
  readonly log: Array<string>;
  /** Each program run, in order. */
  readonly ran: Array<RanProgram>;
  /** Each model file read. */
  readonly read: Array<string>;
  /** Each file written, by its path. */
  readonly written: Map<string, string>;
  /** Each subfolder made. */
  readonly subfolders: Array<string>;
  /** Each folder removed. */
  readonly removed: Array<string>;
}

/** How the fakes behave, where a test wants other than the usual. */
export interface FakeOptions {
  /** The model's text, in place of {@link TOY_TEXT}. */
  readonly text?: string;
  /**
   * What Spin or the C compiler gives, by the program's name. Each
   * builds without a word when left out.
   */
  readonly builds?: Readonly<Record<string, Ran>>;
  /** How long each search takes, on the fake clock, in milliseconds. */
  readonly searchMs?: number;
  /**
   * A stop is asked for once this many programs have run: 0 for a stop
   * asked before anything runs. No stop is asked when left out.
   */
  readonly stopAfter?: number;
}

/**
 * Fakes of everything the checks reach.
 *
 * @param reports - pan's report for each property searched, by its
 *   name. A list gives the report of each search of that property in
 *   turn, the last one again after that. A property left out gets an
 *   empty report, as from a pan that crashed.
 * @param options - What differs from the usual.
 * @returns The fakes, and what they record.
 */
export function fakes(
  reports: Readonly<Record<string, string | ReadonlyArray<string>>>,
  options: FakeOptions = {},
): { readonly deps: SpecDeps; readonly seen: Recorded } {
  const seen: Recorded = {
    log: [],
    ran: [],
    read: [],
    written: new Map(),
    subfolders: [],
    removed: [],
  };
  const { clock, advance } = fakeClock();
  const searchesOf = new Map<string, number>();
  let folders = 0;
  const reportOf = (claim: string): string => {
    const given = reports[claim] ?? "";
    if (typeof given === "string") {
      return given;
    }
    const nth = searchesOf.get(claim) ?? 0;
    searchesOf.set(claim, nth + 1);
    return given[Math.min(nth, given.length - 1)] ?? "";
  };
  const run = async (
    program: string,
    args: ReadonlyArray<string>,
    cwd: string,
  ): Promise<Ran> => {
    seen.ran.push({ program, args, cwd });
    if (program === "../pan") {
      await advance(options.searchMs ?? 0);
      return { status: 0, output: reportOf(args[2] ?? "") };
    }
    return options.builds?.[program] ?? { status: 0, output: "" };
  };
  return {
    seen,
    deps: {
      run,
      readModel: async (path) => {
        seen.read.push(path);
        return options.text ?? TOY_TEXT;
      },
      writeFile: async (path, text) => {
        seen.written.set(path, text);
      },
      makeFolder: async (prefix) => {
        folders += 1;
        return `${MADE_IN}/${prefix}${folders}`;
      },
      makeSubfolder: async (path) => {
        seen.subfolders.push(path);
      },
      removeFolder: async (path) => {
        seen.removed.push(path);
      },
      specDir: SPEC_DIR,
      now: clock.now,
      stopAsked: () =>
        options.stopAfter !== undefined && seen.ran.length >= options.stopAfter,
      log: (line) => {
        seen.log.push(line);
      },
    },
  };
}

/**
 * The properties pan was asked to search, in order.
 *
 * @param seen - What the fakes recorded.
 * @returns Each search's property.
 */
export function searched(seen: Recorded): Array<string | undefined> {
  return seen.ran
    .filter((each) => each.program === "../pan")
    .map((each) => each.args[2]);
}

/**
 * The programs that built verifiers, in order.
 *
 * @param seen - What the fakes recorded.
 * @param program - `spin`, or `gcc`.
 * @returns Each run of that program.
 */
export function builds(seen: Recorded, program: string): Array<RanProgram> {
  return seen.ran.filter((each) => each.program === program);
}

/**
 * A run's counts, each zero but those given.
 *
 * @param counts - The counts that are not zero.
 * @returns The tally.
 */
export function tally(counts: Partial<Tally> = {}): Tally {
  return {
    holds: 0,
    knownFails: 0,
    newFails: 0,
    nowHold: 0,
    mutantsFail: 0,
    mutantsHold: 0,
    unsettled: 0,
    ...counts,
  };
}

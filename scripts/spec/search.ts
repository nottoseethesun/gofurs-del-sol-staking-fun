/**
 * One SPIN search, as `npm run spec` makes each. A verifier, pan, is
 * built from a copy of a model with its `-D` flags. It is built in a
 * folder of its own, under the system's temp directory. pan writes a
 * counterexample's trail into the folder it runs in. So a search of one
 * claim runs in a subfolder. Its log line gives the search in full.
 * That is its states, its depth, its RAM and its time. The line also
 * says whether partial order reduction was on, and gives any warning.
 * Each search is also recorded for the run's summary.
 *
 * The configurations' checks (`check.ts`) and the mutants'
 * (`check-mutants.ts`) share this module. Everything outside, the
 * programs and the files, is reached through {@link SpecDeps}. So tests
 * run the checks without SPIN.
 *
 * @module
 */
import { basename, join } from "node:path";
import type { Outcome, OutcomeKind, SearchRecord } from "./summary.ts";
import {
  joinedClaim,
  measuresOf,
  verdictOf,
  type Claim,
  type Measures,
  type Verdict,
} from "./verdict.ts";

/** A program's exit status, and what it wrote. */
export interface Ran {
  readonly status: number | null;
  readonly output: string;
}

/** What the checks reach. */
export interface SpecDeps {
  /** Runs a program in a folder, and waits for it to end. */
  readonly run: (
    program: string,
    args: ReadonlyArray<string>,
    cwd: string,
  ) => Promise<Ran>;
  /** Reads a model's text. */
  readonly readModel: (path: string) => Promise<string>;
  /** Writes a file in a folder the checks made. */
  readonly writeFile: (path: string, text: string) => Promise<void>;
  /** Makes a new, empty folder under the system's temp directory. */
  readonly makeFolder: (prefix: string) => Promise<string>;
  /** Makes a folder inside one made already. */
  readonly makeSubfolder: (path: string) => Promise<void>;
  /** Removes a folder, and everything in it. */
  readonly removeFolder: (path: string) => Promise<void>;
  /** Where the models are: the repository's `spec/`. */
  readonly specDir: string;
  /** The clock, in milliseconds. */
  readonly now: () => number;
  /** Whether a stop has been asked for: no new search starts. */
  readonly stopAsked: () => boolean;
  /** Writes one line to the log. */
  readonly log: (line: string) => void;
}

/** pan's search depth limit: far deeper than any model here reaches. */
const MAX_DEPTH = 300_000;

/** A verifier's folder, and how its outcomes and log lines name it. */
export interface Place {
  /** The model's name. */
  readonly model: string;
  /** The configuration's name, or a mutant's flags. */
  readonly run: string;
  /** The `-D` flags it was built with. */
  readonly flags: ReadonlyArray<string>;
  readonly folder: string;
  /** Names it in the log, such as `cache (current design)`. */
  readonly label: string;
  /** Whether it is a mutant: a design rule switched off. */
  readonly mutant: boolean;
  /** Where each search is recorded, for the run's summary. */
  readonly searches: Array<SearchRecord>;
}

/**
 * Builds a verifier in a new folder, from a copy of a model. The copy
 * has the claims expected to hold joined into one more. They are joined
 * when there are two or more.
 *
 * @param deps - The programs and the files.
 * @param model - The model's name.
 * @param flags - The `-D` flags.
 * @param text - The model's text.
 * @param expected - The claims expected to hold.
 * @param memoryMb - The most RAM its searches may use, in MB.
 * @returns The folder, holding the copy and pan.
 * @throws When SPIN or the C compiler fails; the folder is removed.
 */
export async function buildVerifier(
  deps: SpecDeps,
  model: string,
  flags: ReadonlyArray<string>,
  text: string,
  expected: ReadonlyArray<Claim>,
  memoryMb: number,
): Promise<string> {
  const folder = await deps.makeFolder(`gofurs-spec-${model}-`);
  const copy = join(folder, `${model}.pml`);
  const joined = expected.length > 1 ? `\n${joinedClaim(expected)}\n` : "";
  await deps.writeFile(copy, `${text}${joined}`);
  const steps: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
    ["spin", ["-a", ...flags, copy]],
    [
      "gcc",
      [
        "-O2",
        "-DSAFETY",
        "-DCOLLAPSE",
        `-DMEMLIM=${memoryMb}`,
        "-o",
        "pan",
        "pan.c",
      ],
    ],
  ];
  for (const [program, args] of steps) {
    const ran = await deps.run(program, args, folder);
    if (ran.status !== 0) {
      await deps.removeFolder(folder);
      throw new Error(`${program} failed: ${ran.output.trim()}`);
    }
  }
  return folder;
}

/** A search's verdict, its size, and how long it took. */
export interface Searched {
  readonly verdict: Verdict;
  readonly measures: Measures;
  readonly seconds: number;
}

/**
 * Searches one claim with the verifier in a place's folder, and records
 * the search.
 *
 * @param deps - The programs, the files and the clock.
 * @param place - The verifier's place.
 * @param claim - The claim's name.
 * @returns How its search ended, its size, and how long it took.
 */
export async function search(
  deps: SpecDeps,
  place: Place,
  claim: string,
): Promise<Searched> {
  const where = join(place.folder, claim);
  await deps.makeSubfolder(where);
  const started = deps.now();
  const ran = await deps.run("../pan", [`-m${MAX_DEPTH}`, "-N", claim], where);
  const searched: Searched = {
    verdict: verdictOf(ran.output),
    measures: measuresOf(ran.output),
    seconds: Math.round((deps.now() - started) / 100) / 10,
  };
  place.searches.push({
    model: place.model,
    run: place.run,
    claim,
    mutant: place.mutant,
    kind: searched.verdict.kind,
    measures: searched.measures,
    seconds: searched.seconds,
  });
  return searched;
}

/**
 * Describes a search in full, for the log.
 *
 * @param searched - How it ended, its size, and how long it took.
 * @returns For example `155,204,180 states, depth 352, 19,312 MB, 389.4 s,
 *   partial order reduction on`, and any warning.
 */
export function measuredAs(searched: Searched): string {
  const { measures } = searched;
  const parts = [
    `${measures.states.toLocaleString("en-US")} states`,
    `depth ${measures.depth}`,
    `${Math.round(measures.memoryMb).toLocaleString("en-US")} MB`,
    `${searched.seconds} s`,
    `partial order reduction ${measures.reduced ? "on" : "OFF"}`,
  ];
  const warned =
    measures.warnings.length === 0
      ? ""
      : `; pan WARNED: ${measures.warnings.join("; ")}`;
  return `${parts.join(", ")}${warned}`;
}

/**
 * One property's outcome in a place.
 *
 * @param place - The configuration, or the mutant.
 * @param property - The property.
 * @param kind - How its checks ended.
 * @param why - Why its search did not settle, when it did not.
 * @returns The outcome.
 */
export function outcome(
  place: Pick<Place, "model" | "run" | "mutant">,
  property: string,
  kind: OutcomeKind,
  why?: string,
): Outcome {
  return {
    model: place.model,
    run: place.run,
    property,
    kind,
    ...(why === undefined ? {} : { why }),
    ...(place.mutant ? { mutant: true } : {}),
  };
}

/**
 * Removes a place's folder, or keeps it. For a folder kept, it names
 * each trail kept and the command that replays it.
 *
 * @param deps - The files, and the log.
 * @param place - The configuration, or the mutant.
 * @param outcomes - Its outcomes.
 * @param keep - The properties whose trails to keep.
 * @returns The outcomes, each kept one with its trail.
 */
export async function settleFolder(
  deps: SpecDeps,
  place: Place,
  outcomes: ReadonlyArray<Outcome>,
  keep: ReadonlySet<string>,
): Promise<Array<Outcome>> {
  if (keep.size === 0) {
    await deps.removeFolder(place.folder);
    return [...outcomes];
  }
  const copy = join(place.folder, `${place.model}.pml`);
  const file = `${basename(copy)}.trail`;
  return outcomes.map((each) => {
    if (!keep.has(each.property)) {
      return each;
    }
    const trail = join(place.folder, each.property, file);
    deps.log(
      `[spec] ${place.label}: ${each.property}'s counterexample: ${trail}; ` +
        `replay it with: cd ${join(place.folder, each.property)} && spin ` +
        `-t -k ${file} -p -B ${[...place.flags, copy].join(" ")}`,
    );
    return { ...each, trail };
  });
}

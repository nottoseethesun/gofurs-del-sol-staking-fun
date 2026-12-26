/**
 * The model checks behind `npm run spec`, the last step of
 * `npm run check`. The models are checked one at a time. A model's
 * mutants are checked first. Each mutant must break what its rule is
 * there for (`check-mutants.ts`). So a model that cannot see a race is
 * found in seconds. Then, for each configuration of the model
 * (`runs.ts`), SPIN builds a verifier, pan. It builds pan from a copy
 * of the model with one claim more. That claim is the claims expected
 * to hold, joined (`verdict.ts`).
 *
 * - **One search checks every property expected to hold.** Each search
 *   of a configuration walks the same states, so one walk serves them
 *   all. When it fails, each of them is searched alone, to name which.
 * - **Each known failure is searched alone**, and stops at its first
 *   counterexample, in seconds. One that now holds is reported, so the
 *   list in `runs.ts` stays true.
 *
 * Each search runs in a subfolder. That is because pan writes a
 * counterexample's trail into the folder it runs in. A search uses at
 * most the RAM its configuration allows, within the machine's budget. A
 * folder is removed once its searches are done. It is kept when a
 * property failed that is not a known failure. It is also kept when a
 * property asked for by name failed. The log then names each trail and
 * the command that replays it.
 *
 * Only an invariant, `[] p`, is searched. The verifiers check no
 * cycles, so any other claim is reported as unsettled. Each property's
 * outcome is returned, for the run's summary (`summary.ts`). So are the
 * counts and every search. Each search is logged in full (`search.ts`).
 *
 * A stop asked for, by Ctrl+C or SIGTERM, starts no new search. The one
 * running finishes, or stops with the Ctrl+C that reached it too.
 *
 * Everything outside, the programs and the files, is reached through
 * {@link SpecDeps}. So tests run the checks without SPIN.
 *
 * @module
 */
import { join } from "node:path";
import { messageOf } from "../../lib/error-message.ts";
import { checkMutants } from "./check-mutants.ts";
import type { Model, ModelRun } from "./runs.ts";
import {
  buildVerifier,
  measuredAs,
  outcome,
  search,
  settleFolder,
  type Place,
  type SpecDeps,
} from "./search.ts";
import type { Outcome, OutcomeKind, SearchRecord } from "./summary.ts";
import { GATE_CLAIM, claimsOf, isInvariant, type Claim } from "./verdict.ts";

/** Which checks to make, and the RAM they may use. */
export interface Selection {
  /** Only this model; every model when absent. */
  readonly model?: string;
  /** Only this property; every property when absent. */
  readonly property?: string;
  /** The most RAM any one search may use, in MB. */
  readonly budgetMb: number;
}

/** How the checks ended, in all. */
export interface Tally {
  /** Properties that hold, as expected. */
  readonly holds: number;
  /** Known failures that still fail. */
  readonly knownFails: number;
  /** Properties that fail, and are not known failures. */
  readonly newFails: number;
  /** Known failures that now hold. */
  readonly nowHold: number;
  /** Properties a mutant breaks, as it must. */
  readonly mutantsFail: number;
  /** Properties a mutant leaves holding: races a model can no longer see. */
  readonly mutantsHold: number;
  /** Properties whose searches did not settle, or never ran. */
  readonly unsettled: number;
}

/** A run's results: the counts, each property's outcome, and each search. */
export interface Results {
  readonly tally: Tally;
  readonly outcomes: ReadonlyArray<Outcome>;
  readonly searches: ReadonlyArray<SearchRecord>;
}

/**
 * Counts outcomes by how they ended.
 *
 * @param outcomes - The outcomes.
 * @returns The counts.
 */
export function tallyOf(outcomes: ReadonlyArray<Outcome>): Tally {
  const of = (kind: OutcomeKind): number =>
    outcomes.filter((outcome) => outcome.kind === kind).length;
  return {
    holds: of("holds"),
    knownFails: of("knownFails"),
    newFails: of("newFails"),
    nowHold: of("nowHolds"),
    mutantsFail: of("mutantFails"),
    mutantsHold: of("mutantHolds"),
    unsettled: of("unsettled"),
  };
}

/**
 * Checks one property expected to hold, by a search of its own.
 *
 * @param deps - The programs, the files, the clock and the log.
 * @param place - The configuration.
 * @param name - The property.
 * @returns Its outcome.
 */
async function checkExpected(
  deps: SpecDeps,
  place: Place,
  name: string,
): Promise<Outcome> {
  const searched = await search(deps, place, name);
  const { verdict } = searched;
  if (verdict.kind === "holds") {
    deps.log(`[spec] ${place.label}: ${name} holds, ${measuredAs(searched)}`);
    return outcome(place, name, "holds");
  }
  if (verdict.kind === "fails") {
    deps.log(
      `[spec] ${place.label}: ${name} FAILS, after ${measuredAs(searched)}, ` +
        "and is not a known failure",
    );
    return outcome(place, name, "newFails");
  }
  deps.log(
    `[spec] ${place.label}: ${name} NOT SETTLED: ${verdict.why}, after ` +
      measuredAs(searched),
  );
  return outcome(place, name, "unsettled", verdict.why);
}

/**
 * Checks the properties expected to hold. It makes one search of their
 * claims joined. When that search fails, it searches each property, to
 * name which.
 *
 * @param deps - The programs, the files, the clock and the log.
 * @param place - The configuration.
 * @param expected - The claims expected to hold.
 * @returns Their outcomes.
 */
async function checkAllExpected(
  deps: SpecDeps,
  place: Place,
  expected: ReadonlyArray<Claim>,
): Promise<Array<Outcome>> {
  const names = expected.map((claim) => claim.name);
  const [only] = names;
  if (only === undefined) {
    return [];
  }
  if (deps.stopAsked()) {
    return names.map((name) => outcome(place, name, "unsettled", "stopped"));
  }
  if (names.length === 1) {
    return [await checkExpected(deps, place, only)];
  }
  const searched = await search(deps, place, GATE_CLAIM);
  if (searched.verdict.kind === "holds") {
    deps.log(
      `[spec] ${place.label}: ${names.length} properties hold, in one ` +
        `search of ${measuredAs(searched)}: ${names.join(", ")}`,
    );
    return names.map((name) => outcome(place, name, "holds"));
  }
  if (searched.verdict.kind === "unfinished") {
    const { why } = searched.verdict;
    deps.log(
      `[spec] ${place.label}: ${names.join(", ")} NOT SETTLED: ${why}, ` +
        `after ${measuredAs(searched)}`,
    );
    return names.map((name) => outcome(place, name, "unsettled", why));
  }
  const outcomes: Array<Outcome> = [];
  for (const name of names) {
    outcomes.push(
      deps.stopAsked()
        ? outcome(place, name, "unsettled", "stopped")
        : await checkExpected(deps, place, name),
    );
  }
  return outcomes;
}

/**
 * Checks one known failure, by a search of its own.
 *
 * @param deps - The programs, the files, the clock and the log.
 * @param place - The configuration.
 * @param name - The property.
 * @returns Its outcome.
 */
async function checkKnown(
  deps: SpecDeps,
  place: Place,
  name: string,
): Promise<Outcome> {
  const searched = await search(deps, place, name);
  const { verdict } = searched;
  if (verdict.kind === "fails") {
    deps.log(
      `[spec] ${place.label}: ${name} fails, as known, after ` +
        measuredAs(searched),
    );
    return outcome(place, name, "knownFails");
  }
  if (verdict.kind === "holds") {
    deps.log(
      `[spec] ${place.label}: ${name} now HOLDS, ${measuredAs(searched)}: take ` +
        "it off this configuration's known failures in scripts/spec/runs.ts",
    );
    return outcome(place, name, "nowHolds");
  }
  deps.log(
    `[spec] ${place.label}: ${name} NOT SETTLED: ${verdict.why}, after ` +
      measuredAs(searched),
  );
  return outcome(place, name, "unsettled", verdict.why);
}

/**
 * Reports each claim that is not an invariant as unsettled: no search
 * here settles it.
 *
 * @param deps - The log.
 * @param place - The configuration.
 * @param claims - Such claims.
 * @returns Their outcomes.
 */
function notInvariants(
  deps: Pick<SpecDeps, "log">,
  place: Pick<Place, "model" | "run" | "label" | "mutant">,
  claims: ReadonlyArray<Claim>,
): Array<Outcome> {
  const why =
    "it is not an invariant, [] p, so only a search with cycle checks " +
    "settles it, which the gate does not build";
  return claims.map((claim) => {
    deps.log(`[spec] ${place.label}: ${claim.name} NOT SETTLED: ${why}`);
    return outcome(place, claim.name, "unsettled", why);
  });
}

/**
 * Checks one configuration of a model. It builds the configuration's
 * verifier, then checks the properties expected to hold. Then it checks
 * each known failure.
 *
 * @param deps - The programs and the files.
 * @param model - The model.
 * @param run - Its configuration.
 * @param selection - Which property, and the RAM budget.
 * @param searches - Where each search is recorded.
 * @returns Each property's outcome.
 */
async function checkRun(
  deps: SpecDeps,
  model: Model,
  run: ModelRun,
  selection: Selection,
  searches: Array<SearchRecord>,
): Promise<Array<Outcome>> {
  const text = await deps.readModel(join(deps.specDir, `${model.name}.pml`));
  const selected = claimsOf(text).filter(
    (claim) =>
      selection.property === undefined || claim.name === selection.property,
  );
  if (selected.length === 0) {
    return [];
  }
  const label = `${model.name} (${run.name})`;
  const named = { model: model.name, run: run.name, label, mutant: false };
  const refused = notInvariants(
    deps,
    named,
    selected.filter((claim) => !isInvariant(claim)),
  );
  const claims = selected.filter(isInvariant);
  const isKnown = (claim: Claim): boolean =>
    run.knownFailures.includes(claim.name);
  const expected = claims.filter((claim) => !isKnown(claim));
  const known = claims.filter(isKnown);
  let folder: string;
  try {
    folder = await buildVerifier(
      deps,
      model.name,
      run.flags,
      text,
      expected,
      Math.min(run.memoryMb, selection.budgetMb),
    );
  } catch (error) {
    const why = `not checked: ${messageOf(error)}`;
    deps.log(`[spec] ${label}: ${why}`);
    return [
      ...refused,
      ...claims.map((claim) => outcome(named, claim.name, "unsettled", why)),
    ];
  }
  const place: Place = { ...named, flags: run.flags, folder, searches };
  const outcomes = [
    ...refused,
    ...(await checkAllExpected(deps, place, expected)),
  ];
  for (const claim of known) {
    outcomes.push(
      deps.stopAsked()
        ? outcome(place, claim.name, "unsettled", "stopped")
        : await checkKnown(deps, place, claim.name),
    );
  }
  const asked = selection.property !== undefined;
  const keep = new Set(
    outcomes
      .filter(
        (each) =>
          each.kind === "newFails" || (asked && each.kind === "knownFails"),
      )
      .map((each) => each.property),
  );
  return settleFolder(deps, place, outcomes, keep);
}

/**
 * Checks every selected model, one at a time: its mutants, then each
 * of its configurations.
 *
 * @param deps - The programs and the files.
 * @param models - The models, as `runs.ts` lists them.
 * @param selection - Which model and property, and the RAM budget.
 * @returns The counts, each property's outcome, and every search.
 */
export async function checkModels(
  deps: SpecDeps,
  models: ReadonlyArray<Model>,
  selection: Selection,
): Promise<Results> {
  const outcomes: Array<Outcome> = [];
  const searches: Array<SearchRecord> = [];
  const results = (): Results => ({
    tally: tallyOf(outcomes),
    outcomes,
    searches,
  });
  for (const model of models) {
    if (selection.model !== undefined && model.name !== selection.model) {
      continue;
    }
    outcomes.push(...(await checkMutants(deps, model, selection, searches)));
    for (const run of model.runs) {
      if (deps.stopAsked()) {
        return results();
      }
      outcomes.push(...(await checkRun(deps, model, run, selection, searches)));
    }
  }
  return results();
}

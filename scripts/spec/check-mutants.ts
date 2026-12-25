/**
 * `npm run spec` checks each SPIN model's mutants before the model
 * itself. This module runs the mutant checks, for each of a model's
 * design rules. SPIN builds a verifier from the model with that rule
 * switched off (`mutants.ts`). It searches each property the rule is
 * there for, alone. Each must fail: its search stops at the first
 * counterexample, so the checks take seconds. One that holds means the
 * model cannot see the race its rule closes. So the configurations'
 * passes prove less than they claim, and `npm run spec` exits 2.
 *
 * A mutant's folder is removed once its searches are done. The folder
 * stays when the mutant's property was asked for by name. Then its
 * trail is kept, and the log names the command that replays it. That
 * command shows the race the rule closes, step by step.
 *
 * @module
 */
import { join } from "node:path";
import { messageOf } from "../../lib/error-message.ts";
import type { Selection } from "./check.ts";
import { MUTANT_MEMORY_MB, type Mutant } from "./mutants.ts";
import type { Model } from "./runs.ts";
import {
  buildVerifier,
  measuredAs,
  outcome,
  search,
  settleFolder,
  type Place,
  type SpecDeps,
} from "./search.ts";
import type { Outcome, SearchRecord } from "./summary.ts";

/**
 * Checks one property a mutant must break, by a search of its own.
 *
 * @param deps - The programs, the files, the clock and the log.
 * @param place - The mutant's verifier.
 * @param name - The property.
 * @returns Its outcome.
 */
async function checkBroken(
  deps: SpecDeps,
  place: Place,
  name: string,
): Promise<Outcome> {
  const searched = await search(deps, place, name);
  const { verdict } = searched;
  if (verdict.kind === "fails") {
    deps.log(
      `[spec] ${place.label}: ${name} fails, as it must with this rule ` +
        `switched off, after ${measuredAs(searched)}`,
    );
    return outcome(place, name, "mutantFails");
  }
  if (verdict.kind === "holds") {
    deps.log(
      `[spec] ${place.label}: ${name} HOLDS with this rule switched off, ` +
        `${measuredAs(searched)}: the model no longer sees the race the ` +
        "rule closes",
    );
    return outcome(place, name, "mutantHolds");
  }
  deps.log(
    `[spec] ${place.label}: ${name} NOT SETTLED: ${verdict.why}, after ` +
      measuredAs(searched),
  );
  return outcome(place, name, "unsettled", verdict.why);
}

/**
 * Checks one mutant: builds its verifier, then searches each property it
 * must break.
 *
 * @param deps - The programs and the files.
 * @param model - The model.
 * @param text - The model's text.
 * @param mutant - The rule switched off, and what it must break.
 * @param context - Which property, the RAM budget, and where each search
 *   is recorded.
 * @param context.selection - Which property, and the RAM budget.
 * @param context.searches - Where each search is recorded.
 * @returns Each property's outcome.
 */
async function checkMutant(
  deps: SpecDeps,
  model: Model,
  text: string,
  mutant: Mutant,
  context: {
    readonly selection: Selection;
    readonly searches: Array<SearchRecord>;
  },
): Promise<Array<Outcome>> {
  const { selection } = context;
  const breaks = mutant.breaks.filter(
    (name) => selection.property === undefined || name === selection.property,
  );
  const run = mutant.flags.join(" ");
  const named = {
    model: model.name,
    run,
    label: `${model.name} (${run})`,
    mutant: true,
  };
  if (breaks.length === 0) {
    return [];
  }
  if (deps.stopAsked()) {
    return breaks.map((name) => outcome(named, name, "unsettled", "stopped"));
  }
  let folder: string;
  try {
    folder = await buildVerifier(
      deps,
      model.name,
      mutant.flags,
      text,
      [],
      Math.min(MUTANT_MEMORY_MB, selection.budgetMb),
    );
  } catch (error) {
    const why = `not checked: ${messageOf(error)}`;
    deps.log(`[spec] ${named.label}: ${why}`);
    return breaks.map((name) => outcome(named, name, "unsettled", why));
  }
  const place: Place = {
    ...named,
    flags: mutant.flags,
    folder,
    searches: context.searches,
  };
  const outcomes: Array<Outcome> = [];
  for (const name of breaks) {
    outcomes.push(
      deps.stopAsked()
        ? outcome(place, name, "unsettled", "stopped")
        : await checkBroken(deps, place, name),
    );
  }
  const keep = new Set(
    selection.property === undefined
      ? []
      : outcomes
          .filter((each) => each.kind === "mutantFails")
          .map((each) => each.property),
  );
  return settleFolder(deps, place, outcomes, keep);
}

/**
 * Checks each of a model's mutants, one at a time.
 *
 * @param deps - The programs and the files.
 * @param model - The model.
 * @param selection - Which property, and the RAM budget.
 * @param searches - Where each search is recorded.
 * @returns Each property's outcome, for each mutant.
 */
export async function checkMutants(
  deps: SpecDeps,
  model: Model,
  selection: Selection,
  searches: Array<SearchRecord>,
): Promise<Array<Outcome>> {
  if (model.mutants.length === 0) {
    return [];
  }
  const text = await deps.readModel(join(deps.specDir, `${model.name}.pml`));
  const outcomes: Array<Outcome> = [];
  for (const mutant of model.mutants) {
    outcomes.push(
      ...(await checkMutant(deps, model, text, mutant, {
        selection,
        searches,
      })),
    );
  }
  return outcomes;
}

/**
 * The `npm run spec` summary's sentences on the searches themselves
 * (`summary.ts`). They give each configuration's search, in full, as
 * pan reported it. They also give the mutants, in brief, and how many
 * properties no mutant checks yet. The summary has a word limit. When
 * it would pass that, the configurations' searches give way to the
 * largest one alone. The log keeps every search in full.
 *
 * @module
 */
import type { Outcome, SearchRecord } from "./summary.ts";

/**
 * Counts things in words.
 *
 * @param n - How many.
 * @param one - The noun for one.
 * @param many - The noun for more, or none.
 * @returns For example `1 configuration`, or `3 configurations`.
 */
export function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * A search's size, in brief.
 *
 * @param record - The search.
 * @returns For example `387,360,960 states, depth 352, 19,312 MB, 389.4 s`.
 */
function figures(record: SearchRecord): string {
  const { measures } = record;
  return (
    `${measures.states.toLocaleString("en-US")} states, depth ` +
    `${measures.depth}, ` +
    `${Math.round(measures.memoryMb).toLocaleString("en-US")} MB, ` +
    `${record.seconds} s`
  );
}

/**
 * Each configuration's largest search. It is the joined one that checks
 * all its properties. The exception is when one of them failed and was
 * searched alone.
 *
 * @param searches - Every search.
 * @returns One search for each configuration, in the order run.
 */
function eachConfiguration(
  searches: ReadonlyArray<SearchRecord>,
): Array<SearchRecord> {
  const largest = new Map<string, SearchRecord>();
  for (const record of searches) {
    const key = `${record.model}/${record.run}`;
    const seen = largest.get(key);
    if (
      !record.mutant &&
      (seen === undefined || record.measures.states > seen.measures.states)
    ) {
      largest.set(key, record);
    }
  }
  return [...largest.values()];
}

/**
 * Names searches by their model and configuration.
 *
 * @param searches - The searches.
 * @returns For example `cache (current design), pages (-DCOUNTED=0)`.
 */
function named(searches: ReadonlyArray<SearchRecord>): string {
  return [...new Set(searches.map((r) => `${r.model} (${r.run})`))].join(", ");
}

/**
 * Whether every search had partial order reduction on, and whether any
 * warned.
 *
 * @param searches - Every search.
 * @returns Two sentences.
 */
function howSearched(searches: ReadonlyArray<SearchRecord>): string {
  const unreduced = searches.filter((record) => !record.measures.reduced);
  const warned = searches.filter((r) => r.measures.warnings.length > 0);
  return [
    unreduced.length === 0
      ? "Partial order reduction was on in every search."
      : `Partial order reduction was OFF in ${named(unreduced)}.`,
    warned.length === 0
      ? "No search warned of anything unexpected."
      : `pan WARNED in ${named(warned)}: the log gives each warning.`,
  ].join(" ");
}

/**
 * Each configuration's search, in full.
 *
 * @param searches - Every search.
 * @returns The paragraph, or nothing when no configuration was searched.
 */
export function searchesInFull(searches: ReadonlyArray<SearchRecord>): string {
  const runs = eachConfiguration(searches);
  if (runs.length === 0) {
    return "";
  }
  const each = runs.map(
    (record) => `${record.model} (${record.run}): ${figures(record)}`,
  );
  return `The searches: ${each.join("; ")}. ${howSearched(searches)}`;
}

/**
 * The largest configuration's search alone: what a summary near its word
 * limit keeps.
 *
 * @param searches - Every search.
 * @returns The paragraph, or nothing when no configuration was searched.
 */
export function searchesInBrief(searches: ReadonlyArray<SearchRecord>): string {
  const largest = eachConfiguration(searches).reduce<SearchRecord | null>(
    (most, record) =>
      most === null || record.measures.states > most.measures.states
        ? record
        : most,
    null,
  );
  if (largest === null) {
    return "";
  }
  return (
    `The largest search: ${largest.model} (${largest.run}): ` +
    `${figures(largest)}; the log gives every search. ` +
    howSearched(searches)
  );
}

/**
 * The mutants, in brief. The sentences say whether each rule switched
 * off broke what it guards. They also say how many properties no mutant
 * checks yet.
 *
 * @param outcomes - Every property's outcome.
 * @param searches - Every search.
 * @returns The sentences, or nothing when no mutant was checked.
 */
export function mutantsInBrief(
  outcomes: ReadonlyArray<Outcome>,
  searches: ReadonlyArray<SearchRecord>,
): string {
  const ofMutants = outcomes.filter((outcome) => outcome.mutant === true);
  if (ofMutants.length === 0) {
    return "";
  }
  const broken = ofMutants.filter((o) => o.kind === "mutantFails").length;
  const rules = new Set(ofMutants.map((o) => `${o.model}/${o.run}`)).size;
  const most = Math.max(
    0,
    ...searches.filter((r) => r.mutant).map((r) => r.measures.states),
  );
  const guarded = new Set(ofMutants.map((o) => `${o.model}/${o.property}`));
  const unguarded = new Set(
    outcomes
      .filter((o) => o.mutant !== true)
      .map((o) => `${o.model}/${o.property}`)
      .filter((property) => !guarded.has(property)),
  ).size;
  const opening =
    rules === 1
      ? "The one design rule checked"
      : `Each of the ${rules} design rules`;
  const result =
    broken === ofMutants.length
      ? `${opening}, switched off, broke what it guards: ` +
        `${count(broken, "property", "properties")} failed, as ` +
        `${broken === 1 ? "it" : "they"} must, in searches of at most ` +
        `${most.toLocaleString("en-US")} states.`
      : `With ${count(rules, "design rule", "design rules")} switched ` +
        `off, ${broken} of the ${ofMutants.length} properties they guard ` +
        "failed, as they must; the others are named above.";
  const without =
    unguarded === 0
      ? ""
      : ` No mutant checks ${count(unguarded, "property", "properties")} ` +
        `yet: no rule guarding ${unguarded === 1 ? "it" : "them"} can be ` +
        "switched off.";
  return `${result}${without}`;
}

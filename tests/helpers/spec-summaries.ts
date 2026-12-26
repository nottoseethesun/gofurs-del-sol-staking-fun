/**
 * Test helper: sample outcomes and run facts for the tests of the
 * summary of `npm run spec` (`scripts/spec/summary.ts`), and the plain
 * words the summary has for a property.
 *
 * @module
 */
import assert from "node:assert/strict";
import {
  summaryOf,
  type Outcome,
  type RunFacts,
} from "../../scripts/spec/summary.ts";

/** When and how a sample run ended. */
export const FACTS: RunFacts = {
  ended: new Date("2026-12-25T21:40:00Z"),
  seconds: 593,
  budgetMb: 32 * 1024,
  stopped: false,
};

/** How every summary of {@link FACTS} begins, before its counts. */
export const OPENING = "SPIN run of 2026-12-25T21:40Z: ";

/** How a summary's first sentence ends, for {@link FACTS}. */
export const CLOSING = "in 10 min, each search within 32 GB of RAM.";

/** The summary's last paragraph. */
export const TAIL = "Details: spec/README.md.";

/**
 * An outcome in the cache model's current design.
 *
 * @param property - The property.
 * @param kind - How its checks ended.
 * @param extra - What differs: its model, configuration, trail or why.
 * @returns The outcome.
 */
export function made(
  property: string,
  kind: Outcome["kind"],
  extra: Partial<Outcome> = {},
): Outcome {
  return { model: "cache", run: "current design", property, kind, ...extra };
}

/**
 * The plain words a table has for a property.
 *
 * @param table - What holds, or the races, by property.
 * @param property - The property.
 * @returns Its words.
 */
export function wordsOf(
  table: Readonly<Record<string, string>>,
  property: string,
): string {
  const found = table[property];
  assert.ok(found !== undefined, `no words for ${property}`);
  return found;
}

/**
 * A summary as one text.
 *
 * @param outcomes - The outcomes.
 * @param facts - The run's facts.
 * @returns Its paragraphs, joined.
 */
export function summaryText(
  outcomes: ReadonlyArray<Outcome>,
  facts: RunFacts = FACTS,
): string {
  return summaryOf(outcomes, facts).join(" ");
}

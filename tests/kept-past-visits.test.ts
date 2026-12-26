/**
 * Tests that the app, handed what a browser kept of the chain's past,
 * asks only for what that lacks, and still ends with the whole past.
 *
 * The other tests of the kept past each set up one case by hand
 * (`pool-history-kept.test.ts`, `wallet-history-kept.test.ts`,
 * `service-kept.test.ts`). Here chance sets them up, one after another
 * and together: a page visits the app many times, over a chain that
 * goes on between the visits, through endpoints that do not agree on
 * everything (`helpers/kept-chain.ts`). Each visit is compared with
 * the truth: what the app tells, what the browser keeps, and what was
 * asked for (`helpers/kept-visits.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CASES, noneMet, visitsOf } from "./helpers/kept-visits.ts";

/** How many stories chance tells. */
const STORIES = 25;

/** How many visits each story has. */
const VISITS = 40;

/** How often each case must have been met, over all the stories. */
const OFTEN = 10;

describe("the past, read at one visit after another", () => {
  test("is whole at each visit, kept as far as it is final, and asked for only where it is new", async () => {
    const met = noneMet();
    for (let seed = 1; seed <= STORIES; seed += 1) {
      await visitsOf(seed, VISITS, met);
    }
    for (const each of CASES) {
      assert.ok(met[each] >= OFTEN, `${each}: met ${met[each]} times`);
    }
  });
});

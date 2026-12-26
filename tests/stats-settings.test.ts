/**
 * Tests for the Stats section's settings (`loadStatsSettings` in
 * `lib/config/staking-settings.ts`), from `stats.json`.
 * `tests/staking-settings.test.ts` covers the module's other loader,
 * for the staking pool.
 *
 * The loader reads the shipped defaults, then a file of the test's
 * own, then one override at a time on top of the shipped defaults. A
 * wrong value is refused with a message that names the file and the
 * key. This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadStatsSettings } from "../lib/config/staking-settings.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
  type WholeBounds,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** A whole `stats.json` of the tests' own; no value is the shipped one. */
const STATS_FILE = {
  cacheSeconds: 10,
  heatmap: { top: 400, neighbors: 5 },
  topStakers: 25,
  stakerList: 500,
  lockupBucketDays: [30],
};

/** `stats.json`'s whole numbers, each with the least and the most it may be. */
const STATS_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["cacheSeconds", 10, 86_400],
  ["heatmap.top", 10, 400],
  ["heatmap.neighbors", 5, 200],
  ["topStakers", 3, 25],
  ["stakerList", 10, 500],
];

/**
 * Reads why `stats.json` is refused with one override on the shipped
 * file.
 *
 * @param override - The override.
 * @returns The refusal.
 */
function statsRefusal(override: unknown): string {
  return refusalOf(() => loadStatsSettings(overriding("stats.json", override)));
}

describe("loadStatsSettings", () => {
  test("ships the figures kept for 5 minutes, and four lock-up groups", () => {
    assert.deepEqual(loadStatsSettings(shipped), {
      cacheMs: 300_000,
      heatmap: { top: 100, neighbors: 50 },
      topStakers: 10,
      stakerList: 100,
      lockupBucketDays: [90, 180, 365, 730],
    });
  });

  test("turns the time the figures are kept, given in seconds, into milliseconds", () => {
    assert.deepEqual(loadStatsSettings(onlyFile("stats.json", STATS_FILE)), {
      cacheMs: 10_000,
      heatmap: { top: 400, neighbors: 5 },
      topStakers: 25,
      stakerList: 500,
      lockupBucketDays: [30],
    });
  });

  test("an override changes one value inside the heat maps, and leaves the rest as shipped", () => {
    const read = overriding("stats.json", { heatmap: { neighbors: 20 } });
    assert.deepEqual(loadStatsSettings(read), {
      ...loadStatsSettings(shipped),
      heatmap: { top: 100, neighbors: 20 },
    });
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("stats.json", STATS_BOUNDS, loadStatsSettings);
  });

  test("an override's lock-up groups replace the shipped ones whole, from one group to eight", () => {
    const eight = [1, 2, 3, 5, 8, 13, 21, 100_000];
    for (const lockupBucketDays of [[1], [30, 60], eight]) {
      const read = overriding("stats.json", { lockupBucketDays });
      assert.deepEqual(
        loadStatsSettings(read).lockupBucketDays,
        lockupBucketDays,
      );
    }
  });

  test("refuses lock-up groups that do not rise, naming the group and the one before it", () => {
    assert.equal(
      statsRefusal({ lockupBucketDays: [90, 30] }),
      'config stats.json: "lockupBucketDays[1]" must be more than lockupBucketDays[0] (90)',
    );
    assert.equal(
      statsRefusal({ lockupBucketDays: [30, 90, 60, 120] }),
      'config stats.json: "lockupBucketDays[2]" must be more than lockupBucketDays[1] (90)',
    );
  });

  test("refuses no lock-up group, more than eight, a group given twice, and one out of 1 to 100000 days", () => {
    assert.equal(
      statsRefusal({ lockupBucketDays: [] }),
      'config stats.json: "lockupBucketDays" holds 0 entries; from 1 to 8 are allowed',
    );
    assert.equal(
      statsRefusal({ lockupBucketDays: [1, 2, 3, 4, 5, 6, 7, 8, 9] }),
      'config stats.json: "lockupBucketDays" holds 9 entries; from 1 to 8 are allowed',
    );
    assert.equal(
      statsRefusal({ lockupBucketDays: [30, 90, 30] }),
      'config stats.json: "lockupBucketDays[2]" repeats lockupBucketDays[0]: 30',
    );
    for (const days of [0, 100_001, 1.5, "90"]) {
      assert.equal(
        statsRefusal({ lockupBucketDays: [days] }),
        'config stats.json: "lockupBucketDays[0]" must be a whole number from 1 to 100000',
      );
    }
    assert.equal(
      statsRefusal({ lockupBucketDays: 90 }),
      'config stats.json: "lockupBucketDays" must be an array',
    );
  });

  test("refuses a key it does not take, at the file's top and inside the heat maps", () => {
    assert.equal(
      statsRefusal({ stray: 1 }),
      "config stats.json: the file has a key it does not take: stray",
    );
    assert.equal(
      statsRefusal({ heatmap: { stray: 1 } }),
      'config stats.json: "heatmap" has a key it does not take: stray',
    );
    assert.equal(
      statsRefusal({ heatmap: 100 }),
      'config stats.json: "heatmap" must be an object',
    );
  });

  test("refuses a file that lacks a key, inside the heat maps too", () => {
    const refusal = (file: unknown): string =>
      refusalOf(() => loadStatsSettings(onlyFile("stats.json", file)));
    const { topStakers: _left, ...lacking } = STATS_FILE;
    assert.equal(
      refusal(lacking),
      'config stats.json: "topStakers" is missing',
    );
    assert.equal(
      refusal({ ...STATS_FILE, heatmap: { top: 400 } }),
      'config stats.json: "heatmap.neighbors" is missing',
    );
  });

  test("passes over keys that start with _, inside the heat maps too", () => {
    const read = overriding("stats.json", {
      _note: "a smaller map, for a small screen",
      heatmap: { _top: 0, top: 40 },
    });
    assert.deepEqual(loadStatsSettings(read).heatmap, {
      top: 40,
      neighbors: 50,
    });
  });
});

/**
 * Tests of the words of two parts of the page's menus: how often the
 * USD prices are updated (`app/staking/ui/price-updates.ts`), and what
 * a check for updates found (`app/staking/ui/help-dialogs.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { updateWords } from "../app/staking/ui/help-dialogs.ts";
import { choiceLabel, everyText } from "../app/staking/ui/price-updates.ts";

/** The page of the latest release, which these words do not name. */
const PAGE = "https://pages.example/latest";

describe("how often the USD prices are updated", () => {
  test("is named in the menu in minutes, and in hours once it is whole hours", () => {
    assert.deepEqual([1, 5, 10, 60, 90, 120].map(choiceLabel), [
      "1 Minute",
      "5 Minutes",
      "10 Minutes",
      "Hourly",
      "90 Minutes",
      "2 Hours",
    ]);
  });

  test("is said in a sentence the same way", () => {
    assert.deepEqual([1, 5, 60, 90, 120].map(everyText), [
      "every minute",
      "every 5 minutes",
      "every hour",
      "every 90 minutes",
      "every 2 hours",
    ]);
  });
});

describe("what a check for updates found", () => {
  test("is a newer version, and the one that runs", () => {
    assert.equal(
      updateWords({
        running: "1.2.0",
        latest: "1.3.0",
        newer: true,
        page: PAGE,
      }),
      "Update available: 1.3.0. You are running 1.2.0.",
    );
  });

  test("is that the app is up to date: on the latest version, ahead of it, or with none released yet", () => {
    const words = (running: string, latest: string | null): string =>
      updateWords({ running, latest, newer: false, page: PAGE });
    assert.equal(
      words("1.2.0", "1.2.0"),
      "Up to date: 1.2.0 is the latest version.",
    );
    assert.equal(
      words("1.3.0", "1.2.0"),
      "Up to date: you are running 1.3.0, and the latest release is 1.2.0.",
    );
    assert.equal(
      words("0.1.0", null),
      "Up to date: no version has been released yet. You are running 0.1.0.",
    );
  });
});

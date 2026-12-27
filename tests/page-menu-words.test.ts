/**
 * Tests of the words of two parts of the app's menus: how often the
 * USD prices are updated (`app/staking/ui/price-updates.ts`), and what
 * a check for updates found (`app/staking/ui/updates-dialog.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { choiceLabel, everyText } from "../app/staking/ui/price-updates.ts";
import {
  runsOnOwnComputer,
  updateWords,
} from "../app/staking/ui/updates-dialog.ts";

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
      updateWords({ running: "1.2.0", latest: "1.3.0", newer: true }),
      "Update available: 1.3.0. You are running 1.2.0.",
    );
  });

  test("is that the app is up to date: on the latest version, ahead of it, or with none released yet", () => {
    const words = (running: string, latest: string | null): string =>
      updateWords({ running, latest, newer: false });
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

describe("the steps to install an update", () => {
  test("are for a copy on the person's own computer, and not for one that someone hosts", () => {
    for (const own of ["127.0.0.1", "localhost", "[::1]"]) {
      assert.equal(runsOnOwnComputer(own), true, own);
    }
    for (const hosted of [
      "staking.example",
      "localhost.example",
      "192.0.2.7",
      "",
    ]) {
      assert.equal(runsOnOwnComputer(hosted), false, hosted);
    }
  });
});

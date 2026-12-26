/**
 * Tests for the settings of the app's two logs
 * (`lib/config/log-settings.ts`), from `logging.json`: their names, how
 * large each may grow, and whether the log is kept in a file at all.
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
import { loadLogSettings } from "../lib/config/log-settings.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** A whole `logging.json` of the tests' own; no value is the shipped one. */
const LOGGING_FILE = {
  enabled: false,
  file: "trial.txt",
  errorFile: "trial-errors.txt",
  maxMegabytes: 2,
};

/**
 * Reads why `logging.json` is refused with one override on the shipped
 * file.
 *
 * @param override - The override.
 * @returns The refusal.
 */
function refusal(override: unknown): string {
  return refusalOf(() => loadLogSettings(overriding("logging.json", override)));
}

describe("loadLogSettings", () => {
  test("ships a log that is on, and the error log beside it, of 5 MB each at most", () => {
    assert.deepEqual(loadLogSettings(shipped), {
      enabled: true,
      file: "gofurs-del-sol-staking-fun.log",
      errorFile: "error.log",
      maxBytes: 5 * 1_024 * 1_024,
    });
  });

  test("reads every value from the file", () => {
    assert.deepEqual(loadLogSettings(onlyFile("logging.json", LOGGING_FILE)), {
      enabled: false,
      file: "trial.txt",
      errorFile: "trial-errors.txt",
      maxBytes: 2_097_152,
    });
  });

  test("takes an override of one value, and keeps the others", () => {
    const settings = loadLogSettings(
      overriding("logging.json", { enabled: false }),
    );
    assert.equal(settings.enabled, false);
    assert.equal(settings.errorFile, "error.log");
  });

  test("holds the size to its bounds", () => {
    assertWholeBounds(
      "logging.json",
      [["maxMegabytes", 1, 1_024]],
      loadLogSettings,
    );
  });

  test("refuses a name that is a path, is hidden, or is no name at all", () => {
    for (const key of ["file", "errorFile"]) {
      for (const name of [
        "logs/app.log",
        "../app.log",
        String.raw`C:\app.log`,
        ".hidden",
        "a name.log",
        "",
      ]) {
        assert.ok(
          refusal({ [key]: name }).startsWith(
            `config logging.json: "${key}" must be a file's name`,
          ),
          JSON.stringify(name),
        );
      }
    }
  });

  test("refuses one name for both logs, also in other letters' case", () => {
    assert.equal(
      refusal({ file: "Error.LOG" }),
      'config logging.json: "errorFile" must differ from "file": both are ' +
        '"error.log"',
    );
  });

  test("refuses a key it does not know, so a slip in a name is not passed over", () => {
    assert.match(refusal({ errorfile: "x.log" }), /^config logging\.json: /);
  });
});

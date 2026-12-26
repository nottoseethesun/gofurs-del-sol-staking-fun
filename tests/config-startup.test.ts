/**
 * Tests for loading settings at startup (`lib/config/startup.ts`). A
 * bad config file is the operator's to fix, so it is reported as one
 * plain line that names the file, and no stack trace. Any other error
 * is a bug, and comes through.
 *
 * By default the line goes to standard error. That is read from a
 * process of its own, so no test replaces `console.error`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError } from "../lib/config/load.ts";
import { loadSettingsOrReport } from "../lib/config/startup.ts";
import { runScript, withoutTimes } from "./helpers/base-run-script.ts";

/**
 * The `staking` log category's colors, as the escape a terminal reads:
 * mint green text, #88E5A2, on near-black purple, #12061F.
 */
const MINT_GREEN_ON_NIGHT_PURPLE = "\x1b[38;2;136;229;162;48;2;18;6;31m";

/** The escape that ends every color. */
const RESET = "\x1b[0m";

test("returns the settings when they load, and reports nothing", () => {
  const lines: Array<string> = [];
  const settings = { port: 5050 };
  assert.equal(
    loadSettingsOrReport(
      "staking",
      () => settings,
      (line) => lines.push(line),
    ),
    settings,
  );
  assert.deepEqual(lines, []);
});

test("reports a config error as one line under the program's tag, and returns null", () => {
  const lines: Array<string> = [];
  const settings = loadSettingsOrReport(
    "staking",
    () => {
      throw new ConfigError(
        'config rpc.json: "failover.ratePercentage" must be a whole number from 1 to 100',
      );
    },
    (line) => lines.push(line),
  );
  assert.equal(settings, null);
  assert.deepEqual(lines, [
    '[staking] config rpc.json: "failover.ratePercentage" must be a whole number from 1 to 100',
  ]);
});

test("lets any other error through, and reports nothing", () => {
  const lines: Array<string> = [];
  const bug = new TypeError("a bug");
  assert.throws(
    () =>
      loadSettingsOrReport(
        "staking",
        () => {
          throw bug;
        },
        (line) => lines.push(line),
      ),
    (error: unknown) => error === bug,
  );
  assert.deepEqual(lines, []);
});

test("by default, reports to standard error, after the time, in the tag's colors", () => {
  const run = runScript([
    'import { ConfigError } from "./lib/config/load.ts";',
    'import { loadSettingsOrReport } from "./lib/config/startup.ts";',
    "const refuse = (message) => () => {",
    "  throw new ConfigError(message);",
    "};",
    'const missing = "config/defaults/spin.json is missing";',
    'const first = loadSettingsOrReport("staking", refuse(missing));',
    'const second = loadSettingsOrReport("spec", refuse(missing));',
    "console.log(`${String(first)} ${String(second)}`);",
  ]);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "null null\n");
  assert.equal(
    withoutTimes(run.stderr),
    `${MINT_GREEN_ON_NIGHT_PURPLE}<time> [staking] ` +
      `config/defaults/spin.json is missing${RESET}\n` +
      "<time> [spec] config/defaults/spin.json is missing\n",
  );
});

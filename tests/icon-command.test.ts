/**
 * Tests of the command that makes the app's desktop icon
 * (`scripts/desktop-icon/cli.ts`): by hand in a checkout
 * (`npm run desktop-icon`), and as the last step of an install
 * (`--install`). An install makes one only when it is a global one, and
 * never fails for want of an icon.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { IconError, type MadeIcon } from "../lib/desktop-icon/make-icon.ts";
import { buildCommand } from "../scripts/desktop-icon/cli.ts";
import {
  onOneLine,
  runCommand,
  type CommandRun,
} from "./helpers/scripts-command.ts";

/** One run of the command, and what it did. */
interface IconRun extends CommandRun {
  /** For each icon asked for, whether it was the installed app's. */
  readonly asked: ReadonlyArray<boolean>;
  /** The lines written. */
  readonly lines: ReadonlyArray<string>;
}

/** What making the icon gives, unless a test says otherwise. */
const MADE: MadeIcon = {
  files: ["/desk/A.desktop", "/menu/A.desktop"],
  noMenu: null,
};

/**
 * Runs the command.
 *
 * @param args - Its arguments.
 * @param globalInstall - Whether npm installs a global package.
 * @param made - What is made, or why nothing can be.
 * @returns What it did.
 */
async function run(
  args: ReadonlyArray<string>,
  globalInstall = false,
  made: MadeIcon | Error = MADE,
): Promise<IconRun> {
  const asked: Array<boolean> = [];
  const lines: Array<string> = [];
  const command = buildCommand({
    globalInstall,
    makeIcon: async (installed) => {
      asked.push(installed);
      return made instanceof Error
        ? Promise.reject(made)
        : Promise.resolve(made);
    },
    log: (line) => {
      lines.push(line);
    },
  });
  return { ...(await runCommand(command, args)), asked, lines };
}

describe("the command that makes the icon", () => {
  test("makes a checkout's when it is run by hand, and says where each file is", async () => {
    const { asked, lines, exitCode } = await run([]);
    assert.deepEqual(asked, [false]);
    assert.deepEqual(lines, [
      "[icon] /desk/A.desktop",
      "[icon] /menu/A.desktop",
    ]);
    assert.equal(exitCode, null);
  });

  test("makes the installed app's in a global install", async () => {
    const { asked, lines } = await run(["--install"], true);
    assert.deepEqual(asked, [true]);
    assert.equal(lines.length, 2);
  });

  test("makes none in any other install, and says how to get one", async () => {
    const { asked, lines } = await run(["--install"], false);
    assert.deepEqual(asked, []);
    assert.deepEqual(lines, [
      "[icon] no desktop icon is made for this copy of the app: npm run " +
        "desktop-icon makes one",
    ]);
  });

  test("says so when the applications menu alone could not have it, and ends well", async () => {
    const { lines, exitCode } = await run([], false, {
      files: ["/desk/A.desktop"],
      noMenu: "/menu cannot be written.",
    });
    assert.deepEqual(lines, [
      "[icon] /desk/A.desktop",
      "[icon] the applications menu has none: /menu cannot be written.",
    ]);
    assert.equal(exitCode, null);
  });

  test("lets an install go on when no icon can be made, whatever the reason, and says it", async () => {
    for (const refusal of [
      new IconError("this account has no desktop folder."),
      new TypeError("a mistake of the app's own"),
    ]) {
      const { lines } = await run(["--install"], true, refusal);
      assert.deepEqual(lines, [
        `[icon] no desktop icon was made: ${refusal.message}`,
      ]);
    }
  });

  test("fails with the reason when it is run by hand", async () => {
    const refusal = new IconError("this account has no desktop folder.");
    await assert.rejects(run([], false, refusal), refusal);
  });

  test("refuses an option it does not know, and makes nothing", async () => {
    const { asked, exitCode, stderr } = await run(["--desktop"]);
    assert.deepEqual(asked, []);
    assert.equal(exitCode, 1);
    assert.match(stderr, /unknown option '--desktop'/);
  });

  test("says in its help how it is run, and how it ends", async () => {
    const { stdout, exitCode } = await run(["--help"]);
    const help = onOneLine(stdout);
    assert.equal(exitCode, 0);
    assert.ok(help.includes("npm run desktop-icon"));
    assert.ok(help.includes("exits with 1"));
    assert.ok(help.includes("applications menu"));
  });
});

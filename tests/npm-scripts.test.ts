/**
 * Tests that hold `package.json`'s scripts to the project's rules for
 * them (docs/claude/CLAUDE-BEST-PRACTICES.md, "Dependencies & Tooling",
 * and CLAUDE.md): a script that no longer fits on a line moves into a
 * file, and each script has its row in `docs/project-commands.md`.
 *
 * How a script starts its program is held in
 * `one-process-commands.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { npmScripts, repositoryText } from "./helpers/scripts-repository.ts";

/** The most characters a script may have. */
const LONGEST = 100;

/** A row of the table "Every Script": the script's name, in backticks. */
const ROW = /^\| `([^`]+)` +\| (?:Run|The|Lint|Format|Tests|Audits|Other)/gm;

/**
 * Reads which scripts have a row in the documents' table of them.
 *
 * @returns The names, in the table's order.
 */
function described(): Array<string> {
  const text = repositoryText("docs/project-commands.md");
  const [, after = ""] = text.split("\n## Every Script\n");
  const [table = ""] = after.split("\n## ");
  return [...table.matchAll(ROW)].map(([, name = ""]) => name);
}

describe("the scripts of package.json", () => {
  test("are each short enough to be read at a glance", () => {
    const tooLong = Object.entries(npmScripts())
      .filter(([, line]) => line.length > LONGEST)
      .map(([name, line]) => `${name}: ${line.length} characters`);
    assert.deepEqual(tooLong, []);
  });

  test("each have a row in docs/project-commands.md, and no row names another", () => {
    assert.deepEqual(described().sort(), Object.keys(npmScripts()).sort());
  });
});

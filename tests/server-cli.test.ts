/**
 * Tests of the command that starts the app
 * (`app/staking/server/cli.ts`): its options as a person types them,
 * what it says of a wrong one, its version, and its help.
 *
 * Nothing is started. Each argument list is parsed by a fresh command
 * that throws where it would exit, and that writes into the test.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CommanderError } from "commander";
import { buildCommand, type StartOptions } from "../app/staking/server/cli.ts";

/** What parsing one argument list gave. */
interface Parsed {
  /** The options; `null` when the command stopped instead. */
  readonly options: StartOptions | null;
  /** What was written to standard output. */
  readonly out: string;
  /** What was written to standard error. */
  readonly err: string;
  /** Why the command stopped, as commander names it; `null` when not. */
  readonly code: string | null;
  /** The exit code the command would end with; `null` when not. */
  readonly exitCode: number | null;
}

/**
 * Parses one argument list, as the app parses its own.
 *
 * @param args - The arguments after the command's name.
 * @returns The options, or why the command stopped, and what it wrote.
 */
function parse(args: ReadonlyArray<string>): Parsed {
  let out = "";
  let err = "";
  const command = buildCommand("9.8.7")
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        out += text;
      },
      writeErr: (text) => {
        err += text;
      },
    });
  try {
    command.parse(["node", "gofurs-del-sol-staking-fun", ...args]);
  } catch (error) {
    if (!(error instanceof CommanderError)) {
      throw error;
    }
    return {
      options: null,
      out,
      err,
      code: error.code,
      exitCode: error.exitCode,
    };
  }
  const options = command.opts<StartOptions>();
  return { options, out, err, code: null, exitCode: null };
}

/**
 * Puts text on one line, as a terminal of any width would show its
 * words.
 *
 * @param text - Text that may be wrapped.
 * @returns The text, with each run of white space as one space.
 */
function onOneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

describe("the start command's options", () => {
  test("with none, nothing is set, so the settings decide", () => {
    const parsed = parse([]);
    assert.deepEqual(parsed.options, {});
    assert.equal(parsed.out, "");
    assert.equal(parsed.err, "");
  });

  test("--port takes a port from 1024 to 65535, as a number", () => {
    assert.deepEqual(parse(["--port", "5050"]).options, { port: 5050 });
    assert.deepEqual(parse(["--port=6000"]).options, { port: 6000 });
    assert.deepEqual(parse(["--port", "1024"]).options, { port: 1024 });
    assert.deepEqual(parse(["--port", "65535"]).options, { port: 65_535 });
  });

  test("--port refuses anything else, and says what a port is", () => {
    for (const value of ["80", "1023", "65536", "0", "5050.5", "abc", ""]) {
      const parsed = parse(["--port", value]);
      assert.equal(parsed.options, null, value);
      assert.equal(parsed.code, "commander.invalidArgument", value);
      assert.equal(parsed.exitCode, 1, value);
      assert.equal(parsed.out, "", value);
      assert.match(
        parsed.err,
        /^error: option '--port <number>' argument '.*' is invalid\. a port is a number from 1024 to 65535\n$/,
        value,
      );
    }
  });

  test("--port with no value says that its value is missing", () => {
    const parsed = parse(["--port"]);
    assert.equal(parsed.code, "commander.optionMissingArgument");
    assert.equal(parsed.exitCode, 1);
    assert.equal(
      parsed.err,
      "error: option '--port <number>' argument missing\n",
    );
  });

  test("--overrides names a folder, kept as it was typed", () => {
    assert.deepEqual(parse(["--overrides", "/home/me/settings"]).options, {
      overrides: "/home/me/settings",
    });
    assert.deepEqual(parse(["--overrides", "my settings"]).options, {
      overrides: "my settings",
    });
  });

  test("both options may be given together, in either order", () => {
    const expected = { port: 5050, overrides: "mine" };
    assert.deepEqual(
      parse(["--port", "5050", "--overrides", "mine"]).options,
      expected,
    );
    assert.deepEqual(
      parse(["--overrides", "mine", "--port", "5050"]).options,
      expected,
    );
  });

  test("an option the command does not have is refused, with the nearest one named", () => {
    const parsed = parse(["--prot", "5050"]);
    assert.equal(parsed.options, null);
    assert.equal(parsed.code, "commander.unknownOption");
    assert.equal(parsed.exitCode, 1);
    assert.equal(
      parsed.err,
      "error: unknown option '--prot'\n(Did you mean --port?)\n",
    );
  });

  test("a word that is no option is refused", () => {
    const parsed = parse(["now"]);
    assert.equal(parsed.options, null);
    assert.equal(parsed.code, "commander.excessArguments");
    assert.equal(parsed.exitCode, 1);
    assert.match(parsed.err, /^error: too many arguments\./);
  });

  test("each command is fresh: one parse leaves nothing for the next", () => {
    assert.deepEqual(parse(["--port", "5050"]).options, { port: 5050 });
    assert.deepEqual(parse([]).options, {});
  });
});

describe("the start command's version and help", () => {
  test("--version prints the version it was built with, and stops", () => {
    for (const flag of ["--version", "-V"]) {
      const parsed = parse([flag]);
      assert.equal(parsed.out, "9.8.7\n", flag);
      assert.equal(parsed.err, "", flag);
      assert.equal(parsed.code, "commander.version", flag);
      assert.equal(parsed.exitCode, 0, flag);
    }
  });

  test("--help names the command, what it does, and each option", () => {
    for (const flag of ["--help", "-h"]) {
      const parsed = parse([flag]);
      assert.equal(parsed.code, "commander.helpDisplayed", flag);
      assert.equal(parsed.exitCode, 0, flag);
      assert.equal(parsed.err, "", flag);
      const help = onOneLine(parsed.out);
      const said = [
        "Usage: gofurs-del-sol-staking-fun [options]",
        "Gofurs del Sol Staking: stake GOFURS, claim rewards and unstake, from a page served by this computer.",
        "--port <number> listen on this port",
        "--overrides <folder> read setting overrides from this folder",
        "-V, --version",
        "-h, --help",
      ];
      for (const words of said) {
        assert.ok(help.includes(words), `${flag}: ${words}`);
      }
    }
  });

  test("--help says that the app listens on this computer only, how to stop it, and how to change a setting", () => {
    const help = onOneLine(parse(["--help"]).out);
    const said = [
      "Starts the app on this computer and prints the address to open in your browser.",
      "The app listens on this computer only; no other machine can reach it.",
      "Ctrl+C stops it.",
      "Settings come from the app's config/defaults/ folder.",
      "name the folder with --overrides",
      "gofurs-del-sol-staking-fun --port 5050",
      "gofurs-del-sol-staking-fun --overrides ~/gofurs-settings",
    ];
    for (const words of said) {
      assert.ok(help.includes(words), words);
    }
  });
});

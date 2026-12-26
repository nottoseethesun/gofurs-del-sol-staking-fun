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

  test("--data names a folder, kept as it was typed", () => {
    assert.deepEqual(parse(["--data", "/home/me/data"]).options, {
      data: "/home/me/data",
    });
    assert.deepEqual(parse(["--data=my data"]).options, { data: "my data" });
  });

  test("--overrides and --data with no folder say that it is missing", () => {
    for (const option of ["overrides", "data"]) {
      const parsed = parse([`--${option}`]);
      assert.equal(parsed.code, "commander.optionMissingArgument", option);
      assert.equal(
        parsed.err,
        `error: option '--${option} <folder>' argument missing\n`,
      );
    }
  });

  test("--open asks for the page to be opened, and takes no value", () => {
    assert.deepEqual(parse(["--open"]).options, { open: true });
    assert.equal(parse(["--open", "now"]).code, "commander.excessArguments");
  });

  test("--log-file names a file, kept as it was typed, or asks for the usual one", () => {
    assert.deepEqual(parse(["--log-file", "/home/me/gofurs.log"]).options, {
      logFile: "/home/me/gofurs.log",
    });
    assert.deepEqual(parse(["--log-file=my log"]).options, {
      logFile: "my log",
    });
    assert.deepEqual(parse(["--log-file"]).options, { logFile: true });
    assert.deepEqual(parse(["--log-file", "--open"]).options, {
      logFile: true,
      open: true,
    });
  });

  test("--delete-pre-existing-log-file and --verbose are asked for by name", () => {
    assert.deepEqual(parse(["--delete-pre-existing-log-file"]).options, {
      deletePreExistingLogFile: true,
    });
    for (const flag of ["--verbose", "-v"]) {
      assert.deepEqual(parse([flag]).options, { verbose: true }, flag);
    }
  });

  test("the options may be given together, in any order", () => {
    const expected = { port: 5050, overrides: "mine", data: "kept" };
    assert.deepEqual(
      parse(["--port", "5050", "--overrides", "mine", "--data", "kept"])
        .options,
      expected,
    );
    assert.deepEqual(
      parse(["--data", "kept", "--overrides", "mine", "--port", "5050"])
        .options,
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
        "Gofurs del Sol Staking Fun: stake GOFURS, claim rewards and unstake, from a page served by this computer.",
        "--open open the page in your default browser",
        "--port <number> listen on this port",
        "--overrides <folder> read setting overrides from this folder",
        "--data <folder> keep all that the app writes in this folder",
        "--log-file [path] keep the log in this file",
        "--delete-pre-existing-log-file delete the log of the earlier runs",
        "-v, --verbose log each small step too, such as a request",
        "-V, --version",
        "-h, --help",
      ];
      for (const words of said) {
        assert.ok(help.includes(words), `${flag}: ${words}`);
      }
    }
  });

  test("--help says that the app listens on this computer only, how to stop it, how to change a setting, and where what is set in the app is kept", () => {
    const help = onOneLine(parse(["--help"]).out);
    const said = [
      "Starts the app on this computer and prints the address to open in your browser.",
      "The app listens on this computer only; no other machine can reach it.",
      "Ctrl+C, or closing its window, stops it.",
      "Settings come from the app's config/defaults/ folder.",
      "name the folder with --overrides",
      "gofurs-del-sol-staking-fun --port 5050",
      "gofurs-del-sol-staking-fun --overrides ~/gofurs-settings",
      "What you set in the app's own Settings menu is kept in a folder of your account's, in the file settings.json.",
      "It can hold your key to an rpc service, so only your account may read it.",
      "--data names another folder, which then also has the logs, in logs.",
      "A copy that has a folder and a port of its own can run beside another.",
      "gofurs-del-sol-staking-fun --data ~/gofurs-data --port 5050",
    ];
    for (const words of said) {
      assert.ok(help.includes(words), words);
    }
  });

  test("--help says that one copy runs at a time, that --open opens the page in either case, and what the two logs hold", () => {
    const help = onOneLine(parse(["--help"]).out);
    const said = [
      "One copy of the app runs at a time.",
      "A start that finds one running says so, here and in the log, and ends.",
      "With --open, the page opens by itself in your default browser, whether or not the app runs already.",
      "The icon on your desktop starts the app this way.",
      "What the app writes in its window is also kept in a log file, and the errors alone in a second one, error.log.",
      "The first lines of each start say where both are.",
      "The first file is added to at each start. The second has the errors since the app last started well.",
      "With --delete-pre-existing-log-file, the first is begun anew, once the app runs.",
      "gofurs-del-sol-staking-fun --log-file ~/gofurs.log --verbose",
    ];
    for (const words of said) {
      assert.ok(help.includes(words), words);
    }
  });
});

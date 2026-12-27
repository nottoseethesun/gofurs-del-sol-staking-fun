/**
 * Tests of what `create-desktop-shortcuts` is told for the app's icon
 * (`lib/desktop-icon/shortcut.ts`), on Linux, macOS and Windows. The
 * package writes each word into a file as it is given. So these tests
 * read the words back as the system would: a desktop entry's by the
 * rules of its specification, and those for `sh` by `sh` itself.
 *
 * @module
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, test } from "node:test";
import {
  commandFile,
  execWord,
  linuxShortcut,
  macShortcut,
  shellWord,
  windowsShortcut,
  type DesktopIcon,
} from "../lib/desktop-icon/shortcut.ts";

/** An icon, with a space in each of its paths. */
const ICON: DesktopIcon = {
  name: "Made Up",
  command: ["/opt/my node/node", "/srv/the app/launcher.js", "--open"],
  picture: "/srv/the app/desktop.png",
};

/** Paths with every sign that a desktop entry or a shell acts on. */
const HARD_WORDS: ReadonlyArray<string> = [
  "/plain/path",
  "/a folder/with spaces",
  "/100%/of %f and %%",
  '/a "quoted" folder',
  "/a 'single' quote",
  "/dollar $HOME and ${HOME}",
  "/back`tick`",
  "/back\\slash\\\\twice\\",
  "/semi;colon & more | pipes > out < in",
  "/star * and ? and [a] and ~ and #",
  "/Möbel/ガファー/🐹",
  "--open",
  "",
];

/**
 * Reads the words of an `Exec` line, by the rules of the Desktop Entry
 * Specification: first a backslash's escape in any text value, then the
 * double quotes with a backslash's escape in them, then the doubled
 * percent sign.
 *
 * @param line - The line's words, each in double quotes.
 * @returns The words.
 */
function execWords(line: string): Array<string> {
  const value = line.replace(/\\(.)/g, (_whole, sign: string) => {
    assert.equal(sign, "\\", "no other escape is written");
    return "\\";
  });
  return Array.from(
    value.matchAll(/"((?:[^"\\]|\\["`$\\])*)"(?: |$)/g),
    ([, word = ""]) => {
      assert.doesNotMatch(word.replace(/\\./g, ""), /[`$]/);
      assert.doesNotMatch(word.replaceAll("%%", ""), /%/);
      return word.replace(/\\(.)/g, "$1").replaceAll("%%", "%");
    },
  );
}

describe("a word of a desktop entry's Exec line", () => {
  test("is read back whole, whatever sign a path has", () => {
    for (const word of HARD_WORDS) {
      assert.deepEqual(execWords(execWord(word)), [word]);
    }
  });

  test("is written as the specification has it, for each sign with a meaning", () => {
    assert.equal(execWord("a b"), '"a b"');
    assert.equal(execWord("$"), String.raw`"\\$"`);
    assert.equal(execWord("\\"), String.raw`"\\\\"`);
    assert.equal(execWord('"'), String.raw`"\\""`);
    assert.equal(execWord("`"), String.raw`"\\${"`"}"`);
    assert.equal(execWord("%"), '"%%"');
  });

  test("stands apart from the next: the whole command is read back", () => {
    const { linux } = linuxShortcut(
      { ...ICON, command: ["/my node", ...HARD_WORDS] },
      "/desk",
    );
    assert.deepEqual(execWords(linux?.arguments ?? ""), [
      "/my node",
      ...HARD_WORDS,
    ]);
  });
});

describe("a word for sh", () => {
  test("is read back whole by sh, whatever sign a path has", () => {
    const line = `printf '%s\\n' ${HARD_WORDS.map(shellWord).join(" ")}`;
    assert.equal(
      execFileSync("/bin/sh", ["-c", line], { encoding: "utf8" }),
      `${HARD_WORDS.join("\n")}\n`,
    );
  });

  test("may hold a line break, which sh keeps", () => {
    assert.equal(
      execFileSync("/bin/sh", ["-c", `printf %s ${shellWord("a\nb")}`], {
        encoding: "utf8",
      }),
      "a\nb",
    );
  });
});

describe("what the package is told", () => {
  test("on Linux is an entry that runs the command in a terminal window", () => {
    assert.deepEqual(linuxShortcut(ICON, "/home/a/Desktop"), {
      linux: {
        filePath: "/usr/bin/env",
        arguments: '"/opt/my node/node" "/srv/the app/launcher.js" "--open"',
        outputPath: "/home/a/Desktop",
        name: "Made Up",
        icon: "/srv/the app/desktop.png",
        terminal: true,
      },
    });
  });

  test("on Windows is a shortcut to Node, with each argument in quotes", () => {
    const icon: DesktopIcon = {
      name: "Made Up",
      command: [
        "C:\\Program Files\\nodejs\\node.exe",
        "C:\\Users\\a b\\npm\\launcher.js",
        "--open",
      ],
      picture: "C:\\Users\\a b\\npm\\favicon.ico",
    };
    assert.deepEqual(windowsShortcut(icon, "C:\\Users\\a b\\Desktop"), {
      windows: {
        filePath: "C:\\Program Files\\nodejs\\node.exe",
        arguments: '"C:\\Users\\a b\\npm\\launcher.js" "--open"',
        outputPath: "C:\\Users\\a b\\Desktop",
        name: "Made Up",
        icon: "C:\\Users\\a b\\npm\\favicon.ico",
      },
    });
  });

  test("on macOS is a link to the program file, over one made before", () => {
    assert.deepEqual(macShortcut(ICON, "/data/Made Up.command", "/desk"), {
      osx: {
        filePath: "/data/Made Up.command",
        outputPath: "/desk",
        name: "Made Up",
        overwrite: true,
      },
    });
  });
});

describe("the program file for macOS", () => {
  test("is a shell script that becomes the command", () => {
    assert.equal(
      commandFile(ICON),
      [
        "#!/bin/sh",
        "# Starts Made Up, and opens it in the browser.",
        "# The icon on the desktop leads here, and was made with this file.",
        "exec '/opt/my node/node' '/srv/the app/launcher.js' '--open'",
        "",
      ].join("\n"),
    );
  });

  test("starts the program with its arguments, as sh reads it", () => {
    const text = commandFile({
      ...ICON,
      command: ["/usr/bin/printf", "%s|", "it's", "$HOME", "a b"],
    });
    assert.equal(
      execFileSync("/bin/sh", ["-c", text], { encoding: "utf8" }),
      "it's|$HOME|a b|",
    );
  });
});

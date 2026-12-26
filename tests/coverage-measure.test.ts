/**
 * Tests of the measure of which lines the tests ran
 * (`scripts/test-coverage/measure.ts`).
 *
 * The notes measured here are V8's own. Each test writes a small
 * program into a temp folder, runs it in a process of its own that
 * notes what it runs, and knows by hand which lines that is. The
 * program begins with a comment and an interface, as the project's own
 * files do: what runs has neither, and the line numbers must be the
 * file's all the same.
 *
 * @module
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  folderReader,
  repositoryFiles,
} from "../lib/storage/repository-files.ts";
import { measure } from "../scripts/test-coverage/measure.ts";
import {
  figuresOf,
  type FileFigures,
} from "../scripts/test-coverage/report.ts";
import { tempFolder, type TempFolder } from "./helpers/scripts-temp-folder.ts";

/** The program, by its lines. The number of each is beside it. */
const PROGRAM = [
  /*  1 */ "/**",
  /*  2 */ " * A header, as every file of the project has one.",
  /*  3 */ " */",
  /*  4 */ "interface Shape {",
  /*  5 */ "  readonly size: number;",
  /*  6 */ "}",
  /*  7 */ "",
  /*  8 */ "/** Takes one of two ways. */",
  /*  9 */ "function pick(shape: Shape): number {",
  /* 10 */ "  if (shape.size > 1) {",
  /* 11 */ "    return 2;",
  /* 12 */ "  }",
  /* 13 */ "  return 1;",
  /* 14 */ "}",
  /* 15 */ "",
  /* 16 */ "function other(): number {",
  /* 17 */ "  return 3;",
  /* 18 */ "}",
  /* 19 */ "",
  /* 20 */ 'console.log(process.argv[2] === "other" ? other() : pick({ size: 1 }));',
];

/** What never runs of it, given no argument: one way, and `other`. */
const NEVER_RAN = [11, 12, 16, 17, 18];

/** The repository's root, where `tsx` is found. */
const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));

/** The way Node.js loads the program: through tsx, or by itself. */
type Loader = "tsx" | "node";

let folder: TempFolder;

before(async () => {
  folder = await tempFolder("coverage");
  await folder.write("app/program.ts", PROGRAM.join("\n") + "\n");
  await folder.write("app/unloaded.ts", "export const one = 1;\none;\n");
});

after(async () => {
  await folder.dispose();
});

/**
 * Runs the program, and reads what V8 noted.
 *
 * @param into - The folder for the notes, in the test's own.
 * @param loader - How the program is loaded.
 * @param args - The program's arguments.
 * @returns The notes.
 */
function notesOf(
  into: string,
  loader: Loader,
  args: ReadonlyArray<string> = [],
): ReadonlyArray<string> {
  const run = spawnSync(
    process.execPath,
    [
      ...(loader === "tsx" ? ["--import", "tsx"] : []),
      join(folder.path, "app/program.ts"),
      ...args,
    ],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: { ...process.env, NODE_V8_COVERAGE: join(folder.path, into) },
    },
  );
  assert.equal(run.status, 0, run.stderr);
  const files = repositoryFiles(folder.path);
  return folderReader(folder.path)
    .names(into)
    .map((name) => Buffer.from(files.read(`${into}/${name}`)).toString("utf8"));
}

/**
 * Measures notes.
 *
 * @param notes - The notes.
 * @param counted - The files that are counted.
 * @returns Each file's figures, and how many notes were cut short.
 */
async function figures(
  notes: ReadonlyArray<string>,
  counted: ReadonlyArray<string> = ["app/program.ts"],
): Promise<{
  readonly files: ReadonlyArray<FileFigures>;
  readonly cutShort: number;
}> {
  const files = repositoryFiles(folder.path);
  const { map, cutShort } = await measure(notes, {
    root: folder.path,
    files: counted,
    read: (file) => Buffer.from(files.read(file)).toString("utf8"),
  });
  return { files: figuresOf(map, folder.path).files, cutShort };
}

describe("the lines a program ran", () => {
  test("are the file's own lines, its header and its types among them", async () => {
    const { files, cutShort } = await figures(notesOf("one", "tsx"));
    assert.equal(cutShort, 0);
    assert.deepEqual(
      files.map(({ file, lines, neverRan }) => ({ file, lines, neverRan })),
      [
        {
          file: "app/program.ts",
          lines: { total: PROGRAM.length, ran: PROGRAM.length - 5 },
          neverRan: NEVER_RAN,
        },
      ],
    );
  });

  test("are those of every process together", async () => {
    const { files } = await figures([
      ...notesOf("first", "tsx"),
      ...notesOf("second", "tsx", ["other"]),
    ]);
    assert.deepEqual(files[0]?.neverRan, [11, 12]);
  });

  test("are the same lines, whichever way each process loaded the file", async () => {
    const { files } = await figures([
      ...notesOf("through-tsx", "tsx"),
      ...notesOf("by-node", "node", ["other"]),
    ]);
    assert.deepEqual(files[0]?.neverRan, [11, 12]);
  });
});

test("a file that no process loaded counts, with none of its lines run", async () => {
  const { files } = await figures(notesOf("unloaded", "tsx"), [
    "app/program.ts",
    "app/unloaded.ts",
  ]);
  const unloaded = files.find(({ file }) => file === "app/unloaded.ts");
  assert.deepEqual(unloaded?.lines, { total: 2, ran: 0 });
  assert.deepEqual(unloaded?.neverRan, [1, 2]);
});

test("a file that is not counted is left out, though it ran", async () => {
  const { files } = await figures(notesOf("left-out", "tsx"), [
    "app/unloaded.ts",
  ]);
  assert.deepEqual(
    files.map(({ file }) => file),
    ["app/unloaded.ts"],
  );
});

test("a note cut short is told of, and the others are measured", async () => {
  const [note = ""] = notesOf("cut", "tsx");
  const half = note.slice(0, note.length / 2);
  const { files, cutShort } = await figures([half, note]);
  assert.equal(cutShort, 1);
  assert.deepEqual(files[0]?.neverRan, NEVER_RAN);
});

/**
 * Tests that the document on the settings (`docs/configuration.md`)
 * agrees with what it describes: the shipped files in
 * `config/defaults/` and their JSON Schemas. It has a section for each
 * file, and a row for each setting and for no other. A row gives the
 * value that ships and the range the schema takes.
 *
 * Every example of an override, there and in the README's Configure, is
 * one that the app takes. Nothing is written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SchemaObject } from "ajv/dist/2020.js";
import { LAYERED_FILE_SCHEMAS } from "../lib/config/file-schemas.ts";
import { loadConfigFile } from "../lib/config/load.ts";
import { loadChecked } from "../lib/config/schema.ts";
import { isRecord } from "../lib/is-record.ts";
import { MAINNET, overriding, shipped } from "./helpers/config.ts";
import { docsFilesIn } from "./helpers/docs-files.ts";
import {
  docsHeadings,
  docsRows,
  docsSection,
} from "./helpers/docs-markdown.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The document on the settings. */
const DOCUMENT = "docs/configuration.md";

/** The folder of the shipped settings files. */
const DEFAULTS = "config/defaults";

/** A setting's name, where a row has nothing else in its first cell. */
const SETTING = /^`([^`]+)`$/;

/** A name or a value, as the document writes it: in code. */
const CODE = /`([^`]+)`/g;

/** What may stand between two of them, where a cell has nothing else. */
const BETWEEN: ReadonlySet<string> = new Set([
  ", ",
  " and ",
  ", and ",
  ", then ",
]);

/** One row of the document: a setting of one file. */
interface Row {
  /** The file's name, such as `server.json`. */
  readonly file: string;
  /** The setting, such as `endpoints[].name`. */
  readonly setting: string;
  readonly meaning: string;
  readonly shipped: string;
  readonly allowed: string;
}

/** The shipped files, by name. */
function fileNames(): Array<string> {
  return docsFilesIn(DEFAULTS, ".json").map((path) =>
    path.slice(DEFAULTS.length + 1),
  );
}

/**
 * Takes the section of a document that has a heading.
 *
 * @param path - The document.
 * @param title - The heading's text.
 * @returns The section.
 */
function sectionOf(path: string, title: string): string {
  const text = repositoryText(path);
  const heading = docsHeadings(text).find((one) => one.text === title);
  assert.ok(heading, `${path} has no section "${title}"`);
  return docsSection(text, heading);
}

/**
 * Reads the rows of one file's section.
 *
 * @param file - The file's name, which is its section's heading.
 * @returns Its settings, each with its cells.
 */
function rowsOf(file: string): Array<Row> {
  return docsRows(sectionOf(DOCUMENT, file)).flatMap(
    ([name = "", meaning = "", value = "", allowed = ""]) => {
      const setting = SETTING.exec(name)?.[1];
      return setting === undefined
        ? []
        : [{ file, setting, meaning, shipped: value, allowed }];
    },
  );
}

/**
 * Reads a cell that is names or values alone, such as "`a`, then `b`".
 *
 * @param cell - The cell.
 * @returns Each of them, without its marks; none for a cell with other
 *   words in it.
 */
function valuesOf(cell: string): Array<string> {
  const [before = "", ...rest] = cell.replace(CODE, "`").split("`");
  const after = rest.pop() ?? "";
  return before === "" &&
    after === "" &&
    rest.every((words) => BETWEEN.has(words))
    ? [...cell.matchAll(CODE)].map(([, one = ""]) => one)
    : [];
}

/**
 * Finds the examples of an override in a section. The words before an
 * example name its file.
 *
 * @param section - The section.
 * @returns Each example's file and text.
 */
function examplesIn(
  section: string,
): Array<{ readonly file: string; readonly text: string }> {
  const examples: Array<{ file: string; text: string }> = [];
  let file = "";
  section.split("```").forEach((part, at) => {
    if (at % 2 === 0) {
      const named = [...part.matchAll(CODE)].map(([, one = ""]) => one);
      file = named.findLast((one) => one.endsWith(".json")) ?? file;
    } else if (part.startsWith("json\n")) {
      examples.push({ file, text: part.slice("json\n".length) });
    }
  });
  return examples;
}

/**
 * Lists the values a file holds, each by its path. A network's own key
 * is left out of a path, as the document leaves it out.
 *
 * @param value - The file, or a part of it.
 * @param path - The part's path; empty for the file.
 * @returns Each path, with each value that stands there: a list's
 *   entries share the path of the list, with `[]` after it.
 */
function valuesIn(value: unknown, path: string): Array<[string, unknown]> {
  const here: Array<[string, unknown]> = path === "" ? [] : [[path, value]];
  if (Array.isArray(value)) {
    const entries: Array<unknown> = value.filter(isRecord);
    return [...here, ...entries.flatMap((one) => valuesIn(one, `${path}[]`))];
  }
  if (!isRecord(value)) {
    return here;
  }
  const inside = Object.entries(value).flatMap(([key, one]) => {
    const name = key === MAINNET && path === "" ? "" : key;
    return valuesIn(one, [path, name].filter((part) => part !== "").join("."));
  });
  return [...here, ...inside];
}

/**
 * Finds the schema of one setting.
 *
 * @param schema - The schema of the file, or of a part of it.
 * @param path - The setting's path, in its parts.
 * @returns The schema; `undefined` when it is reached by no plain way.
 */
function schemaAt(
  schema: SchemaObject | undefined,
  path: ReadonlyArray<string>,
): SchemaObject | undefined {
  const [first, ...rest] = path;
  if (schema === undefined || first === undefined) {
    return schema;
  }
  const known: unknown = schema["properties"];
  const inside = isRecord(known) ? known[first] : undefined;
  if (isRecord(inside)) {
    return schemaAt(inside, rest);
  }
  // A network's settings stand under its key, which the path leaves out.
  const named: unknown = schema["additionalProperties"];
  return isRecord(named) ? schemaAt(named, path) : undefined;
}

/**
 * Writes a shipped value as the document writes it.
 *
 * @param value - The value.
 * @returns The code that a row's cell holds, one or several.
 */
function written(value: unknown): Array<string> {
  if (!Array.isArray(value)) {
    return [String(value)];
  }
  const names: Array<unknown> = value.map((one: unknown) =>
    isRecord(one) ? one["name"] : one,
  );
  return names.every((one) => typeof one === "string")
    ? names
    : [`[${names.join(", ")}]`];
}

describe("the document on the settings", () => {
  test("has a section for every shipped file, a row for it, and no other", () => {
    const files = fileNames();
    assert.ok(files.length > 0, `${DEFAULTS} holds no settings file`);
    const headings = docsHeadings(repositoryText(DOCUMENT));
    assert.deepEqual(
      headings
        .filter((one) => one.level === 3 && one.text.endsWith(".json"))
        .map((one) => one.text),
      files,
    );
    assert.deepEqual(
      docsRows(sectionOf(DOCUMENT, "Files")).flatMap(
        ([first = ""]) => /^\[(.+\.json)\]\(#/.exec(first)?.[1] ?? [],
      ),
      files,
    );
  });

  for (const file of fileNames()) {
    test(`${file}: has a row for every setting, and none for another`, () => {
      const paths = valuesIn(loadConfigFile(file, shipped), "");
      const rows = rowsOf(file);
      const isIn = (path: string, setting: string): boolean =>
        path === setting ||
        path.startsWith(`${setting}.`) ||
        path.startsWith(`${setting}[]`);
      assert.deepEqual(
        paths
          .filter(([, value]) => !isRecord(value) && !Array.isArray(value))
          .map(([path]) => path)
          .filter((path) => !rows.some((row) => isIn(path, row.setting))),
        [],
        "settings that the document leaves out",
      );
      assert.deepEqual(
        rows
          .filter((row) => !row.meaning.startsWith("Optional."))
          .map((row) => row.setting)
          .filter((setting) => !paths.some(([path]) => path === setting)),
        [],
        "settings that the file does not have",
      );
    });
  }

  test("gives the value that ships", () => {
    const compared = fileNames().flatMap((file) => {
      const paths = new Map(valuesIn(loadConfigFile(file, shipped), ""));
      return rowsOf(file)
        .map((row) => ({
          setting: `${file} ${row.setting}`,
          said: valuesOf(row.shipped),
          is: written(paths.get(row.setting)),
        }))
        .filter((row) => row.said.length > 0 && !row.setting.includes("["));
    });
    assert.ok(compared.length > 60, `only ${compared.length} were compared`);
    assert.deepEqual(
      compared.map(({ setting, said }) => [setting, said]),
      compared.map(({ setting, is }) => [setting, is]),
    );
  });

  test("gives the range that is allowed", () => {
    const ranges = fileNames().flatMap((file) => {
      const schema = LAYERED_FILE_SCHEMAS[file]?.();
      return rowsOf(file).flatMap((row) => {
        const { minimum, maximum } =
          schemaAt(schema, row.setting.split(".")) ?? {};
        return typeof minimum === "number" && typeof maximum === "number"
          ? [{ row, range: [minimum, maximum] }]
          : [];
      });
    });
    assert.ok(ranges.length > 50, `only ${ranges.length} were compared`);
    const words = (range: ReadonlyArray<number>): string =>
      range.map((one) => one.toLocaleString("en-US")).join(" to ");
    assert.deepEqual(
      ranges.map(({ row }) => [
        `${row.file} ${row.setting}`,
        row.allowed.split(/, (?:and|or) /)[0],
      ]),
      ranges.map(({ row, range }) => [
        `${row.file} ${row.setting}`,
        words(range),
      ]),
    );
  });
});

describe("the examples of an override", () => {
  for (const [path, title] of [
    [DOCUMENT, "Overriding a Default"],
    ["README.md", "Configure"],
  ] as const) {
    test(`are ones the app takes, in ${path}`, () => {
      const examples = examplesIn(sectionOf(path, title));
      assert.ok(examples.length >= 2, `only ${examples.length} were found`);
      for (const { file, text } of examples) {
        const schema = LAYERED_FILE_SCHEMAS[file];
        assert.ok(schema, `no file is named ${file}`);
        const override: unknown = JSON.parse(text);
        loadChecked(file, schema(), overriding(file, override));
        assert.notDeepEqual(
          loadConfigFile(file, overriding(file, override)),
          loadConfigFile(file, shipped),
          `the example of ${file} changes nothing`,
        );
      }
    });
  }
});

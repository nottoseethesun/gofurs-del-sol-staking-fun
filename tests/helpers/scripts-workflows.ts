/**
 * Test helper: this repository's GitHub Actions workflows, and its own
 * action, read as text. A file is read as an outline, each line with
 * the lines indented under it. From the outline come its jobs and their
 * steps: the action a step uses, the commands it runs, and what it
 * gives an action. A comment line is left out. The comment beside an
 * action is kept, since it names the action's release.
 *
 * The reader knows the layout these files are written in, which the
 * formatter keeps: a list is indented under its key. {@link workflowOf}
 * counts the `uses:` and `run:` keys of the text against the steps it
 * read. So a layout it cannot read fails a test, and never passes
 * unread.
 *
 * @module
 */
import assert from "node:assert/strict";
import { repositoryList, repositoryText } from "./scripts-repository.ts";

/** A line of a YAML file, with the lines written under it. */
export interface Line {
  /** The line, less its indentation. */
  readonly text: string;
  /** The lines indented under it, in the file's order. */
  readonly under: ReadonlyArray<Line>;
}

/** A step of a job, or of an action. */
export interface Step {
  /** The action it uses, as written; empty when it uses none. */
  readonly uses: string;
  /** The comment beside the action; empty when there is none. */
  readonly release: string;
  /** Each command line it runs; none when it runs no command. */
  readonly commands: ReadonlyArray<string>;
  /** What it gives the action, under `with`, by name. */
  readonly settings: Readonly<Record<string, string>>;
}

/** A job of a workflow. An action's `runs` reads as one job. */
export interface Job {
  /** Its key: under `jobs` in a workflow, `runs` in an action. */
  readonly id: string;
  /** Each key written straight under it, with the value on its line. */
  readonly keys: Readonly<Record<string, string>>;
  /**
   * Each permission it is given, as written, such as `contents: read`.
   * None when it is given `{}`, and `undefined` when it names none.
   */
  readonly permissions: ReadonlyArray<string> | undefined;
  /** Its steps, in order. */
  readonly steps: ReadonlyArray<Step>;
}

/** A workflow, or an action, of this repository. */
export interface Workflow {
  /** Its file, from the root. */
  readonly file: string;
  /** Its lines at the left margin, each with what is under it. */
  readonly top: ReadonlyArray<Line>;
  /** Its jobs. */
  readonly jobs: ReadonlyArray<Job>;
}

/** The mark of a block of text written under a key, such as `|`. */
const BLOCK = /^[|>][+-]?$/;

/** A line of the text that gives a step its action. */
const USES_KEY = /^\s*(?:- )?uses:/;

/** A line of the text that gives a step its commands. */
const RUN_KEY = /^\s*(?:- )?run:/;

/**
 * Reads a YAML text as an outline. A blank line and a comment line are
 * left out.
 *
 * @param text - The file's text.
 * @returns Its lines at the left margin, each with what is under it.
 */
function outlineOf(text: string): Array<Line> {
  const top: Array<Line> = [];
  const open: Array<{ indent: number; under: Array<Line> }> = [];
  for (const raw of text.split("\n")) {
    const written = raw.trim();
    if (written === "" || written.startsWith("#")) continue;
    const indent = raw.length - raw.trimStart().length;
    while ((open.at(-1)?.indent ?? -1) >= indent) open.pop();
    const under: Array<Line> = [];
    (open.at(-1)?.under ?? top).push({ text: written, under });
    open.push({ indent, under });
  }
  return top;
}

/**
 * Lists the text of each line of an outline, in the file's order.
 *
 * @param lines - The outline.
 * @returns Each line's text, and each line's under it.
 */
export function textsUnder(lines: ReadonlyArray<Line>): Array<string> {
  return lines.flatMap((line) => [line.text, ...textsUnder(line.under)]);
}

/**
 * Reads a list's entries, each less its dash and its quotes.
 *
 * @param lines - The list's lines.
 * @returns Each entry.
 */
export function listed(lines: ReadonlyArray<Line>): Array<string> {
  return lines.map(({ text }) => unquoted(text.replace(/^- /, "")));
}

/**
 * Splits a line into its key and the value on the same line.
 *
 * @param text - The line, less its indentation and its dash.
 * @returns The key, and the value, empty when there is none.
 */
function entryOf(text: string): readonly [string, string] {
  const at = text.indexOf(":");
  if (at < 0) return [text, ""];
  return [text.slice(0, at), text.slice(at + 1).trim()];
}

/**
 * Takes the quotes off a value written in them.
 *
 * @param value - The value, as written.
 * @returns The value without its quotes.
 */
function unquoted(value: string): string {
  const quote = value.at(0) ?? "";
  const quoted =
    value.length > 1 && ['"', "'"].includes(quote) && value.endsWith(quote);
  return quoted ? value.slice(1, -1) : value;
}

/**
 * Reads lines as keys and values.
 *
 * @param lines - Lines of one level.
 * @returns Each key's value, without its quotes.
 */
function recordOf(lines: ReadonlyArray<Line>): Record<string, string> {
  return Object.fromEntries(
    lines.map(({ text }) => {
      const [key, value] = entryOf(text);
      return [key, unquoted(value)];
    }),
  );
}

/**
 * Reads a step's keys: the one on its own line, and each one under it.
 *
 * @param line - The step's first line, which starts with a dash.
 * @returns Each key's line.
 */
function keysOf(line: Line): ReadonlyMap<string, Line> {
  const own = line.text.replace(/^- /, "");
  const [key, value] = entryOf(own);
  if (BLOCK.test(value)) {
    return new Map([[key, { text: own, under: line.under }]]);
  }
  const first: Line = { text: own, under: [] };
  return new Map(
    [first, ...line.under].map((entry): [string, Line] => [
      entryOf(entry.text)[0],
      entry,
    ]),
  );
}

/**
 * Reads the command lines a `run` key gives. A line that ends with a
 * backslash is joined to the next, as the shell joins them.
 *
 * @param run - The key's line; `undefined` when the step has none.
 * @returns Each command line.
 */
function commandsOf(run: Line | undefined): Array<string> {
  if (run === undefined) return [];
  const [, value] = entryOf(run.text);
  if (!BLOCK.test(value)) return [value];
  const commands: Array<string> = [];
  let begun = "";
  for (const text of textsUnder(run.under)) {
    if (text.endsWith("\\")) {
      begun += `${text.slice(0, -1).trimEnd()} `;
      continue;
    }
    commands.push(begun + text);
    begun = "";
  }
  return commands;
}

/**
 * Reads one step.
 *
 * @param line - The step's first line.
 * @returns The step.
 */
function stepOf(line: Line): Step {
  const keys = keysOf(line);
  const [, written] = entryOf(keys.get("uses")?.text ?? "");
  const [uses = "", ...comment] = written.split(" #");
  return {
    uses: uses.trim(),
    release: comment.join(" #").trim(),
    commands: commandsOf(keys.get("run")),
    settings: recordOf(keys.get("with")?.under ?? []),
  };
}

/**
 * Reads the permissions a job's `permissions` key gives.
 *
 * @param line - The key's line; `undefined` when the job has none.
 * @returns Each permission as written; none for `{}`.
 */
function permissionsOf(
  line: Line | undefined,
): ReadonlyArray<string> | undefined {
  if (line === undefined) return undefined;
  const [, value] = entryOf(line.text);
  if (value === "") return line.under.map(({ text }) => text);
  return value === "{}" ? [] : [value];
}

/**
 * Reads one job.
 *
 * @param line - The job's first line, with its keys under it.
 * @returns The job.
 */
function jobOf(line: Line): Job {
  const under = (key: string): Line | undefined =>
    line.under.find(({ text }) => entryOf(text)[0] === key);
  return {
    id: entryOf(line.text)[0],
    keys: recordOf(line.under),
    permissions: permissionsOf(under("permissions")),
    steps: (under("steps")?.under ?? []).map(stepOf),
  };
}

/**
 * Finds each line that holds steps: a job of a workflow, or an action's
 * `runs`.
 *
 * @param lines - An outline.
 * @returns Each such line, in the file's order.
 */
function holdingSteps(lines: ReadonlyArray<Line>): Array<Line> {
  return lines.flatMap((line) =>
    line.under.some(({ text }) => text === "steps:")
      ? [line]
      : holdingSteps(line.under),
  );
}

/**
 * Reads a workflow, or an action, of this repository.
 *
 * @param file - The file, from the root.
 * @returns Its outline and its jobs.
 * @throws When the text holds a `uses:` or a `run:` that no step read
 * carries.
 */
export function workflowOf(file: string): Workflow {
  const text = repositoryText(file);
  const top = outlineOf(text);
  const jobs = holdingSteps(top).map(jobOf);
  const steps = jobs.flatMap((job) => job.steps);
  const lines = text.split("\n");
  assert.equal(
    steps.filter(({ uses }) => uses !== "").length,
    lines.filter((line) => USES_KEY.test(line)).length,
    `${file}: each step that uses an action is read`,
  );
  assert.equal(
    steps.filter(({ commands }) => commands.length > 0).length,
    lines.filter((line) => RUN_KEY.test(line)).length,
    `${file}: each step that runs a command is read`,
  );
  return { file, top, jobs };
}

/**
 * Reads what starts a workflow, from its `on` key.
 *
 * @param workflow - The workflow.
 * @returns The lines under each event, by the event's name.
 */
export function triggersOf(
  workflow: Workflow,
): Record<string, ReadonlyArray<Line>> {
  const on = workflow.top.find(({ text }) => text === "on:");
  return Object.fromEntries(
    (on?.under ?? []).map((event) => [entryOf(event.text)[0], event.under]),
  );
}

/**
 * Lists the repository's workflows.
 *
 * @returns Each file of `.github/workflows/`, from the root, sorted.
 */
export function workflowFiles(): Array<string> {
  return repositoryList().filter((file) =>
    /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file),
  );
}

/**
 * Lists the repository's own actions.
 *
 * @returns Each action's file under `.github/actions/`, sorted.
 */
export function actionFiles(): Array<string> {
  return repositoryList().filter((file) =>
    /^\.github\/actions\/[^/]+\/action\.ya?ml$/.test(file),
  );
}

/** A step, with the file and the job it is in. */
export interface Placed {
  readonly file: string;
  readonly job: string;
  readonly step: Step;
}

/** A command line, with the file and the job that runs it. */
export interface Run {
  readonly file: string;
  readonly job: string;
  readonly command: string;
}

/**
 * Reads the workflows.
 *
 * @returns Each workflow, by its file's name.
 */
export function workflows(): Array<Workflow> {
  return workflowFiles().map(workflowOf);
}

/**
 * Reads the workflows and the repository's own actions.
 *
 * @returns Each file.
 */
export function everyFile(): Array<Workflow> {
  return [...workflowFiles(), ...actionFiles()].map(workflowOf);
}

/**
 * Lists the steps of files.
 *
 * @param files - Workflows and actions.
 * @returns Each step, with where it is.
 */
export function stepsIn(files: ReadonlyArray<Workflow>): Array<Placed> {
  return files.flatMap(({ file, jobs }) =>
    jobs.flatMap((job) =>
      job.steps.map((step) => ({ file, job: job.id, step })),
    ),
  );
}

/**
 * Lists the command lines files run.
 *
 * @param files - Workflows and actions.
 * @returns Each command line, with where it is.
 */
export function commandsIn(files: ReadonlyArray<Workflow>): Array<Run> {
  return stepsIn(files).flatMap(({ file, job, step }) =>
    step.commands.map((command) => ({ file, job, command })),
  );
}

/**
 * Lists the npm scripts a command line runs.
 *
 * @param command - The command line.
 * @returns Each script's name.
 */
export function scriptsRun(command: string): Array<string> {
  return [...command.matchAll(/\bnpm run (?:-s )?([\w:-]+)/g)].map(
    (found) => found[1] ?? "",
  );
}

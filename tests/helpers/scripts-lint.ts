/**
 * Test helper: the project's linters, each with its own configuration,
 * for the tests of what those configurations refuse. ESLint has two
 * passes (`eslint.config.ts`, `eslint-security.config.ts`). Stylelint
 * reads `.stylelintrc.json`, and html-validate reads
 * `.htmlvalidate.json`. A test lints a few lines as if they were a file
 * at a path. So a ban is shown to hold where it should, and nowhere
 * else. No file is read as code, and none is written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESLint } from "eslint";
import {
  FileSystemConfigLoader,
  HtmlValidate,
  StaticConfigLoader,
  type ConfigLoader,
} from "html-validate";
import stylelint from "stylelint";
import { repositoryRoot } from "./scripts-repository.ts";

/** One of ESLint's two passes, by its configuration file. */
export type PassConfig = "eslint.config.ts" | "eslint-security.config.ts";

/** A report of a linter: the rule behind it, and what it says. */
export interface LintReport {
  /** The rule; `null` for a report no rule makes, as of a directive. */
  readonly rule: string | null;
  /** The message. */
  readonly message: string;
  /** Whether it is an error, and not a warning. */
  readonly error: boolean;
}

/**
 * Makes a pass's linter. Loading a configuration takes a second, so a
 * test file makes each pass once.
 *
 * @param config - The pass's configuration file, from the root.
 * @returns The linter.
 */
export function passOf(config: PassConfig): ESLint {
  const root = repositoryRoot();
  return new ESLint({ cwd: root, overrideConfigFile: join(root, config) });
}

/**
 * Lints code as a file at a path.
 *
 * @param pass - The pass's linter.
 * @param path - Where the code would be, from the root.
 * @param code - TypeScript source.
 * @returns Each report, in the code's order.
 */
export async function reportsOf(
  pass: ESLint,
  path: string,
  code: string,
): Promise<Array<LintReport>> {
  const results = await pass.lintText(code, {
    filePath: join(repositoryRoot(), path),
  });
  assert.equal(results.length, 1, `${path} is linted`);
  return (results[0]?.messages ?? []).map((message) => ({
    rule: message.ruleId,
    message: message.message,
    error: message.severity === 2,
  }));
}

/**
 * Lints code as a file at a path, and reads which rules it breaks.
 *
 * @param pass - The pass's linter.
 * @param path - Where the code would be, from the root.
 * @param code - TypeScript source.
 * @returns The rule behind each report, in the code's order. A report
 *   no rule makes is given by its message.
 */
export async function rulesBroken(
  pass: ESLint,
  path: string,
  code: string,
): Promise<Array<string>> {
  return (await reportsOf(pass, path, code)).map(
    ({ rule, message }) => rule ?? `no rule: ${message}`,
  );
}

/**
 * Lints code, and reads the one message it must get.
 *
 * @param pass - The pass's linter.
 * @param path - Where the code would be, from the root.
 * @param code - TypeScript source.
 * @returns The message of its one report.
 */
export async function messageOf(
  pass: ESLint,
  path: string,
  code: string,
): Promise<string> {
  const [report, ...rest] = await reportsOf(pass, path, code);
  assert.deepEqual(rest, [], code);
  assert.equal(report?.error, true, code);
  return report?.message ?? "";
}

/**
 * Lints a stylesheet's text with the project's Stylelint configuration.
 *
 * @param code - CSS source.
 * @returns Each report, sorted by its rule.
 */
export async function cssReportsOf(code: string): Promise<Array<LintReport>> {
  const { results } = await stylelint.lint({
    code: `${code}\n`,
    configFile: join(repositoryRoot(), ".stylelintrc.json"),
  });
  const [result] = results;
  assert.deepEqual(result?.invalidOptionWarnings, [], "the config is valid");
  assert.deepEqual(result?.parseErrors, [], code);
  return (result?.warnings ?? [])
    .map((warning) => ({
      rule: warning.rule,
      message: warning.text,
      error: warning.severity === "error",
    }))
    .sort((a, b) => a.rule.localeCompare(b.rule));
}

/**
 * Tells whether the CSS lint leaves a stylesheet out.
 *
 * @param path - Where the stylesheet would be, from the root.
 * @returns `true` when it does.
 */
export async function cssLeftOut(path: string): Promise<boolean> {
  const { results } = await stylelint.lint({
    code: ".gofurs-a {\n  color: red;\n}\n",
    codeFilename: join(repositoryRoot(), path),
    configFile: join(repositoryRoot(), ".stylelintrc.json"),
  });
  return results[0]?.ignored === true;
}

/**
 * Lints a stylesheet's text, and reads which rules it breaks.
 *
 * @param code - CSS source.
 * @returns The rule behind each report, sorted.
 */
export async function cssRulesBroken(code: string): Promise<Array<string>> {
  return (await cssReportsOf(code)).map(({ rule }) => rule ?? "no rule");
}

/**
 * Lints a page's markup with the project's html-validate configuration,
 * as a page in the app's folder.
 *
 * @param markup - HTML source.
 * @returns The rule behind each report, in the markup's order.
 */
export async function htmlRulesBroken(markup: string): Promise<Array<string>> {
  const report = await new HtmlValidate(
    new FileSystemConfigLoader(),
  ).validateString(
    `${markup}\n`,
    join(repositoryRoot(), "app/staking/ui/sample.html"),
  );
  return report.results.flatMap((result) =>
    result.messages.map((message) => message.ruleId),
  );
}

/**
 * Lists the checks of html-validate's own accessibility set that the
 * project's configuration leaves off.
 *
 * @returns Each check's name.
 */
export async function accessibilityChecksOff(): Promise<Array<string>> {
  const page = join(repositoryRoot(), "app/staking/ui/sample.html");
  const checksOn = async (loader: ConfigLoader): Promise<Array<string>> => {
    const config = await new HtmlValidate(loader).getConfigFor(page);
    return [...config.getRules()]
      .filter(([, [severity]]) => severity > 0)
      .map(([rule]) => rule);
  };
  const own = await checksOn(new FileSystemConfigLoader());
  const all = await checksOn(
    new StaticConfigLoader({ root: true, extends: ["html-validate:a11y"] }),
  );
  assert.ok(all.includes("text-content"), "the set is read");
  return all.filter((rule) => !own.includes(rule));
}

/**
 * Writes a rule of CSS as Stylelint's own style wants it laid out.
 *
 * @param selector - The rule's selector, or its at-rule's opening.
 * @param body - The lines inside its braces.
 * @returns The rule.
 */
export function cssRule(
  selector: string,
  ...body: ReadonlyArray<string>
): string {
  return `${selector} {\n${body.map((line) => `  ${line}`).join("\n")}\n}`;
}

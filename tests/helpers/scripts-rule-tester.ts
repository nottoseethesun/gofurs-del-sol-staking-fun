/**
 * Test helper: ESLint's own `RuleTester`, set to read TypeScript as the
 * gate's two passes do, for the tests of this project's own rules
 * (`scripts/eslint-rules/`). A test hands it a rule, lines of code the
 * rule passes, and lines it refuses with the name each report carries.
 * The tester lints each line with the rule alone, and throws on the
 * first line the rule treats otherwise.
 *
 * No test framework's `describe` and `it` are global here. So the
 * tester runs each line at once, inside the test that calls it, and a
 * line that fails throws there.
 *
 * @module
 */
import { RuleTester, type Rule } from "eslint";
import tseslint from "typescript-eslint";

/** The file each line of code is linted as. */
const FILE = "sample.ts";

/** A rule under test, whose reports each carry a name. */
export interface NamingRule {
  /** The rule's name, as a configuration turns it on. */
  readonly name: string;
  /** The rule. */
  readonly rule: Rule.RuleModule;
  /** The id of its one message, which holds a `{{name}}`. */
  readonly messageId: string;
}

/** What a rule must do with lines of code. */
export interface RuleCases {
  /** Lines the rule passes. */
  readonly passes: ReadonlyArray<string>;
  /**
   * Lines the rule refuses. Each maps to the names its reports carry,
   * one for each report, in the code's order.
   */
  readonly refuses: Readonly<Record<string, ReadonlyArray<string>>>;
}

/** A report a rule must make: its whole message, and its place. */
export interface ExactReport {
  /** The message, word for word. */
  readonly message: string;
  /** The line it points at, from 1. */
  readonly line: number;
  /** The column it points at, from 1. */
  readonly column: number;
}

/**
 * Makes one of ESLint's rule testers, set to read TypeScript.
 *
 * @returns A fresh tester.
 */
function ruleTester(): RuleTester {
  return new RuleTester({
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 2023,
      sourceType: "module",
    },
  });
}

/**
 * Holds a rule to what it must do with lines of code: pass some, and
 * refuse the others with the names given. A report's message is the
 * rule's own, with the name in it.
 *
 * @param named - The rule.
 * @param cases - The lines it passes, and those it refuses.
 * @throws On the first line the rule treats otherwise.
 */
export function holdRule(named: NamingRule, cases: RuleCases): void {
  ruleTester().run(named.name, named.rule, {
    valid: cases.passes.map((code) => ({ code, filename: FILE })),
    invalid: Object.entries(cases.refuses).map(([code, names]) => ({
      code,
      filename: FILE,
      errors: names.map((name) => ({
        messageId: named.messageId,
        data: { name },
      })),
    })),
  });
}

/**
 * Holds a rule to the reports it must make of one piece of code: each
 * report's whole message, and where it points.
 *
 * @param named - The rule.
 * @param code - The code the rule refuses.
 * @param reports - Its reports, in the code's order.
 * @throws When the rule reports otherwise.
 */
export function holdReports(
  named: NamingRule,
  code: string,
  reports: ReadonlyArray<ExactReport>,
): void {
  ruleTester().run(named.name, named.rule, {
    valid: [],
    invalid: [
      {
        code,
        filename: FILE,
        errors: reports.map(({ message, line, column }) => ({
          message,
          line,
          column,
        })),
      },
    ],
  });
}

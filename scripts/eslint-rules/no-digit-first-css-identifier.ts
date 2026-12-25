/**
 * The ESLint rule `gofurs-del-sol/no-digit-first-css-identifier`, which the
 * main pass runs over page code (`npm run lint:js`). No page code
 * names a class or an id that starts with a digit.
 *
 * CSS cannot begin an identifier with a digit. So a selector names such
 * a class only with an escape, as `.\39 a`. Without the escape,
 * `querySelector` throws. With it, the selector is fragile. A
 * formatter's line break after the escape changes what the selector
 * matches. So no name in the project starts with a digit, and no
 * selector needs an escape. Stylelint holds the stylesheets to the same rule,
 * and html-validate the pages (`.stylelintrc.json`,
 * `.htmlvalidate.json`).
 *
 * The rule reads the text that names a class or an id:
 *
 * - a class list's `add`, `remove`, `toggle`, `contains` and `replace`
 * - an assignment to `className` or to `id`
 * - `setAttribute` of `class` or of `id`
 * - `getElementById` and `getElementsByClassName`
 * - a selector, in `querySelector`, `querySelectorAll`, `closest` and
 *   `matches`
 *
 * It reads a string written in the code, and a template literal's
 * written parts. It follows a `?:`, a `??`, a `||` and a `+`. A name
 * worked out as the program runs is not read. A hyphen then a digit
 * counts as a digit. CSS needs the same escape for it.
 *
 * @module
 */
import type { Rule } from "eslint";
import {
  nodesIn,
  propertyName,
  textIn,
  type SyntaxNode,
} from "./syntax-nodes.ts";

/** A piece of text the code writes, in a value that names classes or ids. */
interface Piece {
  readonly text: string;
  /** Whether the text starts the value. If so, its first word starts a name. */
  readonly first: boolean;
}

/** Reads the names in a piece of text that start with a digit. */
type Reader = (piece: Piece) => Array<string>;

/** A node a report can point at. */
type Reportable = Extract<Rule.ReportDescriptor, { node: unknown }>["node"];

/** Which of a call's arguments name classes or ids, and how. */
interface Named {
  readonly read: Reader;
  /** The place of the first such argument. */
  readonly from: number;
  /** How many arguments, from that place, are such. */
  readonly count: number;
}

/** The methods that read their first argument as a selector. */
const SELECTOR_METHODS: ReadonlySet<string> = new Set([
  "querySelector",
  "querySelectorAll",
  "closest",
  "matches",
]);

/** The methods handed an id, or class names, with no selector syntax. */
const NAME_METHODS: ReadonlySet<string> = new Set([
  "getElementById",
  "getElementsByClassName",
]);

/** A class list's methods, each handed class names. */
const CLASS_LIST_METHODS: ReadonlySet<string> = new Set([
  "add",
  "remove",
  "toggle",
  "contains",
  "replace",
]);

/** The attributes whose value names classes, or an id. */
const NAME_ATTRIBUTES: ReadonlySet<string> = new Set(["class", "id"]);

/** The properties whose value names classes, or an id. */
const NAME_PROPERTIES: ReadonlySet<string> = new Set(["className", "id"]);

/**
 * The kinds of node that hand on one of their values. Each maps to the
 * fields holding those values.
 */
const HANDS_ON: ReadonlyMap<string, ReadonlyArray<string>> = new Map<
  string,
  ReadonlyArray<string>
>([
  ["ConditionalExpression", ["consequent", "alternate"]],
  ["LogicalExpression", ["left", "right"]],
  ["ChainExpression", ["expression"]],
  ["TSAsExpression", ["expression"]],
  ["TSNonNullExpression", ["expression"]],
  ["TSSatisfiesExpression", ["expression"]],
  ["TSTypeAssertion", ["expression"]],
]);

/** A name that starts with a digit, or with a hyphen then a digit. */
const DIGIT_FIRST = /^-?\d/;

/** A quoted string inside a selector, as in `[data-app="1.5"]`. */
const QUOTED = /"[^"]*"|'[^']*'/g;

/**
 * A class or an id, in a selector, that starts with a digit. It is
 * written plainly, as `.9a`, or with CSS's escape for a digit, as
 * `.\39 a`. The escape is a backslash, then the digit's code in hex,
 * after any zeros. The code runs from `30` to `39`. Six hex digits end
 * an escape. So five or fewer must not be followed by one more.
 */
const DIGIT_FIRST_IN_SELECTOR =
  /[.#](?:-?\d|\\(?:00003\d|0{0,3}3\d(?![0-9a-fA-F])))[\w-]*/;

/**
 * Reads the text of a template literal's written part.
 *
 * @param quasi - The part, between two `${…}`.
 * @returns Its text, as the program holds it.
 */
function writtenIn(quasi: SyntaxNode): string {
  const value: unknown = Reflect.get(quasi, "value");
  const cooked: unknown =
    typeof value === "object" && value !== null
      ? Reflect.get(value, "cooked")
      : null;
  return typeof cooked === "string" ? cooked : "";
}

/**
 * Finds the text the code writes in a value.
 *
 * @param node - The value's expression.
 * @returns Each piece of written text. None for a value worked out as
 *   the program runs.
 */
function piecesOf(node: SyntaxNode): Array<Piece> {
  if (node.type === "Literal") {
    const text = textIn(node, "value");
    return text === null ? [] : [{ text, first: true }];
  }
  if (node.type === "TemplateLiteral") {
    return nodesIn(node, "quasis").map((quasi, index) => ({
      text: writtenIn(quasi),
      first: index === 0,
    }));
  }
  if (node.type === "BinaryExpression" && textIn(node, "operator") === "+") {
    /*- What follows the `+` starts no value: it carries on the left's. */
    return [
      ...nodesIn(node, "left").flatMap(piecesOf),
      ...nodesIn(node, "right")
        .flatMap(piecesOf)
        .map(({ text }) => ({ text, first: false })),
    ];
  }
  return (HANDS_ON.get(node.type) ?? [])
    .flatMap((field) => nodesIn(node, field))
    .flatMap(piecesOf);
}

/**
 * Reads the names that start with a digit in a list of names. The list
 * is an id, or class names with spaces between them.
 *
 * @param piece - A piece of the list's text.
 * @returns Each such name. A word that carries on a name is skipped.
 */
function digitFirstNames(piece: Piece): Array<string> {
  return piece.text
    .split(/\s+/)
    .filter(
      (word, index) => (index > 0 || piece.first) && DIGIT_FIRST.test(word),
    );
}

/**
 * Reads the class or the id that starts with a digit in a selector.
 *
 * @param piece - A piece of the selector's text.
 * @returns The first such name, with its `.` or `#`. None when the
 *   piece has none, a quoted string's text aside.
 */
function digitFirstInSelector(piece: Piece): Array<string> {
  const found = DIGIT_FIRST_IN_SELECTOR.exec(piece.text.replace(QUOTED, '""'));
  return found === null ? [] : [found[0]];
}

/**
 * Tells which of a call's arguments name classes or ids.
 *
 * @param callee - What the call calls.
 * @param first - The call's first argument, if it has one.
 * @returns Those arguments, and how they are read. `null` for a call
 *   that names none.
 */
function namedBy(
  callee: SyntaxNode,
  first: SyntaxNode | undefined,
): Named | null {
  if (callee.type !== "MemberExpression") {
    return null;
  }
  const method = propertyName(callee) ?? "";
  if (SELECTOR_METHODS.has(method)) {
    return { read: digitFirstInSelector, from: 0, count: 1 };
  }
  if (NAME_METHODS.has(method)) {
    return { read: digitFirstNames, from: 0, count: 1 };
  }
  if (method === "setAttribute") {
    const attribute = first?.type === "Literal" ? textIn(first, "value") : null;
    return NAME_ATTRIBUTES.has(attribute ?? "")
      ? { read: digitFirstNames, from: 1, count: 1 }
      : null;
  }
  const [owner] = nodesIn(callee, "object");
  const onClassList =
    owner?.type === "MemberExpression" && propertyName(owner) === "classList";
  return onClassList && CLASS_LIST_METHODS.has(method)
    ? { read: digitFirstNames, from: 0, count: Infinity }
    : null;
}

/**
 * Tells whether an assignment's target holds an element's classes, or
 * its id. `row.dataset.id` is the attribute `data-id`, which holds
 * neither.
 *
 * @param target - What the assignment assigns to.
 * @returns Whether the value assigned names classes or an id.
 */
function holdsNames(target: SyntaxNode): boolean {
  if (
    target.type !== "MemberExpression" ||
    !NAME_PROPERTIES.has(propertyName(target) ?? "")
  ) {
    return false;
  }
  const [owner] = nodesIn(target, "object");
  return !(
    owner?.type === "MemberExpression" && propertyName(owner) === "dataset"
  );
}

/** The rule. Page code names no class or id that starts with a digit. */
export const noDigitFirstCssIdentifier: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a class or an id that starts with a digit",
    },
    schema: [],
    messages: {
      digitFirst:
        'Do not name a class or an id that starts with a digit ("{{name}}"). A selector names it only with an escape, and throws without one. Start it with a letter.',
    },
  },
  create(context) {
    /**
     * In a value, reports each name that starts with a digit.
     *
     * @param node - The value's expression.
     * @param read - How the value's text names classes or ids.
     */
    const check = (node: Reportable, read: Reader): void => {
      for (const name of piecesOf(node).flatMap(read)) {
        context.report({ node, messageId: "digitFirst", data: { name } });
      }
    };
    return {
      CallExpression(node) {
        const named = namedBy(node.callee, node.arguments[0]);
        if (named === null) {
          return;
        }
        const { read, from, count } = named;
        for (const argument of node.arguments.slice(from, from + count)) {
          check(argument, read);
        }
      },
      AssignmentExpression(node) {
        if (holdsNames(node.left)) {
          check(node.right, digitFirstNames);
        }
      },
    };
  },
};

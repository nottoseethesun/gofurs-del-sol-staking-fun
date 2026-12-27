/**
 * Tests that the User Manual quotes the app in the app's own words.
 *
 * The manual sets what the app says between quotation marks: a person
 * has the message before them, and looks it up. So each quote has to be
 * a text of the app, or a piece of one: a text that its code writes, or
 * one of its page. A value in it is another each time, so the manual
 * has an example there, or "…".
 *
 * The code's texts are read by TypeScript's own parser: a text in
 * quotes, one with values in it, and several that `+` joins. The names
 * of the app's parts, which the manual sets in `<em>`, are held in
 * `docs-manual-names.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import ts from "typescript";
import { PAGE_FOLDER, pageSourceText } from "./helpers/page-built.ts";
import { readMarkup, textOf } from "./helpers/page-markup.ts";
import {
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** The code whose words a person can see, in the app or in its log. */
const CODE = /^(?:app|lib|scripts)\/.+\.ts$/;

/** The fewest words of a quote that is looked up. */
const FEWEST_WORDS = 3;

/** A text between quotation marks. */
const QUOTED = /"([^"]+)"/g;

/** What stands for a value in a text of the code. */
const VALUE = "\u0000";

/** Values with nothing between them, which are one to a reader. */
const VALUES = /\0[\s\0]*\0/g;

/** The elements of the manual whose text is read as one. */
const BLOCKS: ReadonlySet<string> = new Set([
  "dd",
  "dt",
  "li",
  "p",
  "summary",
  "td",
]);

/** A text of the app: what it says between its values, in order. */
type Parts = ReadonlyArray<string>;

/** The pieces of code that have a name, by it. */
type Named = ReadonlyMap<string, ts.Expression>;

/**
 * Lists every piece of a module, in the order written.
 *
 * @param file - The module's file, from the repository's root.
 * @returns The pieces.
 */
function piecesOf(file: string): Array<ts.Node> {
  const pieces: Array<ts.Node> = [];
  const look = (node: ts.Node): void => {
    pieces.push(node);
    ts.forEachChild(node, look);
  };
  const { Latest } = ts.ScriptTarget;
  look(ts.createSourceFile(file, repositoryText(file), Latest, true));
  return pieces;
}

/**
 * Finds the texts that a module gives a name.
 *
 * @param pieces - The module's pieces.
 * @returns Each such text. A name that is given twice is left out.
 */
function namedIn(pieces: ReadonlyArray<ts.Node>): Named {
  const given = pieces.filter(ts.isVariableDeclaration);
  return new Map(
    given.flatMap(({ name, initializer }) =>
      initializer !== undefined &&
      (ts.isStringLiteralLike(initializer) ||
        ts.isTemplateExpression(initializer)) &&
      given.filter((other) => other.name.getText() === name.getText())
        .length === 1
        ? [[name.getText(), initializer] as const]
        : [],
    ),
  );
}

/**
 * Reads the text that a piece of code writes.
 *
 * @param node - The piece.
 * @param named - The texts that have a name there.
 * @returns The text, with {@link VALUE} for each value in it.
 */
function written(node: ts.Node, named: Named): string {
  if (ts.isStringLiteralLike(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (text, { expression, literal }) =>
        text + written(expression, named) + literal.text,
      node.head.text,
    );
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    return written(node.left, named) + written(node.right, named);
  }
  const meant = ts.isIdentifier(node) ? named.get(node.text) : undefined;
  if (meant === undefined) {
    return VALUE;
  }
  /*- No name stands for a text that it is in itself. */
  const others = [...named].filter(([, text]) => text !== meant);
  return written(meant, new Map(others));
}

/**
 * Collects the app's texts.
 *
 * @returns What each says between its values. One that says fewer than
 *   two words of its own is left out.
 */
function textsOfApp(): Array<Parts> {
  const modules = repositoryList()
    .filter((file) => CODE.test(file))
    .map(piecesOf);
  const everywhere = modules.flatMap((pieces) => [...namedIn(pieces)]);
  const said = modules.flatMap((pieces) => {
    const named = new Map([...everywhere, ...namedIn(pieces)]);
    return pieces.map((node) => written(node, named));
  });
  const page = readMarkup(pageSourceText()).elements.map(textOf);
  return [...said, ...page]
    .map((text) => text.replaceAll(VALUES, VALUE).replaceAll(/\s+/g, " "))
    .filter((text) => (text.match(/\p{L}{2,}/gu)?.length ?? 0) > 1)
    .map((text) => text.split(VALUE));
}

/**
 * Counts the words of a text.
 *
 * @param text - The text.
 * @returns How many it has.
 */
function wordsIn(text: string): number {
  return text.split(" ").filter((word) => word !== "").length;
}

/**
 * Whether the rest of a quote goes on as a text does behind one of its
 * parts: with a value and the part behind it, and so on. A quote can end
 * anywhere.
 *
 * @param rest - The rest of the quote.
 * @param parts - The parts that follow, each behind a value.
 * @param most - The most words that its values can have together.
 * @returns Whether it does.
 */
function goesOn(rest: string, parts: Parts, most: number): boolean {
  const [next, ...others] = parts;
  if (next === undefined) {
    return rest === "";
  }
  if (wordsIn(rest) <= most) {
    return true;
  }
  for (let at = 0; at < rest.length; at += 1) {
    const left = most - wordsIn(rest.slice(0, at));
    const after = rest.slice(at);
    if (left < 0) {
      return false;
    }
    if (
      next.startsWith(after) ||
      (next !== "" &&
        after.startsWith(next) &&
        goesOn(after.slice(next.length), others, left))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a quote is a text of the app, or a piece of one. Its values
 * are less than half of its words.
 *
 * @param quote - The quote.
 * @param parts - The text.
 * @returns Whether it is.
 */
function isPieceOf(quote: string, parts: Parts): boolean {
  const most = Math.ceil(wordsIn(quote) / 2) - 1;
  return parts.some((part, index) => {
    if (part.includes(quote)) {
      return true;
    }
    /*- The quote can begin in the middle of a part, and at a value only
        where the text does. */
    const starts = Array.from(part, (_, from) => part.slice(from));
    const lead = starts.find((start) => quote.startsWith(start)) ?? "";
    return (
      (lead !== "" || part === "") &&
      goesOn(quote.slice(lead.length), parts.slice(index + 1), most)
    );
  });
}

/**
 * Lists what the manual quotes.
 *
 * @returns Each quote, with the line of the element it stands in.
 */
function quotesInManual(): Map<string, number> {
  const manual = readMarkup(repositoryText(`${PAGE_FOLDER}/user-manual.html`));
  return new Map(
    manual.elements
      .filter(({ name }) => BLOCKS.has(name))
      .flatMap((element) =>
        [...textOf(element).matchAll(QUOTED)].map(
          ([, quote = ""]) => [quote, element.line] as const,
        ),
      )
      .filter(([quote]) => wordsIn(quote) >= FEWEST_WORDS),
  );
}

describe("the quotes in the User Manual", () => {
  test("are texts of the app, word for word", () => {
    const texts = textsOfApp();
    const quotes = [...quotesInManual()];
    assert.ok(quotes.length > 0, "the manual quotes nothing");
    const unknown = quotes
      .filter(([quote]) => !texts.some((parts) => isPieceOf(quote, parts)))
      .map(([quote, line]) => `"${quote}" (line ${line})`);
    assert.deepEqual(unknown, [], "quotes that the app does not say");
  });
});

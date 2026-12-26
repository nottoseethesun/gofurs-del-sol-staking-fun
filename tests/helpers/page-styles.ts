/**
 * Test helper: a stylesheet's rules, read without a browser.
 *
 * The tests of the page's stylesheet ask which classes its selectors
 * name, and where a color code is written. This module splits the
 * stylesheet's text into what stands before each `{` (a selector list,
 * or an at-rule) and each declaration. Comments, quoted texts and the
 * addresses inside `url()` are left out first, so nothing in them is
 * taken for a class or a color.
 *
 * @module
 */

/** What stands before a `{`: a selector list, or an at-rule. */
export interface StylePrelude {
  /** Its text, on one line. */
  readonly text: string;
  /** The line it begins on, counted from 1. */
  readonly line: number;
}

/** One declaration: a property and its value. */
export interface StyleDeclaration {
  /** The property's name, as written. */
  readonly property: string;
  /** Its value, on one line. */
  readonly value: string;
  /** The line it begins on, counted from 1. */
  readonly line: number;
  /** What it stands within: each prelude's text, the outermost first. */
  readonly within: ReadonlyArray<string>;
}

/** A stylesheet, as read. */
export interface Styles {
  /** What stands before each `{`, in order. */
  readonly preludes: ReadonlyArray<StylePrelude>;
  /** Each declaration, in order. */
  readonly declarations: ReadonlyArray<StyleDeclaration>;
}

/** A comment, a quoted text, or an address in `url()` without quotes. */
const NOT_READ =
  /\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|url\([^"')]*\)/g;

/** A class in a selector: a point, then a name or an escape. */
const CLASS = /\.([A-Za-z_\\-][\w\\-]*)/g;

/** A color written as a hex code. */
const HEX = /#([0-9a-f]+)\b/gi;

/** A color written by its channels. */
const CHANNELS = /\brgba?\([^)]*\)/gi;

/** How many digits a hex code has. */
const HEX_LENGTHS: ReadonlySet<number> = new Set([3, 4, 6, 8]);

/**
 * Blanks what the read leaves out, and keeps every line where it is.
 *
 * @param css - The stylesheet's text.
 * @returns The text, with each comment, quoted text and bare `url()`
 *   address turned to spaces.
 */
function readable(css: string): string {
  return css.replace(NOT_READ, (left: string) => left.replace(/[^\n]/g, " "));
}

/**
 * Reads a stylesheet into its preludes and its declarations.
 *
 * @param css - The stylesheet's text.
 * @returns What stands before each `{`, and each declaration.
 */
export function readStyles(css: string): Styles {
  const text = readable(css);
  const preludes: Array<StylePrelude> = [];
  const declarations: Array<StyleDeclaration> = [];
  const open: Array<string> = [];
  let start = 0;
  let line = 1;
  let startLine = 1;
  let blank = true;
  let depth = 0;
  const piece = (end: number): string =>
    text.slice(start, end).replace(/\s+/g, " ").trim();
  const declare = (end: number): void => {
    const written = piece(end);
    const colon = written.indexOf(":");
    if (written.startsWith("@")) {
      preludes.push({ text: written, line: startLine });
    } else if (colon !== -1) {
      declarations.push({
        property: written.slice(0, colon).trim(),
        value: written.slice(colon + 1).trim(),
        line: startLine,
        within: [...open],
      });
    }
  };
  const restart = (at: number): void => {
    start = at + 1;
    blank = true;
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (blank && char.trim() !== "") {
      startLine = line;
      blank = false;
    }
    if (char === "\n") {
      line += 1;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    } else if (char === "{" && depth === 0) {
      preludes.push({ text: piece(at), line: startLine });
      open.push(piece(at));
      restart(at);
    } else if ((char === ";" || char === "}") && depth === 0) {
      declare(at);
      restart(at);
      if (char === "}") {
        open.pop();
      }
    }
  }
  return { preludes, declarations };
}

/**
 * Lists the classes a selector names.
 *
 * @param prelude - What stands before a `{`.
 * @returns Each class, without its point, in order.
 */
export function classesNamed(prelude: string): Array<string> {
  return [...prelude.matchAll(CLASS)].map((match) => String(match[1]));
}

/**
 * Lists the color codes a value writes.
 *
 * @param value - A declaration's value.
 * @returns Each hex code, in lower case, a short one written out in
 *   full: `#ABC` is `#aabbcc`. Then each `rgb()` or `rgba()`, in lower
 *   case without spaces.
 */
export function colorCodes(value: string): Array<string> {
  const hex = [...value.matchAll(HEX)]
    .map((match) => String(match[1]).toLowerCase())
    .filter((digits) => HEX_LENGTHS.has(digits.length))
    .map((digits) =>
      digits.length < 6 ? [...digits].map((d) => d + d).join("") : digits,
    )
    .map((digits) => `#${digits}`);
  const channels = [...value.matchAll(CHANNELS)].map((match) =>
    match[0].toLowerCase().replace(/\s+/g, ""),
  );
  return [...hex, ...channels];
}

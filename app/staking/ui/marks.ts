/**
 * Lines of text with amounts of tokens, as the page writes them.
 *
 * An amount of the staked token has the token's mark in front of it:
 * the coin's logo where the page has one (`token-logos.ts`), and the
 * token's symbol as text, such as `$gofurs`, where it has none. Each
 * amount is written with both, and the style sheet shows the one that
 * holds. So a logo that comes late reaches every amount at once. An
 * amount of any other token has its ticker after it, as in `1.5 SOL`.
 *
 * An amount of the staking token has `$sGOFURS` after it, and the
 * token's logo in front where the page has that one. The two logos look
 * much alike, so the text says which token it is.
 *
 * Where only text can stand, as in a chart's tooltip or a label read
 * aloud, there is no logo. A table names the token once, in the heading
 * of a column, and its cells hold numbers alone.
 *
 * A line can hold a time still to come as well, such as the one at which
 * a stake unlocks. It has the day of the week in front (`time-mark.ts`).
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { bothTimes } from "./format.ts";
import { timeMarks } from "./time-mark.ts";

/** A token, as far as writing an amount of it needs. */
export interface AmountToken {
  /** Its ticker. */
  readonly symbol: string;
  /** How many decimal places its smallest unit is. */
  readonly decimals: number;
}

/** An amount of a token. */
export interface Amount {
  /** The amount, in the token's smallest unit. */
  readonly amount: string | bigint;
  /** The token. */
  readonly token: AmountToken;
  /** How many decimal places to show; all of them when omitted. */
  readonly places?: number;
}

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

/** A time still to come. */
export interface TimeAhead {
  /** The time, in milliseconds since 1970. */
  readonly ahead: number;
}

/** A piece of a line: text as it is, an amount, or a time still to come. */
export type Piece = string | Amount | TimeAhead;

/** The pool's tokens whose amounts have a logo in front. */
export interface PoolTokens {
  /** The staked token. */
  readonly token: AmountToken;
  /** The staking token. */
  readonly stakeToken: AmountToken;
}

/** Writes amounts of tokens. */
export interface TokenMarks {
  /** Names the pool's tokens, once the pool is read. */
  readonly setPool: (pool: PoolTokens) => void;
  /**
   * Replaces an element's content with a line of text and amounts.
   *
   * @param element - The element.
   * @param pieces - The line's pieces, in order.
   */
  readonly put: (element: Element, ...pieces: ReadonlyArray<Piece>) => void;
  /**
   * Names the staked token in the heading of a table's column: by its
   * logo, or by its text in brackets where the page has no logo.
   *
   * @param heading - The heading, with a place for each of the two.
   */
  readonly head: (heading: Element) => void;
  /**
   * Writes a line of text and amounts as plain text.
   *
   * @param pieces - The line's pieces, in order.
   * @returns The line.
   */
  readonly text: (...pieces: ReadonlyArray<Piece>) => string;
}

/**
 * Writes an amount's number.
 *
 * @param amount - The amount.
 * @returns Such as `1,234.5`.
 */
function numberOf(amount: Amount): string {
  return formatAmount(
    BigInt(amount.amount),
    amount.token.decimals,
    amount.places,
  );
}

/**
 * Whether two tokens are the same, as far as writing an amount goes.
 *
 * @param one - The one.
 * @param other - The other; `undefined` when it is not known yet.
 * @returns Whether they are.
 */
function isSame(one: AmountToken, other: AmountToken | undefined): boolean {
  return one.symbol === other?.symbol && one.decimals === other.decimals;
}

/**
 * Builds the writer of amounts.
 *
 * @param text - The text that stands in for the coin's logo.
 * @returns The writer.
 */
export function tokenMarks(text: string): TokenMarks {
  let pool: PoolTokens | null = null;

  const plain = (piece: Piece): string => {
    if (typeof piece === "string") {
      return piece;
    }
    if ("ahead" in piece) {
      return bothTimes(piece.ahead, { weekday: true });
    }
    /*- A space that does not break: a number stays on the line of
        its token. */
    if (isSame(piece.token, pool?.token)) {
      return `${text}${TIED}${numberOf(piece)}`;
    }
    const { symbol } = piece.token;
    const name = isSame(piece.token, pool?.stakeToken) ? `$${symbol}` : symbol;
    return `${numberOf(piece)}${TIED}${name}`;
  };

  /** Fills in the staked token's mark: its logo's name, and its text. */
  const mark = (root: Element, written: string): void => {
    part(root, "logo", HTMLSpanElement).setAttribute("aria-label", text);
    part(root, "mark", HTMLSpanElement).textContent = written;
  };

  /** One amount of the staked token, with its mark in front. */
  const marked = (amount: Amount): Element => {
    const root = cloneTemplate("gofurs-amount-template", HTMLSpanElement);
    mark(root, text);
    part(root, "number", HTMLSpanElement).textContent = numberOf(amount);
    return root;
  };

  /** One amount of the staking token, with its logo in front. */
  const withLogo = (amount: Amount): Element => {
    const root = cloneTemplate(
      "gofurs-staking-amount-template",
      HTMLSpanElement,
    );
    part(root, "number", HTMLSpanElement).textContent = plain(amount);
    return root;
  };

  const shown = (piece: Piece): Element | string | Array<Element | string> => {
    if (typeof piece === "string") {
      return piece;
    }
    if ("ahead" in piece) {
      return timeMarks(piece.ahead);
    }
    if (isSame(piece.token, pool?.token)) {
      return marked(piece);
    }
    return isSame(piece.token, pool?.stakeToken)
      ? withLogo(piece)
      : plain(piece);
  };

  return {
    setPool: (tokens) => {
      pool = tokens;
    },
    put: (element, ...pieces) => {
      element.replaceChildren(...pieces.flatMap(shown));
    },
    head: (heading) => {
      mark(heading, `(${text})`);
    },
    text: (...pieces) => pieces.map(plain).join(""),
  };
}

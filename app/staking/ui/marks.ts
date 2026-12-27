/**
 * Amounts of tokens, as the page writes them.
 *
 * An amount of the staked token has the token's mark in front of it:
 * the coin's logo where the page has one (`coin-logo.ts`), and the
 * token's symbol as text, such as `$gofurs`, where it has none. Each
 * amount is written with both, and the style sheet shows the one that
 * holds. So a logo that comes late reaches every amount at once. An
 * amount of any other token has its ticker after it, as in `1.5 SOL`.
 *
 * Where only text can stand, as in a chart's tooltip, a table or a
 * label read aloud, the mark is the text.
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";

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

/** A piece of a line: text as it is, or an amount. */
export type Piece = string | Amount;

/** Writes amounts of tokens. */
export interface TokenMarks {
  /**
   * Names the staked token, once the pool is read. Amounts of it get
   * the mark.
   */
  readonly setToken: (token: AmountToken) => void;
  /**
   * Replaces an element's content with a line of text and amounts.
   *
   * @param element - The element.
   * @param pieces - The line's pieces, in order.
   */
  readonly put: (element: Element, ...pieces: ReadonlyArray<Piece>) => void;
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
 * Builds the writer of amounts.
 *
 * @param text - The text that stands in for the coin's logo.
 * @returns The writer.
 */
export function tokenMarks(text: string): TokenMarks {
  let staked: AmountToken | null = null;

  const isStaked = (token: AmountToken): boolean =>
    staked !== null &&
    token.symbol === staked.symbol &&
    token.decimals === staked.decimals;

  const plain = (piece: Piece): string => {
    if (typeof piece === "string") {
      return piece;
    }
    /*- A space that does not break: a number stays on the line of
        its token. */
    return isStaked(piece.token)
      ? `${text}${TIED}${numberOf(piece)}`
      : `${numberOf(piece)}${TIED}${piece.token.symbol}`;
  };

  /** One amount of the staked token, with its mark in front. */
  const marked = (amount: Amount): Element => {
    const root = cloneTemplate("gofurs-amount-template", HTMLSpanElement);
    part(root, "logo", HTMLSpanElement).setAttribute("aria-label", text);
    part(root, "mark", HTMLSpanElement).textContent = text;
    part(root, "number", HTMLSpanElement).textContent = numberOf(amount);
    return root;
  };

  return {
    setToken: (token) => {
      staked = token;
    },
    put: (element, ...pieces) => {
      element.replaceChildren(
        ...pieces.map((piece) =>
          typeof piece !== "string" && isStaked(piece.token)
            ? marked(piece)
            : plain(piece),
        ),
      );
    },
    text: (...pieces) => pieces.map(plain).join(""),
  };
}

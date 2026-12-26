/**
 * Amounts of tokens, as the page writes them.
 *
 * An amount of the staked token has the token's mark in front of it:
 * the coin's logo when the build saved one, and the token's symbol as
 * text, such as `$gofurs`, when it did not. The server says which
 * (`ClientInfo.tokenMark`): an address that begins with a slash is the
 * logo's, and anything else is the text. An amount of any other token
 * has its ticker after it, as in `1.5 SOL`.
 *
 * Where only text can stand, as in a chart's tooltip, a table or a
 * label read aloud, the mark is the text.
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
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
 * Tells a logo's address from the text that stands in for a logo.
 *
 * @param mark - What the server gave as the token's mark.
 * @returns `true` when it is the address of an image.
 */
export function isLogoAddress(mark: string): boolean {
  return mark.startsWith("/");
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
 * @param mark - The token's mark, as the server gave it: the saved
 *   logo's address, or the text.
 * @param text - The text that stands in for the logo.
 * @returns The writer.
 */
export function tokenMarks(mark: string, text: string): TokenMarks {
  let staked: AmountToken | null = null;
  /*- Set when the browser could not load the logo. Every amount
      written afterward has the text in front. */
  let logoFailed = !isLogoAddress(mark);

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
    const logo = part(root, "logo", HTMLImageElement);
    const words = part(root, "mark", HTMLSpanElement);
    part(root, "number", HTMLSpanElement).textContent = numberOf(amount);
    const useText = (): void => {
      logoFailed = true;
      logo.remove();
      words.textContent = text;
      root.prepend(words);
    };
    if (logoFailed) {
      useText();
      return root;
    }
    words.remove();
    logo.alt = text;
    logo.addEventListener(
      "error",
      () => {
        if (!logoFailed) {
          pageLog.warn(
            `[page] the coin's logo did not load, so amounts show ${text}`,
          );
        }
        useText();
      },
      { once: true },
    );
    logo.src = mark;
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

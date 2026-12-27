/**
 * The list of the largest stakers, in the Stats section: a table with
 * a row for each of them, the largest share of the pool first.
 *
 * The server sends the list ready (`StatsView.stakerList`): each
 * staker's place, its wallet, the Sea Creature size of its share, the
 * share, the tokens it has staked and how many stakes it has open. The
 * server cuts the list at a length it sets. So the title says how many
 * stakers are listed, and a line under it says how many the pool has.
 *
 * The list and its rows are copies of the page's own templates. A
 * hundred rows are long, so the table scrolls inside a place of its
 * own, which the keyboard reaches. In a narrow place the stylesheet
 * turns each row into a card. A card writes each figure after the name
 * of its column, which the cell carries in `data-label`.
 *
 * The heading "Staked" has the staked token's logo beside it, so a row
 * holds the number alone. A card has no headings, and its name of that
 * column has the token's text in brackets.
 *
 * Each wallet is a link to its page on the block explorer the server
 * names. The link shows the address in a short form, and the whole
 * address is the link's title, as on the page's other links to a
 * holder.
 *
 * The row of the connected wallet is tinted, and marked in words too.
 * A line above the table says where that row is, or that the wallet is
 * not listed.
 *
 * The rows are built again only when what they say changes. So a
 * person reading the list keeps their place while the figures are read
 * again. When the rows are built again, the focus goes back to the
 * wallet it was on.
 *
 * @module
 */
import { formatShare } from "../../../lib/format-amount.ts";
import type { ListedStaker, StatsView } from "../../../lib/staking/stats.ts";
import type { TokenView } from "../../../lib/staking/view-types.ts";
import { setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { NO_OPEN_STAKES, wordsFor, type Words } from "./chart-words.ts";
import type { ClientInfo } from "./client-info.ts";
import { MISSING, countText } from "./format.ts";
import type { TokenMarks } from "./marks.ts";
import { sizeMark } from "./size-mark.ts";

/** What the list uses from the rest of the page. */
export interface StakerListDeps {
  /** Where the list goes. */
  readonly host: Element;
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** Opens the help topic of a key, as a circled "i" does. */
  readonly help: (key: string) => void;
}

/** The list of the largest stakers. */
export interface StakerList {
  /** Lists the stakers of the figures read, in the staked token. */
  readonly draw: (stats: StatsView, token: TokenView) => void;
  /** Says, in the list's place, why there is no list. */
  readonly say: (message: string) => void;
  /** Marks the row of the connected wallet; `null` when none is. */
  readonly setWallet: (owner: string | null) => void;
}

/** What a row says: the text of each of its cells. */
interface RowText {
  /** The staker's wallet. */
  readonly owner: string;
  /** Its place among the stakers. */
  readonly rank: string;
  /** The name of a well-known account; `null` for any other. */
  readonly label: string | null;
  /** The Sea Creature size of its share. */
  readonly size: string;
  /** Its share of the pool, as a percentage. */
  readonly share: string;
  /** The tokens it has staked, in the token's smallest unit. */
  readonly tokens: string;
  /** How many stakes it has open. */
  readonly stakes: string;
}

/** A row of the list, in the page. */
interface Line {
  /** The staker's wallet. */
  readonly owner: string;
  /** Its place among the stakers. */
  readonly rank: string;
  /** The row. */
  readonly row: HTMLTableRowElement;
  /** The link to the wallet's page on the block explorer. */
  readonly link: HTMLAnchorElement;
  /** The words that mark the row of the connected wallet. */
  readonly mark: HTMLSpanElement;
}

/** The help topic that the list's circled "i" opens. */
const HELP_KEY = "staker-list";

/** The list's title while it lists no one. */
const TITLE = "The Largest Stakers, by Share of the Pool";

/** What the list says of a connected wallet that it does not hold. */
const NOT_LISTED = "Your wallet is not in this list.";

/** The class of the connected wallet's row. */
const OWN_ROW = "gofurs-staker-own";

/**
 * Writes the list's title.
 *
 * @param listed - How many stakers are listed.
 * @returns Such as `The 100 Largest Stakers, by Share of the Pool`.
 */
function titleOf(listed: number): string {
  if (listed === 0) {
    return TITLE;
  }
  return listed === 1
    ? "The Largest Staker, by Share of the Pool"
    : `The ${countText(listed)} Largest Stakers, by Share of the Pool`;
}

/**
 * Says what the list is cut from, and where its links lead.
 *
 * @param listed - How many stakers are listed: one at least.
 * @param stakers - How many stakers the pool has.
 * @param explorer - The block explorer's name.
 * @returns The sentences under the title.
 */
function noteOf(listed: number, stakers: number, explorer: string): string {
  const leads = `An address opens that wallet on ${explorer}, in a new tab.`;
  if (listed < stakers) {
    const these =
      listed === 1
        ? "This is the one with the largest share."
        : `These are the ${countText(listed)} with the largest shares.`;
    return `The pool has ${countText(stakers)} stakers. ${these} ${leads}`;
  }
  return listed === 1
    ? `The pool has 1 staker. ${leads}`
    : `These are all ${countText(listed)} of the pool's stakers. ${leads}`;
}

/**
 * Says where the connected wallet stands in the list.
 *
 * @param rank - The place of the wallet's row; `null` when the list
 *   does not hold the wallet.
 * @returns The sentence above the table.
 */
function ownText(rank: string | null): string {
  return rank === null
    ? NOT_LISTED
    : `Your wallet is number ${rank} in this list.`;
}

/**
 * Writes the cells of a staker's row.
 *
 * @param staker - The staker.
 * @returns The text of each cell, with `---` for a figure that is
 *   missing.
 */
function textOf(staker: ListedStaker): RowText {
  return {
    owner: staker.owner,
    rank: countText(staker.rank),
    label: staker.label,
    size: staker.seaCreature === "" ? MISSING : staker.seaCreature,
    share: Number.isFinite(staker.poolShare)
      ? formatShare(staker.poolShare)
      : MISSING,
    tokens: staker.tokens,
    stakes: countText(staker.stakes),
  };
}

/**
 * Builds a staker's row.
 *
 * @param text - What the row says.
 * @param words - Writes the amounts, and a wallet's link to the block
 *   explorer.
 * @param staked - The name of the column of the staked tokens, in a card.
 * @returns The row, not yet in the page.
 * @throws When the page's template lacks a part of the row.
 */
function lineOf(text: RowText, words: Words, staked: string): Line {
  const row = cloneTemplate("gofurs-staker-row-template", HTMLTableRowElement);
  const cell = (name: string): HTMLTableCellElement =>
    part(row, name, HTMLTableCellElement);
  const name = part(row, "label", HTMLSpanElement);
  const link = part(row, "link", HTMLAnchorElement);
  const mark = part(row, "yours", HTMLSpanElement);
  const to = words.link(text.owner, text.label);
  cell("rank").textContent = text.rank;
  if (to.lead === "") {
    name.remove();
  } else {
    name.textContent = to.lead;
  }
  link.href = to.href;
  link.title = to.title;
  link.textContent = to.text;
  cell("size").replaceChildren(sizeMark(text.size));
  cell("share").textContent = text.share;
  cell("staked").dataset.label = staked;
  cell("staked").textContent = words.number(text.tokens);
  cell("stakes").textContent = text.stakes;
  return { owner: text.owner, rank: text.rank, row, link, mark };
}

/**
 * Builds the list of the largest stakers, and puts it in its place in
 * the page. It lists no one until `draw` is called.
 *
 * @param deps - What the list uses from the rest of the page.
 * @returns The list.
 * @throws When the page's template lacks a part of the list.
 */
export function createStakerList(deps: StakerListDeps): StakerList {
  const root = cloneTemplate("gofurs-staker-list-template", HTMLDivElement);
  const title = part(root, "title", HTMLHeadingElement);
  const note = part(root, "note", HTMLParagraphElement);
  const own = part(root, "own", HTMLParagraphElement);
  const empty = part(root, "empty", HTMLParagraphElement);
  const scroll = part(root, "scroll", HTMLElement);
  const rows = part(root, "rows", HTMLTableSectionElement);
  /*- The rows in the page, and what they say, as text. Rows that say
      the same are left alone. */
  let lines: ReadonlyArray<Line> = [];
  let filled = "";
  /*- Whether the list is in view, or words stand in its place. */
  let shown = false;
  /*- The connected wallet; none while no wallet is connected. */
  let wallet: string | null = null;
  /*- The wallet whose link holds the focus; none while the focus is
      elsewhere. */
  let focused: string | null = null;

  /*- Marks the connected wallet's row, and says where it is. */
  const markOwn = (): void => {
    let rank: string | null = null;
    for (const line of lines) {
      const mine = line.owner === wallet;
      line.row.classList.toggle(OWN_ROW, mine);
      setVisible(line.mark, mine);
      if (mine) {
        rank = line.rank;
      }
    }
    own.textContent = shown && wallet !== null ? ownText(rank) : "";
  };

  const build = (texts: ReadonlyArray<RowText>, token: TokenView): void => {
    const words = wordsFor(deps.info, deps.marks, token);
    const staked = `Staked (${deps.info.tokenText})`;
    /*- Taking the rows out of the page takes the focus from them, so
        the wallet it was on is noted first. */
    const held = focused;
    lines = texts.map((text) => {
      const line = lineOf(text, words, staked);
      line.link.addEventListener("focus", () => {
        focused = line.owner;
      });
      line.link.addEventListener("blur", () => {
        focused = null;
      });
      return line;
    });
    rows.replaceChildren(...lines.map((line) => line.row));
    focused = null;
    if (held !== null) {
      const again = lines.find((line) => line.owner === held);
      (again?.link ?? scroll).focus();
    }
  };

  /*- Shows the list under its title, or the words that stand in its
      place: `message` is `null` for the list. */
  const show = (
    heading: string,
    sentence: string,
    message: string | null,
  ): void => {
    title.textContent = heading;
    note.textContent = sentence;
    empty.textContent = message ?? "";
    shown = message === null;
    setVisible(empty, !shown);
    setVisible(scroll, shown);
    markOwn();
  };

  part(root, "info", HTMLButtonElement).addEventListener("click", () => {
    deps.help(HELP_KEY);
  });
  title.textContent = TITLE;
  deps.marks.head(part(root, "staked", HTMLTableCellElement));
  deps.host.append(root);

  return {
    draw: (stats, token) => {
      const texts = stats.stakerList.map(textOf);
      const next = JSON.stringify([
        token.mint,
        token.symbol,
        token.decimals,
        texts,
      ]);
      if (next !== filled) {
        filled = next;
        build(texts, token);
      }
      if (texts.length === 0) {
        show(TITLE, "", NO_OPEN_STAKES);
      } else {
        show(
          titleOf(texts.length),
          noteOf(texts.length, stats.stakers, deps.info.explorer.name),
          null,
        );
      }
    },
    say: (message) => {
      show(TITLE, "", message);
    },
    setWallet: (owner) => {
      wallet = owner;
      markOwn();
    },
  };
}

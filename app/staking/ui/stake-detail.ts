/**
 * One stake in full, under the timeline of a wallet's stakes: what
 * was staked and for how long, its weight and its shares, its dates,
 * what it earned in each reward token, and links to its receipt and
 * its transactions on the block explorer.
 *
 * The stake's facts are first written as text alone ({@link detailOf})
 * and then put in the page. The panel is filled again only when that
 * text changes. So a person reading it, or standing on one of its
 * links, keeps their place while the figures are read again.
 *
 * A value the page does not have is written as `---`. That is so for
 * what a stake was paid while the wallet's past transactions are not
 * read: the panel then says so in a line of its own.
 *
 * Each amount has its value in US dollars under it, at today's prices
 * whatever the stake's days are (`stake-worth.ts`), and a line names
 * the prices. The values change with the prices, every few minutes.
 * They are written in their places on their own, and nothing else in
 * the panel is filled again for them.
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import type { PoolView } from "../../../lib/staking/view-types.ts";
import { setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import type { ClientInfo } from "./client-info.ts";
import {
  MISSING,
  bothTimes,
  countText,
  daysText,
  unitText,
  weightText,
} from "./format.ts";
import { showAddress, showTransaction } from "./links.ts";
import type { Amount, Piece, TokenMarks } from "./marks.ts";
import {
  NOT_UNSTAKED,
  STATE_WORDS,
  unstakedText,
  type DrawnStakes,
  type StakeFacts,
  type StakeState,
} from "./stake-facts.ts";
import { pricesUsed } from "./stake-worth.ts";
import { worthText, type Holding } from "./usd.ts";

/** What a stake earned in one reward token. */
export interface RewardDetail {
  /** What the amounts are of, such as `Rewards in SOL`. */
  readonly heading: string;
  /** What the stake was paid; `null` when that is not known. */
  readonly paid: Holding | null;
  /** What it may claim now; `null` when that is not known. */
  readonly claimable: Holding | null;
  /** The two together; `null` when either is not known. */
  readonly earned: Holding | null;
}

/** What the amounts of one reward token are worth in US dollars. */
export interface RewardWorth {
  /** Of what the stake was paid. */
  readonly paid: string;
  /** Of what it may claim now. */
  readonly claimable: string;
  /** Of the two together. */
  readonly earned: string;
}

/** What a stake's amounts are worth in US dollars, as text. */
export interface StakeWorth {
  /** Of the tokens staked. */
  readonly amount: string;
  /** Of what it earned, a part for each reward token. */
  readonly rewards: ReadonlyArray<RewardWorth>;
  /** Which prices the values use. */
  readonly prices: string;
}

/** One stake in full, as text. */
export interface StakeDetail {
  /** The stake's name, such as `Stake 3, Staked 2026-11-20`. */
  readonly title: string;
  /** Where it stands. */
  readonly state: StakeState;
  /** The tokens staked. */
  readonly amount: Holding;
  /** The lock-up, in days. */
  readonly lockup: string;
  /** The stake's weight. */
  readonly weight: string;
  /** The stake's shares. */
  readonly shares: string;
  /** When it was made. */
  readonly deposited: string;
  /** What the end of its lock-up is called: ahead, or gone by. */
  readonly unlocksLabel: string;
  /** When its lock-up ends: a time still to come, or one gone by. */
  readonly unlocks: Piece;
  /** When it was unstaked. */
  readonly ended: string;
  /** How many transactions claimed its rewards. */
  readonly claims: string;
  /** The receipt's address. */
  readonly receipt: string;
  /** The transaction that made it; `null` when it was not found. */
  readonly deposit: string | null;
  /** The transaction that unstaked it; `null` when there is none. */
  readonly withdraw: string | null;
  /** What stands for the unstake transaction when there is none. */
  readonly noWithdraw: string;
  /** What it earned, a part for each reward token. */
  readonly rewards: ReadonlyArray<RewardDetail>;
  /** Whether what it was paid is known. */
  readonly paidKnown: boolean;
  /** What its amounts are worth. */
  readonly worth: StakeWorth;
}

/** What the panel uses from the rest of the page. */
export interface StakeDetailDeps {
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
}

/** The panel of one stake in full. */
export interface StakeDetailPanel {
  /** Shows a stake; `null` hides the panel. */
  readonly show: (detail: StakeDetail | null) => void;
}

/**
 * Writes what a stake earned in each of the pool's reward tokens.
 *
 * @param facts - The stake.
 * @param pool - The pool.
 * @param staked - How the staked token is named in text.
 * @returns A part for each reward vault, in the pool's order.
 */
function rewardsOf(
  facts: StakeFacts,
  pool: PoolView,
  staked: string,
): Array<RewardDetail> {
  const { stake } = facts;
  return pool.rewards.map((reward, place) => {
    const { token } = reward;
    const paid = stake.paid?.[place];
    const claimable = stake.claimable[place];
    const amount = (value: string | undefined): Holding | null =>
      value === undefined ? null : { amount: value, token };
    return {
      heading:
        token.mint === pool.token.mint
          ? `Rewards in ${staked}`
          : `Rewards in ${unitText(token)}`,
      paid: amount(paid),
      claimable: amount(claimable),
      earned:
        paid === undefined || claimable === undefined
          ? null
          : amount((BigInt(paid) + BigInt(claimable)).toString()),
    };
  });
}

/**
 * Writes what a stake's amounts are worth.
 *
 * @param amount - The tokens staked.
 * @param rewards - What it earned in each reward token.
 * @param drawn - The pool, and today's prices.
 * @returns The values, as text; `---` for an amount that is not known,
 *   and for one whose token has no price.
 */
function worthOfStake(
  amount: Holding,
  rewards: ReadonlyArray<RewardDetail>,
  { pool, prices }: Pick<DrawnStakes, "pool" | "prices">,
): StakeWorth {
  const value = (of: Holding | null): string =>
    of === null ? MISSING : worthText([of], prices);
  return {
    amount: value(amount),
    rewards: rewards.map((reward) => ({
      paid: value(reward.paid),
      claimable: value(reward.claimable),
      earned: value(reward.earned),
    })),
    prices: pricesUsed(pool, prices),
  };
}

/**
 * Writes one stake in full.
 *
 * @param facts - The stake.
 * @param drawn - The pool, which names the tokens, and today's prices.
 * @param staked - How the staked token is named in text, such as
 *   `$gofurs`.
 * @returns The stake's facts, as text.
 */
export function detailOf(
  facts: StakeFacts,
  drawn: Pick<DrawnStakes, "pool" | "prices">,
  staked: string,
): StakeDetail {
  const { stake } = facts;
  const { pool } = drawn;
  const amount = { amount: stake.amount, token: pool.token };
  const rewards = rewardsOf(facts, pool, staked);
  return {
    title: facts.name,
    state: facts.state,
    amount,
    lockup: daysText(stake.lockupSeconds),
    weight: stake.weight === null ? MISSING : weightText(stake.weight),
    /*- Shares are counted in the staked token's smallest unit, so
        they are written with its decimal places. They are no amount
        of tokens, and so carry no mark. */
    shares:
      stake.shares === null
        ? MISSING
        : `${formatAmount(BigInt(stake.shares), pool.token.decimals)} shares`,
    deposited: bothTimes(stake.depositedAt),
    unlocksLabel: facts.state === "locked" ? "Unlocks On" : "Unlocked On",
    unlocks:
      facts.state === "locked"
        ? { ahead: stake.unlocksAt }
        : bothTimes(stake.unlocksAt),
    ended: unstakedText(stake),
    claims: stake.claims === null ? MISSING : countText(stake.claims),
    receipt: stake.receipt,
    deposit: stake.depositSignature,
    withdraw: stake.withdrawSignature,
    noWithdraw: stake.open ? NOT_UNSTAKED : MISSING,
    rewards,
    paidKnown: stake.paid !== null,
    worth: worthOfStake(amount, rewards, drawn),
  };
}

/**
 * Builds the panel, in its place in the page.
 *
 * @param root - The panel's element, a copy of the page's own markup.
 * @param deps - What the panel uses from the rest of the page.
 * @returns The panel.
 * @throws When the markup lacks a part the panel fills.
 */
export function createStakeDetail(
  root: HTMLElement,
  deps: StakeDetailDeps,
): StakeDetailPanel {
  const { info, marks } = deps;
  const at = (name: string): HTMLElement => part(root, name, HTMLElement);
  const state = at("state");
  const rewards = at("rewards");
  const unread = at("unread");
  /*- The panel as it was last filled, as text. A panel whose text is
      the same is left alone. */
  let filled = "";
  /*- The parts of the panel for each reward token, in order. */
  let blocks: ReadonlyArray<Element> = [];

  const put = (place: Element, amount: Amount | null): void => {
    if (amount === null) {
      place.textContent = MISSING;
    } else {
      marks.put(place, amount);
    }
  };
  /*- A link to the block explorer in a place, or the words that stand
      there when there is nothing to link to. */
  const link = (
    name: string,
    value: string | null,
    none: string,
    show: (anchor: HTMLAnchorElement, info: ClientInfo, value: string) => void,
  ): void => {
    if (value === null) {
      at(name).textContent = none;
      return;
    }
    const anchor = cloneTemplate(
      "gofurs-timeline-link-template",
      HTMLAnchorElement,
    );
    show(anchor, info, value);
    at(name).replaceChildren(anchor);
  };
  const rewardBlock = (reward: RewardDetail): Element => {
    const block = cloneTemplate(
      "gofurs-timeline-reward-template",
      HTMLDivElement,
    );
    part(block, "token", HTMLElement).textContent = reward.heading;
    put(part(block, "paid", HTMLElement), reward.paid);
    put(part(block, "claimable", HTMLElement), reward.claimable);
    put(part(block, "earned", HTMLElement), reward.earned);
    return block;
  };
  const fill = (detail: Omit<StakeDetail, "worth">): void => {
    at("title").textContent = detail.title;
    state.textContent = STATE_WORDS[detail.state];
    state.classList.toggle("gofurs-tag-good", detail.state === "unlocked");
    state.classList.toggle("gofurs-tag-warning", detail.state === "locked");
    put(at("amount"), detail.amount);
    at("lockup").textContent = detail.lockup;
    at("weight").textContent = detail.weight;
    at("shares").textContent = detail.shares;
    at("deposited").textContent = detail.deposited;
    at("unlocks-label").textContent = detail.unlocksLabel;
    marks.put(at("unlocks"), detail.unlocks);
    at("ended").textContent = detail.ended;
    at("claims").textContent = detail.claims;
    link("receipt", detail.receipt, MISSING, showAddress);
    link("deposit", detail.deposit, MISSING, showTransaction);
    link("withdraw", detail.withdraw, detail.noWithdraw, showTransaction);
    blocks = detail.rewards.map(rewardBlock);
    rewards.replaceChildren(...blocks);
    setVisible(unread, !detail.paidKnown);
  };
  /*- Writes the values into the panel as it stands. No element is
      made again, so a link that has the focus keeps it. */
  const value = (worth: StakeWorth): void => {
    at("amount-usd").textContent = worth.amount;
    at("prices").textContent = worth.prices;
    blocks.forEach((block, place) => {
      const of = worth.rewards[place];
      const put = (name: string, text: string | undefined): void => {
        part(block, name, HTMLElement).textContent = text ?? MISSING;
      };
      put("paid-usd", of?.paid);
      put("claimable-usd", of?.claimable);
      put("earned-usd", of?.earned);
    });
  };

  return {
    show: (detail) => {
      setVisible(root, detail !== null);
      if (detail === null) {
        return;
      }
      const { worth, ...facts } = detail;
      const text = JSON.stringify(facts);
      if (text !== filled) {
        filled = text;
        fill(facts);
      }
      value(worth);
    },
  };
}

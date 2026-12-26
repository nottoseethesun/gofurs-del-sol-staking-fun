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
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import type { PoolView } from "../../../lib/staking/view-types.ts";
import { setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import type { AppInfo } from "../server/routes.ts";
import {
  MISSING,
  bothTimes,
  countText,
  daysText,
  weightText,
} from "./format.ts";
import { showAddress, showTransaction } from "./links.ts";
import type { Amount, TokenMarks } from "./marks.ts";
import {
  NOT_UNSTAKED,
  STATE_WORDS,
  unstakedText,
  type StakeFacts,
  type StakeState,
} from "./stake-facts.ts";

/** What a stake earned in one reward token. */
export interface RewardDetail {
  /** What the amounts are of, such as `Rewards in SOL`. */
  readonly heading: string;
  /** What the stake was paid; `null` when that is not known. */
  readonly paid: Amount | null;
  /** What it may claim now; `null` when that is not known. */
  readonly claimable: Amount | null;
  /** The two together; `null` when either is not known. */
  readonly earned: Amount | null;
}

/** One stake in full, as text. */
export interface StakeDetail {
  /** The stake's name, such as `Stake 3, staked 2026-11-20`. */
  readonly title: string;
  /** Where it stands. */
  readonly state: StakeState;
  /** The tokens staked. */
  readonly amount: Amount;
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
  /** When its lock-up ends. */
  readonly unlocks: string;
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
}

/** What the panel uses from the rest of the page. */
export interface StakeDetailDeps {
  /** What the server told the page when it opened. */
  readonly info: AppInfo;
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
    const amount = (value: string | undefined): Amount | null =>
      value === undefined ? null : { amount: value, token };
    return {
      heading:
        token.mint === pool.token.mint
          ? `Rewards in ${staked}`
          : `Rewards in ${token.symbol}`,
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
 * Writes one stake in full.
 *
 * @param facts - The stake.
 * @param pool - The pool: it names the tokens.
 * @param staked - How the staked token is named in text, such as
 *   `$gofurs`.
 * @returns The stake's facts, as text.
 */
export function detailOf(
  facts: StakeFacts,
  pool: PoolView,
  staked: string,
): StakeDetail {
  const { stake } = facts;
  return {
    title: facts.name,
    state: facts.state,
    amount: { amount: stake.amount, token: pool.token },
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
    unlocksLabel: facts.state === "locked" ? "Unlocks on" : "Unlocked on",
    unlocks: bothTimes(stake.unlocksAt),
    ended: unstakedText(stake),
    claims: stake.claims === null ? MISSING : countText(stake.claims),
    receipt: stake.receipt,
    deposit: stake.depositSignature,
    withdraw: stake.withdrawSignature,
    noWithdraw: stake.open ? NOT_UNSTAKED : MISSING,
    rewards: rewardsOf(facts, pool, staked),
    paidKnown: stake.paid !== null,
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
    show: (anchor: HTMLAnchorElement, info: AppInfo, value: string) => void,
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
  const fill = (detail: StakeDetail): void => {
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
    at("unlocks").textContent = detail.unlocks;
    at("ended").textContent = detail.ended;
    at("claims").textContent = detail.claims;
    link("receipt", detail.receipt, MISSING, showAddress);
    link("deposit", detail.deposit, MISSING, showTransaction);
    link("withdraw", detail.withdraw, detail.noWithdraw, showTransaction);
    rewards.replaceChildren(...detail.rewards.map(rewardBlock));
    setVisible(unread, !detail.paidKnown);
  };

  return {
    show: (detail) => {
      setVisible(root, detail !== null);
      if (detail === null) {
        return;
      }
      const text = JSON.stringify(detail);
      if (text !== filled) {
        filled = text;
        fill(detail);
      }
    },
  };
}

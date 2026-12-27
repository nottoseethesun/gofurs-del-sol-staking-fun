/**
 * One of the wallet's open stakes, as a row of the card "Your
 * Stakes": what was staked, for how long, when, what it may claim,
 * and its two actions.
 *
 * A row is made once for a stake, from the page's own template, and
 * then filled again at every read. So the focus stays where it is
 * while the figures change under it.
 *
 * The row says why an action cannot be taken, next to the button that
 * is off: nothing to claim yet, the lock-up still running, or too few
 * staking tokens to return.
 *
 * @module
 */
import { formatShare } from "../../../lib/format-amount.ts";
import type {
  PoolView,
  StakeView,
  WalletView,
} from "../../../lib/staking/view-types.ts";
import { onPress } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import {
  DOT,
  bothTimes,
  daysText,
  spanText,
  tokenText,
  weightText,
} from "./format.ts";
import type { Piece, TokenMarks } from "./marks.ts";
import { worthText, type Prices } from "./usd.ts";

/** What a row is filled from. */
export interface RowFacts {
  /** The stake. */
  readonly stake: StakeView;
  /** The pool, as read with the stake. */
  readonly pool: PoolView;
  /** The wallet, as read with the stake. */
  readonly wallet: WalletView;
  /** The prices of that read. */
  readonly prices: Prices;
  /**
   * Why no action can be taken now, such as a transaction on its way;
   * `null` when one can.
   */
  readonly held: string | null;
}

/** What a row's buttons do. */
export interface RowActions {
  /** Claims the stake's rewards. */
  readonly claim: (stake: StakeView) => void;
  /** Unstakes it. */
  readonly unstake: (stake: StakeView) => void;
}

/** A stake's row. */
export interface StakeRow {
  /** The row's element. */
  readonly element: HTMLLIElement;
  /** Fills the row again. */
  readonly fill: (facts: RowFacts) => void;
}

/**
 * What a stake, or a wallet, may claim now, as a line's pieces.
 *
 * @param claimable - What it may claim from each reward vault, in the
 *   pool's order.
 * @param pool - The pool.
 * @returns The pieces; a sentence when it may claim nothing.
 */
export function claimablePieces(
  claimable: ReadonlyArray<string>,
  pool: PoolView,
): ReadonlyArray<Piece> {
  const pieces: Array<Piece> = [];
  pool.rewards.forEach((reward, index) => {
    const amount = claimable[index] ?? "0";
    if (BigInt(amount) === 0n) {
      return;
    }
    if (pieces.length > 0) {
      pieces.push(DOT);
    }
    pieces.push({ amount, token: reward.token });
  });
  return pieces.length === 0 ? ["Nothing yet"] : pieces;
}

/**
 * Whether a stake has anything to claim.
 *
 * @param stake - The stake.
 * @returns `true` when a reward vault owes it something.
 */
export function hasRewards(stake: StakeView): boolean {
  return stake.claimable.some((amount) => BigInt(amount) > 0n);
}

/**
 * Why a stake cannot be unstaked now.
 *
 * @param facts - The stake, the pool and the wallet.
 * @returns The reason, in a sentence; `null` when it can be unstaked.
 */
export function unstakeBlock(facts: RowFacts): string | null {
  const { stake, pool, wallet } = facts;
  if (!stake.unlocked && !pool.flags.escapeHatch) {
    const opens = bothTimes(stake.unlocksAt, { weekday: true });
    return `Unstaking opens when the lock-up ends, on ${opens}.`;
  }
  const lacks =
    !pool.flags.withdrawIgnoresStakeTokens &&
    BigInt(wallet.stakeTokens.amount) < BigInt(stake.stakeTokens);
  if (lacks) {
    return (
      `Unstaking returns ${tokenText(stake.stakeTokens, pool.stakeToken)}, ` +
      `and this wallet holds ` +
      `${tokenText(wallet.stakeTokens.amount, pool.stakeToken)}.`
    );
  }
  return null;
}

/** What a row says of a stake that can be unstaked before its time. */
const EARLY =
  "The pool's authority allows early withdrawals now, so this stake can " +
  "be unstaked before its lock-up ends.";

/**
 * What a row says of unstaking its stake.
 *
 * @param facts - The stake, the pool and the wallet.
 * @returns Why it cannot be unstaked now, or that it can be though its
 *   lock-up runs; `null` when there is nothing to say.
 */
export function unstakeNote(facts: RowFacts): string | null {
  return unstakeBlock(facts) ?? (facts.stake.unlocked ? null : EARLY);
}

/**
 * How much of a stake's lock-up has passed.
 *
 * @param stake - The stake.
 * @param now - The chain's clock, in milliseconds.
 * @returns From 0 to 1.
 */
export function lockupPassed(stake: StakeView, now: number): number {
  const whole = stake.unlocksAt - stake.depositedAt;
  if (!(whole > 0)) {
    return 1;
  }
  return Math.min(1, Math.max(0, (now - stake.depositedAt) / whole));
}

/**
 * Makes a stake's row.
 *
 * @param marks - Writes amounts of tokens.
 * @param actions - What the row's buttons do.
 * @returns The row, not yet in the page.
 */
export function createStakeRow(
  marks: TokenMarks,
  actions: RowActions,
): StakeRow {
  const element = cloneTemplate("gofurs-stake-template", HTMLLIElement);
  const at = (name: string): HTMLElement => part(element, name, HTMLElement);
  const progress = part(element, "progress", HTMLProgressElement);
  const claim = part(element, "claim", HTMLButtonElement);
  const unstake = part(element, "unstake", HTMLButtonElement);
  const title = at("title");
  const state = at("state");
  const note = at("note");
  /*- The stake the buttons act on: the one last filled in. */
  let shown: StakeView | null = null;

  const claimPress = onPress(claim, () => {
    if (shown !== null) {
      actions.claim(shown);
    }
  });
  const unstakePress = onPress(unstake, () => {
    if (shown !== null) {
      actions.unstake(shown);
    }
  });

  const fillFacts = (facts: RowFacts): void => {
    const { stake, pool, prices } = facts;
    marks.put(at("amount"), { amount: stake.amount, token: pool.token });
    at("amount-usd").textContent = worthText(
      [{ amount: stake.amount, token: pool.token }],
      prices,
    );
    at("lockup").textContent = daysText(stake.lockupSeconds);
    at("deposited").textContent = bothTimes(stake.depositedAt);
    at("unlocks-label").textContent = stake.unlocked
      ? "Unlocked"
      : "Unlocks On";
    marks.put(
      at("unlocks"),
      stake.unlocked ? bothTimes(stake.unlocksAt) : { ahead: stake.unlocksAt },
    );
    marks.put(at("projected"), ...claimablePieces(stake.claimable, pool));
    at("weight").textContent = weightText(stake.weight);
    at("share").textContent = formatShare(stake.poolShare);
    marks.put(at("stake-tokens"), {
      amount: stake.stakeTokens,
      token: pool.stakeToken,
    });
  };

  return {
    element,
    fill: (facts) => {
      const { stake, pool } = facts;
      const number = stake.nonce + 1;
      shown = stake;
      title.textContent = `Stake ${number}`;
      state.textContent = stake.unlocked ? "Unlocked" : "Locked";
      state.classList.toggle("gofurs-tag-good", stake.unlocked);
      state.classList.toggle("gofurs-tag-warning", !stake.unlocked);
      fillFacts(facts);
      progress.value = lockupPassed(stake, pool.chainTime);
      at("progress-note").textContent = stake.unlocked
        ? "The lock-up has ended."
        : `${spanText(pool.chainTime, stake.unlocksAt)} left of ` +
          daysText(stake.lockupSeconds);
      at("claim-what").textContent = ` of Stake ${number}`;
      at("unstake-what").textContent = ` Stake ${number}`;
      const rewards = hasRewards(stake);
      claim.disabled = !rewards;
      unstake.disabled = unstakeBlock(facts) !== null;
      claimPress.setOff(facts.held !== null);
      unstakePress.setOff(facts.held !== null);
      note.textContent =
        facts.held ??
        [rewards ? null : "It has no reward to claim yet.", unstakeNote(facts)]
          .filter((line) => line !== null)
          .join(" ");
    },
  };
}

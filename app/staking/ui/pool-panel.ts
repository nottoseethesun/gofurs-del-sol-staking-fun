/**
 * The card "The Staking Pool": what the pool holds now, as the
 * staking program's own accounts say it.
 *
 * It is drawn again at every read of the pool. The pool's switches
 * that change what a staker can do are written above the tiles, in
 * words, for as long as they are on.
 *
 * @module
 */
import { formatAmount, formatShare } from "../../../lib/format-amount.ts";
import type { PoolFlags } from "../../../lib/staking/flags.ts";
import type { PoolView } from "../../../lib/staking/view-types.ts";
import { byId } from "../../../lib/ui/dom.ts";
import { DOT, MISSING, bothTimes, daysText, weightText } from "./format.ts";
import type { Piece, TokenMarks } from "./marks.ts";
import { noteOf, type NoticeKind } from "./notices.ts";
import { worthText, type Prices } from "./usd.ts";

/**
 * How many decimal places the pool's totals are written to. The whole
 * supply of the token is a few thousand, so a total in whole tokens
 * would hide a good part of it.
 */
const POOL_PLACES = 2;

/** What the card says of each switch that is on. */
const FLAG_NOTES: ReadonlyArray<{
  readonly flag: keyof PoolFlags;
  readonly kind: NoticeKind;
  readonly says: string;
}> = [
  {
    flag: "depositsDisabled",
    kind: "warning",
    says:
      "New stakes are switched off: the pool's authority has stopped " +
      "deposits. Claims and unstakes work as before.",
  },
  {
    flag: "escapeHatch",
    kind: "warning",
    says:
      "Early withdrawals are switched on: the pool's authority lets a " +
      "stake be unstaked before its lock-up ends.",
  },
  {
    flag: "depositIgnoresStakeTokens",
    kind: "status",
    says: "A new stake mints no staking tokens, by a switch of the pool's.",
  },
  {
    flag: "withdrawIgnoresStakeTokens",
    kind: "status",
    says: "An unstake burns no staking tokens, by a switch of the pool's.",
  },
];

/** The card "The Staking Pool". */
export interface PoolPanel {
  /**
   * Draws the pool.
   *
   * @param pool - The pool, as just read.
   * @param prices - The prices of that read.
   */
  readonly draw: (pool: PoolView, prices: Prices) => void;
  /**
   * Shows when the pool opened, which only the pool's past tells.
   *
   * @param at - The moment, in milliseconds since 1970.
   */
  readonly setOpened: (at: number) => void;
}

/**
 * The rewards waiting in the pool's vaults, as a line's pieces.
 *
 * @param pool - The pool.
 * @returns The pieces, such as `1.5 SOL · $gofurs 6`.
 */
function rewardPieces(pool: PoolView): ReadonlyArray<Piece> {
  const pieces: Array<Piece> = [];
  for (const reward of pool.rewards) {
    if (pieces.length > 0) {
      pieces.push(DOT);
    }
    pieces.push({ amount: reward.waiting, token: reward.token, places: 4 });
  }
  return pieces.length === 0 ? [MISSING] : pieces;
}

/**
 * Builds the card.
 *
 * @param marks - Writes amounts of tokens.
 * @returns The card.
 */
export function createPoolPanel(marks: TokenMarks): PoolPanel {
  const flags = byId("gofurs-pool-flags", HTMLDivElement);
  const at = (name: string): HTMLElement =>
    byId(`gofurs-pool-${name}`, HTMLElement);
  const staked = at("staked");
  const stakedUsd = at("staked-usd");
  const stakedShare = at("staked-share");
  const shares = at("shares");
  const weight = at("weight");
  const lockup = at("lockup");
  const weights = at("weights");
  const rewards = at("rewards");
  const rewardsUsd = at("rewards-usd");
  const opened = at("opened");

  /*- The switches the notes were last written for. */
  let noted = "";

  return {
    draw: (pool, prices) => {
      const on = FLAG_NOTES.filter((note) => pool.flags[note.flag]);
      const names = on.map((note) => note.flag).join(" ");
      if (names !== noted) {
        noted = names;
        flags.replaceChildren(
          ...on.map((note) => noteOf(note.kind, note.says)),
        );
      }
      marks.put(staked, {
        amount: pool.staked,
        token: pool.token,
        places: POOL_PLACES,
      });
      stakedUsd.textContent = worthText(
        [{ amount: pool.staked, token: pool.token }],
        prices,
      );
      stakedShare.textContent = `${formatShare(pool.stakedShare)} of the circulating supply`;
      shares.textContent = formatAmount(
        BigInt(pool.totalShares),
        pool.token.decimals,
        POOL_PLACES,
      );
      weight.textContent = `average weight ${weightText(pool.averageWeight)}`;
      lockup.textContent =
        `${daysText(pool.minLockupSeconds)} to ` +
        daysText(pool.maxLockupSeconds);
      weights.textContent =
        `weight ${weightText(pool.baseWeight)} to ` +
        weightText(pool.maxWeight);
      marks.put(rewards, ...rewardPieces(pool));
      rewardsUsd.textContent = worthText(
        pool.rewards.map((reward) => ({
          amount: reward.waiting,
          token: reward.token,
        })),
        prices,
      );
    },
    setOpened: (openedAt) => {
      opened.textContent =
        `held by the pool until claimed${DOT}the pool opened ` +
        bothTimes(openedAt);
    },
  };
}

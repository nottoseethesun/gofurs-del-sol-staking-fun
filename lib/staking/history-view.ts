/**
 * Puts a wallet's stakes over time together for the page's timeline:
 * its open stakes, as the chain holds them now, and its past, as its
 * transactions tell it (`wallet-history.ts`).
 *
 * The two are read at different moments, and each is trusted for what
 * it knows best:
 *
 * - **An open stake's figures come from its receipt**: its tokens, its
 *   lock-up, when it was made, and what it may claim now. Its past
 *   adds what it has been paid so far, and the transaction that made
 *   it.
 * - **A past stake is matched to a receipt by address and time.** A
 *   stake number is used again once its stake is unstaked. So a past
 *   stake that has no unstake is the open one only when both were
 *   made at the same moment, by the chain's clock.
 * - **An open stake with no past is still shown**, without what it was
 *   paid: its transactions could not be read, or it is newer than the
 *   read.
 * - **A past stake with no unstake and no receipt has ended**, at a
 *   time the app does not know: it is newer than the read of the past,
 *   or its unstake was not among the transactions read. An unstake pays
 *   the stake's last rewards, so what the stake was paid is not known
 *   either.
 *
 * In either of the last two cases the view says it is not complete.
 *
 * @module
 */
import {
  SCALE,
  effectiveStakeOf,
  fractionOf,
  lockupRecorded,
  stakeWeight,
  type WeightRule,
} from "./math.ts";
import type { HistoryView, StakeSpanView, StakeView } from "./view-types.ts";
import type { PastStake, WalletPast } from "./wallet-history.ts";

/** Milliseconds in a second. */
const MS = 1000;

/**
 * How far apart, in seconds, a receipt's own time and its
 * transaction's time may be and still be the same stake. Both are the
 * chain's clock for the same block, so they match; the slack is for an
 * endpoint that rounds one of them.
 */
const SAME_MOMENT_SECONDS = 60;

/** What the view is put together from. */
export interface HistoryParts {
  /** The wallet. */
  readonly wallet: string;
  /** The chain's clock when the open stakes were read, in ms. */
  readonly chainTime: number;
  /** The pool's weights and lock-ups. */
  readonly rule: WeightRule;
  /** How many reward vaults the pool has. */
  readonly rewards: number;
  /** The wallet's open stakes. */
  readonly open: ReadonlyArray<StakeView>;
  /** The wallet's past. */
  readonly past: WalletPast;
  /** When the past was read, in ms. */
  readonly readAt: number;
}

/**
 * A past stake's weight and shares, by the pool's rule.
 *
 * @param stake - The stake.
 * @param rule - The pool's weights and lock-ups.
 * @returns Both; `null` for each when the rule does not allow the
 *   stake's lock-up.
 */
function weighed(
  stake: PastStake,
  rule: WeightRule,
): Pick<StakeSpanView, "weight" | "shares" | "lockupSeconds"> {
  const lockup = lockupRecorded(rule, stake.lockupDuration);
  const lockupSeconds = Number(lockup);
  if (lockup < rule.minDuration || stake.amount <= 0n) {
    return { weight: null, shares: null, lockupSeconds };
  }
  const effective = effectiveStakeOf(stake.amount, stakeWeight(rule, lockup));
  return {
    weight: fractionOf(effective, stake.amount * SCALE),
    shares: (effective / SCALE).toString(),
    lockupSeconds,
  };
}

/**
 * A stake that has ended, or whose receipt is gone.
 *
 * @param stake - The stake, as its transactions tell it.
 * @param parts - The pool's rule and reward vaults.
 * @returns The stake, for the timeline.
 */
function endedSpan(stake: PastStake, parts: HistoryParts): StakeSpanView {
  const { lockupSeconds, weight, shares } = weighed(stake, parts.rule);
  const depositedAt = Number(stake.depositedAt) * MS;
  const isTold = stake.endedAt !== null;
  return {
    nonce: stake.nonce,
    receipt: stake.receipt,
    open: false,
    amount: stake.amount.toString(),
    lockupSeconds,
    depositedAt,
    unlocksAt: depositedAt + lockupSeconds * MS,
    endedAt: stake.endedAt === null ? null : Number(stake.endedAt) * MS,
    weight,
    shares,
    paid: isTold ? stake.paid.map((amount) => amount.toString()) : null,
    claimable: Array.from({ length: parts.rewards }, () => "0"),
    claims: isTold ? stake.claims : null,
    depositSignature: stake.depositSignature,
    withdrawSignature: stake.withdrawSignature,
  };
}

/**
 * An open stake, with what its past adds.
 *
 * @param stake - The stake, as its receipt holds it.
 * @param past - The stake, as its transactions tell it; `null` when
 *   they do not.
 * @returns The stake, for the timeline.
 */
function openSpan(stake: StakeView, past: PastStake | null): StakeSpanView {
  return {
    nonce: stake.nonce,
    receipt: stake.receipt,
    open: true,
    amount: stake.amount,
    lockupSeconds: stake.lockupSeconds,
    depositedAt: stake.depositedAt,
    unlocksAt: stake.unlocksAt,
    endedAt: null,
    weight: stake.weight,
    shares: stake.shares,
    paid: past === null ? null : past.paid.map((amount) => amount.toString()),
    claimable: stake.claimable,
    claims: past === null ? null : past.claims,
    depositSignature: past === null ? null : past.depositSignature,
    withdrawSignature: null,
  };
}

/**
 * Tells whether a past stake is the one a receipt holds now.
 *
 * @param past - The stake, as its transactions tell it.
 * @param stake - The stake, as its receipt holds it.
 * @returns Whether they are the same stake.
 */
function sameStake(past: PastStake, stake: StakeView): boolean {
  return (
    past.endedAt === null &&
    past.receipt === stake.receipt &&
    Math.abs(Number(past.depositedAt) - stake.depositedAt / MS) <=
      SAME_MOMENT_SECONDS
  );
}

/**
 * Puts a wallet's stakes over time together.
 *
 * @param parts - The open stakes, the past, and the pool's rule.
 * @returns The stakes, oldest first.
 */
export function historyViewOf(parts: HistoryParts): HistoryView {
  const unmatched = new Set(parts.open);
  let complete = parts.past.complete;
  const spans = parts.past.stakes.map((past) => {
    const stake = [...unmatched].find((open) => sameStake(past, open));
    if (stake !== undefined) {
      unmatched.delete(stake);
      return openSpan(stake, past);
    }
    complete = complete && past.endedAt !== null;
    return endedSpan(past, parts);
  });
  complete = complete && unmatched.size === 0;
  return {
    wallet: parts.wallet,
    chainTime: parts.chainTime,
    stakes: [...spans, ...[...unmatched].map((stake) => openSpan(stake, null))]
      .map((span, at) => ({ span, at }))
      .sort(
        (one, other) =>
          one.span.depositedAt - other.span.depositedAt || one.at - other.at,
      )
      .map(({ span }) => span),
    complete,
    numbersRead: parts.past.numbersRead,
    readAt: parts.readAt,
  };
}

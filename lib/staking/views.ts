/**
 * Turns a snapshot of the chain (`pool-reader.ts`) into what the page
 * shows: the pool's figures, a wallet's stakes with what each may
 * claim, and a stake being considered.
 *
 * Every figure follows the program's own arithmetic (`math.ts`). A
 * stake's rewards are worked out as the program would on a claim made
 * now. So they count a reward vault's tokens the pool has yet to
 * count.
 *
 * Shares: a stake's shares are its effective stake over 10^9, which
 * is its tokens times its weight. The pool divides each reward by
 * shares. A wallet's Sea Creature size "by pool share" is of its
 * shares over the pool's.
 *
 * @module
 */
import type { SeaCreatures } from "../prices/sea-creature.ts";
import { poolFlags } from "./flags.ts";
import {
  usedRewardPools,
  type StakePool,
  type StakeReceipt,
} from "./layouts.ts";
import {
  SCALE,
  claimableOf,
  effectiveStakeOf,
  fractionOf,
  lockupRecorded,
  rewardsPerStakeNow,
  stakeTokensOf,
  stakeWeight,
} from "./math.ts";
import type {
  PoolSnapshot,
  TokenHolding,
  WalletReceipt,
  WalletSnapshot,
} from "./pool-reader.ts";
import type {
  HoldingView,
  PoolView,
  PreviewView,
  SizedShare,
  StakeView,
  WalletView,
} from "./view-types.ts";

/** Milliseconds in a second. */
const MS = 1000;

/**
 * The tokens that are neither burned nor missing: the supply less what
 * the burn addresses hold.
 *
 * @param snapshot - The pool, at one moment.
 * @returns The circulating supply.
 */
export function circulatingOf(
  snapshot: Pick<PoolSnapshot, "supply" | "burned">,
): bigint {
  return snapshot.supply > snapshot.burned
    ? snapshot.supply - snapshot.burned
    : 0n;
}

/**
 * Each reward vault's rewards per effective stake, as a claim made now
 * would count them.
 *
 * @param snapshot - The pool, at one moment.
 * @returns The figure for each vault, in the pool's order.
 */
export function rewardsNow(snapshot: PoolSnapshot): ReadonlyArray<bigint> {
  return usedRewardPools(snapshot.pool).map(({ place }, at) =>
    rewardsPerStakeNow(
      place,
      snapshot.rewardAmounts[at] ?? 0n,
      snapshot.pool.totalWeightedStake,
    ),
  );
}

/**
 * What a stake may claim now from each reward vault.
 *
 * @param receipt - The stake.
 * @param pool - The pool it is in.
 * @param now - Each vault's rewards per effective stake
 *   ({@link rewardsNow}).
 * @returns The amounts, in the pool's order.
 */
export function claimablesOf(
  receipt: Pick<StakeReceipt, "claimedAmounts" | "effectiveStake">,
  pool: Pick<StakePool, "rewardPools">,
  now: ReadonlyArray<bigint>,
): ReadonlyArray<bigint> {
  return usedRewardPools(pool).map(({ index }, at) =>
    claimableOf(
      now[at] ?? 0n,
      receipt.claimedAmounts[index] ?? 0n,
      receipt.effectiveStake,
    ),
  );
}

/**
 * The pool's figures, for the page.
 *
 * @param snapshot - The pool, at one moment.
 * @param openedAt - When the pool's first transaction was: seconds
 *   since 1970; `null` while not known.
 * @returns The pool's view.
 */
export function poolViewOf(
  snapshot: PoolSnapshot,
  openedAt: bigint | null,
): PoolView {
  const { pool, shape } = snapshot;
  const now = rewardsNow(snapshot);
  const used = usedRewardPools(pool);
  const wholeToken = 10n ** BigInt(shape.token.decimals);
  return {
    slot: snapshot.slot.toString(),
    chainTime: Number(snapshot.chainTime) * MS,
    openedAt: openedAt === null ? null : Number(openedAt) * MS,
    token: shape.token,
    stakeToken: shape.stakeToken,
    staked: snapshot.vaultAmount.toString(),
    supply: snapshot.supply.toString(),
    burned: snapshot.burned.toString(),
    circulating: circulatingOf(snapshot).toString(),
    stakedShare: fractionOf(snapshot.vaultAmount, circulatingOf(snapshot)),
    totalShares: (pool.totalWeightedStake / SCALE).toString(),
    stakeSupply: snapshot.stakeSupply.toString(),
    averageWeight: fractionOf(
      pool.totalWeightedStake,
      snapshot.vaultAmount * SCALE,
    ),
    baseWeight: Number(pool.baseWeight) / Number(SCALE),
    maxWeight: Number(pool.maxWeight) / Number(SCALE),
    minLockupSeconds: Number(pool.minDuration),
    maxLockupSeconds: Number(pool.maxDuration),
    flags: poolFlags(pool.flags),
    rewards: shape.rewards.map((reward, at) => {
      const waiting = snapshot.rewardAmounts[at] ?? 0n;
      const counted = used[at]?.place.lastAmount ?? 0n;
      return {
        index: reward.index,
        vault: reward.vault,
        token: reward.token,
        waiting: waiting.toString(),
        uncounted: (waiting > counted ? waiting - counted : 0n).toString(),
        perTokenAtBaseWeight: (
          ((now[at] ?? 0n) * wholeToken * pool.baseWeight) /
          SCALE /
          SCALE
        ).toString(),
      };
    }),
  };
}

/**
 * A wallet's token account, for the page.
 *
 * @param holding - The account.
 * @returns Its view.
 */
function holdingView(holding: TokenHolding): HoldingView {
  return {
    address: holding.address,
    exists: holding.exists,
    amount: holding.amount.toString(),
  };
}

/**
 * One stake, for the page.
 *
 * @param entry - The stake's receipt.
 * @param snapshot - The pool, at the moment the receipt was read.
 * @param now - Each vault's rewards per effective stake now.
 * @returns The stake's view.
 */
function stakeView(
  entry: WalletReceipt,
  snapshot: PoolSnapshot,
  now: ReadonlyArray<bigint>,
): StakeView {
  const { receipt } = entry;
  const { pool } = snapshot;
  const unlocksAt = receipt.depositTimestamp + receipt.lockupDuration;
  const flags = poolFlags(pool.flags);
  return {
    nonce: entry.nonce,
    receipt: entry.address,
    amount: receipt.depositAmount.toString(),
    shares: (receipt.effectiveStake / SCALE).toString(),
    weight: fractionOf(receipt.effectiveStake, receipt.depositAmount * SCALE),
    lockupSeconds: Number(receipt.lockupDuration),
    depositedAt: Number(receipt.depositTimestamp) * MS,
    unlocksAt: Number(unlocksAt) * MS,
    unlocked: snapshot.chainTime >= unlocksAt,
    /*- A pool switched to burn no staking tokens asks for none. */
    stakeTokens: (flags.withdrawIgnoresStakeTokens
      ? 0n
      : stakeTokensOf(receipt.effectiveStake, pool.maxWeight)
    ).toString(),
    poolShare: fractionOf(receipt.effectiveStake, pool.totalWeightedStake),
    claimable: claimablesOf(receipt, pool, now).map(String),
  };
}

/**
 * A wallet's open stakes, for the page.
 *
 * @param snapshot - The pool, at the moment the wallet was read.
 * @param wallet - The wallet.
 * @returns Each stake's view, in the order of the stakes' numbers.
 */
export function stakeViewsOf(
  snapshot: PoolSnapshot,
  wallet: WalletSnapshot,
): ReadonlyArray<StakeView> {
  const now = rewardsNow(snapshot);
  return wallet.receipts.map((entry) => stakeView(entry, snapshot, now));
}

/**
 * A share, with its Sea Creature size.
 *
 * @param part - The share's part.
 * @param whole - What it is a share of.
 * @param creatures - Names shares.
 * @returns The share and its size.
 */
async function sized(
  part: bigint,
  whole: bigint,
  creatures: SeaCreatures,
): Promise<SizedShare> {
  const share = fractionOf(part, whole);
  return { share, seaCreature: await creatures.sizeOf(share) };
}

/**
 * The effective stake of all a wallet's stakes.
 *
 * @param wallet - The wallet.
 * @returns The sum.
 */
function effectiveOf(wallet: WalletSnapshot): bigint {
  return wallet.receipts.reduce(
    (sum, entry) => sum + entry.receipt.effectiveStake,
    0n,
  );
}

/**
 * The tokens a wallet has staked.
 *
 * @param wallet - The wallet.
 * @returns The sum of its stakes.
 */
function stakedOf(wallet: WalletSnapshot): bigint {
  return wallet.receipts.reduce(
    (sum, entry) => sum + entry.receipt.depositAmount,
    0n,
  );
}

/**
 * A wallet's place in the pool, for the page.
 *
 * @param snapshot - The pool and the wallet, at one moment.
 * @param wallet - The wallet, from that snapshot.
 * @param slotsLookedUp - How many stake numbers were looked up.
 * @param creatures - Names shares.
 * @returns The wallet's view.
 */
export async function walletViewOf(
  snapshot: PoolSnapshot,
  wallet: WalletSnapshot,
  slotsLookedUp: number,
  creatures: SeaCreatures,
): Promise<WalletView> {
  const stakes = stakeViewsOf(snapshot, wallet);
  const staked = stakedOf(wallet);
  const effective = effectiveOf(wallet);
  const needed = wallet.receipts.reduce(
    (sum, entry) =>
      sum +
      stakeTokensOf(entry.receipt.effectiveStake, snapshot.pool.maxWeight),
    0n,
  );
  const held = wallet.stakeTokens.amount;
  const ignores = poolFlags(snapshot.pool.flags).withdrawIgnoresStakeTokens;
  return {
    address: wallet.address,
    lamports: wallet.lamports.toString(),
    tokens: holdingView(wallet.tokens),
    stakeTokens: holdingView(wallet.stakeTokens),
    rewards: wallet.rewards.map(holdingView),
    stakes,
    staked: staked.toString(),
    shares: (effective / SCALE).toString(),
    claimable: snapshot.shape.rewards.map((_, at) =>
      stakes
        .reduce((sum, stake) => sum + BigInt(stake.claimable[at] ?? "0"), 0n)
        .toString(),
    ),
    ofSupply: await sized(
      wallet.tokens.amount + staked,
      circulatingOf(snapshot),
      creatures,
    ),
    ofPool: await sized(effective, snapshot.pool.totalWeightedStake, creatures),
    freeNonce: wallet.freeNonce,
    slotsLookedUp,
    stakeTokensShort: (!ignores && needed > held
      ? needed - held
      : 0n
    ).toString(),
  };
}

/**
 * A stake being considered, for the page.
 *
 * @param snapshot - The pool, and the wallet when one is named.
 * @param amount - The tokens to stake, in the token's smallest unit.
 * @param lockupSeconds - The lock-up asked for, in seconds; at least
 *   the pool's shortest.
 * @param creatures - Names shares.
 * @returns What the stake would be.
 */
export async function previewOf(
  snapshot: PoolSnapshot,
  amount: bigint,
  lockupSeconds: bigint,
  creatures: SeaCreatures,
): Promise<PreviewView> {
  const { pool, wallet } = snapshot;
  const lockup = lockupRecorded(pool, lockupSeconds);
  const weight = stakeWeight(pool, lockup);
  const effective = effectiveStakeOf(amount, weight);
  const poolAfter = pool.totalWeightedStake + effective;
  const mine = wallet === null ? 0n : effectiveOf(wallet);
  return {
    amount: amount.toString(),
    lockupSeconds: Number(lockup),
    weight: Number(weight) / Number(SCALE),
    shares: (effective / SCALE).toString(),
    /*- A pool switched to mint no staking tokens mints none. */
    stakeTokens: (poolFlags(pool.flags).depositIgnoresStakeTokens
      ? 0n
      : stakeTokensOf(effective, pool.maxWeight)
    ).toString(),
    unlocksAt: Number(snapshot.chainTime + lockup) * MS,
    stakeOfSupply: await sized(amount, circulatingOf(snapshot), creatures),
    stakeOfPool: await sized(effective, poolAfter, creatures),
    walletOfPool:
      wallet === null
        ? null
        : await sized(mine + effective, poolAfter, creatures),
    walletOfPoolNow:
      wallet === null
        ? null
        : await sized(mine, pool.totalWeightedStake, creatures),
  };
}

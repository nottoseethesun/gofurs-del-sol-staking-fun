/**
 * Plans the transactions a staker sends: which instructions a stake, a
 * claim or an unstake needs, from a snapshot of the chain.
 *
 * Each plan first checks what would make the program refuse it, and
 * says so in the person's terms. A refusal found here costs nothing. A
 * refusal on the chain costs the network fee.
 *
 * A plan holds no blockhash and no fee. `lib/chain/build.ts` adds
 * those, and tries the transaction out, before the wallet signs it.
 *
 * - A stake names its number: the one the page showed as the wallet's
 *   next. The plan refuses a number that is in use, and the staking
 *   program refuses a second stake under a number. So two stakes asked
 *   for from one view of the wallet can never both be made.
 * - A claim and an unstake pay rewards into the wallet's token
 *   accounts, and open the ones that are missing. Rewards in wrapped
 *   SOL can be unwrapped: the wallet's wrapped SOL account is closed,
 *   and everything in it becomes SOL.
 *
 * @module
 */
import { createNoopSigner, type Address, type Instruction } from "@solana/kit";
import {
  getCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
} from "@solana-program/token";
import { formatAmount } from "../format-amount.ts";
import { UserError } from "../user-error.ts";
import { weekdayOf } from "../weekday.ts";
import { receiptAddress } from "./addresses.ts";
import { poolFlags } from "./flags.ts";
import {
  claimAllInstruction,
  depositInstruction,
  withdrawInstruction,
  type RewardAccounts,
} from "./instructions.ts";
import {
  claimableOf,
  effectiveStakeOf,
  stakeTokensOf,
  stakeWeight,
} from "./math.ts";
import type {
  PoolSnapshot,
  TokenHolding,
  TokenInfo,
  WalletReceipt,
  WalletSnapshot,
} from "./pool-reader.ts";
import { rewardsNow } from "./views.ts";

/** The status of a refusal the person can put right. */
const CANNOT = 422;

/** The status of a refusal because the chain has moved on. */
const CHANGED = 409;

/** What a transaction does. */
export type TxKind = "stake" | "claim" | "unstake";

/** A token amount a transaction moves, for the page. */
export interface PlannedAmount {
  /** The token's ticker. */
  readonly symbol: string;
  /** The token's decimal places. */
  readonly decimals: number;
  /** The amount, in the token's smallest unit. */
  readonly amount: string;
}

/** What a planned transaction does, for the page. */
export interface TxSummary {
  /** What it does. */
  readonly kind: TxKind;
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The staked tokens it moves: into the pool, or back out. */
  readonly tokens: PlannedAmount | null;
  /** The staking tokens it mints, or burns. */
  readonly stakeTokens: PlannedAmount | null;
  /** The rewards it pays, as counted when it was planned. */
  readonly rewards: ReadonlyArray<PlannedAmount>;
  /** The lock-up, in seconds; `null` for a claim. */
  readonly lockupSeconds: number | null;
  /** Whether it turns wrapped SOL into SOL. */
  readonly unwraps: boolean;
}

/** A transaction's instructions, and what they do. */
export interface TxPlan {
  /** The wallet that signs and pays. */
  readonly wallet: Address;
  /** The instructions, in order, without the fee's two. */
  readonly instructions: ReadonlyArray<Instruction>;
  /** What they do, for the page. */
  readonly summary: TxSummary;
}

/** What plans need to know of the configuration. */
export interface PlanSettings {
  /** The mint whose rewards can be unwrapped to SOL. */
  readonly wrappedSolMint: string;
  /** How many stake slots are looked up for a wallet. */
  readonly receiptSlots: number;
}

/**
 * The wallet of a snapshot.
 *
 * @param snapshot - The snapshot.
 * @returns Its wallet.
 * @throws {Error} When the snapshot was read without one.
 */
function walletOf(snapshot: PoolSnapshot): WalletSnapshot {
  if (snapshot.wallet === null) {
    throw new Error("a plan needs a snapshot read with the wallet");
  }
  return snapshot.wallet;
}

/**
 * Writes an amount with its ticker.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @param token - The token.
 * @returns Such as `12.5 GOFURS`.
 */
function worded(amount: bigint, token: TokenInfo): string {
  return `${formatAmount(amount, token.decimals)} ${token.symbol}`;
}

/**
 * An amount, for the page.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @param token - The token.
 * @returns The planned amount.
 */
function planned(amount: bigint, token: TokenInfo): PlannedAmount {
  return {
    symbol: token.symbol,
    decimals: token.decimals,
    amount: amount.toString(),
  };
}

/**
 * Opens a wallet's token account when it does not exist yet. The
 * instruction does nothing when the account exists by then.
 *
 * @param wallet - The wallet, which pays for the account.
 * @param holding - The token account.
 * @param mint - Its token.
 * @returns The instruction, or none when the account exists.
 */
function opened(
  wallet: Address,
  holding: TokenHolding,
  mint: Address,
): ReadonlyArray<Instruction> {
  if (holding.exists) {
    return [];
  }
  return [
    getCreateAssociatedTokenIdempotentInstruction({
      payer: createNoopSigner(wallet),
      ata: holding.address,
      owner: wallet,
      mint,
    }),
  ];
}

/**
 * Finds one of a wallet's stakes.
 *
 * @param wallet - The wallet.
 * @param nonce - The stake's number.
 * @returns The stake's receipt.
 * @throws {UserError} When the wallet has no stake of that number.
 */
function stakeOf(wallet: WalletSnapshot, nonce: number): WalletReceipt {
  const found = wallet.receipts.find((entry) => entry.nonce === nonce);
  if (found === undefined) {
    throw new UserError(
      "This stake is no longer there: it may have been unstaked " +
        "already. The wallet's stakes have been read again.",
      CHANGED,
    );
  }
  return found;
}

/** How a claim or an unstake pays its rewards. */
interface RewardPlan {
  /** Opens the reward accounts that are needed and missing. */
  readonly before: ReadonlyArray<Instruction>;
  /** Each reward vault with the wallet's account, for the program. */
  readonly accounts: ReadonlyArray<RewardAccounts>;
  /** Unwraps wrapped SOL, when asked. */
  readonly after: ReadonlyArray<Instruction>;
  /** What each vault pays, in the pool's order. */
  readonly amounts: ReadonlyArray<bigint>;
  /** Whether wrapped SOL is unwrapped. */
  readonly unwraps: boolean;
}

/**
 * Plans how a stake's rewards are paid.
 *
 * @param snapshot - The pool and the wallet.
 * @param stake - The stake.
 * @param unwrap - Whether to turn wrapped SOL rewards into SOL.
 * @param settings - The configuration.
 * @param opening - The wallet's token accounts that the transaction
 *   opens before the rewards are paid. None is opened a second time.
 * @returns The plan.
 */
function rewardPlan(
  snapshot: PoolSnapshot,
  stake: WalletReceipt,
  unwrap: boolean,
  settings: PlanSettings,
  opening: ReadonlyArray<Address> = [],
): RewardPlan {
  const wallet = walletOf(snapshot);
  const now = rewardsNow(snapshot);
  const before: Array<Instruction> = [];
  const after: Array<Instruction> = [];
  const amounts: Array<bigint> = [];
  const accounts: Array<RewardAccounts> = [];
  const opens = new Set<Address>(opening);
  let unwraps = false;
  snapshot.shape.rewards.forEach((reward, at) => {
    const holding = wallet.rewards[at];
    if (holding === undefined) {
      throw new Error("a wallet's read holds an account for each reward");
    }
    const amount = claimableOf(
      now[at] ?? 0n,
      stake.receipt.claimedAmounts[reward.index] ?? 0n,
      stake.receipt.effectiveStake,
    );
    const wrapped = reward.token.mint === settings.wrappedSolMint;
    const unwrapThis = wrapped && unwrap && (amount > 0n || holding.exists);
    amounts.push(amount);
    accounts.push({ vault: reward.vault, ownerAccount: holding.address });
    /*- A reward that has nothing to pay never touches the wallet's
        account, so none is opened for it. An account the transaction
        opens already, as an unstake opens the one its tokens return
        to, is not opened again. */
    if (amount > 0n && !opens.has(holding.address)) {
      opens.add(holding.address);
      before.push(...opened(wallet.address, holding, reward.token.mint));
    }
    if (unwrapThis) {
      unwraps = true;
      after.push(
        getCloseAccountInstruction({
          account: holding.address,
          destination: wallet.address,
          owner: wallet.address,
        }),
      );
    }
  });
  return { before, accounts, after, amounts, unwraps };
}

/** What a stake asks for. */
export interface StakeRequest {
  /** The tokens to stake, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: bigint;
  /** The stake's number: the one the page showed as the wallet's next. */
  readonly nonce: number;
}

/**
 * Checks a stake against the pool and the wallet.
 *
 * @param snapshot - The pool and the wallet.
 * @param request - The stake.
 * @param settings - The configuration.
 * @throws {UserError} When the program would refuse it.
 */
function checkStake(
  snapshot: PoolSnapshot,
  request: StakeRequest,
  settings: PlanSettings,
): void {
  const wallet = walletOf(snapshot);
  const { pool, shape } = snapshot;
  const day = 86_400n;
  if (poolFlags(pool.flags).depositsDisabled) {
    throw new UserError(
      "The stake pool is not taking new stakes: its authority has " +
        "switched deposits off.",
      CANNOT,
    );
  }
  if (request.amount <= 0n) {
    throw new UserError("Enter how much to stake.", CANNOT);
  }
  if (request.amount > wallet.tokens.amount) {
    throw new UserError(
      `The wallet holds ${worded(wallet.tokens.amount, shape.token)}, ` +
        `which is less than the ${worded(request.amount, shape.token)} ` +
        "to stake.",
      CANNOT,
    );
  }
  if (
    request.lockupSeconds < pool.minDuration ||
    request.lockupSeconds > pool.maxDuration
  ) {
    throw new UserError(
      `The lock-up must be from ${pool.minDuration / day} to ` +
        `${pool.maxDuration / day} days.`,
      CANNOT,
    );
  }
  if (request.nonce < 0 || request.nonce >= settings.receiptSlots) {
    throw new UserError(
      `This app keeps up to ${settings.receiptSlots} stakes for a ` +
        "wallet, and this wallet has that many. Unstake one first.",
      CANNOT,
    );
  }
  if (wallet.receipts.some((entry) => entry.nonce === request.nonce)) {
    throw new UserError(
      "This wallet's stakes have changed since the app last read " +
        "them. They have been read again: check them, then stake " +
        "again if you still mean to.",
      CHANGED,
    );
  }
}

/**
 * Plans a new stake.
 *
 * @param snapshot - The pool and the wallet.
 * @param request - The stake.
 * @param settings - The configuration.
 * @returns The plan.
 * @throws {UserError} When the program would refuse the stake.
 */
export async function planStake(
  snapshot: PoolSnapshot,
  request: StakeRequest,
  settings: PlanSettings,
): Promise<TxPlan> {
  checkStake(snapshot, request, settings);
  const wallet = walletOf(snapshot);
  const { shape } = snapshot;
  const receipt = await receiptAddress(
    shape.program,
    wallet.address,
    shape.stakePool,
    request.nonce,
  );
  return {
    wallet: wallet.address,
    instructions: [
      ...opened(wallet.address, wallet.stakeTokens, shape.stakeToken.mint),
      depositInstruction({
        program: shape.program,
        stakePool: shape.stakePool,
        vault: shape.vault,
        stakeMint: shape.stakeToken.mint,
        owner: wallet.address,
        from: wallet.tokens.address,
        destination: wallet.stakeTokens.address,
        receipt,
        rewardVaults: shape.rewards.map((reward) => reward.vault),
        nonce: request.nonce,
        amount: request.amount,
        lockupDuration: request.lockupSeconds,
      }),
    ],
    summary: {
      kind: "stake",
      nonce: request.nonce,
      tokens: planned(request.amount, shape.token),
      stakeTokens: planned(
        poolFlags(snapshot.pool.flags).depositIgnoresStakeTokens
          ? 0n
          : stakeTokensOf(
              effectiveStakeOf(
                request.amount,
                stakeWeight(snapshot.pool, request.lockupSeconds),
              ),
              snapshot.pool.maxWeight,
            ),
        shape.stakeToken,
      ),
      rewards: [],
      lockupSeconds: Number(request.lockupSeconds),
      unwraps: false,
    },
  };
}

/**
 * Plans a claim of every reward one stake has earned.
 *
 * @param snapshot - The pool and the wallet.
 * @param nonce - The stake's number.
 * @param unwrap - Whether to turn wrapped SOL rewards into SOL.
 * @param settings - The configuration.
 * @returns The plan.
 * @throws {UserError} When there is no such stake, or nothing to claim.
 */
export function planClaim(
  snapshot: PoolSnapshot,
  nonce: number,
  unwrap: boolean,
  settings: PlanSettings,
): TxPlan {
  const wallet = walletOf(snapshot);
  const { shape } = snapshot;
  const stake = stakeOf(wallet, nonce);
  const rewards = rewardPlan(snapshot, stake, unwrap, settings);
  if (rewards.amounts.every((amount) => amount === 0n)) {
    throw new UserError(
      "This stake has no rewards to claim yet. Rewards arrive as they " +
        "are paid into the pool's reward vaults.",
      CANNOT,
    );
  }
  return {
    wallet: wallet.address,
    instructions: [
      ...rewards.before,
      claimAllInstruction({
        program: shape.program,
        stakePool: shape.stakePool,
        owner: wallet.address,
        receipt: stake.address,
        rewards: rewards.accounts,
      }),
      ...rewards.after,
    ],
    summary: {
      kind: "claim",
      nonce,
      tokens: null,
      stakeTokens: null,
      rewards: shape.rewards.map((reward, at) =>
        planned(rewards.amounts[at] ?? 0n, reward.token),
      ),
      lockupSeconds: null,
      unwraps: rewards.unwraps,
    },
  };
}

/**
 * Writes a moment of the chain's clock.
 *
 * @param at - The moment, in seconds since 1970.
 * @returns The moment, such as `Saturday, 2029-10-06 08:00:00 UTC`.
 */
function inUtc(at: bigint): string {
  const ms = Number(at) * 1_000;
  const iso = new Date(ms).toISOString();
  const time = iso.slice(0, 19).replace("T", " ");
  return `${weekdayOf(ms, "UTC")}, ${time} UTC`;
}

/**
 * Checks an unstake against the pool and the wallet.
 *
 * @param snapshot - The pool and the wallet.
 * @param stake - The stake.
 * @returns The staking tokens the unstake burns.
 * @throws {UserError} When the program would refuse it.
 */
function checkUnstake(snapshot: PoolSnapshot, stake: WalletReceipt): bigint {
  const wallet = walletOf(snapshot);
  const { pool, shape } = snapshot;
  const flags = poolFlags(pool.flags);
  const unlocksAt =
    stake.receipt.depositTimestamp + stake.receipt.lockupDuration;
  if (!flags.escapeHatch && snapshot.chainTime < unlocksAt) {
    throw new UserError(
      `This stake is still locked. It can be unstaked from ${inUtc(unlocksAt)}. ` +
        "Your Stakes shows that moment in your local time too, under " +
        "Unlocks On.",
      CANNOT,
    );
  }
  const burned = flags.withdrawIgnoresStakeTokens
    ? 0n
    : stakeTokensOf(stake.receipt.effectiveStake, pool.maxWeight);
  if (burned > wallet.stakeTokens.amount) {
    throw new UserError(
      `Unstaking this stake burns ${worded(burned, shape.stakeToken)}, ` +
        `and the wallet holds ${worded(
          wallet.stakeTokens.amount,
          shape.stakeToken,
        )}. Return the missing ${shape.stakeToken.symbol} to the ` +
        "wallet first.",
      CANNOT,
    );
  }
  return burned;
}

/**
 * Plans an unstake: the stake's tokens return, with its rewards.
 *
 * @param snapshot - The pool and the wallet.
 * @param nonce - The stake's number.
 * @param unwrap - Whether to turn wrapped SOL rewards into SOL.
 * @param settings - The configuration.
 * @returns The plan.
 * @throws {UserError} When there is no such stake, it is still locked,
 *   or the wallet lacks the staking tokens it burns.
 */
export function planUnstake(
  snapshot: PoolSnapshot,
  nonce: number,
  unwrap: boolean,
  settings: PlanSettings,
): TxPlan {
  const wallet = walletOf(snapshot);
  const { shape } = snapshot;
  const stake = stakeOf(wallet, nonce);
  const burned = checkUnstake(snapshot, stake);
  const rewards = rewardPlan(snapshot, stake, unwrap, settings, [
    wallet.tokens.address,
  ]);
  return {
    wallet: wallet.address,
    instructions: [
      ...opened(wallet.address, wallet.tokens, shape.token.mint),
      ...rewards.before,
      withdrawInstruction({
        program: shape.program,
        stakePool: shape.stakePool,
        vault: shape.vault,
        stakeMint: shape.stakeToken.mint,
        owner: wallet.address,
        receipt: stake.address,
        from: wallet.stakeTokens.address,
        destination: wallet.tokens.address,
        rewards: rewards.accounts,
      }),
      ...rewards.after,
    ],
    summary: {
      kind: "unstake",
      nonce,
      tokens: planned(stake.receipt.depositAmount, shape.token),
      stakeTokens: planned(burned, shape.stakeToken),
      rewards: shape.rewards.map((reward, at) =>
        planned(rewards.amounts[at] ?? 0n, reward.token),
      ),
      lockupSeconds: Number(stake.receipt.lockupDuration),
      unwraps: rewards.unwraps,
    },
  };
}

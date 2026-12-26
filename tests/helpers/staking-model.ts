/**
 * Test helper: a small stake pool with round figures, as a snapshot of
 * the chain (`lib/staking/pool-reader.ts`), for the tests of what is
 * worked out from one: the page's views and the planned transactions.
 *
 * The pool follows the GOFURS pool's rule, as the contract document
 * gives it (`docs/blockchain-contract-info.md`): a weight of 1 at 60
 * days, rising in a straight line to 2 at 1,095 days. It has two reward
 * vaults, one of the staked token and one of wrapped SOL. Its stakes
 * add up to 1,000 shares, as in the document's own example of a
 * reward. Every address is a made-up one.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { SeaCreatures } from "../../lib/prices/sea-creature.ts";
import {
  MAX_REWARD_POOLS,
  type RewardPool,
  type StakePool,
  type StakeReceipt,
} from "../../lib/staking/layouts.ts";
import type { PlanSettings } from "../../lib/staking/plan.ts";
import type {
  PoolShape,
  PoolSnapshot,
  TokenHolding,
  TokenInfo,
  WalletReceipt,
  WalletSnapshot,
} from "../../lib/staking/pool-reader.ts";
import { dummyAddress } from "./addresses.ts";

/** Seconds in a day. */
export const DAY = 86_400n;

/** The model pool's accounts and tokens, and one wallet's accounts. */
export interface Model {
  /** The staking program. */
  readonly program: Address;
  /** The pool's account. */
  readonly stakePool: Address;
  /** The pool's vault of staked tokens. */
  readonly vault: Address;
  /** The reward vault that pays the staked token. */
  readonly tokenRewards: Address;
  /** The reward vault that pays wrapped SOL. */
  readonly solRewards: Address;
  /** The wallet that may change the pool's settings. */
  readonly authority: Address;
  /** The wallet that created the pool. */
  readonly creator: Address;
  /** The model's one wallet. */
  readonly wallet: Address;
  /** The wallet's account of the staked token. */
  readonly walletTokens: Address;
  /** The wallet's account of the staking token. */
  readonly walletStakeTokens: Address;
  /** The wallet's account of wrapped SOL. */
  readonly walletSol: Address;
  /** The staked token. */
  readonly token: TokenInfo;
  /** The staking token, a decimal place shorter. */
  readonly stakeToken: TokenInfo;
  /** The model's wrapped SOL. */
  readonly wrappedSol: TokenInfo;
}

/**
 * The model pool's accounts and tokens. Every address is a made-up
 * one, and each call gives the same ones. The tokens' names are not the
 * shipped ones, so a name typed into the code would show.
 *
 * @returns The accounts, the tokens and the wallet.
 */
export function model(): Model {
  return {
    program: dummyAddress(41),
    stakePool: dummyAddress(42),
    vault: dummyAddress(43),
    tokenRewards: dummyAddress(44),
    solRewards: dummyAddress(45),
    authority: dummyAddress(46),
    creator: dummyAddress(47),
    wallet: dummyAddress(50),
    walletTokens: dummyAddress(51),
    walletStakeTokens: dummyAddress(52),
    walletSol: dummyAddress(53),
    token: {
      mint: dummyAddress(31),
      symbol: "GOPHER",
      name: "Gopher Gold",
      decimals: 6,
    },
    stakeToken: {
      mint: dummyAddress(32),
      symbol: "sGOPHER",
      name: "Staked Gopher",
      decimals: 5,
    },
    wrappedSol: {
      mint: dummyAddress(33),
      symbol: "wSOL",
      name: "Wrapped SOL of the model",
      decimals: 9,
    },
  };
}

/** The model chain's clock: 2027-01-01 00:00 UTC. */
export const MODEL_TIME = 1_798_761_600n;

/** When the model's stakes are made: 2026-06-01 00:00 UTC. */
export const STAKED_AT = 1_780_272_000n;

/**
 * 1,000 shares as the pool counts them: 1,000 whole tokens of six
 * decimals, at a weight of 1, which is 10^9.
 */
export const THOUSAND_SHARES = 1_000n * 1_000_000n * 1_000_000_000n;

/**
 * The settings the model's plans are made with.
 *
 * @returns The model's wrapped SOL mint, and eight stake slots, which
 *   is not the shipped number.
 */
export function planSettings(): PlanSettings {
  return { wrappedSolMint: model().wrappedSol.mint, receiptSlots: 8 };
}

/**
 * One of a pool's reward places, in use.
 *
 * @param rewardVault - The vault's token account.
 * @param rewardsPerEffectiveStake - The pool's count, scaled by 10^18.
 * @param lastAmount - The vault's balance when the pool last counted.
 * @returns The place.
 */
export function modelPlace(
  rewardVault: Address,
  rewardsPerEffectiveStake = 0n,
  lastAmount = 0n,
): RewardPool {
  return { rewardVault, rewardsPerEffectiveStake, lastAmount };
}

/**
 * A pool's ten reward places.
 *
 * @param first - The first places, in order; `null` for one left
 *   unused. The places after them are unused.
 * @returns All ten.
 */
export function modelPlaces(
  first: ReadonlyArray<RewardPool | null>,
): ReadonlyArray<RewardPool> {
  /*- An unused place holds thirty-two zero bytes for its vault, which
      is the first dummy address. */
  const unused = modelPlace(dummyAddress(0));
  return Array.from(
    { length: MAX_REWARD_POOLS },
    (_, at) => first[at] ?? unused,
  );
}

/**
 * The model pool, as its account holds it.
 *
 * @param changes - The fields a test sets itself.
 * @returns The pool: 1,000 shares, no switch on, nothing counted.
 */
export function modelPool(changes: Partial<StakePool> = {}): StakePool {
  const at = model();
  return {
    creator: at.creator,
    authority: at.authority,
    totalWeightedStake: THOUSAND_SHARES,
    vault: at.vault,
    mint: at.token.mint,
    stakeMint: at.stakeToken.mint,
    rewardPools: modelPlaces([
      modelPlace(at.tokenRewards),
      modelPlace(at.solRewards),
    ]),
    baseWeight: 1_000_000_000n,
    maxWeight: 2_000_000_000n,
    minDuration: 60n * DAY,
    maxDuration: 1_095n * DAY,
    nonce: 0,
    bumpSeed: 255,
    flags: 0,
    ...changes,
  };
}

/**
 * The accounts the model pool names.
 *
 * @param changes - The fields a test sets itself.
 * @returns The pool's shape, with its two reward vaults.
 */
export function modelShape(changes: Partial<PoolShape> = {}): PoolShape {
  const at = model();
  return {
    program: at.program,
    stakePool: at.stakePool,
    vault: at.vault,
    token: at.token,
    stakeToken: at.stakeToken,
    rewards: [
      { index: 0, vault: at.tokenRewards, token: at.token },
      { index: 1, vault: at.solRewards, token: at.wrappedSol },
    ],
    ...changes,
  };
}

/**
 * One of the model wallet's stakes. As it stands it is 10 tokens for
 * 365 days, made at {@link STAKED_AT}, which has claimed nothing.
 *
 * Its weight is 1,294,685,990: 305 of the 1,035 days between the
 * shortest and the longest lock-up, so 10^9 + ⌊305 × 10^9 ÷ 1,035⌋.
 * Its effective stake is 10,000,000 times that.
 *
 * @param nonce - The stake's number.
 * @param changes - The receipt's fields a test sets itself.
 * @returns The stake, its receipt at an address made from its number.
 */
export function modelStake(
  nonce: number,
  changes: Partial<StakeReceipt> = {},
): WalletReceipt {
  const at = model();
  return {
    nonce,
    address: dummyAddress(100 + nonce),
    receipt: {
      owner: at.wallet,
      payer: at.wallet,
      stakePool: at.stakePool,
      lockupDuration: 365n * DAY,
      depositTimestamp: STAKED_AT,
      depositAmount: 10_000_000n,
      effectiveStake: 12_946_859_900_000_000n,
      claimedAmounts: Array.from({ length: MAX_REWARD_POOLS }, () => 0n),
      ...changes,
    },
  };
}

/** What the model wallet holds. */
export interface ModelHoldings {
  /** Its SOL, in lamports. */
  readonly lamports?: bigint;
  /** Its staked token; `null` for no token account. */
  readonly tokens?: bigint | null;
  /** Its staking token; `null` for no token account. */
  readonly stakeTokens?: bigint | null;
  /** Its wrapped SOL; `null` for no token account. */
  readonly wrappedSol?: bigint | null;
  /** Its open stakes. */
  readonly stakes?: ReadonlyArray<WalletReceipt>;
  /** The number its next stake takes, when a test sets it itself. */
  readonly freeNonce?: number | null;
}

/**
 * A wallet's token account.
 *
 * @param address - The account's address.
 * @param amount - What it holds; `null` when it does not exist.
 * @returns The holding.
 */
function holding(address: Address, amount: bigint | null): TokenHolding {
  return { address, exists: amount !== null, amount: amount ?? 0n };
}

/**
 * The model wallet's place in the model pool. Its account for the
 * first reward is its account of the staked token, since that reward
 * is paid in the staked token.
 *
 * @param holdings - What it holds: 25 tokens and 2 SOL when omitted,
 *   no staking tokens, no wrapped SOL account and no stake.
 * @returns The wallet, as a read of the chain gives it.
 */
export function modelWallet(holdings: ModelHoldings = {}): WalletSnapshot {
  const stakes = holdings.stakes ?? [];
  const used = new Set(stakes.map((stake) => stake.nonce));
  let free = 0;
  while (used.has(free)) {
    free += 1;
  }
  const at = model();
  const tokens = holding(
    at.walletTokens,
    holdings.tokens === undefined ? 25_000_000n : holdings.tokens,
  );
  return {
    address: at.wallet,
    lamports: holdings.lamports ?? 2_000_000_000n,
    tokens,
    stakeTokens: holding(
      at.walletStakeTokens,
      holdings.stakeTokens === undefined ? 0n : holdings.stakeTokens,
    ),
    rewards: [tokens, holding(at.walletSol, holdings.wrappedSol ?? null)],
    receipts: stakes,
    freeNonce: holdings.freeNonce === undefined ? free : holdings.freeNonce,
  };
}

/**
 * The model pool at one moment.
 *
 * @param changes - The fields a test sets itself.
 * @returns The snapshot: 625 tokens staked of 5,000 in existence, none
 *   burned, empty reward vaults and no wallet.
 */
export function modelSnapshot(
  changes: Partial<PoolSnapshot> = {},
): PoolSnapshot {
  return {
    slot: 4_321n,
    chainTime: MODEL_TIME,
    shape: modelShape(),
    pool: modelPool(),
    vaultAmount: 625_000_000n,
    supply: 5_000_000_000n,
    burned: 0n,
    stakeSupply: 100_000_000n,
    rewardAmounts: [0n, 0n],
    wallet: null,
    ...changes,
  };
}

/**
 * The model pool at one moment, read with the model wallet.
 *
 * @param holdings - What the wallet holds.
 * @param changes - The snapshot's fields a test sets itself.
 * @returns The snapshot, with the wallet in it.
 */
export function walletSnapshot(
  holdings: ModelHoldings = {},
  changes: Partial<PoolSnapshot> = {},
): PoolSnapshot {
  return modelSnapshot({ wallet: modelWallet(holdings), ...changes });
}

/** A namer of shares that remembers what it was asked. */
export interface FakeSeaCreatures {
  /** The namer, for the code under test. */
  readonly creatures: SeaCreatures;
  /** Each share it was asked to name, in order. */
  readonly asked: Array<number>;
}

/**
 * Makes a namer of shares that needs no worker thread. It names a
 * share by the share itself, so a test sees which share was named.
 *
 * @returns The namer, and what it was asked.
 */
export function fakeSeaCreatures(): FakeSeaCreatures {
  const asked: Array<number> = [];
  return {
    asked,
    creatures: {
      sizeOf: (fraction) => {
        asked.push(fraction);
        return Promise.resolve(`creature of ${fraction}`);
      },
      close: () => Promise.resolve(),
    },
  };
}

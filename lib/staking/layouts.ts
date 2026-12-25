/**
 * The staking program's two kinds of account, read from their bytes:
 * the stake pool, and the receipt the program keeps for each stake.
 *
 * The program is Mithraic Labs' `spl-token-staking`. Each account
 * begins with eight bytes that name its kind, as every account of an
 * Anchor program does. The stake pool then holds its fields at fixed
 * places, numbers in little-endian order. A receipt follows the same
 * rule.
 *
 * Nothing here talks to the chain. The bytes come from
 * `lib/chain/chain-client.ts`.
 *
 * @module
 */
import {
  fixDecoderSize,
  getAddressDecoder,
  getArrayDecoder,
  getBytesDecoder,
  getI64Decoder,
  getStructDecoder,
  getU128Decoder,
  getU64Decoder,
  getU8Decoder,
  type Address,
  type ReadonlyUint8Array,
} from "@solana/kit";

/** How many reward vaults a stake pool has places for. */
export const MAX_REWARD_POOLS = 10;

/** A stake pool account's size, in bytes. */
export const STAKE_POOL_SIZE = 1120;

/** A receipt account's size, in bytes. */
export const RECEIPT_SIZE = 304;

/** Where a receipt holds its owner's address. */
export const RECEIPT_OWNER_OFFSET = 8;

/** Where a receipt holds its stake pool's address. */
export const RECEIPT_POOL_OFFSET = 72;

/**
 * The eight bytes that open a stake pool account: the start of the
 * SHA-256 of `account:StakePool`.
 */
export const STAKE_POOL_KIND: ReadonlyArray<number> = [
  0x79, 0x22, 0xce, 0x15, 0x4f, 0x7f, 0xff, 0x1c,
];

/**
 * The eight bytes that open a receipt account: the start of the
 * SHA-256 of `account:StakeDepositReceipt`.
 */
export const RECEIPT_KIND: ReadonlyArray<number> = [
  0xd2, 0x62, 0xfe, 0xc4, 0x97, 0x44, 0xeb, 0x00,
];

/**
 * The address a place holds while it is unused: thirty-two zero bytes.
 */
export const EMPTY_ADDRESS = "11111111111111111111111111111111";

/** One of a stake pool's ten places for a reward vault. */
export interface RewardPool {
  /** The token account that holds the rewards; all zeros when unused. */
  readonly rewardVault: Address;
  /**
   * The rewards every unit of effective stake has earned since the
   * place was filled, scaled by 10^18.
   */
  readonly rewardsPerEffectiveStake: bigint;
  /** The vault's balance when the pool last counted it. */
  readonly lastAmount: bigint;
}

/** A stake pool, as its account holds it. */
export interface StakePool {
  /** The wallet that created the pool; part of the pool's address. */
  readonly creator: Address;
  /** The wallet that may change the pool's settings. */
  readonly authority: Address;
  /** Every open stake's effective stake, summed. */
  readonly totalWeightedStake: bigint;
  /** The token account that holds every staked token. */
  readonly vault: Address;
  /** The token that is staked. */
  readonly mint: Address;
  /** The token a staker receives for a stake. */
  readonly stakeMint: Address;
  /** All ten places, in order; an unused one holds no vault. */
  readonly rewardPools: ReadonlyArray<RewardPool>;
  /** The weight of the shortest lock-up, scaled by 10^9. */
  readonly baseWeight: bigint;
  /** The weight of the longest lock-up, scaled by 10^9. */
  readonly maxWeight: bigint;
  /** The shortest lock-up, in seconds. */
  readonly minDuration: bigint;
  /** The longest lock-up, in seconds. */
  readonly maxDuration: bigint;
  /** The number in the pool's address that tells a creator's pools apart. */
  readonly nonce: number;
  /** The bump of the pool's address. */
  readonly bumpSeed: number;
  /** The pool's switches, one bit each (`flags.ts`). */
  readonly flags: number;
}

/** A stake's receipt, as its account holds it. */
export interface StakeReceipt {
  /** The wallet the stake belongs to. */
  readonly owner: Address;
  /** The wallet that paid for the receipt's account. */
  readonly payer: Address;
  /** The stake pool the stake is in. */
  readonly stakePool: Address;
  /** How long the stake is locked, in seconds. */
  readonly lockupDuration: bigint;
  /** When the stake was made: seconds since 1970, by the chain's clock. */
  readonly depositTimestamp: bigint;
  /** The tokens staked, in the token's smallest unit. */
  readonly depositAmount: bigint;
  /** The tokens staked times the stake's weight. */
  readonly effectiveStake: bigint;
  /**
   * For each reward place, the pool's rewards per effective stake when
   * this stake last claimed, or when it was made.
   */
  readonly claimedAmounts: ReadonlyArray<bigint>;
}

/** Thrown for an account that is not what its reader expects. */
export class AccountShapeError extends Error {
  override readonly name = "AccountShapeError";
}

/**
 * Checks an account's size and its opening eight bytes.
 *
 * @param what - The account's kind, for the message.
 * @param data - The account's bytes.
 * @param size - The size that kind has.
 * @param kind - The eight bytes that kind opens with.
 * @throws {AccountShapeError} When either differs.
 */
function checkKind(
  what: string,
  data: ReadonlyUint8Array,
  size: number,
  kind: ReadonlyArray<number>,
): void {
  if (data.length !== size) {
    throw new AccountShapeError(
      `the account is not ${what}: it holds ${data.length} bytes, ` +
        `where ${what} holds ${size}`,
    );
  }
  if (kind.some((byte, index) => data[index] !== byte)) {
    throw new AccountShapeError(
      `the account is not ${what}: it opens with another kind's mark`,
    );
  }
}

/**
 * Builds the reader of a stake pool's bytes.
 *
 * @returns A decoder of the whole account.
 */
function stakePoolDecoder() {
  const rewardPool = getStructDecoder([
    ["rewardVault", getAddressDecoder()],
    ["rewardsPerEffectiveStake", getU128Decoder()],
    ["lastAmount", getU64Decoder()],
    ["padding", fixDecoderSize(getBytesDecoder(), 8)],
  ]);
  return getStructDecoder([
    ["kind", fixDecoderSize(getBytesDecoder(), 8)],
    ["creator", getAddressDecoder()],
    ["authority", getAddressDecoder()],
    ["totalWeightedStake", getU128Decoder()],
    ["vault", getAddressDecoder()],
    ["mint", getAddressDecoder()],
    ["stakeMint", getAddressDecoder()],
    ["rewardPools", getArrayDecoder(rewardPool, { size: MAX_REWARD_POOLS })],
    ["baseWeight", getU64Decoder()],
    ["maxWeight", getU64Decoder()],
    ["minDuration", getU64Decoder()],
    ["maxDuration", getU64Decoder()],
    ["nonce", getU8Decoder()],
    ["bumpSeed", getU8Decoder()],
    ["flags", getU8Decoder()],
  ]);
}

/**
 * Reads a stake pool from its account's bytes.
 *
 * @param data - The account's bytes.
 * @returns The stake pool.
 * @throws {AccountShapeError} When the bytes are not a stake pool's.
 */
export function decodeStakePool(data: ReadonlyUint8Array): StakePool {
  checkKind("a stake pool", data, STAKE_POOL_SIZE, STAKE_POOL_KIND);
  const pool = stakePoolDecoder().decode(data);
  return {
    creator: pool.creator,
    authority: pool.authority,
    totalWeightedStake: pool.totalWeightedStake,
    vault: pool.vault,
    mint: pool.mint,
    stakeMint: pool.stakeMint,
    rewardPools: pool.rewardPools.map((place) => ({
      rewardVault: place.rewardVault,
      rewardsPerEffectiveStake: place.rewardsPerEffectiveStake,
      lastAmount: place.lastAmount,
    })),
    baseWeight: pool.baseWeight,
    maxWeight: pool.maxWeight,
    minDuration: pool.minDuration,
    maxDuration: pool.maxDuration,
    nonce: pool.nonce,
    bumpSeed: pool.bumpSeed,
    flags: pool.flags,
  };
}

/**
 * Reads a stake's receipt from its account's bytes.
 *
 * @param data - The account's bytes.
 * @returns The receipt.
 * @throws {AccountShapeError} When the bytes are not a receipt's.
 */
export function decodeReceipt(data: ReadonlyUint8Array): StakeReceipt {
  checkKind("a stake's receipt", data, RECEIPT_SIZE, RECEIPT_KIND);
  const receipt = getStructDecoder([
    ["kind", fixDecoderSize(getBytesDecoder(), 8)],
    ["owner", getAddressDecoder()],
    ["payer", getAddressDecoder()],
    ["stakePool", getAddressDecoder()],
    ["lockupDuration", getU64Decoder()],
    ["depositTimestamp", getI64Decoder()],
    ["depositAmount", getU64Decoder()],
    ["effectiveStake", getU128Decoder()],
    [
      "claimedAmounts",
      getArrayDecoder(getU128Decoder(), { size: MAX_REWARD_POOLS }),
    ],
  ]).decode(data);
  return {
    owner: receipt.owner,
    payer: receipt.payer,
    stakePool: receipt.stakePool,
    lockupDuration: receipt.lockupDuration,
    depositTimestamp: receipt.depositTimestamp,
    depositAmount: receipt.depositAmount,
    effectiveStake: receipt.effectiveStake,
    claimedAmounts: receipt.claimedAmounts,
  };
}

/**
 * A stake pool's reward places that are in use, each with its number.
 *
 * @param pool - The stake pool.
 * @returns Each used place and its index among the ten, in order.
 */
export function usedRewardPools(
  pool: Pick<StakePool, "rewardPools">,
): ReadonlyArray<{ readonly index: number; readonly place: RewardPool }> {
  return pool.rewardPools
    .map((place, index) => ({ index, place }))
    .filter(({ place }) => place.rewardVault !== EMPTY_ADDRESS);
}

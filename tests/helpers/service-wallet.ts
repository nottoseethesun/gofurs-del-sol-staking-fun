/**
 * Test helper: the saved pool with one wallet in it, worked out by
 * hand, for the tests of the staking service
 * (`lib/staking/service.ts`).
 *
 * The chain's clock reads 2027-01-15 08:00 UTC. The burn address holds
 * 617.602844 of the 4,617.602844 GOFURS in existence, which leaves
 * 4,000 in circulation. The pool's stakes add up to 200 shares.
 *
 * The wallet holds 5 SOL, 30 GOFURS and 2 sGOFURS, and no wrapped SOL
 * account. It has one stake, number 0: 10 GOFURS locked for 1,095
 * days, made 100 days before the chain's clock.
 *
 * - The stake's weight is 2, so it has 20 shares: a tenth of the pool.
 * - The wallet's 30 GOFURS and its 10 staked are 1% of the 4,000 in
 *   circulation.
 * - Unstaking it burns 20 sGOFURS, a digit dropped from its shares. The
 *   wallet holds 2, so it is 18 short.
 * - Since the stake last claimed, the pool has counted 0.01 GOFURS and
 *   0.05 SOL more for each share. So the stake may claim 0.2 GOFURS and
 *   1 SOL.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import {
  receiptAddress,
  tokenAccountAddress,
} from "../../lib/staking/addresses.ts";
import { dummyAddress } from "./addresses.ts";
import {
  DAY,
  GOFURS,
  SOL,
  WORLD_TIME,
  serviceWorld,
  type ServiceWorld,
} from "./service-world.ts";

/** The pool's shares in this world, as the pool's account counts them. */
const POOL_SHARES = 200_000_000_000_000_000n;

/** The stake's shares, as its receipt counts them: 10 GOFURS, twice. */
const STAKE_SHARES = 20_000_000_000_000_000n;

/** The saved pool, with the hand-worked wallet in it. */
export interface WalletWorld {
  /** The chain, and the pool's configuration. */
  readonly world: ServiceWorld;
  /** The wallet. */
  readonly wallet: Address;
  /** The burn address. */
  readonly burn: Address;
  /** The wallet's GOFURS account, which its GOFURS rewards also reach. */
  readonly tokens: Address;
  /** The wallet's sGOFURS account. */
  readonly stakeTokens: Address;
  /** Where the wallet's wrapped SOL account would be: it has none. */
  readonly wrappedSol: Address;
  /** The receipt of the wallet's stake, number 0. */
  readonly receipt: Address;
  /** When that stake was made: seconds since 1970. */
  readonly stakedAt: bigint;
}

/**
 * Builds the hand-worked wallet's world on a chain held in memory.
 *
 * @param wallet - The wallet's address; one that no key belongs to when
 *   omitted. A test whose wallet signs names the address of its key.
 * @returns The world, the wallet and its accounts.
 */
export async function walletWorld(
  wallet: Address = dummyAddress(50),
): Promise<WalletWorld> {
  const burn = dummyAddress(200);
  const world = serviceWorld({ burnAddresses: [burn] });
  const { mint } = world.pool;
  const stakedAt = WORLD_TIME - 100n * DAY;
  await world.giveTokens(burn, mint, 617_602_844n);
  world.editPool({ totalWeightedStake: POOL_SHARES });
  world.giveSol(wallet, 5n * SOL);
  const tokens = await world.giveTokens(wallet, mint, 30n * GOFURS);
  const stakeTokens = await world.giveTokens(wallet, world.stakeMint, 200_000n);
  const receipt = await world.openStake(wallet, 0, {
    lockupSeconds: 1_095n * DAY,
    depositedAt: stakedAt,
    amount: 10n * GOFURS,
    effectiveStake: STAKE_SHARES,
    claimed: [
      world.tokenRewards.rewardsPerEffectiveStake - 10_000_000n,
      world.solRewards.rewardsPerEffectiveStake - 50_000_000_000n,
    ],
  });
  return {
    world,
    wallet,
    burn,
    tokens,
    stakeTokens,
    wrappedSol: await tokenAccountAddress(wallet, world.wrappedSol),
    receipt,
    stakedAt,
  };
}

/**
 * The hand-worked wallet's world at the moment its stake unlocks, with
 * the 20 sGOFURS its unstake burns in the wallet.
 *
 * @returns The world.
 */
export async function unlockedWorld(): Promise<WalletWorld> {
  const made = await walletWorld();
  made.world.setClock(made.stakedAt + 1_095n * DAY);
  made.world.setAmount(made.stakeTokens, 2_000_000n);
  return made;
}

/**
 * Opens a second stake for the hand-worked wallet, number 1, whose
 * lock-up has ended: 5 GOFURS locked for 60 days, made 100 days before
 * the chain's clock. Its weight is 1, so it has 5 shares, and unstaking
 * it burns 5 sGOFURS. It has nothing to claim.
 *
 * @param made - The hand-worked wallet's world.
 * @returns The stake's receipt.
 */
export async function openUnlockedStake(made: WalletWorld): Promise<Address> {
  return made.world.openStake(made.wallet, 1, {
    lockupSeconds: 60n * DAY,
    depositedAt: made.stakedAt,
    amount: 5n * GOFURS,
    effectiveStake: 5_000_000_000_000_000n,
  });
}

/**
 * The receipt address of one of a wallet's stake numbers.
 *
 * @param world - The world, whose pool the stake is in.
 * @param wallet - The wallet.
 * @param nonce - The stake's number.
 * @returns The address.
 */
export async function receiptOf(
  world: ServiceWorld,
  wallet: Address,
  nonce: number,
): Promise<Address> {
  return receiptAddress(
    world.pool.program,
    wallet,
    world.pool.stakePool,
    nonce,
  );
}

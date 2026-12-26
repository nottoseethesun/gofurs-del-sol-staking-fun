/**
 * Test helper: a small pool worked out by hand, for the tests of the
 * Stats section (`lib/staking/stats.ts`) and of the service that
 * serves it.
 *
 * The chain's clock reads 2027-01-15 08:00 UTC. Six stakes are open,
 * of five wallets. A stake's shares are its tokens times its weight:
 * 1 at 60 days, 1.2 at 267 days, 2 at 1,095 days.
 *
 * | wallet | tokens | lock-up    | made       | unlocks    | shares |
 * | ------ | ------ | ---------- | ---------- | ---------- | ------ |
 * | first  | 140    | 1,095 days | 2026-11-10 | 2029-11-09 | 280    |
 * | first  | 40     | 60 days    | 2026-08-15 | 2026-10-14 | 40     |
 * | second | 50     | 267 days   | 2026-12-01 | 2027-08-25 | 60     |
 * | third  | 10     | 60 days    | 2026-12-20 | 2027-02-18 | 10     |
 * | fourth | 5      | 60 days    | 2026-12-25 | 2027-02-23 | 5      |
 * | fifth  | 5      | 60 days    | 2027-01-10 | 2027-03-11 | 5      |
 *
 * So 250 tokens are staked, for 400 shares: the wallets hold 80%, 15%,
 * 2.5%, 1.25% and 1.25% of the pool.
 *
 * The burn address holds 617.602844 of the saved supply of
 * 4,617.602844 tokens, which leaves 4,000 in circulation. Outside
 * their stakes, the first wallet holds 20 tokens and the third 10. An
 * exchange holds 300 and never staked. Another holder has 3 and 4
 * tokens in two token accounts. One more owns an empty token account.
 * By all they own the holders rank: the exchange (300), the first
 * wallet (200), the second (50), the third (20), the two-account
 * holder (7), then the fourth and the fifth (5 each, in the order of
 * their addresses).
 *
 * @module
 */
import type { Address } from "@solana/kit";
import { dummyAddress } from "./addresses.ts";
import {
  DAY,
  GOFURS,
  serviceWorld,
  tokenAccount,
  utcSeconds,
  type ServiceWorld,
} from "./service-world.ts";

/** A weight of 1, on the program's scale. */
const WEIGHT_ONE = 1_000_000_000n;

/** The hand-worked pool, and who is in it. */
export interface StatsWorld {
  /** The chain, and the pool's configuration. */
  readonly world: ServiceWorld;
  /** The wallet with 80% of the pool, in two stakes. */
  readonly first: Address;
  /** The wallet with 15% of the pool. */
  readonly second: Address;
  /** The wallet with 2.5% of the pool. */
  readonly third: Address;
  /** A wallet with 1.25% of the pool; its address sorts before the fifth's. */
  readonly fourth: Address;
  /** The other wallet with 1.25% of the pool. */
  readonly fifth: Address;
  /** The holder of the most tokens, which never staked. */
  readonly exchange: Address;
  /** The holder with two token accounts. */
  readonly twoAccounts: Address;
  /** The owner of an empty token account. */
  readonly empty: Address;
  /** The burn address. */
  readonly burn: Address;
}

/**
 * Builds the hand-worked pool on a chain held in memory.
 *
 * @returns The world, and its wallets.
 */
export async function statsWorld(): Promise<StatsWorld> {
  const burn = dummyAddress(200);
  const world = serviceWorld({ burnAddresses: [burn] });
  const first = dummyAddress(11);
  const second = dummyAddress(12);
  const third = dummyAddress(13);
  const fourth = dummyAddress(14);
  const fifth = dummyAddress(15);
  const exchange = dummyAddress(21);
  const twoAccounts = dummyAddress(22);
  const empty = dummyAddress(23);
  const { mint } = world.pool;
  await world.openStake(first, 0, {
    lockupSeconds: 1_095n * DAY,
    depositedAt: utcSeconds(2026, 11, 10),
    amount: 140n * GOFURS,
    effectiveStake: 140n * GOFURS * 2n * WEIGHT_ONE,
  });
  await world.openStake(first, 1, {
    lockupSeconds: 60n * DAY,
    depositedAt: utcSeconds(2026, 8, 15),
    amount: 40n * GOFURS,
    effectiveStake: 40n * GOFURS * WEIGHT_ONE,
  });
  await world.openStake(second, 0, {
    lockupSeconds: 267n * DAY,
    depositedAt: utcSeconds(2026, 12, 1),
    amount: 50n * GOFURS,
    effectiveStake: 60n * GOFURS * WEIGHT_ONE,
  });
  await world.openStake(third, 0, {
    lockupSeconds: 60n * DAY,
    depositedAt: utcSeconds(2026, 12, 20),
    amount: 10n * GOFURS,
    effectiveStake: 10n * GOFURS * WEIGHT_ONE,
  });
  await world.openStake(fourth, 0, {
    lockupSeconds: 60n * DAY,
    depositedAt: utcSeconds(2026, 12, 25),
    amount: 5n * GOFURS,
    effectiveStake: 5n * GOFURS * WEIGHT_ONE,
  });
  await world.openStake(fifth, 0, {
    lockupSeconds: 60n * DAY,
    depositedAt: utcSeconds(2027, 1, 10),
    amount: 5n * GOFURS,
    effectiveStake: 5n * GOFURS * WEIGHT_ONE,
  });
  await world.giveTokens(burn, mint, 617_602_844n);
  await world.giveTokens(first, mint, 20n * GOFURS);
  await world.giveTokens(third, mint, 10n * GOFURS);
  await world.giveTokens(exchange, mint, 300n * GOFURS);
  await world.giveTokens(twoAccounts, mint, 3n * GOFURS);
  await world.giveTokens(empty, mint, 0n);
  const spare = dummyAddress(230);
  world.chain.accounts.set(
    spare,
    tokenAccount(spare, mint, twoAccounts, 4n * GOFURS),
  );
  return {
    world,
    first,
    second,
    third,
    fourth,
    fifth,
    exchange,
    twoAccounts,
    empty,
    burn,
  };
}

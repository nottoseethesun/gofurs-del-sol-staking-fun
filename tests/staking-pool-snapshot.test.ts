/**
 * Tests for the read of the stake pool at one moment (`readSnapshot`
 * in `lib/staking/pool-reader.ts`): the pool's figures, the burned
 * tokens, what happens when the pool names other accounts than its
 * shape, and how many requests a read takes.
 *
 * The chain is one held in memory (`helpers/fake-chain.ts`) with the
 * real pool's accounts on it, as saved from mainnet
 * (`helpers/pool-fixture.ts`). The figures the snapshot must hold are
 * the ones `docs/blockchain-contract-info.md` gives under "What the
 * Pool Held", read from the chain at the same time as the fixture.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { address, type Address } from "@solana/kit";
import { SYSVAR_CLOCK_ADDRESS } from "@solana/sysvars";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import { tokenAccountAddress } from "../lib/staking/addresses.ts";
import { EMPTY_ADDRESS, decodeStakePool } from "../lib/staking/layouts.ts";
import {
  ShapeChangedError,
  readShape,
  readSnapshot,
  type PoolSettings,
  type PoolSnapshot,
} from "../lib/staking/pool-reader.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import type { FakeChain } from "./helpers/fake-chain.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";
import {
  CHAIN_TIME,
  clockAccount,
  mintAccount,
  poolBytes,
  poolChain,
  poolSettings,
  poolWith,
  tokenAccount,
  walletAccounts,
  wrappedSolMint,
  type PoolFields,
} from "./helpers/staking-accounts.ts";
import { misconfigured } from "./helpers/staking-refusal.ts";

/** A made-up wallet. */
const WALLET = dummyAddress(50);

/** What a reward place holds for its vault while it is unused. */
const UNUSED = address(EMPTY_ADDRESS);

/**
 * The address of one of the saved pool's accounts.
 *
 * @param label - The account's label in the fixture.
 * @returns The address.
 */
function at(label: string): Address {
  return poolAccount(poolFixture(), label).address;
}

/**
 * Reads a chain's pool: its shape, then one moment of it.
 *
 * @param chain - The chain.
 * @param settings - The pool's configuration.
 * @param wallet - The wallet to read as well, or `null`.
 * @returns The snapshot.
 */
async function snapshotOf(
  chain: FakeChain,
  settings: PoolSettings = poolSettings(),
  wallet: Address | null = null,
): Promise<PoolSnapshot> {
  const shape = await readShape(chain.client, settings);
  return readSnapshot(chain.client, settings, shape, wallet);
}

/**
 * A client that tells a test of each read of accounts, before the
 * chain answers it.
 *
 * @param chain - The chain that answers.
 * @param seen - Told the addresses and the signal of each read.
 * @returns The client.
 */
function watching(
  chain: FakeChain,
  seen: (addresses: ReadonlyArray<Address>, signal?: AbortSignal) => void,
): ChainClient {
  return {
    ...chain.client,
    accounts: (addresses, signal) => {
      seen(addresses, signal);
      return chain.client.accounts(addresses, signal);
    },
  };
}

describe("the real pool, at one moment", () => {
  test("it holds what the contract document says the pool held", async () => {
    const snapshot = await snapshotOf(poolChain());
    /*- "GOFURS staked: 468.686838" and "GOFURS in existence:
        4,617.602844", in the token's six decimal places. */
    assert.equal(snapshot.vaultAmount, 468_686_838n);
    assert.equal(snapshot.supply, 4_617_602_844n);
    /*- "sGOFURS in existence: 750.97850", in its five. */
    assert.equal(snapshot.stakeSupply, 75_097_850n);
    /*- "GOFURS waiting to be claimed: 0.319881" and "SOL waiting to
        be claimed: 252.987925844", SOL having nine decimal places. */
    assert.deepEqual(snapshot.rewardAmounts, [319_881n, 252_987_925_844n]);
  });

  test("its pool is the pool's account, as the chain holds it", async () => {
    const snapshot = await snapshotOf(poolChain());
    assert.deepEqual(snapshot.pool, decodeStakePool(poolBytes()));
  });

  test("it carries the shape it was read with", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    const snapshot = await readSnapshot(chain.client, settings, shape, null);
    assert.equal(snapshot.shape, shape);
  });

  test("asked about no wallet, it holds none", async () => {
    const snapshot = await snapshotOf(poolChain());
    assert.equal(snapshot.wallet, null);
  });

  test("its time is the chain's clock, and its slot the read's", async () => {
    const chain = poolChain();
    assert.equal((await snapshotOf(chain)).chainTime, CHAIN_TIME);
    assert.equal((await snapshotOf(chain)).slot, 1_000n);
    chain.accounts.set(SYSVAR_CLOCK_ADDRESS, clockAccount(1_812_345_678n));
    chain.state.slot = 4_242n;
    const later = await snapshotOf(chain);
    assert.equal(later.chainTime, 1_812_345_678n);
    assert.equal(later.slot, 4_242n);
  });

  test("each read gives the pool's figures as they are then", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    const fixture = poolFixture();
    const pool = poolAccount(fixture, POOL_LABELS.pool).address;
    chain.accounts.set(pool, poolWith({ totalWeightedStake: 5n * 10n ** 17n }));
    chain.accounts.set(
      at(POOL_LABELS.vault),
      tokenAccount(at(POOL_LABELS.vault), at(POOL_LABELS.token), pool, 77n),
    );
    chain.accounts.set(
      at(POOL_LABELS.solRewards),
      tokenAccount(at(POOL_LABELS.solRewards), wrappedSolMint(), pool, 88n),
    );
    chain.accounts.set(
      at(POOL_LABELS.token),
      mintAccount(at(POOL_LABELS.token), 6, 999n),
    );
    chain.accounts.set(
      at(POOL_LABELS.stakeToken),
      mintAccount(at(POOL_LABELS.stakeToken), 5, 555n),
    );
    const snapshot = await readSnapshot(chain.client, settings, shape, null);
    assert.equal(snapshot.pool.totalWeightedStake, 5n * 10n ** 17n);
    assert.equal(snapshot.vaultAmount, 77n);
    assert.deepEqual(snapshot.rewardAmounts, [319_881n, 88n]);
    assert.equal(snapshot.supply, 999n);
    assert.equal(snapshot.stakeSupply, 555n);
  });
});

describe("the burned tokens", () => {
  /** Two made-up owners whose holdings count as burned. */
  const burners = [dummyAddress(90), dummyAddress(91)];

  test("what the burn addresses hold of the token is summed", async () => {
    const token = at(POOL_LABELS.token);
    const [first, second] = await Promise.all(
      burners.map(async (owner) => tokenAccountAddress(owner, token)),
    );
    assert.ok(first !== undefined && second !== undefined);
    const chain = poolChain([
      tokenAccount(first, token, dummyAddress(90), 1_000_000n),
      tokenAccount(second, token, dummyAddress(91), 2_500_000n),
    ]);
    const snapshot = await snapshotOf(
      chain,
      poolSettings({ burnAddresses: burners }),
    );
    assert.equal(snapshot.burned, 3_500_000n);
  });

  test("a burn address that holds none of the token adds nothing", async () => {
    const token = at(POOL_LABELS.token);
    const second = await tokenAccountAddress(dummyAddress(91), token);
    const chain = poolChain([
      tokenAccount(second, token, dummyAddress(91), 2_500_000n),
    ]);
    const settings = poolSettings({ burnAddresses: burners });
    assert.equal((await snapshotOf(chain, settings)).burned, 2_500_000n);
    assert.equal((await snapshotOf(poolChain(), settings)).burned, 0n);
  });

  test("a burn address's other tokens are not counted", async () => {
    const other = dummyAddress(81);
    const chain = poolChain([
      tokenAccount(
        await tokenAccountAddress(dummyAddress(90), other),
        other,
        dummyAddress(90),
        9_000_000n,
      ),
    ]);
    const snapshot = await snapshotOf(
      chain,
      poolSettings({ burnAddresses: burners }),
    );
    assert.equal(snapshot.burned, 0n);
  });

  test("with no burn address, nothing counts as burned", async () => {
    const snapshot = await snapshotOf(
      poolChain(),
      poolSettings({ burnAddresses: [] }),
    );
    assert.equal(snapshot.burned, 0n);
    assert.deepEqual(snapshot.rewardAmounts, [319_881n, 252_987_925_844n]);
  });
});

describe("a pool that names other accounts than its shape", () => {
  /** Each change to the pool's account that its shape no longer fits. */
  const changes: ReadonlyArray<readonly [string, PoolFields]> = [
    ["another vault", { vault: dummyAddress(43) }],
    ["another staking token", { stakeMint: dummyAddress(32) }],
    [
      "one reward vault more",
      { places: [{ at: 2, rewardVault: dummyAddress(80) }] },
    ],
    ["one reward vault fewer", { places: [{ at: 1, rewardVault: UNUSED }] }],
    [
      "another vault in a place",
      { places: [{ at: 1, rewardVault: dummyAddress(80) }] },
    ],
  ];

  for (const [what, fields] of changes) {
    test(`${what} makes the read fail, so the shape is read again`, async () => {
      const chain = poolChain();
      const settings = poolSettings();
      const shape = await readShape(chain.client, settings);
      chain.accounts.set(at(POOL_LABELS.pool), poolWith(fields));
      await assert.rejects(
        readSnapshot(chain.client, settings, shape, null),
        (error: unknown) =>
          error instanceof ShapeChangedError &&
          error.name === "ShapeChangedError" &&
          error.message === "the pool names other accounts than before",
      );
    });
  }

  test("a reward vault moved to another place makes the read fail", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    chain.accounts.set(
      at(POOL_LABELS.pool),
      poolWith({
        places: [
          { at: 1, rewardVault: UNUSED },
          { at: 2, rewardVault: at(POOL_LABELS.solRewards) },
        ],
      }),
    );
    await assert.rejects(
      readSnapshot(chain.client, settings, shape, null),
      ShapeChangedError,
    );
  });

  test("with the shape read again, the pool is read as it now is", async () => {
    const vault = dummyAddress(80);
    const mint = dummyAddress(81);
    const chain = poolChain([
      tokenAccount(vault, mint, at(POOL_LABELS.pool), 7_000n),
      mintAccount(mint, 3, 1_000_000n),
    ]);
    const settings = poolSettings();
    const before = await readShape(chain.client, settings);
    chain.accounts.set(
      at(POOL_LABELS.pool),
      poolWith({ places: [{ at: 2, rewardVault: vault }] }),
    );
    await assert.rejects(
      readSnapshot(chain.client, settings, before, null),
      ShapeChangedError,
    );
    const snapshot = await snapshotOf(chain, settings);
    assert.deepEqual(snapshot.rewardAmounts, [
      319_881n,
      252_987_925_844n,
      7_000n,
    ]);
  });

  test("a pool that only counted more is read without complaint", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    chain.accounts.set(
      at(POOL_LABELS.pool),
      poolWith({
        places: [{ at: 1, rewardsPerEffectiveStake: 9n, lastAmount: 4n }],
        flags: 4,
      }),
    );
    const snapshot = await readSnapshot(chain.client, settings, shape, null);
    assert.equal(snapshot.pool.rewardPools[1]?.rewardsPerEffectiveStake, 9n);
    assert.equal(snapshot.pool.rewardPools[1]?.lastAmount, 4n);
    assert.equal(snapshot.pool.flags, 4);
  });

  test("a pool that is gone, or takes another token, is refused again", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    chain.accounts.set(
      at(POOL_LABELS.pool),
      poolWith({ mint: dummyAddress(31) }),
    );
    await assert.rejects(
      readSnapshot(chain.client, settings, shape, null),
      misconfigured("The stake pool takes another token"),
    );
    chain.accounts.delete(at(POOL_LABELS.pool));
    await assert.rejects(
      readSnapshot(chain.client, settings, shape, null),
      misconfigured("The chain holds no account at the stake pool"),
    );
  });
});

describe("the requests one read takes", () => {
  /**
   * The size of each request a read of the pool and a wallet makes.
   *
   * @param receiptSlots - How many stake slots are looked up.
   * @returns How many accounts each request named, in order.
   */
  async function requestSizes(receiptSlots: number): Promise<Array<number>> {
    const chain = poolChain();
    const settings = poolSettings({ burnAddresses: [], receiptSlots });
    const shape = await readShape(chain.client, settings);
    const sizes: Array<number> = [];
    const client = watching(chain, (addresses) => {
      sizes.push(addresses.length);
    });
    await readSnapshot(client, settings, shape, WALLET);
    return sizes;
  }

  test("the pool and a wallet are read in one request", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    chain.asked.length = 0;
    await readSnapshot(chain.client, settings, shape, WALLET);
    assert.deepEqual(chain.asked, ["accounts"]);
  });

  test("the pool alone is asked for its own accounts, and no wallet's", async () => {
    const chain = poolChain();
    const settings = poolSettings({ burnAddresses: [] });
    const shape = await readShape(chain.client, settings);
    const asked: Array<Address> = [];
    const client = watching(chain, (addresses) => {
      asked.push(...addresses);
    });
    await readSnapshot(client, settings, shape, null);
    assert.deepEqual(
      new Set(asked),
      new Set([
        at(POOL_LABELS.pool),
        at(POOL_LABELS.vault),
        at(POOL_LABELS.token),
        at(POOL_LABELS.stakeToken),
        at(POOL_LABELS.tokenRewards),
        at(POOL_LABELS.solRewards),
        SYSVAR_CLOCK_ADDRESS,
      ]),
    );
    assert.equal(asked.length, 7);
  });

  test("a hundred accounts still go in one request", async () => {
    /*- The pool's 7 accounts: itself, its vault, two mints, the clock
        and two reward vaults. The wallet's 5: itself and a token
        account for the staked token, the staking token and each of
        the two rewards. With 88 stake slots that is 100. */
    assert.deepEqual(await requestSizes(88), [100]);
  });

  test("more than a hundred are split, a hundred to a request at most", async () => {
    assert.deepEqual(await requestSizes(89), [100, 1]);
    /*- 7 + 5 + 200 = 212. */
    assert.deepEqual(await requestSizes(200), [100, 100, 12]);
  });

  test("a stake past the first request keeps its number", async () => {
    /*- Stake 150 is the 163rd account asked for, so in the second
        request. */
    const chain = poolChain(
      await walletAccounts(WALLET, { stakes: [[150, {}]] }),
    );
    const snapshot = await snapshotOf(
      chain,
      poolSettings({ burnAddresses: [], receiptSlots: 200 }),
      WALLET,
    );
    assert.deepEqual(
      snapshot.wallet?.receipts.map((stake) => stake.nonce),
      [150],
    );
    assert.equal(snapshot.wallet?.freeNonce, 0);
  });

  test("a read of several requests is as old as its oldest answer", async () => {
    for (const slots of [
      [2_000n, 1_990n],
      [1_990n, 2_000n],
    ]) {
      const chain = poolChain();
      const settings = poolSettings({ receiptSlots: 100 });
      const shape = await readShape(chain.client, settings);
      const answers = [...slots];
      const client = watching(chain, () => {
        chain.state.slot = answers.shift() ?? 0n;
      });
      const snapshot = await readSnapshot(client, settings, shape, WALLET);
      assert.equal(snapshot.slot, 1_990n);
    }
  });

  test("the caller's signal reaches every request", async () => {
    const chain = poolChain();
    const settings = poolSettings({ receiptSlots: 100 });
    const shape = await readShape(chain.client, settings);
    const signals: Array<AbortSignal | undefined> = [];
    const client = watching(chain, (_, signal) => {
      signals.push(signal);
    });
    const { signal } = new AbortController();
    await readSnapshot(client, settings, shape, WALLET, signal);
    assert.equal(signals.length, 2);
    assert.ok(signals.every((seen) => seen === signal));
  });

  test("a failed request fails the read with the request's own error", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    const failure = new Error("the endpoint did not answer");
    chain.state.failure = (method) => (method === "accounts" ? failure : null);
    await assert.rejects(
      readSnapshot(chain.client, settings, shape, null),
      (error: unknown) => error === failure,
    );
    await assert.rejects(
      readShape(chain.client, settings),
      (error: unknown) => error === failure,
    );
  });

  test("a chain that gives no clock fails the read", async () => {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    chain.accounts.delete(SYSVAR_CLOCK_ADDRESS);
    await assert.rejects(
      readSnapshot(chain.client, settings, shape, null),
      (error: unknown) =>
        error instanceof Error && error.message === "the chain gave no clock",
    );
  });
});

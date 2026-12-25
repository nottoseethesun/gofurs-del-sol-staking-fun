/**
 * Tests for the staking program's two kinds of account, read from
 * their bytes (`lib/staking/layouts.ts`), and for the pool's switches
 * (`lib/staking/flags.ts`).
 *
 * The known answers are the real pool's account and one receipt,
 * saved from mainnet (`helpers/pool-fixture.ts`). The receipt's owner
 * and payer are made up; its other figures are real. What they must hold
 * is named by the fixture's other accounts, by the shipped
 * configuration, and by `docs/blockchain-contract-info.md`. Other
 * pools and receipts are those bytes with a test's own figures written
 * at the places the program's layouts give
 * (`helpers/staking-accounts.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  getUtf8Encoder,
} from "@solana/kit";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { poolFlags } from "../lib/staking/flags.ts";
import {
  AccountShapeError,
  EMPTY_ADDRESS,
  MAX_REWARD_POOLS,
  RECEIPT_KIND,
  RECEIPT_OWNER_OFFSET,
  RECEIPT_POOL_OFFSET,
  RECEIPT_SIZE,
  STAKE_POOL_KIND,
  STAKE_POOL_SIZE,
  decodeReceipt,
  decodeStakePool,
  usedRewardPools,
} from "../lib/staking/layouts.ts";
import { SCALE, stakeWeight } from "../lib/staking/math.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { shipped } from "./helpers/config.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";
import {
  poolBytes,
  receiptBytes,
  savedReceipt,
} from "./helpers/staking-accounts.ts";
import { modelPlace, modelPlaces } from "./helpers/staking-model.ts";
import { anchorMark } from "./helpers/staking-steps.ts";

/** Seconds in a day. */
const DAY = 86_400n;

/**
 * Bytes of another size, opening as the given bytes do.
 *
 * @param bytes - The bytes to start from.
 * @param size - The new size.
 * @returns The bytes, cut short or padded with zeros.
 */
function resized(bytes: Uint8Array, size: number): Uint8Array {
  const data = new Uint8Array(size);
  data.set(bytes.subarray(0, Math.min(size, bytes.length)));
  return data;
}

/**
 * Whether an error is the refusal of an account's shape, with a
 * message.
 *
 * @param message - The message it must carry.
 * @returns A check for `assert.throws`.
 */
function shapeError(message: string): (error: unknown) => boolean {
  return (error) =>
    error instanceof AccountShapeError && error.message === message;
}

describe("the real stake pool, read from its bytes", () => {
  test("it names the accounts the fixture and the configuration name", () => {
    const fixture = poolFixture();
    const pool = decodeStakePool(poolAccount(fixture, POOL_LABELS.pool).data);
    const settings = loadStakingSettings(shipped);
    assert.equal(pool.mint, poolAccount(fixture, POOL_LABELS.token).address);
    assert.equal(pool.mint, settings.mint);
    assert.equal(pool.vault, poolAccount(fixture, POOL_LABELS.vault).address);
    assert.equal(
      pool.stakeMint,
      poolAccount(fixture, POOL_LABELS.stakeToken).address,
    );
    assert.ok(settings.tokens.has(pool.stakeMint));
    /*- By the contract document, one wallet is both the pool's
        authority and its creator. The creator has a test of its own
        below: the pool's address is made from it. */
    assert.equal(pool.authority, pool.creator);
    assert.deepEqual(
      usedRewardPools(pool).map(({ index, place }) => [
        index,
        place.rewardVault,
      ]),
      [
        [0, poolAccount(fixture, POOL_LABELS.tokenRewards).address],
        [1, poolAccount(fixture, POOL_LABELS.solRewards).address],
      ],
    );
  });

  test("its weights, lock-ups and switches are the contract document's", () => {
    const pool = decodeStakePool(poolBytes());
    /*- A weight of 1 at 60 days and of 2 at 1,095 days; no switch on. */
    assert.equal(pool.baseWeight, 1_000_000_000n);
    assert.equal(pool.maxWeight, 2_000_000_000n);
    assert.equal(pool.minDuration, 60n * DAY);
    assert.equal(pool.maxDuration, 1_095n * DAY);
    assert.equal(pool.flags, 0);
    assert.equal(pool.rewardPools.length, 10);
  });

  test("its counts are the contract document's", () => {
    const pool = decodeStakePool(poolBytes());
    const [tokens, sol] = pool.rewardPools;
    assert.ok(tokens !== undefined && sol !== undefined);
    /*- "Shares in all: 752.775092", in the token's six decimals. */
    assert.equal(pool.totalWeightedStake / SCALE, 752_775_092n);
    /*- One share is 10^15 of effective stake, and the counts are
        scaled by 10^18. So a count over 1,000 is what one share was
        paid: 0.028901 GOFURS and 1.885873523 SOL. */
    assert.equal(tokens.rewardsPerEffectiveStake / 1_000n, 28_901n);
    assert.equal(sol.rewardsPerEffectiveStake / 1_000n, 1_885_873_523n);
    /*- "GOFURS waiting to be claimed: 0.319881", all of it counted. */
    assert.equal(tokens.lastAmount, 319_881n);
    assert.equal(sol.lastAmount, 252_987_925_844n);
  });

  test("its address is made from its nonce, mint and creator, with its bump", async () => {
    const fixture = poolFixture();
    const account = poolAccount(fixture, POOL_LABELS.pool);
    const pool = decodeStakePool(account.data);
    const addresses = getAddressEncoder();
    const [derived, bump] = await getProgramDerivedAddress({
      programAddress: fixture.program,
      seeds: [
        Uint8Array.of(pool.nonce),
        addresses.encode(pool.mint),
        addresses.encode(pool.creator),
        getUtf8Encoder().encode("stakePool"),
      ],
    });
    assert.equal(derived, account.address);
    assert.equal(bump, pool.bumpSeed);
  });

  test("it has the layout's size, and opens with Anchor's mark of a pool", () => {
    const { data } = poolAccount(poolFixture(), POOL_LABELS.pool);
    assert.equal(STAKE_POOL_SIZE, 1_120);
    assert.equal(data.length, STAKE_POOL_SIZE);
    assert.deepEqual(STAKE_POOL_KIND, anchorMark("account:StakePool"));
    assert.deepEqual([...data.subarray(0, 8)], STAKE_POOL_KIND);
  });
});

describe("a stake pool's fields", () => {
  test("each is read from its own place, at its full width", () => {
    /*- Every figure differs from every other, and the wide ones need
        all their bytes. So a field read from another's place, or cut
        short, shows. */
    const places = Array.from({ length: MAX_REWARD_POOLS }, (_, at) => ({
      at,
      rewardVault: dummyAddress(100 + at),
      rewardsPerEffectiveStake: 2n ** 120n + BigInt(at),
      lastAmount: 2n ** 60n + BigInt(at),
    }));
    const fields = {
      creator: dummyAddress(1),
      authority: dummyAddress(2),
      totalWeightedStake: 2n ** 121n + 3n,
      vault: dummyAddress(4),
      mint: dummyAddress(5),
      stakeMint: dummyAddress(6),
      baseWeight: 2n ** 40n + 7n,
      maxWeight: 2n ** 41n + 8n,
      minDuration: 2n ** 42n + 9n,
      maxDuration: 2n ** 63n + 10n,
      nonce: 11,
      bumpSeed: 254,
      flags: 13,
    };
    assert.deepEqual(decodeStakePool(poolBytes({ ...fields, places })), {
      ...fields,
      rewardPools: places.map((place) => ({
        rewardVault: place.rewardVault,
        rewardsPerEffectiveStake: place.rewardsPerEffectiveStake,
        lastAmount: place.lastAmount,
      })),
    });
  });

  test("an account of another size is not a stake pool", () => {
    const bytes = poolBytes();
    for (const size of [0, 8, STAKE_POOL_SIZE - 1, STAKE_POOL_SIZE + 1]) {
      assert.throws(
        () => decodeStakePool(resized(bytes, size)),
        shapeError(
          `the account is not a stake pool: it holds ${size} bytes, ` +
            "where a stake pool holds 1120",
        ),
      );
    }
  });

  test("an account that opens with another mark is not a stake pool", () => {
    for (let at = 0; at < 8; at += 1) {
      const bytes = poolBytes();
      bytes[at] = (bytes[at] ?? 0) ^ 0xff;
      assert.throws(
        () => decodeStakePool(bytes),
        shapeError(
          "the account is not a stake pool: it opens with another " +
            "kind's mark",
        ),
      );
    }
  });

  test("a receipt is not a stake pool, even at a stake pool's size", () => {
    const receipt = receiptBytes();
    assert.throws(
      () => decodeStakePool(receipt),
      shapeError(
        "the account is not a stake pool: it holds 304 bytes, where a " +
          "stake pool holds 1120",
      ),
    );
    assert.throws(
      () => decodeStakePool(resized(receipt, STAKE_POOL_SIZE)),
      shapeError(
        "the account is not a stake pool: it opens with another kind's mark",
      ),
    );
  });
});

describe("the saved receipt, read from its bytes", () => {
  test("it belongs to the fixture's staker, and to the pool", () => {
    const fixture = poolFixture();
    const receipt = decodeReceipt(savedReceipt().data);
    assert.equal(receipt.owner, fixture.staker);
    assert.equal(
      receipt.stakePool,
      poolAccount(fixture, POOL_LABELS.pool).address,
    );
    /*- The wallet that stakes pays for the receipt's account. */
    assert.equal(receipt.payer, fixture.staker);
  });

  test("its effective stake is its tokens times its weight, by the pool's rule", () => {
    const pool = decodeStakePool(poolBytes());
    const receipt = decodeReceipt(savedReceipt().data);
    assert.ok(receipt.depositAmount > 0n);
    assert.ok(receipt.lockupDuration >= pool.minDuration);
    assert.ok(receipt.lockupDuration <= pool.maxDuration);
    assert.equal(
      receipt.effectiveStake,
      receipt.depositAmount * stakeWeight(pool, receipt.lockupDuration),
    );
  });

  test("it was made after the pool opened, and before it was saved", () => {
    const receipt = decodeReceipt(savedReceipt().data);
    /*- The pool's first transaction was on 2024-04-11, and the fixture
        was read on 2026-12-25. */
    const opened = BigInt(Date.UTC(2024, 3, 11) / 1_000);
    const saved = BigInt(Date.UTC(2026, 11, 26) / 1_000);
    assert.ok(receipt.depositTimestamp >= opened);
    assert.ok(receipt.depositTimestamp < saved);
  });

  test("it holds a claimed count for each of the pool's ten places", () => {
    const pool = decodeStakePool(poolBytes());
    const receipt = decodeReceipt(savedReceipt().data);
    assert.equal(receipt.claimedAmounts.length, 10);
    /*- A receipt never records a count the pool has not reached, and
        records nothing for a place that was never used. */
    pool.rewardPools.forEach((place, at) => {
      const claimed = receipt.claimedAmounts[at];
      assert.ok(claimed !== undefined);
      assert.ok(claimed <= place.rewardsPerEffectiveStake);
    });
    assert.deepEqual(
      receipt.claimedAmounts.slice(2),
      Array.from({ length: 8 }, () => 0n),
    );
  });

  test("the places exported for its owner and its pool hold them", () => {
    const fixture = poolFixture();
    const { data } = savedReceipt();
    const addresses = getAddressDecoder();
    assert.equal(addresses.decode(data, RECEIPT_OWNER_OFFSET), fixture.staker);
    assert.equal(
      addresses.decode(data, RECEIPT_POOL_OFFSET),
      poolAccount(fixture, POOL_LABELS.pool).address,
    );
  });

  test("it has the layout's size, and opens with Anchor's mark of a receipt", () => {
    const { data } = savedReceipt();
    assert.equal(RECEIPT_SIZE, 304);
    assert.equal(data.length, RECEIPT_SIZE);
    assert.deepEqual(RECEIPT_KIND, anchorMark("account:StakeDepositReceipt"));
    assert.deepEqual([...data.subarray(0, 8)], RECEIPT_KIND);
  });
});

describe("a receipt's fields", () => {
  test("each is read from its own place, at its full width", () => {
    const fields = {
      owner: dummyAddress(21),
      payer: dummyAddress(22),
      stakePool: dummyAddress(23),
      lockupDuration: 2n ** 63n + 24n,
      depositTimestamp: 2n ** 40n + 25n,
      depositAmount: 2n ** 62n + 26n,
      effectiveStake: 2n ** 121n + 27n,
      claimedAmounts: Array.from(
        { length: MAX_REWARD_POOLS },
        (_, at) => 2n ** 120n + BigInt(at),
      ),
    };
    assert.deepEqual(decodeReceipt(receiptBytes(fields)), fields);
  });

  test("the time of the stake is a signed number, as the chain's clock is", () => {
    const receipt = decodeReceipt(receiptBytes({ depositTimestamp: -5n }));
    assert.equal(receipt.depositTimestamp, -5n);
  });

  test("an account of another size is not a receipt", () => {
    const bytes = receiptBytes();
    for (const size of [0, 8, RECEIPT_SIZE - 1, RECEIPT_SIZE + 1]) {
      assert.throws(
        () => decodeReceipt(resized(bytes, size)),
        shapeError(
          `the account is not a stake's receipt: it holds ${size} bytes, ` +
            "where a stake's receipt holds 304",
        ),
      );
    }
  });

  test("an account that opens with another mark is not a receipt", () => {
    for (let at = 0; at < 8; at += 1) {
      const bytes = receiptBytes();
      bytes[at] = (bytes[at] ?? 0) ^ 0xff;
      assert.throws(
        () => decodeReceipt(bytes),
        shapeError(
          "the account is not a stake's receipt: it opens with another " +
            "kind's mark",
        ),
      );
    }
  });

  test("a stake pool is not a receipt, even at a receipt's size", () => {
    assert.throws(
      () => decodeReceipt(resized(poolBytes(), RECEIPT_SIZE)),
      shapeError(
        "the account is not a stake's receipt: it opens with another " +
          "kind's mark",
      ),
    );
  });

  test("the refusal is an error of its own name", () => {
    const error = new AccountShapeError("not that account");
    assert.ok(error instanceof Error);
    assert.equal(error.name, "AccountShapeError");
    assert.equal(error.message, "not that account");
  });
});

describe("the reward places in use", () => {
  test("a pool has ten places, and an unused one holds no address", () => {
    assert.equal(MAX_REWARD_POOLS, 10);
    assert.equal(getAddressDecoder().decode(new Uint8Array(32)), EMPTY_ADDRESS);
  });

  test("the real pool uses its first two", () => {
    const used = usedRewardPools(decodeStakePool(poolBytes()));
    assert.deepEqual(
      used.map(({ index }) => index),
      [0, 1],
    );
  });

  test("each used place keeps its own number, whatever lies between", () => {
    const first = modelPlace(dummyAddress(61), 5n, 6n);
    const third = modelPlace(dummyAddress(63), 7n, 8n);
    const pool = { rewardPools: modelPlaces([first, null, third]) };
    assert.deepEqual(usedRewardPools(pool), [
      { index: 0, place: first },
      { index: 2, place: third },
    ]);
  });

  test("a pool may use none of its places, or all ten", () => {
    assert.deepEqual(usedRewardPools({ rewardPools: modelPlaces([]) }), []);
    const all = Array.from({ length: MAX_REWARD_POOLS }, (_, at) =>
      modelPlace(dummyAddress(70 + at)),
    );
    assert.deepEqual(
      usedRewardPools({ rewardPools: all }).map(({ index }) => index),
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    );
  });

  test("a place read from bytes counts as used once it names a vault", () => {
    const vault = dummyAddress(64);
    const pool = decodeStakePool(
      poolBytes({ places: [{ at: 7, rewardVault: vault }] }),
    );
    assert.deepEqual(
      usedRewardPools(pool).map(({ index }) => index),
      [0, 1, 7],
    );
    assert.equal(usedRewardPools(pool)[2]?.place.rewardVault, vault);
  });
});

describe("the pool's switches", () => {
  /** A pool with no switch on. */
  const NONE = {
    escapeHatch: false,
    depositsDisabled: false,
    depositIgnoresStakeTokens: false,
    withdrawIgnoresStakeTokens: false,
  };

  test("the real pool has none on", () => {
    assert.deepEqual(poolFlags(decodeStakePool(poolBytes()).flags), NONE);
  });

  test("each switch has the value the program gives it", () => {
    /*- 1 is ESCAPE_HATCH_ENABLED, 4 DISABLE_DEPOSITS, 8
        DEPOSIT_IGNORES_LP and 16 WITHDRAW_IGNORES_LP. */
    assert.deepEqual(poolFlags(1), { ...NONE, escapeHatch: true });
    assert.deepEqual(poolFlags(4), { ...NONE, depositsDisabled: true });
    assert.deepEqual(poolFlags(8), {
      ...NONE,
      depositIgnoresStakeTokens: true,
    });
    assert.deepEqual(poolFlags(16), {
      ...NONE,
      withdrawIgnoresStakeTokens: true,
    });
  });

  test("the pool's number is the sum of the switches that are on", () => {
    assert.deepEqual(poolFlags(1 + 4), {
      ...NONE,
      escapeHatch: true,
      depositsDisabled: true,
    });
    assert.deepEqual(poolFlags(1 + 4 + 8 + 16), {
      escapeHatch: true,
      depositsDisabled: true,
      depositIgnoresStakeTokens: true,
      withdrawIgnoresStakeTokens: true,
    });
  });

  test("a bit the program gives no meaning turns nothing on", () => {
    assert.deepEqual(poolFlags(2), NONE);
    assert.deepEqual(poolFlags(2 + 32 + 64 + 128), NONE);
  });

  test("a switch read from a pool's bytes is the one that was set", () => {
    const pool = decodeStakePool(poolBytes({ flags: 16 }));
    assert.deepEqual(poolFlags(pool.flags), {
      ...NONE,
      withdrawIgnoresStakeTokens: true,
    });
  });
});

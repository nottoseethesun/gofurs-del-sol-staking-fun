/**
 * Tests for one wallet's place in the stake pool, as `readSnapshot` in
 * `lib/staking/pool-reader.ts` reads it: its SOL, its token accounts
 * and the receipts of its stakes.
 *
 * The chain is one held in memory (`helpers/fake-chain.ts`) with the
 * real pool's accounts on it (`helpers/pool-fixture.ts`). A made-up
 * wallet's accounts sit at the addresses the programs give them: a
 * token account at the wallet's associated token account, and the
 * receipt of its stake number n at the address made from the wallet,
 * the pool and n. Each receipt is the real one's bytes with a test's
 * own figures written over them (`helpers/staking-accounts.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import {
  receiptAddress,
  tokenAccountAddress,
} from "../lib/staking/addresses.ts";
import { decodeReceipt, type StakeReceipt } from "../lib/staking/layouts.ts";
import {
  readShape,
  readSnapshot,
  type PoolSettings,
  type WalletSnapshot,
} from "../lib/staking/pool-reader.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import type { FakeChain } from "./helpers/fake-chain.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";
import {
  poolChain,
  poolSettings,
  savedReceipt,
  walletAccount,
  walletAccounts,
  wrappedSolMint,
  type ReceiptFields,
} from "./helpers/staking-accounts.ts";

/** Seconds in a day. */
const DAY = 86_400n;

/** A made-up wallet. */
const WALLET = dummyAddress(50);

/** A stake of 10 tokens for 60 days, which weighs 1. */
const SHORT_STAKE = {
  lockupDuration: 60n * DAY,
  depositTimestamp: 1_780_272_000n,
  depositAmount: 10_000_000n,
  effectiveStake: 10n ** 16n,
  claimedAmounts: [5n, 6n],
} satisfies ReceiptFields;

/** A stake of 3 tokens for 1,095 days, which weighs 2. */
const LONG_STAKE = {
  lockupDuration: 1_095n * DAY,
  depositTimestamp: 1_790_000_000n,
  depositAmount: 3_000_000n,
  effectiveStake: 6n * 10n ** 15n,
  claimedAmounts: [7n, 8n],
} satisfies ReceiptFields;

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
 * Reads one wallet's place in a chain's pool.
 *
 * @param chain - The chain.
 * @param wallet - The wallet.
 * @param settings - The pool's configuration.
 * @returns The wallet's part of the snapshot.
 */
async function walletOn(
  chain: FakeChain,
  wallet: Address = WALLET,
  settings: PoolSettings = poolSettings(),
): Promise<WalletSnapshot> {
  const shape = await readShape(chain.client, settings);
  const snapshot = await readSnapshot(chain.client, settings, shape, wallet);
  assert.ok(snapshot.wallet !== null);
  return snapshot.wallet;
}

/**
 * The receipt the made-up wallet's stake must read as.
 *
 * @param fields - The figures written over the saved receipt's.
 * @returns The receipt, its claimed counts filled to the pool's ten.
 */
function held(fields: typeof SHORT_STAKE): StakeReceipt {
  return {
    owner: WALLET,
    payer: WALLET,
    stakePool: at(POOL_LABELS.pool),
    lockupDuration: fields.lockupDuration,
    depositTimestamp: fields.depositTimestamp,
    depositAmount: fields.depositAmount,
    effectiveStake: fields.effectiveStake,
    claimedAmounts: [
      ...fields.claimedAmounts,
      ...Array.from({ length: 8 }, () => 0n),
    ],
  };
}

/**
 * The address of one of the made-up wallet's stakes.
 *
 * @param nonce - The stake's number.
 * @returns The receipt's address.
 */
async function stakeAt(nonce: number): Promise<Address> {
  return receiptAddress(
    poolFixture().program,
    WALLET,
    at(POOL_LABELS.pool),
    nonce,
  );
}

describe("a wallet the chain has never seen", () => {
  test("it holds no SOL, and its token accounts do not exist", async () => {
    const wallet = await walletOn(poolChain());
    assert.equal(wallet.address, WALLET);
    assert.equal(wallet.lamports, 0n);
    assert.deepEqual(wallet.tokens, {
      address: await tokenAccountAddress(WALLET, at(POOL_LABELS.token)),
      exists: false,
      amount: 0n,
    });
    assert.deepEqual(wallet.stakeTokens, {
      address: await tokenAccountAddress(WALLET, at(POOL_LABELS.stakeToken)),
      exists: false,
      amount: 0n,
    });
  });

  test("it has no stake, and its first will be number 0", async () => {
    const wallet = await walletOn(poolChain());
    assert.deepEqual(wallet.receipts, []);
    assert.equal(wallet.freeNonce, 0);
  });

  test("it has an account's address for each reward, in the pool's order", async () => {
    const wallet = await walletOn(poolChain());
    assert.deepEqual(wallet.rewards, [
      {
        address: await tokenAccountAddress(WALLET, at(POOL_LABELS.token)),
        exists: false,
        amount: 0n,
      },
      {
        address: await tokenAccountAddress(WALLET, wrappedSolMint()),
        exists: false,
        amount: 0n,
      },
    ]);
  });
});

describe("a wallet's SOL and tokens", () => {
  test("they are read from the wallet's own accounts", async () => {
    const chain = poolChain(
      await walletAccounts(WALLET, {
        lamports: 3_000_000_000n,
        tokens: 25_000_000n,
        stakeTokens: 1_294_685n,
        wrappedSol: 5_000n,
      }),
    );
    const wallet = await walletOn(chain);
    assert.equal(wallet.lamports, 3_000_000_000n);
    assert.deepEqual(
      [wallet.tokens.exists, wallet.tokens.amount],
      [true, 25_000_000n],
    );
    assert.deepEqual(
      [wallet.stakeTokens.exists, wallet.stakeTokens.amount],
      [true, 1_294_685n],
    );
    assert.deepEqual(
      wallet.rewards.map((reward) => [reward.exists, reward.amount]),
      [
        [true, 25_000_000n],
        [true, 5_000n],
      ],
    );
  });

  test("the staked token's reward is paid into the wallet's account of it", async () => {
    const chain = poolChain(await walletAccounts(WALLET, { tokens: 4n }));
    const wallet = await walletOn(chain);
    assert.deepEqual(wallet.rewards[0], wallet.tokens);
  });

  test("an empty token account exists, and holds nothing", async () => {
    const chain = poolChain(
      await walletAccounts(WALLET, { tokens: 0n, wrappedSol: 0n }),
    );
    const wallet = await walletOn(chain);
    assert.deepEqual([wallet.tokens.exists, wallet.tokens.amount], [true, 0n]);
    assert.deepEqual(
      [wallet.stakeTokens.exists, wallet.stakeTokens.amount],
      [false, 0n],
    );
    assert.deepEqual(
      wallet.rewards.map((reward) => reward.exists),
      [true, true],
    );
  });

  test("a token account's address that only holds SOL is no token account", async () => {
    /*- Anyone can send SOL to an address before its token account is
        made. The account there then belongs to the system program. */
    const address = await tokenAccountAddress(WALLET, at(POOL_LABELS.token));
    const chain = poolChain([walletAccount(address, 1_000_000n)]);
    const wallet = await walletOn(chain);
    assert.deepEqual(wallet.tokens, { address, exists: false, amount: 0n });
  });

  test("another wallet's accounts are not this wallet's", async () => {
    const chain = poolChain(
      await walletAccounts(WALLET, {
        lamports: 3_000_000_000n,
        tokens: 25_000_000n,
        stakes: [[0, SHORT_STAKE]],
      }),
    );
    const other = await walletOn(chain, dummyAddress(51));
    assert.equal(other.address, dummyAddress(51));
    assert.equal(other.lamports, 0n);
    assert.equal(other.tokens.exists, false);
    assert.deepEqual(other.receipts, []);
  });
});

describe("a wallet's stakes", () => {
  test("each is listed with its number, its address and its receipt", async () => {
    const chain = poolChain(
      await walletAccounts(WALLET, {
        stakes: [
          [0, SHORT_STAKE],
          [2, LONG_STAKE],
        ],
      }),
    );
    const wallet = await walletOn(chain);
    assert.deepEqual(wallet.receipts, [
      { nonce: 0, address: await stakeAt(0), receipt: held(SHORT_STAKE) },
      { nonce: 2, address: await stakeAt(2), receipt: held(LONG_STAKE) },
    ]);
  });

  test("the next stake takes the lowest number not in use", async () => {
    const cases: ReadonlyArray<readonly [Array<number>, number]> = [
      [[0, 2], 1],
      [[1, 2], 0],
      [[0, 1, 2], 3],
      [[0, 1, 2, 3, 4], 5],
    ];
    for (const [used, free] of cases) {
      const chain = poolChain(
        await walletAccounts(WALLET, {
          stakes: used.map((nonce) => [nonce, SHORT_STAKE]),
        }),
      );
      assert.equal((await walletOn(chain)).freeNonce, free);
    }
  });

  test("with a stake in every slot looked up, no number is free", async () => {
    const chain = poolChain(
      await walletAccounts(WALLET, {
        stakes: [0, 1, 2].map((nonce) => [nonce, SHORT_STAKE]),
      }),
    );
    const wallet = await walletOn(
      chain,
      WALLET,
      poolSettings({ receiptSlots: 3 }),
    );
    assert.equal(wallet.receipts.length, 3);
    assert.equal(wallet.freeNonce, null);
  });

  test("a stake beyond the slots looked up is not seen", async () => {
    const chain = poolChain(
      await walletAccounts(WALLET, {
        stakes: [
          [0, SHORT_STAKE],
          [4, LONG_STAKE],
        ],
      }),
    );
    const settings = poolSettings({ receiptSlots: 3 });
    const wallet = await walletOn(chain, WALLET, settings);
    assert.deepEqual(
      wallet.receipts.map((stake) => stake.nonce),
      [0],
    );
    assert.equal(wallet.freeNonce, 1);
    /*- With five slots looked up, it is seen. */
    const wider = await walletOn(
      chain,
      WALLET,
      poolSettings({ receiptSlots: 5 }),
    );
    assert.deepEqual(
      wider.receipts.map((stake) => stake.nonce),
      [0, 4],
    );
  });

  test("a receipt's address that only holds SOL is a free number", async () => {
    const chain = poolChain([
      walletAccount(await stakeAt(0), 1_000_000n),
      ...(await walletAccounts(WALLET, { stakes: [[1, SHORT_STAKE]] })),
    ]);
    const wallet = await walletOn(chain);
    assert.deepEqual(
      wallet.receipts.map((stake) => stake.nonce),
      [1],
    );
    assert.equal(wallet.freeNonce, 0);
  });

  test("a stake in another pool of the program is at another address", async () => {
    /*- The receipt's address is made from the pool, so the wallet's
        stake number 0 in another pool is not looked up here. */
    const elsewhere = await receiptAddress(
      poolFixture().program,
      WALLET,
      dummyAddress(42),
      0,
    );
    const chain = poolChain([{ ...savedReceipt(), address: elsewhere }]);
    const wallet = await walletOn(chain);
    assert.deepEqual(wallet.receipts, []);
  });
});

describe("the saved pool's staker", () => {
  test("its first stake is found at the saved receipt's address", async () => {
    const fixture = poolFixture();
    const saved = savedReceipt();
    const wallet = await walletOn(poolChain(), fixture.staker);
    assert.deepEqual(wallet.receipts, [
      { nonce: 0, address: saved.address, receipt: decodeReceipt(saved.data) },
    ]);
    assert.equal(wallet.receipts[0]?.receipt.owner, fixture.staker);
    assert.equal(wallet.freeNonce, 1);
  });
});

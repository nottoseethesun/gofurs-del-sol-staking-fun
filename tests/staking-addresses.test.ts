/**
 * Tests for the addresses the app works out from other addresses
 * (`lib/staking/addresses.ts`): a stake's receipt, and a wallet's token
 * account.
 *
 * The known answer is the saved receipt (`helpers/pool-fixture.ts`).
 * Its owner is made up, and its address was worked out for that
 * owner's first stake, which the staking program numbers 0, by a
 * derivation written apart from this project's. That derivation gives
 * the address the chain holds for a real stake. So the address is a
 * known answer, and not this module's own.
 * Other answers are worked out here from the programs' own rules: a
 * receipt's address is made from the wallet, the pool, the stake's
 * number as four bytes and a fixed word, and a token account's from
 * the wallet, the token program and the mint.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  getAddressEncoder,
  getProgramDerivedAddress,
  getUtf8Encoder,
  type Address,
} from "@solana/kit";
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import {
  receiptAddress,
  receiptAddresses,
  tokenAccountAddress,
} from "../lib/staking/addresses.ts";
import { decodeReceipt } from "../lib/staking/layouts.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";
import { savedReceipt } from "./helpers/staking-accounts.ts";

/** A made-up staking program. */
const PROGRAM = dummyAddress(41);

/** A made-up stake pool. */
const POOL = dummyAddress(42);

/** A made-up wallet. */
const WALLET = dummyAddress(50);

/**
 * A receipt's address, from the seeds the staking program gives it.
 *
 * @param nonce - The stake's number, as the four bytes the program
 *   writes: lowest first.
 * @returns The program-derived address.
 */
async function fromSeeds(nonce: Uint8Array): Promise<Address> {
  const addresses = getAddressEncoder();
  const [derived] = await getProgramDerivedAddress({
    programAddress: PROGRAM,
    seeds: [
      addresses.encode(WALLET),
      addresses.encode(POOL),
      nonce,
      getUtf8Encoder().encode("stakeDepositReceipt"),
    ],
  });
  return derived;
}

describe("a receipt's address", () => {
  test("the saved receipt is at the address of its owner's first stake", async () => {
    const fixture = poolFixture();
    const saved = savedReceipt();
    const pool = poolAccount(fixture, POOL_LABELS.pool).address;
    assert.equal(
      await receiptAddress(fixture.program, fixture.staker, pool, 0),
      saved.address,
    );
    /*- The receipt names its owner and its pool itself, and they give
        the same address. */
    const held = decodeReceipt(saved.data);
    assert.equal(
      await receiptAddress(fixture.program, held.owner, held.stakePool, 0),
      saved.address,
    );
  });

  test("the stake's number is written as four bytes, lowest first", async () => {
    assert.equal(
      await receiptAddress(PROGRAM, WALLET, POOL, 1),
      await fromSeeds(Uint8Array.of(1, 0, 0, 0)),
    );
    /*- 258 is 2 + 1 × 256, and 16,909,060 is 0x01020304. */
    assert.equal(
      await receiptAddress(PROGRAM, WALLET, POOL, 258),
      await fromSeeds(Uint8Array.of(2, 1, 0, 0)),
    );
    assert.equal(
      await receiptAddress(PROGRAM, WALLET, POOL, 16_909_060),
      await fromSeeds(Uint8Array.of(4, 3, 2, 1)),
    );
    assert.equal(
      await receiptAddress(PROGRAM, WALLET, POOL, 4_294_967_295),
      await fromSeeds(Uint8Array.of(255, 255, 255, 255)),
    );
  });

  test("the same stake always has the same address", async () => {
    assert.equal(
      await receiptAddress(PROGRAM, WALLET, POOL, 3),
      await receiptAddress(PROGRAM, WALLET, POOL, 3),
    );
  });

  test("another number, wallet, pool or program gives another address", async () => {
    const found = await Promise.all([
      receiptAddress(PROGRAM, WALLET, POOL, 0),
      receiptAddress(PROGRAM, WALLET, POOL, 1),
      receiptAddress(PROGRAM, dummyAddress(51), POOL, 0),
      receiptAddress(PROGRAM, WALLET, dummyAddress(43), 0),
      receiptAddress(dummyAddress(44), WALLET, POOL, 0),
      /*- A wallet and a pool that change places are another stake. */
      receiptAddress(PROGRAM, POOL, WALLET, 0),
    ]);
    assert.equal(new Set(found).size, 6);
    assert.ok(!found.includes(WALLET) && !found.includes(POOL));
  });
});

describe("a wallet's first receipts", () => {
  test("they are listed in the order of their numbers, from 0", async () => {
    const fixture = poolFixture();
    const pool = poolAccount(fixture, POOL_LABELS.pool).address;
    const listed = await receiptAddresses(
      fixture.program,
      fixture.staker,
      pool,
      5,
    );
    assert.equal(listed.length, 5);
    assert.equal(listed[0], savedReceipt().address);
    for (const [nonce, address] of listed.entries()) {
      assert.equal(
        address,
        await receiptAddress(fixture.program, fixture.staker, pool, nonce),
      );
    }
    assert.equal(new Set(listed).size, 5);
  });

  test("asked for none, the list is empty", async () => {
    assert.deepEqual(await receiptAddresses(PROGRAM, WALLET, POOL, 0), []);
  });
});

describe("a wallet's token account", () => {
  test("it is the associated token account of the wallet and the mint", async () => {
    const mint = poolAccount(poolFixture(), POOL_LABELS.token).address;
    const addresses = getAddressEncoder();
    /*- The Associated Token Account program makes the address from
        the wallet, the token program and the mint, in that order. */
    const [expected] = await getProgramDerivedAddress({
      programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      seeds: [
        addresses.encode(WALLET),
        addresses.encode(TOKEN_PROGRAM_ADDRESS),
        addresses.encode(mint),
      ],
    });
    assert.equal(await tokenAccountAddress(WALLET, mint), expected);
  });

  test("the same wallet and token always give the same account", async () => {
    const mint = dummyAddress(31);
    assert.equal(
      await tokenAccountAddress(WALLET, mint),
      await tokenAccountAddress(WALLET, mint),
    );
  });

  test("another wallet, or another token, gives another account", async () => {
    const mint = dummyAddress(31);
    const found = await Promise.all([
      tokenAccountAddress(WALLET, mint),
      tokenAccountAddress(dummyAddress(51), mint),
      tokenAccountAddress(WALLET, dummyAddress(32)),
      /*- A wallet and a mint that change places are another account. */
      tokenAccountAddress(mint, WALLET),
    ]);
    assert.equal(new Set(found).size, 4);
    assert.ok(!found.includes(WALLET) && !found.includes(mint));
  });
});

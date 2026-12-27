/**
 * Tests of the check of a signed transaction (`lib/chain/signed.ts`).
 * The app sends nothing it did not ask for: the wallet that pays must
 * be the wallet the transaction was prepared for, its signature must
 * be there and be its own, and each planned instruction must be in the
 * transaction in order and unchanged. A wallet may add instructions of its own. Each
 * refusal is a request the person can put right, and says that nothing
 * was sent.
 *
 * Each transaction is made and signed while the test runs, by a wallet
 * whose key is worked out from one repeated byte.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AccountRole,
  getBase58Decoder,
  signBytes,
  type Address,
  type Instruction,
} from "@solana/kit";
import { MAX_TRANSACTION_BYTES, readSigned } from "../lib/chain/signed.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  signedBytes,
  testWallet,
  unsignedBytes,
  withLookupTable,
  withNoSigner,
  withProgramAt,
} from "./helpers/chain-signing.ts";

/** The program the first planned instruction calls. */
const PROGRAM = dummyAddress(21);

/** The program the second planned instruction calls. */
const OTHER_PROGRAM = dummyAddress(24);

/** A program a wallet calls on its own behalf, to guard its balances. */
const GUARD = dummyAddress(30);

/** What each refusal ends with. */
const NOT_A_TRANSACTION =
  "The wallet returned something that is not a transaction. Nothing was sent.";

/** What a changed transaction is refused with. */
const DIFFERENT =
  "The wallet returned a different transaction from the one that was prepared. Nothing was sent.";

/** What a transaction the app cannot check is refused with. */
const CANNOT_CHECK =
  "The wallet returned a transaction in a form the app cannot check. Nothing was sent.";

/**
 * The planned instructions: two calls of two programs.
 *
 * @param wallet - The wallet they are planned for.
 * @returns The instructions.
 */
function planned(wallet: Address): ReadonlyArray<Instruction> {
  return [
    {
      programAddress: PROGRAM,
      accounts: [
        { address: wallet, role: AccountRole.WRITABLE_SIGNER },
        { address: dummyAddress(22), role: AccountRole.WRITABLE },
        { address: dummyAddress(23), role: AccountRole.READONLY },
      ],
      data: Uint8Array.of(1, 2, 3),
    },
    {
      programAddress: OTHER_PROGRAM,
      accounts: [{ address: dummyAddress(25), role: AccountRole.WRITABLE }],
      data: Uint8Array.of(9),
    },
  ];
}

/**
 * An instruction a wallet adds of its own.
 *
 * @param data - Its data.
 * @returns The instruction.
 */
function guard(...data: ReadonlyArray<number>): Instruction {
  return { programAddress: GUARD, data: Uint8Array.from(data) };
}

/**
 * Asserts a signed transaction is refused.
 *
 * @param read - Reads it.
 * @param message - The whole message the person is shown.
 */
function assertRefused(read: () => unknown, message: string): void {
  assert.throws(read, (error: unknown) => {
    assert.ok(error instanceof UserError);
    assert.equal(error.message, message);
    assert.equal(error.status, 422);
    return true;
  });
}

describe("readSigned: a transaction signed as it was prepared", () => {
  test("gives the signed bytes, the signature, the blockhash and each program", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, plan, {
      blockhash: dummyAddress(31),
    });
    const signed = readSigned(bytes, wallet.address, plan);
    assert.equal(signed.wire, Buffer.from(bytes).toString("base64"));
    /*- A transaction's bytes open with the number of signatures, then
        the payer's own, 64 bytes long. Its name on the chain is that
        signature in base58. */
    assert.equal(bytes[0], 1);
    assert.equal(
      signed.signature,
      getBase58Decoder().decode(bytes.subarray(1, 65)),
    );
    assert.equal(signed.blockhash, dummyAddress(31));
    assert.deepEqual(signed.programs, [PROGRAM, OTHER_PROGRAM]);
  });

  test("takes a transaction of version 0 that names every account itself", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, plan, { version: 0 });
    assert.deepEqual(readSigned(bytes, wallet.address, plan).programs, [
      PROGRAM,
      OTHER_PROGRAM,
    ]);
  });

  test("takes instructions the wallet added, and lists their programs too", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const [first, second] = plan;
    assert.ok(first !== undefined && second !== undefined);
    const bytes = await signedBytes(wallet, [
      guard(1),
      first,
      guard(2),
      second,
      guard(3),
    ]);
    assert.deepEqual(readSigned(bytes, wallet.address, plan).programs, [
      GUARD,
      PROGRAM,
      GUARD,
      OTHER_PROGRAM,
      GUARD,
    ]);
  });

  test("takes a transaction of exactly the most bytes one may have", async () => {
    const wallet = await testWallet();
    assert.equal(MAX_TRANSACTION_BYTES, 1232);
    const sized = async (dataLength: number): Promise<Uint8Array> =>
      signedBytes(wallet, [
        { programAddress: PROGRAM, data: new Uint8Array(dataLength).fill(3) },
      ]);
    /*- Data of 200 bytes or more has a length written in two bytes. So
        each byte of data more is one byte of transaction more. */
    const spare = MAX_TRANSACTION_BYTES - (await sized(200)).length;
    const largest = await sized(200 + spare);
    assert.equal(largest.length, 1232);
    const plan = [
      { programAddress: PROGRAM, data: new Uint8Array(200 + spare).fill(3) },
    ];
    assert.deepEqual(readSigned(largest, wallet.address, plan).programs, [
      PROGRAM,
    ]);
    const tooLarge = await sized(201 + spare);
    assert.equal(tooLarge.length, 1233);
    assertRefused(
      () =>
        readSigned(tooLarge, wallet.address, [
          {
            programAddress: PROGRAM,
            data: new Uint8Array(201 + spare).fill(3),
          },
        ]),
      NOT_A_TRANSACTION,
    );
  });

  test("a planned instruction with no accounts and no data is matched by one with none", async () => {
    const wallet = await testWallet();
    const bare: Instruction = { programAddress: PROGRAM };
    const same = await signedBytes(wallet, [bare]);
    assert.deepEqual(readSigned(same, wallet.address, [bare]).programs, [
      PROGRAM,
    ]);
    const withData = await signedBytes(wallet, [
      { programAddress: PROGRAM, data: Uint8Array.of(1) },
    ]);
    assertRefused(
      () => readSigned(withData, wallet.address, [bare]),
      DIFFERENT,
    );
    const withAccount = await signedBytes(wallet, [
      {
        programAddress: PROGRAM,
        accounts: [{ address: dummyAddress(22), role: AccountRole.READONLY }],
      },
    ]);
    assertRefused(
      () => readSigned(withAccount, wallet.address, [bare]),
      DIFFERENT,
    );
  });

  test("a transaction with nothing planned is read for what the wallet put in it", async () => {
    const wallet = await testWallet();
    const bytes = await signedBytes(wallet, [guard(1)]);
    assert.deepEqual(readSigned(bytes, wallet.address, []).programs, [GUARD]);
  });
});

describe("readSigned: bytes that are no transaction the app can check", () => {
  test("refuses no bytes at all", async () => {
    const wallet = await testWallet();
    assertRefused(
      () => readSigned(new Uint8Array(), wallet.address, []),
      NOT_A_TRANSACTION,
    );
  });

  test("refuses bytes that do not read as a transaction", async () => {
    const wallet = await testWallet();
    assertRefused(
      () => readSigned(new Uint8Array(100).fill(255), wallet.address, []),
      NOT_A_TRANSACTION,
    );
  });

  test("refuses a signed transaction cut short", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, plan);
    assertRefused(
      () => readSigned(bytes.subarray(0, 90), wallet.address, plan),
      NOT_A_TRANSACTION,
    );
  });

  test("refuses more bytes than a transaction may have, whatever they are", async () => {
    const wallet = await testWallet();
    assertRefused(
      () =>
        readSigned(
          new Uint8Array(MAX_TRANSACTION_BYTES + 1),
          wallet.address,
          [],
        ),
      NOT_A_TRANSACTION,
    );
  });

  test("refuses a transaction of version 1", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, plan, { version: 1 });
    assertRefused(() => readSigned(bytes, wallet.address, plan), CANNOT_CHECK);
  });

  test("refuses a transaction that names accounts through a lookup table", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await withLookupTable(
      wallet,
      await signedBytes(wallet, plan, { version: 0 }),
    );
    assertRefused(() => readSigned(bytes, wallet.address, plan), CANNOT_CHECK);
  });

  test("refuses a transaction whose added instruction names no program", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await withProgramAt(
      wallet,
      await signedBytes(wallet, [...plan, guard(1)]),
      2,
      200,
    );
    assertRefused(
      () => readSigned(bytes, wallet.address, plan),
      "The wallet returned a transaction that cannot be read. Nothing was sent.",
    );
  });
});

describe("readSigned: who pays, and whether they signed", () => {
  test("refuses a transaction another wallet pays for and signed", async () => {
    const wallet = await testWallet(7);
    const other = await testWallet(9);
    assert.notEqual(wallet.address, other.address);
    const bytes = await signedBytes(other, planned(other.address));
    assertRefused(
      () => readSigned(bytes, wallet.address, planned(wallet.address)),
      "The wallet signed with another account than the one connected. Nothing was sent.",
    );
  });

  test("refuses a transaction that names no payer", async () => {
    const wallet = await testWallet();
    /*- A hundred zeros read as a transaction with no signature and no
        account, so no wallet pays for it. */
    assertRefused(
      () => readSigned(new Uint8Array(100), wallet.address, []),
      "The wallet signed with another account than the one connected. Nothing was sent.",
    );
  });

  test("refuses the prepared transaction handed back unsigned", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = unsignedBytes(wallet.address, plan);
    assertRefused(
      () => readSigned(bytes, wallet.address, plan),
      "The wallet returned the transaction unsigned. Nothing was sent.",
    );
  });
});

describe("readSigned: a signature that is not the wallet's over this transaction", () => {
  /** What such a transaction is refused with. */
  const NOT_THEIRS =
    "The signature on the transaction is not the wallet's. Nothing was sent.";

  test("refuses one that is made up", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, plan);
    for (const madeUp of [1, 7, 255]) {
      const forged = Uint8Array.from(bytes).fill(madeUp, 1, 65);
      assertRefused(() => readSigned(forged, wallet.address, plan), NOT_THEIRS);
    }
  });

  test("refuses the wallet's own signature of another transaction", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const moved = await signedBytes(wallet, plan);
    const other = await signedBytes(wallet, plan, {
      blockhash: dummyAddress(31),
    });
    moved.set(other.subarray(1, 65), 1);
    assertRefused(() => readSigned(moved, wallet.address, plan), NOT_THEIRS);
  });

  test("refuses the signature of another wallet over the same transaction", async () => {
    const wallet = await testWallet(7);
    const other = await testWallet(9);
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, plan);
    const theirs = await signBytes(other.keys.privateKey, bytes.subarray(65));
    bytes.set(theirs, 1);
    assertRefused(() => readSigned(bytes, wallet.address, plan), NOT_THEIRS);
  });
});

describe("readSigned: a transaction changed to need no signature", () => {
  test("is refused as unsigned, though the wallet is still its first account", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = withNoSigner(await signedBytes(wallet, plan));
    assertRefused(
      () => readSigned(bytes, wallet.address, plan),
      "The wallet returned the transaction unsigned. Nothing was sent.",
    );
  });
});

describe("readSigned: a planned instruction that is not as it was planned", () => {
  /**
   * Asserts a transaction with one planned instruction changed is
   * refused.
   *
   * @param change - Changes the first planned instruction.
   */
  async function assertChangeRefused(
    change: (instruction: Instruction, wallet: Address) => Instruction,
  ): Promise<void> {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const [first, second] = plan;
    assert.ok(first !== undefined && second !== undefined);
    const bytes = await signedBytes(wallet, [
      change(first, wallet.address),
      second,
    ]);
    assertRefused(() => readSigned(bytes, wallet.address, plan), DIFFERENT);
  }

  test("refuses data changed by one byte", async () => {
    await assertChangeRefused((instruction) => ({
      ...instruction,
      data: Uint8Array.of(1, 2, 4),
    }));
  });

  test("refuses data made longer or shorter", async () => {
    await assertChangeRefused((instruction) => ({
      ...instruction,
      data: Uint8Array.of(1, 2, 3, 0),
    }));
    await assertChangeRefused((instruction) => ({
      ...instruction,
      data: Uint8Array.of(1, 2),
    }));
  });

  test("refuses another program", async () => {
    await assertChangeRefused((instruction) => ({
      ...instruction,
      programAddress: GUARD,
    }));
  });

  test("refuses an account put in another's place", async () => {
    await assertChangeRefused((instruction, wallet) => ({
      ...instruction,
      accounts: [
        { address: wallet, role: AccountRole.WRITABLE_SIGNER },
        { address: dummyAddress(99), role: AccountRole.WRITABLE },
        { address: dummyAddress(23), role: AccountRole.READONLY },
      ],
    }));
  });

  test("refuses the same accounts in another order", async () => {
    await assertChangeRefused((instruction, wallet) => ({
      ...instruction,
      accounts: [
        { address: wallet, role: AccountRole.WRITABLE_SIGNER },
        { address: dummyAddress(23), role: AccountRole.READONLY },
        { address: dummyAddress(22), role: AccountRole.WRITABLE },
      ],
    }));
  });

  test("refuses an account added or left out", async () => {
    await assertChangeRefused((instruction) => ({
      ...instruction,
      accounts: [
        ...(instruction.accounts ?? []),
        { address: dummyAddress(99), role: AccountRole.READONLY },
      ],
    }));
    await assertChangeRefused((instruction) => ({
      ...instruction,
      accounts: (instruction.accounts ?? []).slice(0, 2),
    }));
  });

  test("refuses a planned instruction left out", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, [...plan.slice(0, 1), guard(1)]);
    assertRefused(() => readSigned(bytes, wallet.address, plan), DIFFERENT);
  });

  test("refuses the planned instructions in another order", async () => {
    const wallet = await testWallet();
    const plan = planned(wallet.address);
    const bytes = await signedBytes(wallet, [...plan].reverse());
    assertRefused(() => readSigned(bytes, wallet.address, plan), DIFFERENT);
  });

  test("refuses one instruction standing for two planned alike", async () => {
    const wallet = await testWallet();
    const [first] = planned(wallet.address);
    assert.ok(first !== undefined);
    const once = await signedBytes(wallet, [first, guard(1)]);
    assertRefused(
      () => readSigned(once, wallet.address, [first, first]),
      DIFFERENT,
    );
    const twice = await signedBytes(wallet, [first, guard(1), first]);
    assert.deepEqual(
      readSigned(twice, wallet.address, [first, first]).programs,
      [PROGRAM, GUARD, PROGRAM],
    );
  });
});

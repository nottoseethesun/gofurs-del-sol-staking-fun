/**
 * Tests of the reader of a past transaction
 * (`lib/chain/past-transaction.ts`). An rpc endpoint lists a
 * transaction's instructions: those it parsed, and the calls it did
 * not. The reader lists each call, at any depth, with the token
 * transfers made beneath it. The transactions here are small ones put
 * together by hand, in the form an endpoint answers.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  pastTransaction,
  type ListedInstruction,
  type ListedTransaction,
  type PastTransaction,
} from "../lib/chain/past-transaction.ts";
import { dummyAddress } from "./helpers/addresses.ts";

/** A program a wallet calls. */
const PROGRAM = dummyAddress(1);

/** A program that calls another on a wallet's behalf. */
const OUTER = dummyAddress(2);

/** The token program, whose instructions an endpoint parses. */
const TOKEN = dummyAddress(3);

/** The token account a transfer takes from. */
const FROM = dummyAddress(11);

/** The token account a transfer pays into. */
const TO = dummyAddress(12);

/** A token account a program holds. */
const VAULT = dummyAddress(13);

/** A transaction's signature, as far as the reader looks: any text. */
const SIGNATURE = "a-signature";

/** The bytes 1, 2 and 3, in base58. */
const DATA = "Ldp";

/**
 * A call, as an endpoint lists an instruction it did not parse.
 *
 * @param programId - The program called.
 * @param stackHeight - How deep it ran, when the endpoint says.
 * @returns The instruction.
 */
function call(
  programId: string,
  stackHeight?: number | null,
): ListedInstruction {
  return { programId, accounts: [FROM, VAULT], data: DATA, stackHeight };
}

/**
 * A token transfer, as an endpoint parses one.
 *
 * @param amount - How many, as the endpoint writes it.
 * @param stackHeight - How deep it ran, when the endpoint says.
 * @returns The instruction.
 */
function transfer(
  amount: string,
  stackHeight?: number | null,
): ListedInstruction {
  return {
    programId: TOKEN,
    parsed: {
      type: "transfer",
      info: { source: FROM, destination: TO, authority: VAULT, amount },
    },
    stackHeight,
  };
}

/**
 * A transaction, as an endpoint lists one.
 *
 * @param instructions - The instructions the transaction itself lists.
 * @param inner - The instructions made beneath each, by its number.
 * @returns The transaction, one that did not fail.
 */
function listed(
  instructions: ReadonlyArray<ListedInstruction>,
  inner: ReadonlyArray<
    readonly [number, ReadonlyArray<ListedInstruction>]
  > = [],
): ListedTransaction {
  return {
    slot: 77n,
    blockTime: 1_700_000_000n,
    meta: {
      err: null,
      innerInstructions: inner.map(([index, made]) => ({
        index,
        instructions: made,
      })),
    },
    transaction: { message: { instructions } },
  };
}

/**
 * Reads a transaction the endpoint has the whole record of.
 *
 * @param transaction - The transaction, as an endpoint lists it.
 * @returns What it says of it.
 */
function recorded(transaction: ListedTransaction): PastTransaction {
  const past = pastTransaction(SIGNATURE, transaction);
  assert.ok(past !== null, "the endpoint has its record");
  return past;
}

/**
 * The amounts of the transfers put with each call.
 *
 * @param transaction - The transaction, as an endpoint lists it.
 * @returns For each call in order, its program and its transfers' amounts.
 */
function amounts(
  transaction: ListedTransaction,
): Array<readonly [string, Array<bigint>]> {
  return recorded(transaction).calls.map(
    ({ program, transfers }) =>
      [program, transfers.map(({ amount }) => amount)] as const,
  );
}

describe("pastTransaction: what it says of the transaction", () => {
  test("keeps the signature, the slot and the block's time", () => {
    const past = recorded(listed([]));
    assert.deepEqual(past, {
      signature: SIGNATURE,
      slot: 77n,
      blockTime: 1_700_000_000n,
      failed: false,
      calls: [],
    });
  });

  test("a block's time the endpoint does not know stays unknown", () => {
    const past = recorded({ ...listed([]), blockTime: null });
    assert.equal(past.blockTime, null);
  });

  test("a transaction the chain records an error for failed", () => {
    const past = recorded({
      ...listed([call(PROGRAM)]),
      meta: { err: { InstructionError: [0, { Custom: 6001 }] } },
    });
    assert.equal(past.failed, true);
    assert.equal(past.calls.length, 1);
  });

  test("one with no record of what running it did is not read at all: it may have worked, or not", () => {
    const transaction = { ...listed([call(PROGRAM)]), meta: null };
    assert.equal(pastTransaction(SIGNATURE, transaction), null);
  });

  test("one that worked, with no record of what was done beneath its calls, is not read either", () => {
    /*- An endpoint that has the record writes an empty list where
        nothing was done. */
    for (const meta of [
      { err: null, innerInstructions: null },
      { err: null },
    ]) {
      const transaction = { ...listed([call(PROGRAM)]), meta };
      assert.equal(pastTransaction(SIGNATURE, transaction), null);
    }
    assert.deepEqual(recorded(listed([call(PROGRAM)])).calls[0]?.transfers, []);
  });
});

describe("pastTransaction: a call", () => {
  test("is listed with its program, its accounts in order, and its data", () => {
    const past = recorded(listed([call(PROGRAM)]));
    assert.deepEqual(past.calls, [
      {
        program: PROGRAM,
        accounts: [FROM, VAULT],
        data: Uint8Array.of(1, 2, 3),
        transfers: [],
      },
    ]);
  });

  test("an instruction the endpoint parsed is no call", () => {
    const past = recorded(
      listed([transfer("250"), call(PROGRAM), transfer("300")]),
    );
    assert.deepEqual(
      past.calls.map(({ program }) => program),
      [PROGRAM],
    );
    /*- A transfer the wallet made itself is beneath no call. */
    assert.deepEqual(past.calls[0]?.transfers, []);
  });

  test("data that is empty, missing or not base58 reads as no bytes", () => {
    const past = recorded(
      listed([
        { programId: PROGRAM, accounts: [FROM], data: "" },
        { programId: PROGRAM, accounts: [FROM] },
        { programId: PROGRAM, accounts: [FROM], data: "0OIl" },
      ]),
    );
    assert.deepEqual(
      past.calls.map(({ data }) => data),
      [new Uint8Array(), new Uint8Array(), new Uint8Array()],
    );
  });

  test("a call the endpoint lists no accounts for has none", () => {
    const past = recorded(listed([{ programId: PROGRAM, data: DATA }]));
    assert.deepEqual(past.calls[0]?.accounts, []);
  });
});

describe("pastTransaction: the transfers beneath a call", () => {
  test("are put with the call that made them, plain and checked alike", () => {
    const checked: ListedInstruction = {
      programId: TOKEN,
      parsed: {
        type: "transferChecked",
        info: {
          source: VAULT,
          destination: FROM,
          mint: dummyAddress(20),
          tokenAmount: { amount: "1000", decimals: 6, uiAmountString: "0.001" },
        },
      },
      stackHeight: 2,
    };
    const past = recorded(
      listed([call(PROGRAM)], [[0, [transfer("250", 2), checked]]]),
    );
    assert.deepEqual(past.calls[0]?.transfers, [
      { source: FROM, destination: TO, amount: 250n },
      { source: VAULT, destination: FROM, amount: 1_000n },
    ]);
  });

  test("are matched to the instruction that caused them, by its number", () => {
    const transaction = listed(
      [call(PROGRAM), transfer("5"), call(OUTER)],
      [
        [2, [transfer("300", 2)]],
        [7, [transfer("999", 2)]],
      ],
    );
    assert.deepEqual(amounts(transaction), [
      [PROGRAM, []],
      [OUTER, [300n]],
    ]);
  });

  test("a call made by another program is listed too, with the transfers beneath it", () => {
    /*- A wallet acts through another program: that program calls the
        one the app reads, which moves tokens. Then the outer program
        moves tokens of its own. */
    const transaction = listed(
      [call(OUTER)],
      [[0, [call(PROGRAM, 2), transfer("250", 3), transfer("40", 2)]]],
    );
    assert.deepEqual(amounts(transaction), [
      [OUTER, [250n, 40n]],
      [PROGRAM, [250n]],
    ]);
  });

  test("end at the next instruction as shallow as the call", () => {
    const transaction = listed(
      [call(OUTER)],
      [
        [
          0,
          [
            call(PROGRAM, 2),
            transfer("1", 3),
            call(PROGRAM, 2),
            transfer("2", 3),
            transfer("3", 3),
          ],
        ],
      ],
    );
    assert.deepEqual(amounts(transaction), [
      [OUTER, [1n, 2n, 3n]],
      [PROGRAM, [1n]],
      [PROGRAM, [2n, 3n]],
    ]);
  });

  test("an instruction with no depth given ran one level down", () => {
    const transaction = listed(
      [call(OUTER)],
      [[0, [call(PROGRAM), transfer("250", null), transfer("40")]]],
    );
    /*- All three ran at the same depth, so none is beneath the inner
        call. */
    assert.deepEqual(amounts(transaction), [
      [OUTER, [250n, 40n]],
      [PROGRAM, []],
    ]);
  });

  test("an amount of 39 digits is read whole, digit for digit", () => {
    const largest = "340282366920938463463374607431768211455";
    assert.deepEqual(
      amounts(listed([call(PROGRAM)], [[0, [transfer(largest)]]])),
      [[PROGRAM, [340282366920938463463374607431768211455n]]],
    );
  });

  test("only a parsed transfer that names both accounts and a whole amount counts", () => {
    const info = { source: FROM, destination: TO, amount: "250" };
    const notTransfers: ReadonlyArray<unknown> = [
      { type: "mintTo", info },
      { type: "transfer", info: { ...info, destination: undefined } },
      { type: "transfer", info: { ...info, source: 7 } },
      { type: "transfer", info: { ...info, amount: "2.5" } },
      { type: "transfer", info: { ...info, amount: "-250" } },
      { type: "transfer", info: { ...info, amount: 250 } },
      { type: "transfer", info: { ...info, amount: "" } },
      { type: "transfer", info: { ...info, amount: "1".repeat(40) } },
      {
        type: "transfer",
        info: { ...info, amount: undefined, tokenAmount: 5 },
      },
      { type: "transfer" },
      { type: 7, info },
      { info },
      "a memo, as text",
      null,
    ];
    const transaction = listed(
      [call(PROGRAM)],
      [[0, notTransfers.map((parsed) => ({ programId: TOKEN, parsed }))]],
    );
    assert.deepEqual(amounts(transaction), [[PROGRAM, []]]);
  });
});

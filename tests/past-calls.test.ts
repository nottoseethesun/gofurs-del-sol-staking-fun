/**
 * Tests of the reader of the staking program's past calls
 * (`lib/staking/past-calls.ts`): a deposit, a claim and a withdrawal,
 * told apart by the eight bytes their data opens with, and read by the
 * places of their accounts.
 *
 * The reader is the reverse of the app's instruction builders, so most
 * calls here are what those builders make. One is put together by
 * hand, from the program's own rule: an instruction's name is the
 * start of the SHA-256 of `global:` and its name, and a deposit's
 * arguments follow it, each number in little-endian order.
 *
 * @module
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import type { PastCall } from "../lib/chain/past-transaction.ts";
import { pastStakeCall } from "../lib/staking/past-calls.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  claimCall,
  depositCall,
  transferFrom,
  withdrawCall,
  type PastAbout,
} from "./helpers/service-past.ts";

/** The accounts the calls of these tests name. */
const ABOUT: PastAbout = {
  program: dummyAddress(1),
  stakePool: dummyAddress(2),
  wallet: dummyAddress(3),
  receipt: dummyAddress(4),
};

/** A stake of 25 tokens of six decimals, locked for 90 days. */
const TERMS = { nonce: 3, amount: 25_000_000n, lockupSeconds: 7_776_000n };

/**
 * The eight bytes that name one of the program's instructions.
 *
 * @param name - The instruction's name in the program, such as
 *   `claim_all`.
 * @returns The start of the SHA-256 of `global:` and the name.
 */
function named(name: string): Uint8Array {
  return Uint8Array.from(
    createHash("sha256").update(`global:${name}`).digest().subarray(0, 8),
  );
}

describe("pastStakeCall", () => {
  test("a deposit reads back as the stake it made", () => {
    assert.deepEqual(pastStakeCall(depositCall(ABOUT, TERMS), ABOUT.program), {
      kind: "deposit",
      owner: ABOUT.wallet,
      stakePool: ABOUT.stakePool,
      receipt: ABOUT.receipt,
      nonce: 3,
      amount: 25_000_000n,
      lockupDuration: 7_776_000n,
    });
  });

  test("a deposit put together by the program's own rule reads the same", () => {
    /*- A deposit lists the wallet that pays, the stake's owner, three
        accounts of tokens and the staking token's mint between them,
        and then the stake pool and the receipt. */
    const data = new Uint8Array(8 + 4 + 8 + 8);
    data.set(named("deposit"), 0);
    const view = new DataView(data.buffer);
    view.setUint32(8, 3, true);
    view.setBigUint64(12, 25_000_000n, true);
    view.setBigUint64(20, 7_776_000n, true);
    const call: PastCall = {
      program: ABOUT.program,
      accounts: [
        dummyAddress(9),
        ABOUT.wallet,
        dummyAddress(10),
        dummyAddress(11),
        dummyAddress(12),
        dummyAddress(13),
        ABOUT.stakePool,
        ABOUT.receipt,
      ],
      data,
      transfers: [],
    };
    assert.deepEqual(pastStakeCall(call, ABOUT.program), {
      kind: "deposit",
      owner: ABOUT.wallet,
      stakePool: ABOUT.stakePool,
      receipt: ABOUT.receipt,
      nonce: 3,
      amount: 25_000_000n,
      lockupDuration: 7_776_000n,
    });
  });

  test("a claim reads back with the transfers the program made beneath it", () => {
    const transfers = [
      transferFrom(dummyAddress(20), 1_500n),
      transferFrom(dummyAddress(21), 2_000_000_000n),
    ];
    assert.deepEqual(
      pastStakeCall(claimCall(ABOUT, transfers), ABOUT.program),
      {
        kind: "claim",
        owner: ABOUT.wallet,
        stakePool: ABOUT.stakePool,
        receipt: ABOUT.receipt,
        transfers,
      },
    );
  });

  test("a withdrawal reads back with the transfers the program made beneath it", () => {
    const transfers = [transferFrom(dummyAddress(20), 42n)];
    assert.deepEqual(
      pastStakeCall(withdrawCall(ABOUT, transfers), ABOUT.program),
      {
        kind: "withdraw",
        owner: ABOUT.wallet,
        stakePool: ABOUT.stakePool,
        receipt: ABOUT.receipt,
        transfers,
      },
    );
  });

  test("a claim and a withdrawal are named by the program's own rule", () => {
    const accounts = [ABOUT.wallet, ABOUT.stakePool, ABOUT.receipt];
    const call = (name: string): PastCall => ({
      program: ABOUT.program,
      accounts,
      data: named(name),
      transfers: [],
    });
    assert.equal(
      pastStakeCall(call("claim_all"), ABOUT.program)?.kind,
      "claim",
    );
    assert.equal(
      pastStakeCall(call("withdraw"), ABOUT.program)?.kind,
      "withdraw",
    );
  });

  test("a call of another program is not read, whatever its data", () => {
    const other = dummyAddress(99);
    for (const call of [
      depositCall(ABOUT, TERMS),
      claimCall(ABOUT, []),
      withdrawCall(ABOUT, []),
    ]) {
      assert.equal(
        pastStakeCall({ ...call, program: other }, ABOUT.program),
        null,
      );
      assert.equal(pastStakeCall(call, other), null);
    }
  });

  test("another instruction of the staking program is not read", () => {
    const call = claimCall(ABOUT, []);
    for (const data of [
      named("add_reward_pool"),
      new Uint8Array(0),
      call.data.subarray(0, 7),
    ]) {
      assert.equal(pastStakeCall({ ...call, data }, ABOUT.program), null);
    }
  });

  test("a deposit that lacks an account is not read", () => {
    const call = depositCall(ABOUT, TERMS);
    for (const count of [0, 1, 6, 7]) {
      const cut = { ...call, accounts: call.accounts.slice(0, count) };
      assert.equal(pastStakeCall(cut, ABOUT.program), null);
    }
  });

  test("a deposit whose arguments are cut short is not read", () => {
    const call = depositCall(ABOUT, TERMS);
    assert.equal(call.data.length, 28);
    for (const length of [8, 12, 27]) {
      const cut = { ...call, data: call.data.subarray(0, length) };
      assert.equal(pastStakeCall(cut, ABOUT.program), null);
    }
  });

  test("a claim or a withdrawal that lacks an account is not read", () => {
    for (const call of [claimCall(ABOUT, []), withdrawCall(ABOUT, [])]) {
      for (const count of [0, 1, 2]) {
        const cut = { ...call, accounts: call.accounts.slice(0, count) };
        assert.equal(pastStakeCall(cut, ABOUT.program), null);
      }
    }
  });
});

/**
 * Tests for the staking program's three instructions a staker sends
 * (`lib/staking/instructions.ts`): a deposit, a claim of every reward
 * and a withdrawal.
 *
 * Each is checked against the layout an Anchor program reads. The data
 * opens with the first eight bytes of the SHA-256 of `global:` and the
 * instruction's name. A deposit's arguments follow: the stake's number
 * in four bytes, then the amount and the lock-up in eight each, lowest
 * byte first. The accounts come in the order of the program's own
 * lists: `Deposit`, `ClaimBase` and `Withdraw`, with the pool's reward
 * vaults after them.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AccountRole, type Address, type Instruction } from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { SYSVAR_RENT_ADDRESS } from "@solana/sysvars";
import {
  CLAIM_ALL_KIND,
  DEPOSIT_KIND,
  WITHDRAW_KIND,
  claimAllInstruction,
  depositInstruction,
  withdrawInstruction,
  type DepositInput,
} from "../lib/staking/instructions.ts";
import { U64_MAX } from "../lib/staking/math.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { anchorMark } from "./helpers/staking-steps.ts";

/** Made-up accounts, each with an address of its own. */
const AT = {
  program: dummyAddress(41),
  stakePool: dummyAddress(42),
  vault: dummyAddress(43),
  stakeMint: dummyAddress(44),
  owner: dummyAddress(50),
  tokens: dummyAddress(51),
  stakeTokens: dummyAddress(52),
  receipt: dummyAddress(53),
  rewardVaultOne: dummyAddress(61),
  rewardVaultTwo: dummyAddress(62),
  rewardVaultThree: dummyAddress(63),
  rewardAccountOne: dummyAddress(71),
  rewardAccountTwo: dummyAddress(72),
  rewardAccountThree: dummyAddress(73),
} as const;

/** The wallet signs and pays. */
const SIGNS = AccountRole.WRITABLE_SIGNER;

/** The instruction changes the account. */
const CHANGED = AccountRole.WRITABLE;

/** The instruction only reads the account. */
const READ = AccountRole.READONLY;

/** A deposit of the wallet's second stake. */
const DEPOSIT: DepositInput = {
  program: AT.program,
  stakePool: AT.stakePool,
  vault: AT.vault,
  stakeMint: AT.stakeMint,
  owner: AT.owner,
  from: AT.tokens,
  destination: AT.stakeTokens,
  receipt: AT.receipt,
  rewardVaults: [AT.rewardVaultOne, AT.rewardVaultTwo],
  nonce: 1,
  amount: 10_000_000n,
  lockupDuration: 31_536_000n,
};

/**
 * An instruction's accounts, each as its address and its role.
 *
 * @param instruction - The instruction.
 * @returns The pairs, in the instruction's order.
 */
function accountsOf(
  instruction: Instruction,
): ReadonlyArray<readonly [Address, AccountRole]> {
  return (instruction.accounts ?? []).map((meta) => [meta.address, meta.role]);
}

/**
 * An instruction's data, as plain numbers.
 *
 * @param instruction - The instruction.
 * @returns Each byte.
 */
function bytesOf(instruction: Instruction): ReadonlyArray<number> {
  return [...(instruction.data ?? [])];
}

describe("the eight bytes that name each instruction", () => {
  test("they are the start of the SHA-256 of Anchor's name for it", () => {
    assert.deepEqual(DEPOSIT_KIND, anchorMark("global:deposit"));
    assert.deepEqual(CLAIM_ALL_KIND, anchorMark("global:claim_all"));
    assert.deepEqual(WITHDRAW_KIND, anchorMark("global:withdraw"));
  });
});

describe("a deposit", () => {
  test("it is sent to the staking program", () => {
    assert.equal(depositInstruction(DEPOSIT).programAddress, AT.program);
  });

  test("its data is its name, the stake's number, the amount and the lock-up", () => {
    const data = bytesOf(
      depositInstruction({
        ...DEPOSIT,
        /*- 0x01020304, 0x1122334455667788, and 60 days: 5,184,000
            seconds, which is 0x4F1A00. */
        nonce: 16_909_060,
        amount: 1_234_605_616_436_508_552n,
        lockupDuration: 5_184_000n,
      }),
    );
    assert.equal(data.length, 8 + 4 + 8 + 8);
    assert.deepEqual(data.slice(0, 8), anchorMark("global:deposit"));
    assert.deepEqual(data.slice(8, 12), [0x04, 0x03, 0x02, 0x01]);
    assert.deepEqual(
      data.slice(12, 20),
      [0x88, 0x77, 0x66, 0x55, 0x44, 0x33, 0x22, 0x11],
    );
    assert.deepEqual(data.slice(20), [0x00, 0x1a, 0x4f, 0, 0, 0, 0, 0]);
  });

  test("the first stake, of the smallest unit, is written in full", () => {
    const data = bytesOf(
      depositInstruction({
        ...DEPOSIT,
        nonce: 0,
        amount: 1n,
        lockupDuration: 0n,
      }),
    );
    assert.deepEqual(data.slice(8), [
      ...[0, 0, 0, 0],
      ...[1, 0, 0, 0, 0, 0, 0, 0],
      ...[0, 0, 0, 0, 0, 0, 0, 0],
    ]);
  });

  test("the largest amount and lock-up fill their eight bytes", () => {
    const data = bytesOf(
      depositInstruction({
        ...DEPOSIT,
        nonce: 4_294_967_295,
        amount: U64_MAX,
        lockupDuration: U64_MAX,
      }),
    );
    assert.deepEqual(
      data.slice(8),
      Array.from({ length: 20 }, () => 0xff),
    );
  });

  test("its accounts are the program's, in the program's order", () => {
    /*- The program's `Deposit` list: payer, owner, from, vault,
        stake_mint, destination, stake_pool, stake_deposit_receipt,
        token_program, rent, system_program. The wallet is both the
        payer, which signs, and the owner. Then each reward vault,
        which a deposit only reads. */
    assert.deepEqual(accountsOf(depositInstruction(DEPOSIT)), [
      [AT.owner, SIGNS],
      [AT.owner, READ],
      [AT.tokens, CHANGED],
      [AT.vault, CHANGED],
      [AT.stakeMint, CHANGED],
      [AT.stakeTokens, CHANGED],
      [AT.stakePool, CHANGED],
      [AT.receipt, CHANGED],
      [TOKEN_PROGRAM_ADDRESS, READ],
      [SYSVAR_RENT_ADDRESS, READ],
      [SYSTEM_PROGRAM_ADDRESS, READ],
      [AT.rewardVaultOne, READ],
      [AT.rewardVaultTwo, READ],
    ]);
  });

  test("a pool without reward vaults adds no account to the eleven", () => {
    const instruction = depositInstruction({ ...DEPOSIT, rewardVaults: [] });
    assert.equal(accountsOf(instruction).length, 11);
    assert.deepEqual(accountsOf(instruction).at(-1), [
      SYSTEM_PROGRAM_ADDRESS,
      READ,
    ]);
  });

  test("the reward vaults keep the pool's order", () => {
    const instruction = depositInstruction({
      ...DEPOSIT,
      rewardVaults: [AT.rewardVaultThree, AT.rewardVaultOne, AT.rewardVaultTwo],
    });
    assert.deepEqual(accountsOf(instruction).slice(11), [
      [AT.rewardVaultThree, READ],
      [AT.rewardVaultOne, READ],
      [AT.rewardVaultTwo, READ],
    ]);
  });
});

describe("a claim of every reward", () => {
  /** A claim from a pool with two reward vaults. */
  const claim = claimAllInstruction({
    program: AT.program,
    stakePool: AT.stakePool,
    owner: AT.owner,
    receipt: AT.receipt,
    rewards: [
      { vault: AT.rewardVaultOne, ownerAccount: AT.rewardAccountOne },
      { vault: AT.rewardVaultTwo, ownerAccount: AT.rewardAccountTwo },
    ],
  });

  test("it is sent to the staking program, and its data is its name alone", () => {
    assert.equal(claim.programAddress, AT.program);
    assert.deepEqual(bytesOf(claim), anchorMark("global:claim_all"));
  });

  test("its accounts are the program's, then each vault with the wallet's account", () => {
    /*- The program's `ClaimBase` list: owner, stake_pool,
        stake_deposit_receipt, token_program. Then, for each reward
        vault in the pool's order, the vault and the account it pays. */
    assert.deepEqual(accountsOf(claim), [
      [AT.owner, SIGNS],
      [AT.stakePool, CHANGED],
      [AT.receipt, CHANGED],
      [TOKEN_PROGRAM_ADDRESS, READ],
      [AT.rewardVaultOne, CHANGED],
      [AT.rewardAccountOne, CHANGED],
      [AT.rewardVaultTwo, CHANGED],
      [AT.rewardAccountTwo, CHANGED],
    ]);
  });

  test("a pool without reward vaults leaves the program's four accounts", () => {
    const bare = claimAllInstruction({
      program: AT.program,
      stakePool: AT.stakePool,
      owner: AT.owner,
      receipt: AT.receipt,
      rewards: [],
    });
    assert.deepEqual(accountsOf(bare), [
      [AT.owner, SIGNS],
      [AT.stakePool, CHANGED],
      [AT.receipt, CHANGED],
      [TOKEN_PROGRAM_ADDRESS, READ],
    ]);
  });
});

describe("a withdrawal", () => {
  /** A withdrawal from a pool with three reward vaults. */
  const withdrawal = withdrawInstruction({
    program: AT.program,
    stakePool: AT.stakePool,
    vault: AT.vault,
    stakeMint: AT.stakeMint,
    owner: AT.owner,
    receipt: AT.receipt,
    from: AT.stakeTokens,
    destination: AT.tokens,
    rewards: [
      { vault: AT.rewardVaultOne, ownerAccount: AT.rewardAccountOne },
      { vault: AT.rewardVaultTwo, ownerAccount: AT.rewardAccountTwo },
      { vault: AT.rewardVaultThree, ownerAccount: AT.rewardAccountThree },
    ],
  });

  test("it is sent to the staking program, and its data is its name alone", () => {
    assert.equal(withdrawal.programAddress, AT.program);
    assert.deepEqual(bytesOf(withdrawal), anchorMark("global:withdraw"));
  });

  test("its accounts are the program's, then each vault with the wallet's account", () => {
    /*- The program's `Withdraw` list: the four of `ClaimBase`, then
        vault, stake_mint, from, which holds the staking tokens that
        are burned, and destination, which the staked tokens return
        to. Then the reward vaults, each with the account it pays. */
    assert.deepEqual(accountsOf(withdrawal), [
      [AT.owner, SIGNS],
      [AT.stakePool, CHANGED],
      [AT.receipt, CHANGED],
      [TOKEN_PROGRAM_ADDRESS, READ],
      [AT.vault, CHANGED],
      [AT.stakeMint, CHANGED],
      [AT.stakeTokens, CHANGED],
      [AT.tokens, CHANGED],
      [AT.rewardVaultOne, CHANGED],
      [AT.rewardAccountOne, CHANGED],
      [AT.rewardVaultTwo, CHANGED],
      [AT.rewardAccountTwo, CHANGED],
      [AT.rewardVaultThree, CHANGED],
      [AT.rewardAccountThree, CHANGED],
    ]);
  });

  test("a pool without reward vaults leaves the program's eight accounts", () => {
    const bare = withdrawInstruction({
      program: AT.program,
      stakePool: AT.stakePool,
      vault: AT.vault,
      stakeMint: AT.stakeMint,
      owner: AT.owner,
      receipt: AT.receipt,
      from: AT.stakeTokens,
      destination: AT.tokens,
      rewards: [],
    });
    assert.equal(accountsOf(bare).length, 8);
    assert.deepEqual(accountsOf(bare).at(-1), [AT.tokens, CHANGED]);
  });
});

describe("who signs", () => {
  test("the wallet alone signs each instruction, once", () => {
    const deposit = depositInstruction(DEPOSIT);
    const claim = claimAllInstruction({
      program: AT.program,
      stakePool: AT.stakePool,
      owner: AT.owner,
      receipt: AT.receipt,
      rewards: [{ vault: AT.rewardVaultOne, ownerAccount: AT.tokens }],
    });
    const withdrawal = withdrawInstruction({
      program: AT.program,
      stakePool: AT.stakePool,
      vault: AT.vault,
      stakeMint: AT.stakeMint,
      owner: AT.owner,
      receipt: AT.receipt,
      from: AT.stakeTokens,
      destination: AT.tokens,
      rewards: [{ vault: AT.rewardVaultOne, ownerAccount: AT.tokens }],
    });
    for (const instruction of [deposit, claim, withdrawal]) {
      const signers = accountsOf(instruction).filter(
        ([, role]) =>
          role === AccountRole.WRITABLE_SIGNER ||
          role === AccountRole.READONLY_SIGNER,
      );
      assert.deepEqual(signers, [[AT.owner, SIGNS]]);
    }
  });
});

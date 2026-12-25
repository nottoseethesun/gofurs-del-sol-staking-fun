/**
 * The staking program's three instructions a staker sends: a deposit
 * (a new stake), a claim of every reward, and a withdrawal (an
 * unstake).
 *
 * Each instruction is data and a list of accounts, in the order the
 * program reads them. The data opens with eight bytes that name the
 * instruction, as every Anchor program's does.
 *
 * After its own accounts, each instruction takes the pool's reward
 * vaults, in the pool's order. A deposit takes each vault alone. A
 * claim and a withdrawal take each vault with the staker's token
 * account for that reward, since they pay rewards out.
 *
 * @module
 */
import {
  AccountRole,
  getStructEncoder,
  getU32Encoder,
  getU64Encoder,
  type AccountMeta,
  type Address,
  type Instruction,
  type ReadonlyUint8Array,
} from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { SYSVAR_RENT_ADDRESS } from "@solana/sysvars";

/** The eight bytes that name a deposit: `global:deposit`, hashed. */
export const DEPOSIT_KIND: ReadonlyArray<number> = [
  0xf2, 0x23, 0xc6, 0x89, 0x52, 0xe1, 0xf2, 0xb6,
];

/** The eight bytes that name a claim: `global:claim_all`, hashed. */
export const CLAIM_ALL_KIND: ReadonlyArray<number> = [
  0xc2, 0xc2, 0x50, 0xc2, 0xea, 0xd2, 0xd9, 0x5a,
];

/** The eight bytes that name a withdrawal: `global:withdraw`, hashed. */
export const WITHDRAW_KIND: ReadonlyArray<number> = [
  0xb7, 0x12, 0x46, 0x9c, 0x94, 0x6d, 0xa1, 0x22,
];

/** A reward vault, and the staker's token account for its reward. */
export interface RewardAccounts {
  /** The pool's reward vault. */
  readonly vault: Address;
  /** The staker's token account for that reward. */
  readonly ownerAccount: Address;
}

/** The accounts every instruction here names. */
export interface PoolAccounts {
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The pool's vault of staked tokens. */
  readonly vault: Address;
  /** The staking token's mint. */
  readonly stakeMint: Address;
}

/** What a deposit needs. */
export interface DepositInput extends PoolAccounts {
  /** The wallet that stakes, pays, and owns the stake. */
  readonly owner: Address;
  /** The wallet's token account the staked tokens leave. */
  readonly from: Address;
  /** The wallet's token account the staking tokens arrive in. */
  readonly destination: Address;
  /** The new stake's receipt. */
  readonly receipt: Address;
  /** The pool's reward vaults, in the pool's order. */
  readonly rewardVaults: ReadonlyArray<Address>;
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The tokens to stake, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up, in seconds. */
  readonly lockupDuration: bigint;
}

/** What a claim needs. */
export interface ClaimInput {
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The wallet the stake belongs to. */
  readonly owner: Address;
  /** The stake's receipt. */
  readonly receipt: Address;
  /** Each reward vault with the wallet's account, in the pool's order. */
  readonly rewards: ReadonlyArray<RewardAccounts>;
}

/** What a withdrawal needs. */
export interface WithdrawInput extends PoolAccounts {
  /** The wallet the stake belongs to. */
  readonly owner: Address;
  /** The stake's receipt. */
  readonly receipt: Address;
  /** The wallet's token account whose staking tokens are burned. */
  readonly from: Address;
  /** The wallet's token account the staked tokens return to. */
  readonly destination: Address;
  /** Each reward vault with the wallet's account, in the pool's order. */
  readonly rewards: ReadonlyArray<RewardAccounts>;
}

/**
 * Names an account the instruction only reads.
 *
 * @param address - The account.
 * @returns Its place in an instruction's account list.
 */
function readonly(address: Address): AccountMeta {
  return { address, role: AccountRole.READONLY };
}

/**
 * Names an account the instruction changes.
 *
 * @param address - The account.
 * @returns Its place in an instruction's account list.
 */
function writable(address: Address): AccountMeta {
  return { address, role: AccountRole.WRITABLE };
}

/**
 * Names the wallet that signs, and pays or is paid.
 *
 * @param address - The wallet.
 * @returns Its place in an instruction's account list.
 */
function signer(address: Address): AccountMeta {
  return { address, role: AccountRole.WRITABLE_SIGNER };
}

/**
 * The accounts that pay rewards out: each vault, then the staker's
 * account.
 *
 * @param rewards - Each reward vault with the wallet's account.
 * @returns The accounts, in the order the program reads them.
 */
function rewardPairs(
  rewards: ReadonlyArray<RewardAccounts>,
): ReadonlyArray<AccountMeta> {
  return rewards.flatMap((reward) => [
    writable(reward.vault),
    writable(reward.ownerAccount),
  ]);
}

/**
 * Builds a deposit: a new stake.
 *
 * @param input - The accounts and the stake's terms.
 * @returns The instruction.
 */
export function depositInstruction(input: DepositInput): Instruction {
  const args = getStructEncoder([
    ["nonce", getU32Encoder()],
    ["amount", getU64Encoder()],
    ["lockupDuration", getU64Encoder()],
  ]).encode({
    nonce: input.nonce,
    amount: input.amount,
    lockupDuration: input.lockupDuration,
  });
  return {
    programAddress: input.program,
    accounts: [
      signer(input.owner),
      readonly(input.owner),
      writable(input.from),
      writable(input.vault),
      writable(input.stakeMint),
      writable(input.destination),
      writable(input.stakePool),
      writable(input.receipt),
      readonly(TOKEN_PROGRAM_ADDRESS),
      readonly(SYSVAR_RENT_ADDRESS),
      readonly(SYSTEM_PROGRAM_ADDRESS),
      ...input.rewardVaults.map(readonly),
    ],
    data: withKind(DEPOSIT_KIND, args),
  };
}

/**
 * Builds a claim of every reward a stake has earned.
 *
 * @param input - The accounts.
 * @returns The instruction.
 */
export function claimAllInstruction(input: ClaimInput): Instruction {
  return {
    programAddress: input.program,
    accounts: [
      signer(input.owner),
      writable(input.stakePool),
      writable(input.receipt),
      readonly(TOKEN_PROGRAM_ADDRESS),
      ...rewardPairs(input.rewards),
    ],
    data: Uint8Array.from(CLAIM_ALL_KIND),
  };
}

/**
 * Builds a withdrawal: the stake's tokens return, its staking tokens
 * are burned, its rewards are paid, and its receipt is closed.
 *
 * @param input - The accounts.
 * @returns The instruction.
 */
export function withdrawInstruction(input: WithdrawInput): Instruction {
  return {
    programAddress: input.program,
    accounts: [
      signer(input.owner),
      writable(input.stakePool),
      writable(input.receipt),
      readonly(TOKEN_PROGRAM_ADDRESS),
      writable(input.vault),
      writable(input.stakeMint),
      writable(input.from),
      writable(input.destination),
      ...rewardPairs(input.rewards),
    ],
    data: Uint8Array.from(WITHDRAW_KIND),
  };
}

/**
 * Joins an instruction's eight naming bytes and its arguments.
 *
 * @param kind - The eight bytes that name the instruction.
 * @param args - The arguments' bytes.
 * @returns The instruction's data.
 */
function withKind(
  kind: ReadonlyArray<number>,
  args: ReadonlyUint8Array,
): Uint8Array {
  const data = new Uint8Array(kind.length + args.length);
  data.set(kind, 0);
  data.set(args, kind.length);
  return data;
}

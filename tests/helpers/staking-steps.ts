/**
 * Test helper: reads a planned transaction's instructions back, so a
 * test can say in a word what each one does and to which accounts.
 *
 * An instruction of the staking program is told by the eight bytes its
 * data opens with, which every Anchor program takes from the SHA-256
 * of the instruction's name. The token program's instructions are read
 * with that program's own client.
 *
 * @module
 */
import { createHash } from "node:crypto";
import type { Address, Instruction } from "@solana/kit";
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  AssociatedTokenInstruction,
  TOKEN_PROGRAM_ADDRESS,
  TokenInstruction,
  identifyAssociatedTokenInstruction,
  identifyTokenInstruction,
  parseCloseAccountInstruction,
  parseCreateAssociatedTokenIdempotentInstruction,
} from "@solana-program/token";

/** What one instruction of a planned transaction does. */
export type Step =
  /** Opens a wallet's token account, unless it exists by then. */
  | {
      readonly does: "open";
      readonly payer: Address;
      readonly account: Address;
      readonly owner: Address;
      readonly mint: Address;
    }
  /** Closes a token account, and sends its SOL on. */
  | {
      readonly does: "close";
      readonly account: Address;
      readonly to: Address;
      readonly owner: Address;
    }
  /** One of the staking program's three instructions. */
  | { readonly does: "deposit" | "claim" | "withdraw" }
  /** Anything else, which no plan should hold. */
  | { readonly does: "other"; readonly program: Address };

/** The staking program's instructions, by Anchor's name for each. */
const STAKING_STEPS = [
  ["deposit", "global:deposit"],
  ["claim", "global:claim_all"],
  ["withdraw", "global:withdraw"],
] as const;

/**
 * The eight bytes Anchor opens an account, or an instruction's data,
 * with: the start of the SHA-256 of its name.
 *
 * @param name - The name, such as `account:StakePool` or
 *   `global:deposit`.
 * @returns The eight bytes.
 */
export function anchorMark(name: string): ReadonlyArray<number> {
  return [...createHash("sha256").update(name).digest().subarray(0, 8)];
}

/**
 * Reads an instruction that opens a wallet's token account.
 *
 * @param instruction - The instruction.
 * @returns The step, or `null` for any other instruction.
 */
function opening(instruction: Instruction): Step | null {
  const { accounts, data, programAddress } = instruction;
  if (
    programAddress !== ASSOCIATED_TOKEN_PROGRAM_ADDRESS ||
    accounts === undefined ||
    data === undefined ||
    identifyAssociatedTokenInstruction(data) !==
      AssociatedTokenInstruction.CreateAssociatedTokenIdempotent
  ) {
    return null;
  }
  const parsed = parseCreateAssociatedTokenIdempotentInstruction({
    programAddress,
    accounts,
    data,
  });
  return {
    does: "open",
    payer: parsed.accounts.payer.address,
    account: parsed.accounts.ata.address,
    owner: parsed.accounts.owner.address,
    mint: parsed.accounts.mint.address,
  };
}

/**
 * Reads an instruction that closes a token account.
 *
 * @param instruction - The instruction.
 * @returns The step, or `null` for any other instruction.
 */
function closing(instruction: Instruction): Step | null {
  const { accounts, data, programAddress } = instruction;
  if (
    programAddress !== TOKEN_PROGRAM_ADDRESS ||
    accounts === undefined ||
    data === undefined ||
    identifyTokenInstruction(data) !== TokenInstruction.CloseAccount
  ) {
    return null;
  }
  const parsed = parseCloseAccountInstruction({
    programAddress,
    accounts,
    data,
  });
  return {
    does: "close",
    account: parsed.accounts.account.address,
    to: parsed.accounts.destination.address,
    owner: parsed.accounts.owner.address,
  };
}

/**
 * Reads one of the staking program's instructions.
 *
 * @param instruction - The instruction.
 * @param program - The staking program.
 * @returns The step, or `null` for any other instruction.
 */
function staking(instruction: Instruction, program: Address): Step | null {
  if (instruction.programAddress !== program) {
    return null;
  }
  const opens = [...(instruction.data ?? []).slice(0, 8)].join();
  const found = STAKING_STEPS.find(
    ([, name]) => anchorMark(name).join() === opens,
  );
  return found === undefined ? null : { does: found[0] };
}

/**
 * Says what each instruction of a planned transaction does.
 *
 * @param instructions - The instructions, in order.
 * @param program - The staking program.
 * @returns A step for each, in the same order.
 */
export function stepsOf(
  instructions: ReadonlyArray<Instruction>,
  program: Address,
): ReadonlyArray<Step> {
  return instructions.map(
    (instruction) =>
      staking(instruction, program) ??
      opening(instruction) ??
      closing(instruction) ?? {
        does: "other",
        program: instruction.programAddress,
      },
  );
}

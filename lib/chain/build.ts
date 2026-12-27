/**
 * Makes a planned transaction ready for the wallet to sign: gives it a
 * fresh blockhash, a compute budget and a priority fee, and tries it
 * out on the chain first.
 *
 * - The compute budget is what a trial run used, plus a margin
 *   (`transactions.json`). A transaction that runs out of budget fails
 *   and still pays its fee.
 * - The priority fee is a percentile of what transactions on the same
 *   accounts paid lately, kept between two bounds.
 * - The trial run uses the chain's `simulateTransaction`, which changes
 *   nothing. When it shows the transaction would fail, the build stops
 *   with the reason, in the person's terms. So the wallet is asked to
 *   sign only what would succeed as the chain stands.
 *
 * @module
 */
import {
  AccountRole,
  appendTransactionMessageInstructions,
  blockhash as toBlockhash,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
} from "@solana/kit";
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from "@solana-program/compute-budget";
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { UserError } from "../user-error.ts";
import type { ChainClient, Lifetime } from "./chain-client.ts";
import type { ChainFailure } from "../staking/program-errors.ts";
import { failureOf, raisedBy } from "../staking/program-errors.ts";

/** The most compute units any transaction may ask for. */
export const MAX_UNITS = 1_400_000;

/** The budget asked for when a trial run does not say what it used. */
const UNITS_WHEN_UNKNOWN = 300_000;

/** What is said of a transaction whose trial run failed, with why. */
const WOULD_FAIL =
  "The app tried the transaction out on the network, and it would fail, " +
  "so nothing was sent.";

/** The network's fee for each signature, in lamports. */
const SIGNATURE_FEE = 5_000n;

/** Micro-lamports in a lamport. */
const MICRO = 1_000_000n;

/** How a transaction is budgeted. */
export interface BuildSettings {
  /** Added to the compute units a trial run used, in percent. */
  readonly unitMarginPercent: number;
  /** Added on top, for instructions a wallet adds before it signs. */
  readonly unitHeadroom: number;
  /** How the price of a compute unit is chosen. */
  readonly priorityFee: {
    readonly percentile: number;
    readonly minMicroLamports: number;
    readonly maxMicroLamports: number;
  };
}

/** A transaction ready for the wallet to sign. */
export interface Built {
  /** The unsigned transaction, as the wallet takes it. */
  readonly wire: Base64EncodedWireTransaction;
  /** Its blockhash, and the last block it can land in. */
  readonly lifetime: Lifetime;
  /** The planned instructions, which signing must leave as they are. */
  readonly instructions: ReadonlyArray<Instruction>;
  /** The network fee it pays at most, in lamports. */
  readonly feeLamports: bigint;
}

/** What a build uses from outside. */
export interface BuildDeps {
  /** The chain client. */
  readonly chain: Pick<ChainClient, "lifetime" | "simulate" | "recentFees">;
  /** How a transaction is budgeted. */
  readonly settings: BuildSettings;
  /** Explains a failure, given the failed instruction's program. */
  readonly explain: (failure: ChainFailure, program: string | null) => string;
  /** The log. */
  readonly log: Log;
}

/**
 * A percentile of a list of fees.
 *
 * @param fees - The fees, in any order.
 * @param percentile - Which percentile, 0 to 100.
 * @returns The fee at that percentile; 0 for an empty list.
 */
export function percentileOf(
  fees: ReadonlyArray<bigint>,
  percentile: number,
): bigint {
  if (fees.length === 0) {
    return 0n;
  }
  const sorted = [...fees].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const at = Math.ceil((percentile / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, at))] ?? 0n;
}

/**
 * The compute budget for what a trial run used.
 *
 * @param used - The compute units used; `null` when unknown.
 * @param settings - How a transaction is budgeted.
 * @returns The budget, at most {@link MAX_UNITS}.
 */
export function unitLimitFor(
  used: bigint | null,
  settings: BuildSettings,
): number {
  const base = used === null ? UNITS_WHEN_UNKNOWN : Number(used);
  const limit =
    Math.ceil((base * (100 + settings.unitMarginPercent)) / 100) +
    settings.unitHeadroom;
  return Math.min(MAX_UNITS, limit);
}

/**
 * The accounts a transaction changes.
 *
 * @param instructions - Its instructions.
 * @returns Each account an instruction names as writable, once.
 */
function writableAccounts(
  instructions: ReadonlyArray<Instruction>,
): ReadonlyArray<Address> {
  const found = new Set<Address>();
  for (const instruction of instructions) {
    for (const account of instruction.accounts ?? []) {
      if (
        account.role === AccountRole.WRITABLE ||
        account.role === AccountRole.WRITABLE_SIGNER
      ) {
        found.add(account.address);
      }
    }
  }
  return [...found];
}

/**
 * Chooses the price of a compute unit.
 *
 * @param deps - The chain client, the settings and the log.
 * @param instructions - The transaction's instructions.
 * @returns The price, in micro-lamports per compute unit. When the
 *   recent fees cannot be read, the least the settings allow.
 */
async function unitPrice(
  deps: BuildDeps,
  instructions: ReadonlyArray<Instruction>,
): Promise<bigint> {
  const { percentile, minMicroLamports, maxMicroLamports } =
    deps.settings.priorityFee;
  const least = BigInt(minMicroLamports);
  const most = BigInt(maxMicroLamports);
  try {
    const paid = percentileOf(
      await deps.chain.recentFees(writableAccounts(instructions)),
      percentile,
    );
    return paid < least ? least : paid > most ? most : paid;
  } catch (error) {
    deps.log.warn(
      "[tx] the recent priority fees could not be read, so the least " +
        `is paid: ${messageOf(error)}`,
    );
    return least;
  }
}

/**
 * Compiles a transaction.
 *
 * @param wallet - The wallet that signs and pays.
 * @param lifetime - The blockhash.
 * @param instructions - Every instruction, the fee's two first.
 * @returns The unsigned transaction.
 */
function compiled(
  wallet: Address,
  lifetime: Lifetime,
  instructions: ReadonlyArray<Instruction>,
): Base64EncodedWireTransaction {
  const message = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(wallet, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        {
          blockhash: toBlockhash(lifetime.blockhash),
          lastValidBlockHeight: lifetime.lastValidBlockHeight,
        },
        m,
      ),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

/**
 * The fee's two instructions, then the planned ones.
 *
 * @param units - The compute budget.
 * @param price - The price of a compute unit, in micro-lamports.
 * @param planned - The planned instructions.
 * @returns All of them, in the order the transaction holds them.
 */
function withBudget(
  units: number,
  price: bigint,
  planned: ReadonlyArray<Instruction>,
): ReadonlyArray<Instruction> {
  return [
    getSetComputeUnitLimitInstruction({ units }),
    getSetComputeUnitPriceInstruction({ microLamports: price }),
    ...planned,
  ];
}

/**
 * Makes a planned transaction ready for the wallet to sign.
 *
 * @param deps - The chain client, the settings and the log.
 * @param wallet - The wallet that signs and pays.
 * @param planned - The planned instructions.
 * @returns The transaction, tried out and budgeted.
 * @throws {UserError} When the trial run shows it would fail.
 */
export async function buildTransaction(
  deps: BuildDeps,
  wallet: Address,
  planned: ReadonlyArray<Instruction>,
): Promise<Built> {
  const [price, lifetime] = await Promise.all([
    unitPrice(deps, planned),
    deps.chain.lifetime(),
  ]);
  const trial = withBudget(MAX_UNITS, price, planned);
  const run = await deps.chain.simulate(
    compiled(wallet, lifetime, trial),
    "unsigned",
  );
  if (run.err !== null) {
    const failure = failureOf(run.err);
    /*- The log names the program that raised the error, which may be
        one the instruction called. Without it, the instruction's own
        program is the best that is known. */
    const program =
      raisedBy(run.logs) ??
      (failure.instruction === null
        ? null
        : (trial[failure.instruction]?.programAddress ?? null));
    deps.log.warn(
      `[tx] a trial run failed, wallet= ${wallet}: ${JSON.stringify(
        run.err,
        (_, value: unknown) =>
          typeof value === "bigint" ? value.toString() : value,
      )}; ${run.logs.slice(-4).join(" | ")}`,
    );
    throw new UserError(`${WOULD_FAIL} ${deps.explain(failure, program)}`, 422);
  }
  const units = unitLimitFor(run.units, deps.settings);
  return {
    wire: compiled(wallet, lifetime, withBudget(units, price, planned)),
    lifetime,
    instructions: planned,
    feeLamports: SIGNATURE_FEE + (BigInt(units) * price + MICRO - 1n) / MICRO,
  };
}

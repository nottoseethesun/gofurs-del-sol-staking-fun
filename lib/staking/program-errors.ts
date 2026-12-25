/**
 * What to tell a person when the chain refuses a transaction. The
 * chain reports a refusal as an instruction's number and an error
 * code. This module turns the two into a sentence that says what
 * happened and what to do next.
 *
 * A code means something only together with the program that raised
 * it. So each table here belongs to one program: the staking program,
 * the token program and the system program.
 *
 * The chain reports a refusal under the transaction's own instruction,
 * whichever program raised it. An instruction of the staking program
 * calls the token program and the system program, and an error of
 * theirs comes back under the staking instruction, with their code. So
 * the program is read from the run's log where there is one
 * ({@link raisedBy}), and is the instruction's own program otherwise.
 *
 * @module
 */

/** A transaction's failure, as the chain reports it. */
export interface ChainFailure {
  /** The failed instruction's place in the transaction, from 0. */
  readonly instruction: number | null;
  /** The program's own error code, when it raised one. */
  readonly code: number | null;
  /** The chain's name for the failure, such as `InsufficientFunds`. */
  readonly kind: string;
}

/** The programs whose errors this module explains. */
export interface KnownPrograms {
  /** The staking program. */
  readonly staking: string;
  /** The token program. */
  readonly token: string;
  /** The system program. */
  readonly system: string;
}

/** The staking program's errors, by code. */
const STAKING: Readonly<Record<number, string>> = {
  6000:
    "The staking program refused one of the accounts: it does not " +
    "belong to this wallet or this stake pool.",
  6002: "The stake pool's vault did not match the stake pool.",
  6003:
    "A reward vault did not match the stake pool. The pool's reward " +
    "vaults may have changed; refresh and try again.",
  6004:
    "The transaction named too few reward vaults. The pool's reward " +
    "vaults may have changed; refresh and try again.",
  6005: "This stake belongs to another wallet.",
  6006: "This stake belongs to another stake pool.",
  6007: "The staking program could not do the arithmetic for this stake.",
  6008: "The staking token did not match the stake pool.",
  6009:
    "This stake is still locked. It can be unstaked once its lock-up " +
    "has ended.",
  6012:
    "The lock-up is shorter than the shortest the stake pool allows. " +
    "Choose a longer one.",
  6013:
    "The stake pool is not taking new stakes: its administrator has " +
    "switched deposits off.",
};

/** The token program's errors, by code. */
const TOKEN: Readonly<Record<number, string>> = {
  0: "The wallet's balance is too small to keep a token account open.",
  1:
    "The wallet does not hold enough tokens for this. Check the " +
    "balances above and try again.",
  3: "A token account did not match its token.",
  4: "A token account belongs to another wallet.",
  17: "A token account is frozen, so its tokens cannot move.",
};

/** The system program's errors, by code. */
const SYSTEM: Readonly<Record<number, string>> = {
  0:
    "That stake number is already in use for this wallet. Refresh, " +
    "then try again.",
  1:
    "The wallet does not hold enough SOL to pay for this. A new stake " +
    "needs a little SOL for its account, which returns on unstaking.",
};

/** What the chain's own failures mean, by the chain's name for each. */
const CHAIN: Readonly<Record<string, string>> = {
  InsufficientFundsForFee:
    "The wallet does not hold enough SOL to pay the network fee.",
  InsufficientFundsForRent:
    "The wallet does not hold enough SOL: an account in this " +
    "transaction would be left below the least it must hold.",
  AccountNotFound: "The wallet has no SOL, so it cannot pay the network fee.",
  BlockhashNotFound:
    "The transaction was too old by the time the network saw it. " +
    "Nothing was changed; try again.",
  AlreadyProcessed: "The network has this transaction already.",
  ComputationalBudgetExceeded:
    "The transaction needed more computing than it had allowed for. " +
    "Nothing was changed; try again.",
  ProgramFailedToComplete:
    "The transaction needed more computing than it had allowed for. " +
    "Nothing was changed; try again.",
};

/** The sentence for a failure nothing above explains. */
const UNEXPLAINED = "The network refused the transaction. Nothing was changed.";

/**
 * The table of one program's errors.
 *
 * @param program - The program that raised the error.
 * @param known - The programs this module explains.
 * @returns The program's table, or `undefined` for any other program.
 */
function tableFor(
  program: string | null,
  known: KnownPrograms,
): Readonly<Record<number, string>> | undefined {
  if (program === known.staking) {
    return STAKING;
  }
  if (program === known.token) {
    return TOKEN;
  }
  return program === known.system ? SYSTEM : undefined;
}

/**
 * Explains a transaction's failure.
 *
 * @param failure - The failure, as the chain reports it.
 * @param program - The program of the failed instruction, when known.
 * @param known - The programs this module explains.
 * @returns A sentence for the person, which ends by naming the chain's
 *   own code or name, so that it can be looked up.
 */
export function explainFailure(
  failure: ChainFailure,
  program: string | null,
  known: KnownPrograms,
): string {
  if (failure.code !== null) {
    const sentence = tableFor(program, known)?.[failure.code];
    return `${sentence ?? UNEXPLAINED} (program error ${failure.code})`;
  }
  const sentence = CHAIN[failure.kind];
  return `${sentence ?? UNEXPLAINED} (${failure.kind})`;
}

/**
 * Reads a failure from the chain's own record of it: the `err` field
 * of a transaction's status or of a simulation.
 *
 * The chain writes `"BlockhashNotFound"` for a failure of the whole
 * transaction. It writes `{ InstructionError: [2, { Custom: 6009 }] }`
 * for an instruction's own error, and
 * `{ InstructionError: [0, "InvalidAccountData"] }` for one the chain
 * raised on the instruction's behalf.
 *
 * @param err - The chain's record; any JSON value.
 * @returns The failure.
 */
export function failureOf(err: unknown): ChainFailure {
  if (typeof err === "string") {
    return { instruction: null, code: null, kind: err };
  }
  if (typeof err !== "object" || err === null) {
    return { instruction: null, code: null, kind: "unknown" };
  }
  const [name, detail] = Object.entries(err)[0] ?? ["unknown", null];
  if (name !== "InstructionError" || !Array.isArray(detail)) {
    return { instruction: null, code: null, kind: name };
  }
  const [index, reason]: Array<unknown> = detail;
  const instruction = toNumber(index);
  if (typeof reason === "string") {
    return { instruction, code: null, kind: reason };
  }
  if (typeof reason === "object" && reason !== null && "Custom" in reason) {
    return { instruction, code: toNumber(reason.Custom), kind: "Custom" };
  }
  return { instruction, code: null, kind: "unknown" };
}

/** The log line by which the chain says a program failed. */
const FAILED = /^Program ([1-9A-HJ-NP-Za-km-z]{32,44}) failed: /;

/**
 * Finds the program that raised a failure, in the log of the run. The
 * program that failed first raised the error. Each program that called
 * it failed after it, with the same code.
 *
 * @param logs - The run's log lines, in order.
 * @returns The program's address; `null` when the log names none, as
 *   when the chain raised the failure itself, or cut the log short.
 */
export function raisedBy(logs: ReadonlyArray<string>): string | null {
  for (const line of logs) {
    const program = FAILED.exec(line)?.[1];
    if (program !== undefined) {
      return program;
    }
  }
  return null;
}

/**
 * A number the chain sent, which may arrive as a number or a bigint.
 *
 * @param value - The value.
 * @returns It as a number, or `null` when it is neither.
 */
function toNumber(value: unknown): number | null {
  if (typeof value === "bigint") {
    return Number(value);
  }
  return typeof value === "number" ? value : null;
}

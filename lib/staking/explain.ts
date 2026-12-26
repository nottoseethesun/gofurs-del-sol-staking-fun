/**
 * Builds the explainer of a transaction's failure for one staking
 * program: `program-errors.ts`, told which program is which.
 *
 * @module
 */
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { explainFailure, type ChainFailure } from "./program-errors.ts";

/** Explains a failure, given the failed instruction's program. */
export type Explain = (failure: ChainFailure, program: string | null) => string;

/**
 * Builds the explainer.
 *
 * @param stakingProgram - The staking program's address.
 * @returns The explainer.
 */
export function failureExplainer(stakingProgram: string): Explain {
  const known = {
    staking: stakingProgram,
    token: TOKEN_PROGRAM_ADDRESS,
    system: SYSTEM_PROGRAM_ADDRESS,
  };
  return (failure, program) => explainFailure(failure, program, known);
}

/**
 * Test helper: the made-up stakes of a wallet, for the tests of what
 * the timeline of a wallet's stakes says of them
 * (`app/staking/ui/stake-facts.ts`).
 *
 * Five stakes, at the chain's clock 2026-12-25 12:00 UTC: one that was
 * unstaked, one whose lock-up is over, one that is still locked, one
 * whose past transactions are not read, and one that was unstaked since
 * they were read.
 *
 * Nothing is built when this module loads: each test asks for what it
 * needs.
 *
 * @module
 */
import type { StakeSpanView } from "../../lib/staking/view-types.ts";
import { dummyAddress } from "./addresses.ts";
import { stakeOf } from "./timeline-stakes.ts";

/** The chain's clock: 2026-12-25 12:00 UTC. */
export const WALLET_NOW = Date.UTC(2026, 11, 25, 12);

/**
 * Makes stake 1: 2 tokens, made 2024-11-25 15:42 UTC and unstaked
 * 2025-03-05 09:30 UTC. It was paid 0.25 of the staked token and 0.003
 * SOL.
 *
 * @returns The stake.
 */
export function pastStake(): StakeSpanView {
  return stakeOf(0, Date.UTC(2024, 10, 25, 15, 42), {
    receipt: dummyAddress(7),
    open: false,
    endedAt: Date.UTC(2025, 2, 5, 9, 30),
    paid: ["250000", "3000000"],
    claims: 2,
  });
}

/**
 * Makes stake 2: 3.5 tokens, made 2026-06-01 08:00 UTC, its lock-up
 * over on 2026-07-01. It was paid 0.1 of the staked token, and may
 * claim 0.06 more and 0.0001 SOL.
 *
 * @returns The stake.
 */
export function unlockedStake(): StakeSpanView {
  return stakeOf(1, Date.UTC(2026, 5, 1, 8), {
    amount: "3500000",
    paid: ["100000", "0"],
    claimable: ["60000", "100000"],
  });
}

/**
 * Makes stake 3: 2 tokens, made 2026-12-10 20:15 UTC, locked until
 * 2027-01-09. It may claim 0.004123 of the staked token and 420
 * lamports.
 *
 * @returns The stake.
 */
export function lockedStake(): StakeSpanView {
  return stakeOf(2, Date.UTC(2026, 11, 10, 20, 15), {
    claimable: ["4123", "420"],
  });
}

/**
 * Makes a stake whose past is not read: 2 tokens, made 2026-12-01
 * 06:05 UTC. It may claim 0.06 of the staked token and 0.0001 SOL.
 *
 * @returns The stake.
 */
export function unreadStake(): StakeSpanView {
  return stakeOf(3, Date.UTC(2026, 11, 1, 6, 5), {
    paid: null,
    claimable: ["60000", "100000"],
    claims: null,
  });
}

/**
 * Makes a stake that was unstaked since the wallet's past was read: 2
 * tokens, made 2025-01-10 08:30 UTC. When it was unstaked, and what it
 * was paid, is not known.
 *
 * @returns The stake.
 */
export function lostStake(): StakeSpanView {
  return stakeOf(4, Date.UTC(2025, 0, 10, 8, 30), {
    open: false,
    endedAt: null,
    paid: null,
    claims: null,
  });
}

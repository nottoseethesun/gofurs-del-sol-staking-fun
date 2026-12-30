/**
 * What the log says of the staking pool: a transaction the app
 * prepares, a wallet it was asked about, and a read of the Stats
 * section's figures.
 *
 * Each line can be understood by itself, such as one a search found.
 * So a line about a transaction names the wallet, the pool and the
 * network, and each amount has its token beside it. A stake's number is
 * the one that the page shows, which counts from 1.
 *
 * Everything here is public on the chain. The log never holds a key.
 *
 * @module
 */
import { formatAmount } from "../format-amount.ts";
import type { PlannedAmount, TxSummary } from "./plan.ts";
import type { PoolSnapshot, WalletSnapshot } from "./pool-reader.ts";
import type { StatsData } from "./stats.ts";

/** Where the app's transactions happen. */
export interface TxPlace {
  /** The stake pool's address. */
  readonly stakePool: string;
  /** What the network is called. */
  readonly network: string;
}

/** Says what a transaction is, for the log. */
export type DescribeTx = (summary: TxSummary, wallet: string) => string;

/** A day, in seconds. */
const DAY_SECONDS = 86_400;

/**
 * Says an amount with its token.
 *
 * @param amount - The amount.
 * @returns Such as `1,000 GOFURS`.
 */
function amountText(amount: PlannedAmount): string {
  return `${formatAmount(BigInt(amount.amount), amount.decimals)} ${amount.symbol}`;
}

/**
 * Says what a transaction does, in both logs: the app's, and the page's
 * (`app/staking/ui/log-lines.ts`).
 *
 * @param summary - The transaction, in amounts.
 * @returns Such as `stake 4, 1,000 GOFURS for 365 days`.
 */
export function txText(summary: TxSummary): string {
  const stake = `stake ${summary.nonce + 1}`;
  const rewards =
    summary.rewards.length === 0
      ? "no rewards"
      : `rewards of ${summary.rewards.map(amountText).join(" and ")}`;
  const tokens =
    summary.tokens === null ? "no tokens" : amountText(summary.tokens);
  if (summary.kind === "stake") {
    const days = (summary.lockupSeconds ?? 0) / DAY_SECONDS;
    return `${stake}, ${tokens} for ${Number(days.toFixed(3))} days`;
  }
  return summary.kind === "claim"
    ? `claim on ${stake}, ${rewards}`
    : `unstake of ${stake}, ${tokens} and ${rewards}`;
}

/**
 * Makes what says what a transaction is.
 *
 * @param place - The pool and the network.
 * @returns Such as `stake 4, 1,000 GOFURS for 365 days, wallet= …,
 *   pool= …, network= Solana Mainnet`.
 */
export function txDescriber(place: TxPlace): DescribeTx {
  return (summary, wallet) =>
    `${txText(summary)}, wallet= ${wallet}, pool= ${place.stakePool}, ` +
    `network= ${place.network}`;
}

/**
 * Says what a wallet has in the pool.
 *
 * @param snapshot - The read it was found by.
 * @param wallet - What the read says of the wallet.
 * @returns The line, with its tag.
 */
export function walletLine(
  snapshot: PoolSnapshot,
  wallet: WalletSnapshot,
): string {
  const { symbol, decimals } = snapshot.shape.token;
  const staked = wallet.receipts.reduce(
    (sum, { receipt }) => sum + receipt.depositAmount,
    0n,
  );
  return (
    `[wallet] ${wallet.address}: open stakes= ${wallet.receipts.length}, ` +
    `staked= ${formatAmount(staked, decimals)} ${symbol}, ` +
    `liquid= ${formatAmount(wallet.tokens.amount, decimals)} ${symbol}, ` +
    `pool= ${snapshot.shape.stakePool}, slot= ${snapshot.slot}`
  );
}

/**
 * Says what a read of the Stats section's figures found.
 *
 * @param data - What it found.
 * @param ms - How long it took, in milliseconds.
 * @returns The line, with its tag.
 */
export function statsLine(data: StatsData, ms: number): string {
  const { token, stakePool } = data.snapshot.shape;
  return (
    `[stats] pool= ${stakePool} (${token.symbol}): open stakes= ` +
    `${data.receipts.length}, stakers= ${data.stakers.size}, holders= ` +
    `${data.holders.length}, staked= ` +
    `${formatAmount(data.snapshot.vaultAmount, token.decimals)} ` +
    `${token.symbol}, slot= ${data.snapshot.slot}, read in ${ms} ms`
  );
}

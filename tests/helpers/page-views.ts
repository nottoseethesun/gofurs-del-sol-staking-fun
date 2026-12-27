/**
 * Test helper: the answers the server gives the client, made up for the
 * tests of the client's own logic: what the client knows from the
 * start, a pool, a wallet, a stake, a stake of the past, and a
 * transaction.
 *
 * Every address is a dummy one (`addresses.ts`), and every figure is a
 * plain one a test can work with by hand. A test changes the fields it
 * is about, and leaves the rest.
 *
 * @module
 */
import { wordsFor, type Words } from "../../app/staking/ui/chart-words.ts";
import type { ClientInfo } from "../../app/staking/ui/client-info.ts";
import { tokenMarks } from "../../app/staking/ui/marks.ts";
import type { TxView } from "../../lib/chain/tx-tracker.ts";
import type { TxSummary } from "../../lib/staking/plan.ts";
import type {
  PoolView,
  StakeSpanView,
  StakeView,
  TokenView,
  WalletView,
} from "../../lib/staking/view-types.ts";
import { dummyAddress } from "./addresses.ts";

/** Noon on 2026-06-01, in UTC: when the made-up stake was made. */
export const PAGE_DEPOSITED = Date.UTC(2026, 5, 1, 12);

/** Noon on 2026-08-30, in UTC: 90 days later, when it unlocks. */
export const PAGE_UNLOCKS = Date.UTC(2026, 7, 30, 12);

/** How many seconds 90 days have. */
const NINETY_DAYS = 90 * 86_400;

/**
 * Makes up a token.
 *
 * @param symbol - Its ticker.
 * @param decimals - How many decimal places its smallest unit is.
 * @param n - Which dummy address is its mint.
 * @returns The token.
 */
export function pageToken(
  symbol: string,
  decimals: number,
  n: number,
): TokenView {
  return { mint: dummyAddress(n), symbol, name: `${symbol} Token`, decimals };
}

/**
 * Makes up what the client knows from the start.
 *
 * @param changes - The fields a test sets itself.
 * @returns The app and its settings: a network, an explorer, choices of
 *   how often the prices are updated and limits of what the browser
 *   keeps that are not the shipped ones.
 */
export function pageInfo(changes: Partial<ClientInfo> = {}): ClientInfo {
  return {
    name: "Test Staking",
    version: "0.0.0",
    network: "Test Network",
    walletChain: "solana:testing",
    explorer: {
      name: "Test Explorer",
      address: "https://explorer.test/account/{address}",
      transaction: "https://explorer.test/tx/{signature}",
    },
    coinLogo: null,
    stakingLogo: null,
    tokenText: "$gofurs",
    buy: { label: "Buy", url: "https://market.test/buy" },
    liquidityPool: { label: "The Pool", url: "https://market.test/pool" },
    wrappedSolMint: dummyAddress(3),
    refreshMs: 15_000,
    statsRefreshMs: 60_000,
    previewDelayMs: 250,
    lockupPresetDays: [90, 180, 365],
    keptPast: { wallets: 3, characters: 50_000 },
    prices: { updateMinutes: 15, updateChoices: [15, 45, 120] },
    donationAddress: dummyAddress(4),
    ...changes,
  };
}

/**
 * Makes up a pool: GOFURS with six decimal places is staked, sGOFURS
 * is the staking token, and two vaults pay rewards, the first in
 * GOFURS and the second in SOL.
 *
 * @param changes - The fields a test sets itself.
 * @returns The pool, with every switch off.
 */
export function pagePool(changes: Partial<PoolView> = {}): PoolView {
  const token = pageToken("GOFURS", 6, 1);
  const sol = pageToken("SOL", 9, 3);
  return {
    slot: "1000",
    chainTime: PAGE_DEPOSITED,
    openedAt: null,
    token,
    stakeToken: pageToken("sGOFURS", 6, 2),
    staked: "0",
    supply: "0",
    burned: "0",
    circulating: "0",
    stakedShare: 0,
    totalShares: "0",
    stakeSupply: "0",
    averageWeight: 1,
    baseWeight: 1,
    maxWeight: 2,
    minLockupSeconds: 30 * 86_400,
    maxLockupSeconds: 1_095 * 86_400,
    flags: {
      escapeHatch: false,
      depositsDisabled: false,
      depositIgnoresStakeTokens: false,
      withdrawIgnoresStakeTokens: false,
    },
    rewards: [token, sol].map((paid, index) => ({
      index,
      vault: dummyAddress(10 + index),
      token: paid,
      waiting: "0",
      uncounted: "0",
      perTokenAtBaseWeight: "0",
    })),
    ...changes,
  };
}

/**
 * Builds the words of the charts and the tables, for the staked token of
 * {@link pagePool}.
 *
 * @returns The words, with the token's mark as text.
 */
export function pageWords(): Words {
  const pool = pagePool();
  const marks = tokenMarks("$gofurs");
  marks.setPool(pool);
  return wordsFor(pageInfo(), marks, pool.token);
}

/**
 * Makes up an open stake: 1,500 GOFURS for 90 days, the wallet's
 * first, still locked, with nothing to claim.
 *
 * @param changes - The fields a test sets itself.
 * @returns The stake.
 */
export function pageStake(changes: Partial<StakeView> = {}): StakeView {
  return {
    nonce: 0,
    receipt: dummyAddress(20),
    amount: "1500000000",
    shares: "1500000000",
    weight: 1,
    lockupSeconds: NINETY_DAYS,
    depositedAt: PAGE_DEPOSITED,
    unlocksAt: PAGE_UNLOCKS,
    unlocked: false,
    stakeTokens: "1500000000",
    poolShare: 0.25,
    claimable: ["0", "0"],
    ...changes,
  };
}

/**
 * Makes up a wallet: it holds a little SOL and the staking tokens of
 * the made-up stake, and has a stake number free.
 *
 * @param changes - The fields a test sets itself.
 * @returns The wallet, with no stake listed.
 */
export function pageWallet(changes: Partial<WalletView> = {}): WalletView {
  const holding = (n: number, amount: string): WalletView["tokens"] => ({
    address: dummyAddress(n),
    exists: true,
    amount,
  });
  return {
    address: dummyAddress(30),
    lamports: "50000000",
    tokens: holding(31, "0"),
    stakeTokens: holding(32, "1500000000"),
    rewards: [holding(31, "0"), holding(33, "0")],
    stakes: [],
    staked: "0",
    shares: "0",
    claimable: ["0", "0"],
    ofSupply: { share: 0, seaCreature: "Plankton" },
    ofPool: { share: 0, seaCreature: "Plankton" },
    freeNonce: 1,
    slotsLookedUp: 8,
    stakeTokensShort: "0",
    ...changes,
  };
}

/**
 * Makes up a stake of the past, as the wallet's history gives it: the
 * made-up stake, unstaked ten days after it unlocked, with all of its
 * past read.
 *
 * @param changes - The fields a test sets itself.
 * @returns The stake.
 */
export function pageSpan(changes: Partial<StakeSpanView> = {}): StakeSpanView {
  return {
    nonce: 0,
    receipt: dummyAddress(20),
    open: false,
    amount: "1500000000",
    lockupSeconds: NINETY_DAYS,
    depositedAt: PAGE_DEPOSITED,
    unlocksAt: PAGE_UNLOCKS,
    endedAt: PAGE_UNLOCKS + 10 * 86_400_000,
    weight: 1,
    shares: "1500000000",
    paid: ["7000000", "0"],
    claimable: ["0", "0"],
    claims: 2,
    depositSignature: "made-up-deposit",
    withdrawSignature: "made-up-withdraw",
    ...changes,
  };
}

/**
 * Makes up a transaction the page follows.
 *
 * @param summary - What it does.
 * @param changes - The fields a test sets itself.
 * @returns The transaction, prepared and not yet signed.
 */
export function pageTx(
  summary: TxSummary,
  changes: Partial<TxView> = {},
): TxView {
  return {
    id: "tx-1",
    kind: summary.kind,
    wallet: dummyAddress(30),
    state: "awaiting-signature",
    version: 1,
    done: false,
    signature: null,
    sent: false,
    finalized: false,
    status: "Waiting for the wallet's signature.",
    problem: null,
    reachable: true,
    summary,
    feeLamports: "5000",
    unsigned: null,
    changedAt: PAGE_DEPOSITED,
    ...changes,
  };
}

/**
 * Makes up what a transaction does.
 *
 * @param changes - The fields a test sets itself.
 * @returns A claim for the wallet's first stake, which pays nothing.
 */
export function txSummary(changes: Partial<TxSummary>): TxSummary {
  return {
    kind: "claim",
    nonce: 0,
    tokens: null,
    stakeTokens: null,
    rewards: [],
    lockupSeconds: null,
    unwraps: false,
    ...changes,
  };
}

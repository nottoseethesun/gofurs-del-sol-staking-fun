/**
 * Test helper: a made-up stake pool, made-up stakes, made-up prices,
 * and the page's own writers of amounts, for the tests of the two
 * timelines of stakes. Every address is a dummy one (`addresses.ts`).
 * The staked token has six decimal places, as GOFURS has, and SOL has
 * nine.
 *
 * A time the page writes has two halves: UTC, and the time zone of the
 * machine the test runs on. A test names the UTC half in full. Of the
 * local half it checks the shape alone ({@link assertBothZones}).
 *
 * Nothing is built when this module loads: each test asks for what it
 * needs.
 *
 * @module
 */
import assert from "node:assert/strict";
import type { Cell, Row } from "../../app/staking/ui/chart-figure.ts";
import type { ClientInfo } from "../../app/staking/ui/client-info.ts";
import { tokenMarks, type TokenMarks } from "../../app/staking/ui/marks.ts";
import {
  amountWords,
  rewardPlaces,
  type AmountWords,
} from "../../app/staking/ui/timeline-rewards.ts";
import type { Prices } from "../../app/staking/ui/usd.ts";
import type {
  PoolView,
  PriceView,
  StakeSpanView,
  TokenView,
} from "../../lib/staking/view-types.ts";
import { dummyAddress } from "./addresses.ts";

/** How many milliseconds a day has. */
export const DAY = 86_400_000;

/** How many seconds a day has. */
export const DAY_SECONDS = 86_400;

/** The space between a number and its token, which never breaks. */
export const TIED = "\u00a0";

/** How the made-up page names the staked token in text. */
export const STAKED_TEXT = "$gofurs";

/**
 * A time in local time, as the page writes it: a day, a time of day,
 * and the zone's code.
 */
export const LOCAL_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/;

/** The same, with the day of the week in front. */
const LOCAL_DAY_TIME = /^[A-Z][a-z]+day, \d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/;

/** What stands for a line of local time, once its shape is checked. */
export const LOCAL_LINE = "· (local time)";

/** What stands for such a line that names the day of the week too. */
export const LOCAL_DAY_LINE = "· (local day and time)";

/**
 * Writes an amount of the staked token as a test expects it.
 *
 * @param number - The number.
 * @returns Such as `$gofurs 1.5`, with a space that does not break.
 */
export function staked(number: string): string {
  return `${STAKED_TEXT}${TIED}${number}`;
}

/**
 * Writes an amount of SOL as a test expects it.
 *
 * @param number - The number.
 * @returns Such as `1.5 SOL`, with a space that does not break.
 */
export function solOf(number: string): string {
  return `${number}${TIED}SOL`;
}

/**
 * Checks a time the page wrote in both zones. Where the UTC half names
 * the day of the week, the local half must too.
 *
 * @param text - What the page wrote.
 * @param utc - The UTC half it must have, such as
 *   `2026-12-25 15:42 UTC`.
 */
export function assertBothZones(text: string, utc: string): void {
  const [first, second, ...more] = text.split(`${TIED}· `);
  assert.equal(first, utc);
  assert.match(second ?? "", utc.includes(",") ? LOCAL_DAY_TIME : LOCAL_TIME);
  assert.deepEqual(more, []);
}

/**
 * Checks each line of a tooltip that holds a local time, and puts
 * {@link LOCAL_LINE} in its place, or {@link LOCAL_DAY_LINE}.
 *
 * @param lines - The tooltip's lines.
 * @returns The lines, the same on every machine.
 */
export function steadyLines(lines: ReadonlyArray<string>): Array<string> {
  return lines.map((line) => {
    if (!line.startsWith("· ")) {
      return line;
    }
    if (LOCAL_DAY_TIME.test(line.slice(2))) {
      return LOCAL_DAY_LINE;
    }
    assert.match(line.slice(2), LOCAL_TIME);
    return LOCAL_LINE;
  });
}

/**
 * Makes the staked token: six decimal places, as GOFURS has.
 *
 * @returns The token.
 */
export function gofurs(): TokenView {
  return {
    mint: dummyAddress(1),
    symbol: "GOFURS",
    name: "Gofurs del Sol",
    decimals: 6,
  };
}

/**
 * Makes another reward token: nine decimal places, as SOL has.
 *
 * @returns The token.
 */
export function sol(): TokenView {
  return {
    mint: dummyAddress(2),
    symbol: "SOL",
    name: "Wrapped SOL",
    decimals: 9,
  };
}

/**
 * Makes a reward token of two decimal places, which neither GOFURS nor
 * SOL has.
 *
 * @returns The token.
 */
export function cents(): TokenView {
  return {
    mint: dummyAddress(4),
    symbol: "CENT",
    name: "A token of two decimal places",
    decimals: 2,
  };
}

/** When the made-up prices are from: 2026-12-25 11:00 UTC. */
export const PRICED_AT = Date.UTC(2026, 11, 25, 11);

/** The made-up service the prices are from. */
export const PRICE_SOURCE = "Made-up Prices";

/**
 * Makes up today's prices: 2 dollars for one GOFURS, and 100 dollars
 * for one SOL. So the value of an amount is easy to work out by hand.
 * The token of {@link cents} has no price.
 *
 * @returns The prices, by each token's mint.
 */
export function pricesToday(): Prices {
  const price = (usd: number): PriceView => ({
    usd,
    at: PRICED_AT,
    source: PRICE_SOURCE,
  });
  return { [gofurs().mint]: price(2), [sol().mint]: price(100) };
}

/**
 * Makes a pool that stakes {@link gofurs}.
 *
 * @param rewards - The token each of its reward vaults pays, in the
 *   pool's order.
 * @returns The pool. Its figures are all zero: the timelines read only
 *   its tokens and its vaults.
 */
export function poolOf(rewards: ReadonlyArray<TokenView>): PoolView {
  return {
    slot: "1",
    chainTime: 0,
    openedAt: null,
    token: gofurs(),
    stakeToken: {
      mint: dummyAddress(3),
      symbol: "sGOFURS",
      name: "Staked Gofurs del Sol",
      decimals: 5,
    },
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
    minLockupSeconds: DAY_SECONDS,
    maxLockupSeconds: 1095 * DAY_SECONDS,
    flags: {
      escapeHatch: false,
      depositsDisabled: false,
      depositIgnoresStakeTokens: false,
      withdrawIgnoresStakeTokens: false,
    },
    rewards: rewards.map((token, index) => ({
      index,
      vault: dummyAddress(10 + index),
      token,
      waiting: "0",
      uncounted: "0",
      perTokenAtBaseWeight: "0",
    })),
  };
}

/**
 * Makes a stake: 2 tokens, open, locked for 30 days from the moment it
 * was made, with its past read and nothing paid or to claim.
 *
 * @param nonce - The stake's number among the wallet's stakes, from 0.
 *   Its receipt is the dummy address of 100 more.
 * @param depositedAt - When it was made, in milliseconds since 1970.
 * @param over - The fields that differ.
 * @returns The stake.
 */
export function stakeOf(
  nonce: number,
  depositedAt: number,
  over: Partial<StakeSpanView> = {},
): StakeSpanView {
  return {
    nonce,
    receipt: dummyAddress(100 + nonce),
    open: true,
    amount: "2000000",
    lockupSeconds: 30 * DAY_SECONDS,
    depositedAt,
    unlocksAt: depositedAt + 30 * DAY,
    endedAt: null,
    weight: 1,
    shares: "2000000",
    paid: ["0", "0"],
    claimable: ["0", "0"],
    claims: 0,
    depositSignature: null,
    withdrawSignature: null,
    ...over,
  };
}

/**
 * Makes what the client knows from the start. The timelines read of it
 * how the staked token is named, and the block explorer's pages.
 *
 * @returns The made-up client's facts.
 */
export function appInfo(): ClientInfo {
  return {
    name: "Gofurs del Sol Staking Fun",
    version: "0.0.0",
    network: "Mainnet",
    walletChain: "solana:mainnet",
    explorer: {
      name: "Explorer",
      address: "https://explorer.example/address/{address}",
      transaction: "https://explorer.example/tx/{signature}",
    },
    coinLogo: null,
    stakingLogo: null,
    tokenText: STAKED_TEXT,
    buy: { label: "Buy", url: "https://buy.example/" },
    liquidityPool: { label: "Pool", url: "https://pool.example/" },
    wrappedSolMint: dummyAddress(2),
    refreshMs: 30_000,
    statsRefreshMs: 300_000,
    previewDelayMs: 300,
    lockupPresetDays: [30, 365],
    keptPast: { wallets: 2, characters: 10_000 },
    prices: { updateMinutes: 20, updateChoices: [20, 40] },
    donationAddress: dummyAddress(3),
  };
}

/**
 * Builds the page's own writer of amounts of tokens, for a pool. The
 * staked token is marked with {@link STAKED_TEXT}.
 *
 * @param pool - The pool: it names the tokens.
 * @returns The writer.
 */
export function marksOf(pool: PoolView): TokenMarks {
  const marks = tokenMarks(STAKED_TEXT);
  marks.setPool(pool);
  return marks;
}

/**
 * Builds the page's own writers of a timeline's amounts, for a pool.
 *
 * @param pool - The pool.
 * @returns The writers.
 */
export function wordsOf(pool: PoolView): AmountWords {
  return amountWords(marksOf(pool), pool, rewardPlaces(pool));
}

/**
 * Reads a cell that holds text.
 *
 * @param row - The row.
 * @param at - The cell's place in it.
 * @returns The text.
 */
export function textAt(row: Row | undefined, at: number): string {
  const cell: Cell | undefined = row?.cells[at];
  assert.equal(typeof cell, "string");
  return typeof cell === "string" ? cell : "";
}

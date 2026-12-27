/**
 * What the timeline of a wallet's stakes says of each stake: its
 * name, its state, what it earned, where its bar lies, and the words
 * of its tooltip, of the chart's table and of the chart's summary.
 *
 * A wallet uses a stake's number again once that stake is unstaked.
 * So a number alone may stand for several of a wallet's stakes, past
 * and present, and a stake's name here is its number with the day it
 * was made ({@link drawnStakes}).
 *
 * The staking program schedules no reward: a reward vault pays only
 * what someone sends to it. So nothing is projected here. What a stake
 * earned is what it was paid already and what it may claim now, and
 * its bar is that high from its first day to its last. While the
 * wallet's past transactions are not read, what a stake was paid is
 * not known, and what it earned is what it may claim now. The words
 * say which of the two a figure is ({@link paidKnown}). Of a stake that
 * is unstaked already there is then nothing to say: what it earned is
 * written as `---`, and its bar is what was staked.
 *
 * Beside the amounts stands what they are worth in US dollars, at
 * today's prices whatever a stake's days are (`stake-worth.ts`).
 *
 * Nothing here touches the page: `stake-timeline.ts` draws what this
 * module works out.
 *
 * @module
 */
import type {
  PoolView,
  StakeSpanView,
} from "../../../lib/staking/view-types.ts";
import type { TableView } from "./chart-figure.ts";
import { stakesText } from "./chart-words.ts";
import type { ClientInfo } from "./client-info.ts";
import {
  MISSING,
  bothTimes,
  elide,
  unitText,
  utcAndLocal,
  type TimeOptions,
} from "./format.ts";
import { addressPage } from "./links.ts";
import {
  WORTH_CAPTION,
  drawnRewards,
  earnedWorth,
  worthLines,
  type Valued,
} from "./stake-worth.ts";
import type { TimelineTip } from "./timeline-chart.ts";
import { barEnd, dayText, type Span } from "./timeline-layout.ts";
import {
  rewardPlaces,
  type AmountWords,
  type RewardPlaces,
} from "./timeline-rewards.ts";
import { wholeTokens, worthText, type Prices } from "./usd.ts";

/**
 * Where a stake stands: still locked, open with its lock-up over, or
 * unstaked.
 */
export type StakeState = "locked" | "unlocked" | "unstaked";

/** What the timeline knows of one stake. */
export interface StakeFacts {
  /** The stake, as the server sent it. */
  readonly stake: StakeSpanView;
  /**
   * Its name, such as `Stake 2, Staked 2024-12-07`: its number, of
   * which the first is 1, and the day it was made, in UTC. No two
   * stakes of a draw share a name.
   */
  readonly name: string;
  /** Where it stands. */
  readonly state: StakeState;
  /** When its bar ends. */
  readonly end: number;
  /**
   * What it earned in the staked token; `null` when that is not known,
   * as of an unstaked stake whose payments are not read.
   */
  readonly earned: bigint | null;
  /** What it earned in the other reward token; `null` likewise. */
  readonly other: bigint | null;
}

/** A wallet's stakes at one draw, worked out. */
export interface DrawnStakes {
  /** The pool: it names the tokens. */
  readonly pool: PoolView;
  /** The chain's clock, in milliseconds since 1970. */
  readonly now: number;
  /** Which reward vault is drawn where. */
  readonly places: RewardPlaces;
  /** Today's prices. */
  readonly prices: Prices;
  /** The stakes, oldest first. */
  readonly stakes: ReadonlyArray<StakeFacts>;
}

/**
 * How much of what the stakes were paid is known: all of it, that of
 * some stakes only, or none of it.
 */
export type PaidKnown = "all" | "some" | "none";

/** How each state is written. */
export const STATE_WORDS: Readonly<Record<StakeState, string>> = {
  locked: "Open, Locked",
  unlocked: "Open, Unlocked",
  unstaked: "Unstaked",
};

/** What stands for the day a stake that is still open was unstaked. */
export const NOT_UNSTAKED = "Not Unstaked";

/**
 * Tells where a stake stands.
 *
 * @param stake - The stake.
 * @param now - The chain's clock, in milliseconds since 1970.
 * @returns Its state.
 */
function stateOf(stake: StakeSpanView, now: number): StakeState {
  if (!stake.open) {
    return "unstaked";
  }
  return now >= stake.unlocksAt ? "unlocked" : "locked";
}

/**
 * Sums what a stake earned from one reward vault: what it was paid,
 * as far as that is known, and what it may claim now.
 *
 * @param stake - The stake.
 * @param place - The vault's place among the pool's reward vaults;
 *   `null` for no vault.
 * @returns The sum, in the reward token's smallest unit; `null` for a
 *   stake that has nothing to claim any more, and whose payments are
 *   not known.
 */
function earnedFrom(stake: StakeSpanView, place: number | null): bigint | null {
  if (place === null) {
    return 0n;
  }
  if (stake.paid === null && !stake.open) {
    return null;
  }
  return (
    BigInt(stake.paid?.[place] ?? "0") + BigInt(stake.claimable[place] ?? "0")
  );
}

/**
 * Tells a stake from every other, so that it can be found again among
 * the stakes of a later draw.
 *
 * @param stake - The stake.
 * @returns Its receipt's address and the moment it was made. A wallet
 *   uses a receipt's address again with the stake's number.
 */
export function keyOf(stake: StakeSpanView): string {
  return `${stake.receipt}:${stake.depositedAt}`;
}

/**
 * Writes a moment's day in UTC.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @returns Such as `2024-12-07`; the sign of a missing value for a
 *   moment that is no time.
 */
function utcDay(at: number): string {
  const day = new Date(at);
  return Number.isNaN(day.getTime()) ? MISSING : day.toISOString().slice(0, 10);
}

/**
 * Names each of a wallet's stakes, so that no two share a name.
 *
 * A name is the stake's number and the day the stake was made, in
 * UTC, the zone of the chart's days. Stakes that share both are told
 * apart by the time as well, and then by its seconds.
 *
 * @param stakes - The wallet's stakes.
 * @returns A name for each stake, in the stakes' order.
 */
function namesOf(stakes: ReadonlyArray<StakeSpanView>): Array<string> {
  const nameOf = (
    stake: StakeSpanView,
    write: (at: number) => string,
  ): string => `Stake ${stake.nonce + 1}, Staked ${write(stake.depositedAt)}`;
  /*- Longer ways to write when a stake was made, each for the names
      that the way before it left shared. */
  const longer = [
    (at: number): string => utcAndLocal(at)?.[0] ?? MISSING,
    (at: number): string => utcAndLocal(at, { seconds: true })?.[0] ?? MISSING,
  ];
  return longer.reduce(
    (names, write) => {
      const shared = new Set(
        names.filter((name, at) => names.indexOf(name) !== at),
      );
      return names.map((name, at) => {
        const stake = stakes[at];
        return stake !== undefined && shared.has(name)
          ? nameOf(stake, write)
          : name;
      });
    },
    stakes.map((stake) => nameOf(stake, utcDay)),
  );
}

/**
 * Works out a wallet's stakes for a draw.
 *
 * @param pool - The pool.
 * @param stakes - The wallet's stakes, oldest first.
 * @param now - The chain's clock, in milliseconds since 1970.
 * @param prices - Today's prices.
 * @returns The stakes, with what the timeline says of each.
 */
export function drawnStakes(
  pool: PoolView,
  stakes: ReadonlyArray<StakeSpanView>,
  now: number,
  prices: Prices,
): DrawnStakes {
  const places = rewardPlaces(pool);
  const names = namesOf(stakes);
  return {
    pool,
    now,
    places,
    prices,
    stakes: stakes.map((stake, at) => ({
      stake,
      name: names[at] ?? MISSING,
      state: stateOf(stake, now),
      end: barEnd(stake, now),
      earned: earnedFrom(stake, places.same),
      other: earnedFrom(stake, places.other),
    })),
  };
}

/**
 * Places each stake's bar. A stake that is still locked has days to
 * come, from now to the end of its lock-up.
 *
 * @param drawn - The stakes of a draw.
 * @returns A span for each stake, in the stakes' order.
 */
export function spansOf(drawn: DrawnStakes): Array<Span> {
  const { decimals } = drawn.pool.token;
  return drawn.stakes.map((facts) => {
    const from = facts.stake.depositedAt;
    const to = Math.max(from, facts.end);
    return {
      from,
      to,
      plannedFrom: facts.stake.open
        ? Math.min(to, Math.max(from, drawn.now))
        : to,
      height: wholeTokens(
        BigInt(facts.stake.amount) + (facts.earned ?? 0n),
        decimals,
      ),
      rank: facts.stake.nonce,
    };
  });
}

/**
 * Tells how much of what the stakes were paid is known. A stake's
 * payments are known once the wallet's past transactions are read.
 *
 * @param drawn - The stakes of a draw.
 * @returns `all` when every stake's payments are known, and for no
 *   stakes; `none` when no stake's are; `some` otherwise.
 */
export function paidKnown(drawn: DrawnStakes): PaidKnown {
  const unread = drawn.stakes.filter(
    (facts) => facts.stake.paid === null,
  ).length;
  if (unread === 0) {
    return "all";
  }
  return unread === drawn.stakes.length ? "none" : "some";
}

/**
 * Says what the top part of a bar, and a pin, stand for.
 *
 * @param drawn - The stakes of a draw.
 * @returns `Earned`; or `to Claim Now` while no stake's payments are
 *   known, since that is then all the chart can show.
 */
export function earnedWord(drawn: DrawnStakes): string {
  return paidKnown(drawn) === "none" ? "to Claim Now" : "Earned";
}

/**
 * Writes a time on two lines, since both of its zones do not fit on
 * one line of a tooltip.
 *
 * @param label - What the time is, such as `Staked On`.
 * @param at - The time, in milliseconds since 1970; `null` when it is
 *   not known.
 * @param options - How the time is written.
 * @returns The label with the time in UTC, then the time in local
 *   time; the label with the sign of a missing value, for a time that
 *   is not known.
 */
export function timeLines(
  label: string,
  at: number | null,
  options: TimeOptions = {},
): Array<string> {
  const pair = at === null ? null : utcAndLocal(at, options);
  return pair === null
    ? [`${label} ${MISSING}`]
    : [`${label} ${pair[0]}`, `· ${pair[1]}`];
}

/**
 * Writes the lines of a tooltip that say when a stake's bar ends: the
 * end of its lock-up for an open stake, and the unstake for another.
 *
 * @param facts - The stake.
 * @returns The lines.
 */
function endLines(facts: StakeFacts): Array<string> {
  const { stake } = facts;
  if (facts.state === "locked") {
    return timeLines("Unlocks On", stake.unlocksAt, { weekday: true });
  }
  if (facts.state === "unlocked") {
    return timeLines("Unlocked On", stake.unlocksAt);
  }
  return timeLines("Unstaked On", stake.endedAt);
}

/**
 * Gathers a stake's amounts, for their values in US dollars.
 *
 * @param facts - The stake.
 * @param drawn - The stakes of the draw.
 * @returns What was staked and what it earned. While an open stake's
 *   past is not read, the sum is what it may claim now, and is called
 *   that.
 */
function valuedOf(facts: StakeFacts, drawn: DrawnStakes): Valued {
  const { pool, places } = drawn;
  const { stake, earned, other } = facts;
  return {
    staked: { amount: stake.amount, token: pool.token },
    earned: drawnRewards(pool, places, earned, other),
    verb: stake.open && stake.paid === null ? "To Claim Now" : "Earned",
  };
}

/**
 * Writes what a stake earned in one token.
 *
 * @param earned - The amount; `null` when it is not known.
 * @param write - Writes an amount of that token.
 * @returns The amount, or the sign of a missing value.
 */
function earnedText(
  earned: bigint | null,
  write: (amount: bigint) => string,
): string {
  return earned === null ? MISSING : write(earned);
}

/**
 * Writes a stake's tooltip.
 *
 * @param facts - The stake.
 * @param drawn - The stakes of the draw.
 * @param words - Writes the amounts.
 * @returns The tooltip's lines.
 */
export function tipOf(
  facts: StakeFacts,
  drawn: DrawnStakes,
  words: AmountWords,
): TimelineTip {
  const { stake } = facts;
  const { places } = drawn;
  const valued = valuedOf(facts, drawn);
  const { verb } = valued;
  return {
    title: [facts.name, STATE_WORDS[facts.state]],
    amounts: [
      `Staked ${words.staked(BigInt(stake.amount))}`,
      ...(places.same === null
        ? []
        : [`${verb} ${earnedText(facts.earned, words.staked)}`]),
      ...(places.other === null
        ? []
        : [`${verb} ${earnedText(facts.other, words.other)}`]),
    ],
    worth: worthLines(valued, drawn.prices),
    more: [...timeLines("Staked On", stake.depositedAt), ...endLines(facts)],
  };
}

/**
 * What the table's caption adds to the chart's title, by how much of
 * the stakes' payments is known.
 */
const TABLE_NOTES: Readonly<Record<PaidKnown, string>> = {
  all: "",
  some:
    ". What some of the stakes were paid is not read yet: of those, " +
    "the table has only what the open ones may claim now.",
  none: ". What the stakes were paid is not read yet.",
};

/** What the column of the earnings' values is headed with. */
const EARNED_IN_USD: Readonly<Record<PaidKnown, string>> = {
  all: "Earned, in $usd",
  some: "Earned, in $usd",
  none: "To Claim Now, in $usd",
};

/**
 * Lists the stakes as a table: a row for each stake. The headings name
 * the tokens, and the cells hold numbers alone.
 *
 * @param drawn - The stakes of a draw.
 * @param words - Writes the amounts.
 * @param info - What the server told the page when it opened.
 * @param title - The chart's title.
 * @returns The table.
 */
export function tableOf(
  drawn: DrawnStakes,
  words: AmountWords,
  info: ClientInfo,
  title: string,
): TableView {
  const { places, prices } = drawn;
  const paysNone = places.same === null && places.other === null;
  const known = paidKnown(drawn);
  const word = earnedWord(drawn);
  /*- Among stakes whose payments are known, the figure of an open one
      whose payments are not says what it is. */
  const earned = (facts: StakeFacts, text: string): string =>
    known === "some" && facts.stake.open && facts.stake.paid === null
      ? `${text}, to claim now`
      : text;
  return {
    caption: `${title}. ${WORTH_CAPTION}${TABLE_NOTES[known]}`,
    columns: [
      { heading: "Stake", numeric: false },
      { heading: "State", numeric: false },
      { heading: `Staked (${info.tokenText})`, numeric: true },
      { heading: "Staked, in $usd", numeric: true, usd: true },
      ...(places.same === null
        ? []
        : [{ heading: `${info.tokenText} ${word}`, numeric: true }]),
      ...(places.otherToken === null
        ? []
        : [
            {
              heading: `${unitText(places.otherToken)} ${word}`,
              numeric: true,
            },
          ]),
      ...(paysNone
        ? []
        : [{ heading: EARNED_IN_USD[known], numeric: true, usd: true }]),
      { heading: "Staked On", numeric: false },
      { heading: "Lock-up Ends On", numeric: false },
      { heading: "Unstaked On", numeric: false },
      { heading: "Receipt", numeric: false },
    ],
    rows: drawn.stakes.map((facts) => {
      const { stake } = facts;
      const valued = valuedOf(facts, drawn);
      return {
        cells: [
          facts.name,
          STATE_WORDS[facts.state],
          words.stakedNumber(BigInt(stake.amount)),
          worthText([valued.staked], prices),
          ...(places.same === null
            ? []
            : [earned(facts, earnedText(facts.earned, words.stakedNumber))]),
          ...(places.other === null
            ? []
            : [earned(facts, earnedText(facts.other, words.otherNumber))]),
          ...(paysNone ? [] : [earned(facts, earnedWorth(valued, prices))]),
          bothTimes(stake.depositedAt),
          bothTimes(stake.unlocksAt, { weekday: facts.state === "locked" }),
          unstakedText(stake),
          {
            lead: "",
            text: elide(stake.receipt),
            href: addressPage(info, stake.receipt),
            title: stake.receipt,
          },
        ],
        marked: false,
      };
    }),
  };
}

/**
 * Writes when a stake was unstaked.
 *
 * @param stake - The stake.
 * @returns The time in UTC and in local time; that it is not unstaked,
 *   for an open stake; the sign of a missing value, for a stake whose
 *   unstake was not found.
 */
export function unstakedText(stake: StakeSpanView): string {
  if (stake.open) {
    return NOT_UNSTAKED;
  }
  return stake.endedAt === null ? MISSING : bothTimes(stake.endedAt);
}

/**
 * How the summary leads into what the stakes earned in all. Each reads
 * the same of one stake and of many.
 */
const EARNED_IN_ALL: Readonly<Record<PaidKnown, string>> = {
  all: "Earned in all, paid and still to claim:",
  some: "Earned in all, as far as the past is read:",
  none: "To claim now in all:",
};

/**
 * Says the chart's main finding in words.
 *
 * @param drawn - The stakes of a draw.
 * @param words - Writes the amounts.
 * @returns The sentences a screen reader says for the chart; none for
 *   no stakes.
 */
export function summaryOf(drawn: DrawnStakes, words: AmountWords): string {
  const { stakes, places } = drawn;
  const first = stakes[0];
  if (first === undefined) {
    return "";
  }
  const open = stakes.filter((facts) => facts.stake.open);
  const last = Math.max(drawn.now, ...stakes.map((facts) => facts.end));
  const staked = open.reduce(
    (sum, facts) => sum + BigInt(facts.stake.amount),
    0n,
  );
  const earned = stakes.reduce((sum, facts) => sum + (facts.earned ?? 0n), 0n);
  const other = stakes.reduce((sum, facts) => sum + (facts.other ?? 0n), 0n);
  const sums = [
    ...(places.same === null ? [] : [words.staked(earned)]),
    ...(places.other === null ? [] : [words.other(other)]),
  ];
  const lead = EARNED_IN_ALL[paidKnown(drawn)];
  return (
    `Timeline of ${stakesText(stakes.length)}, from ` +
    `${dayText(first.stake.depositedAt)} to ${dayText(last)}, in UTC. ` +
    (open.length === 0
      ? "None is open now."
      : `${stakesText(open.length)} open now, with ` +
        `${words.staked(staked)} staked.`) +
    (sums.length === 0 ? "" : ` ${lead} ${sums.join(" and ")}.`)
  );
}

/**
 * The figures of the page's Stats section: everything the staking
 * program's accounts say about the pool as it stands now.
 *
 * {@link readStats} lists every open stake's receipt and every token
 * account of the token, each in one request, beside a snapshot of the
 * pool. {@link statsViewOf} turns them into what the charts show. The
 * read is slow, so its result is kept for a while (`lib/cached.ts`).
 *
 * Every figure is of the present state. The chain's past is not read:
 * a chart "by month" groups the stakes open now by when they were
 * made, or by when they unlock.
 *
 * Within the Stats section a wallet's share of the pool is its
 * effective stake over the sum of every receipt's. So the shares add
 * up to the whole, whatever happened on the chain between two reads.
 *
 * @module
 */
import { getAddressDecoder, getU64Decoder, type Address } from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import type { ChainClient } from "../chain/chain-client.ts";
import type { SeaCreatures } from "../prices/sea-creature.ts";
import type { PoolActivity } from "./history.ts";
import { poolTimelineOf, type PoolSpanView } from "./pool-timeline.ts";
import {
  heatCell,
  heatmapWindow,
  rankHolders,
  searchHolder,
  type HeatCell,
  type Holder,
  type StakerTotals,
  type TokenAccountRow,
} from "./holders.ts";
import {
  RECEIPT_POOL_OFFSET,
  RECEIPT_SIZE,
  decodeReceipt,
  type StakeReceipt,
} from "./layouts.ts";
import { SCALE, fractionOf, stakeWeight } from "./math.ts";
import {
  TOKEN_ACCOUNT_SIZE,
  readSnapshot,
  type PoolSettings,
  type PoolShape,
  type PoolSnapshot,
} from "./pool-reader.ts";
import { circulatingOf } from "./views.ts";

/** Seconds in a day. */
const DAY = 86_400;

/** Where a token account holds its owner, after its mint. */
const OWNER_OFFSET = 32;

/** An owner's address, then the account's amount: forty bytes. */
const OWNER_AND_AMOUNT = 40;

/** How many points the weight curve is drawn through. */
const CURVE_STEPS = 20;

/** What a read of the Stats section's figures brings. */
export interface StatsRead {
  /** The pool, at the moment of the read. */
  readonly snapshot: PoolSnapshot;
  /** Every open stake's receipt. */
  readonly receipts: ReadonlyArray<StakeReceipt>;
  /** Every holder, ranked. */
  readonly holders: ReadonlyArray<Holder>;
  /** What each wallet has staked. */
  readonly stakers: ReadonlyMap<Address, StakerTotals>;
  /** Each staker's Sea Creature size, by its share of the pool. */
  readonly stakerSizes: ReadonlyMap<Address, string>;
  /** How many stakers there are of each Sea Creature size. */
  readonly sizes: ReadonlyArray<SizeCount>;
  /** When the read ended, in milliseconds since 1970. */
  readonly readAt: number;
}

/** What the Stats section is drawn from. */
export interface StatsData extends StatsRead {
  /** When the read was asked for, in milliseconds since 1970. */
  readonly beganAt: number;
}

/** How many stakers are of one Sea Creature size. */
export interface SizeCount {
  /** The size. */
  readonly seaCreature: string;
  /** How many stakers are of it, by their share of the pool. */
  readonly stakers: number;
}

/** What the Stats section needs to know of the configuration. */
export interface StatsOptions {
  /** How many holders the heat maps show. */
  readonly top: number;
  /** How many holders above, and below, a searched wallet are shown. */
  readonly neighbors: number;
  /** How many of the largest stakers are charted. */
  readonly topStakers: number;
  /** How many of the largest stakers are listed, each with its size. */
  readonly listedStakers: number;
  /** The upper ends of the lock-up groups, in days, rising. */
  readonly lockupBucketDays: ReadonlyArray<number>;
  /** Names for well-known accounts, by address. */
  readonly labels: ReadonlyMap<string, string>;
}

/** A group of stakes by the length of their lock-up. */
export interface LockupGroup {
  /** The group's shortest lock-up, in days. */
  readonly fromDays: number;
  /** Its longest, in days. */
  readonly toDays: number;
  /** How many stakes are in it. */
  readonly stakes: number;
  /** Their tokens. */
  readonly tokens: string;
  /** Their tokens, as a share of all staked tokens. */
  readonly tokenShare: number;
  /** Their shares, as a share of the pool's. */
  readonly poolShare: number;
}

/** The stakes of one month. */
export interface MonthGroup {
  /** The month, as `2027-03`, in UTC; `null` for "unlocked already". */
  readonly month: string | null;
  /** How many stakes. */
  readonly stakes: number;
  /** Their tokens. */
  readonly tokens: string;
}

/** One of the largest stakers. */
export interface TopStaker {
  /** The staker. */
  readonly owner: string;
  /** A name for a well-known account; `null` for any other. */
  readonly label: string | null;
  /** The tokens it has staked. */
  readonly tokens: string;
  /** How many stakes it has open. */
  readonly stakes: number;
  /** Its shares, as a share of the pool's. */
  readonly poolShare: number;
}

/** One of the largest stakers, in the list of them. */
export interface ListedStaker extends TopStaker {
  /** Its place among the stakers by share of the pool, from 1. */
  readonly rank: number;
  /** The Sea Creature size of its share of the pool. */
  readonly seaCreature: string;
}

/** The heat maps, for the page. */
export interface HeatmapView {
  /** The squares, in rank order. */
  readonly cells: ReadonlyArray<HeatCell>;
  /** `top`, or `around` a searched wallet. */
  readonly mode: "top" | "around";
  /** The searched wallet's rank, when it is among the squares. */
  readonly highlight: number | null;
  /** What the search found. */
  readonly search: "none" | "invalid" | "absent" | "found";
  /** The searched wallet, as the chain writes it, when it is a holder. */
  readonly wallet: string | null;
  /** How many holders are above, and below, a searched wallet shown. */
  readonly neighbors: number;
}

/** The Stats section, for the page. */
export interface StatsView {
  /** The slot the pool's figures are from. */
  readonly slot: string;
  /** When the figures were read. */
  readonly readAt: number;
  /** How many wallets hold the token, staked or not. */
  readonly holders: number;
  /** How many wallets have a stake open. */
  readonly stakers: number;
  /** How many stakes are open. */
  readonly openStakes: number;
  /** The stakes, by the length of their lock-up. */
  readonly lockups: ReadonlyArray<LockupGroup>;
  /** The stakes, by the month they unlock. */
  readonly unlocks: ReadonlyArray<MonthGroup>;
  /** The stakes open now, by the month they were made. */
  readonly deposits: ReadonlyArray<MonthGroup>;
  /** The largest stakers. */
  readonly topStakers: ReadonlyArray<TopStaker>;
  /**
   * The largest stakers by share of the pool, the largest first, each
   * with its Sea Creature size: more of them than are charted.
   */
  readonly stakerList: ReadonlyArray<ListedStaker>;
  /** How many stakers there are of each Sea Creature size. */
  readonly sizes: ReadonlyArray<SizeCount>;
  /** The weight of a lock-up, from the shortest to the longest. */
  readonly weightCurve: ReadonlyArray<{
    readonly days: number;
    readonly weight: number;
  }>;
  /** The heat maps. */
  readonly heatmap: HeatmapView;
  /**
   * The transactions that named the pool, counted by day; `null` while
   * the pool's past has not been read.
   */
  readonly activity: PoolActivity | null;
  /**
   * Whether that count is still to be brought up to date with these
   * figures. The pool's past comes from other endpoints, and can take
   * longer. The page then asks again sooner.
   */
  readonly activityBehind: boolean;
  /** Every open stake, oldest first, for the pool's timeline. */
  readonly timeline: ReadonlyArray<PoolSpanView>;
}

/**
 * Sums the stakes of each wallet.
 *
 * @param receipts - Every open stake's receipt.
 * @returns What each wallet has staked.
 */
export function stakersOf(
  receipts: ReadonlyArray<StakeReceipt>,
): ReadonlyMap<Address, StakerTotals> {
  const stakers = new Map<Address, StakerTotals>();
  for (const receipt of receipts) {
    const so = stakers.get(receipt.owner);
    stakers.set(receipt.owner, {
      staked: (so?.staked ?? 0n) + receipt.depositAmount,
      effective: (so?.effective ?? 0n) + receipt.effectiveStake,
      stakes: (so?.stakes ?? 0) + 1,
    });
  }
  return stakers;
}

/**
 * Names each staker's Sea Creature size, by its share of the pool.
 *
 * @param stakers - What each wallet has staked.
 * @param creatures - Names shares.
 * @returns Each staker's size, from the smallest share up.
 */
async function stakerSizesOf(
  stakers: ReadonlyMap<Address, StakerTotals>,
  creatures: SeaCreatures,
): Promise<ReadonlyMap<Address, string>> {
  const all = [...stakers].sort(([, a], [, b]) =>
    a.effective < b.effective ? -1 : a.effective > b.effective ? 1 : 0,
  );
  const whole = all.reduce((sum, [, staker]) => sum + staker.effective, 0n);
  const named = await Promise.all(
    all.map(
      async ([owner, staker]) =>
        [
          owner,
          await creatures.sizeOf(fractionOf(staker.effective, whole)),
        ] as const,
    ),
  );
  return new Map(named);
}

/**
 * Counts the stakers of each Sea Creature size.
 *
 * @param stakerSizes - Each staker's size, from the smallest share up.
 * @returns The sizes that have a staker, from the smallest share up.
 */
export function sizeCounts(
  stakerSizes: ReadonlyMap<Address, string>,
): ReadonlyArray<SizeCount> {
  const counts = new Map<string, number>();
  for (const name of stakerSizes.values()) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([seaCreature, count]) => ({
    seaCreature,
    stakers: count,
  }));
}

/**
 * Reads everything the Stats section shows.
 *
 * @param chain - The chain client.
 * @param settings - The pool's configuration.
 * @param shape - The pool's shape.
 * @param options - The Stats section's configuration.
 * @param creatures - Names shares.
 * @param now - The time, in milliseconds.
 * @returns The data.
 */
export async function readStats(
  chain: ChainClient,
  settings: PoolSettings,
  shape: PoolShape,
  options: Pick<StatsOptions, "labels">,
  creatures: SeaCreatures,
  now: () => number,
): Promise<StatsRead> {
  const [snapshot, receiptRead, tokenRead] = await Promise.all([
    readSnapshot(chain, settings, shape, null),
    chain.programAccounts(settings.program, {
      dataSize: RECEIPT_SIZE,
      holds: { offset: RECEIPT_POOL_OFFSET, address: settings.stakePool },
    }),
    chain.programAccounts(TOKEN_PROGRAM_ADDRESS, {
      dataSize: TOKEN_ACCOUNT_SIZE,
      holds: { offset: 0, address: settings.mint },
      slice: { offset: OWNER_OFFSET, length: OWNER_AND_AMOUNT },
    }),
  ]);
  const receipts = receiptRead.accounts.map((account) =>
    decodeReceipt(account.data),
  );
  const accounts: ReadonlyArray<TokenAccountRow> = tokenRead.accounts
    .filter((account) => account.data.length === OWNER_AND_AMOUNT)
    .map((account) => ({
      owner: getAddressDecoder().decode(account.data.subarray(0, 32)),
      amount: getU64Decoder().decode(account.data.subarray(32)),
    }));
  const stakers = stakersOf(receipts);
  const stakerSizes = await stakerSizesOf(stakers, creatures);
  return {
    snapshot,
    receipts,
    stakers,
    stakerSizes,
    holders: rankHolders({
      accounts,
      stakers,
      excluded: new Set<string>([
        settings.stakePool,
        ...settings.burnAddresses,
      ]),
      labels: options.labels,
    }),
    sizes: sizeCounts(stakerSizes),
    readAt: now(),
  };
}

/**
 * The UTC month of a moment.
 *
 * @param seconds - The moment, in seconds since 1970.
 * @returns The month, as `2027-03`.
 */
function monthOf(seconds: bigint): string {
  return new Date(Number(seconds) * 1000).toISOString().slice(0, 7);
}

/**
 * Every month from one to another.
 *
 * @param first - The first month, as `2027-03`.
 * @param last - The last month.
 * @returns Each month in order, both ends included.
 */
export function monthsBetween(first: string, last: string): Array<string> {
  const months: Array<string> = [];
  let year = Number(first.slice(0, 4));
  let month = Number(first.slice(5, 7));
  while (months.length < 600) {
    const name = `${year}-${String(month).padStart(2, "0")}`;
    if (name > last) {
      break;
    }
    months.push(name);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/**
 * Groups stakes by month, with every month between the first and the
 * last present, so that a chart's time axis has no gaps.
 *
 * @param receipts - The stakes.
 * @param monthFor - The month a stake counts to; `null` to leave it out.
 * @param first - The earliest month to show; `null` for the stakes' own.
 * @returns A group for each month.
 */
function byMonth(
  receipts: ReadonlyArray<StakeReceipt>,
  monthFor: (receipt: StakeReceipt) => string | null,
  first: string | null,
): Array<MonthGroup> {
  const groups = new Map<string, { stakes: number; tokens: bigint }>();
  for (const receipt of receipts) {
    const month = monthFor(receipt);
    if (month !== null) {
      const group = groups.get(month) ?? { stakes: 0, tokens: 0n };
      groups.set(month, {
        stakes: group.stakes + 1,
        tokens: group.tokens + receipt.depositAmount,
      });
    }
  }
  const named = [...groups.keys()].sort();
  const from = first ?? named[0];
  const to = named[named.length - 1];
  if (from === undefined || to === undefined) {
    return [];
  }
  return monthsBetween(from < to ? from : to, to).map((month) => ({
    month,
    stakes: groups.get(month)?.stakes ?? 0,
    tokens: (groups.get(month)?.tokens ?? 0n).toString(),
  }));
}

/**
 * Groups stakes by the length of their lock-up.
 *
 * @param data - The Stats section's data.
 * @param bounds - The upper ends of the groups, in days, rising.
 * @returns The groups, shortest lock-ups first.
 */
function lockupGroups(
  data: StatsData,
  bounds: ReadonlyArray<number>,
): Array<LockupGroup> {
  const { pool } = data.snapshot;
  const least = Math.round(Number(pool.minDuration) / DAY);
  const most = Math.round(Number(pool.maxDuration) / DAY);
  const ends = [...bounds.filter((days) => days > least && days < most), most];
  const staked = data.receipts.reduce((sum, r) => sum + r.depositAmount, 0n);
  const weighted = data.receipts.reduce((sum, r) => sum + r.effectiveStake, 0n);
  return ends.map((toDays, at) => {
    const fromDays = at === 0 ? least : (ends[at - 1] ?? least) + 1;
    const inGroup = data.receipts.filter((receipt) => {
      const days = Number(receipt.lockupDuration) / DAY;
      return (at === 0 || days > fromDays - 1) && days <= toDays;
    });
    const tokens = inGroup.reduce((sum, r) => sum + r.depositAmount, 0n);
    const shares = inGroup.reduce((sum, r) => sum + r.effectiveStake, 0n);
    return {
      fromDays,
      toDays,
      stakes: inGroup.length,
      tokens: tokens.toString(),
      tokenShare: fractionOf(tokens, staked),
      poolShare: fractionOf(shares, weighted),
    };
  });
}

/**
 * The weight of each lock-up, from the shortest to the longest.
 *
 * @param data - The Stats section's data.
 * @returns Points along the line.
 */
function weightCurve(data: StatsData): Array<{ days: number; weight: number }> {
  const { pool } = data.snapshot;
  const span = pool.maxDuration - pool.minDuration;
  return Array.from({ length: CURVE_STEPS + 1 }, (_, step) => {
    const duration =
      pool.minDuration + (span * BigInt(step)) / BigInt(CURVE_STEPS);
    return {
      days: Math.round(Number(duration) / DAY),
      weight: Number(stakeWeight(pool, duration)) / Number(SCALE),
    };
  });
}

/**
 * The largest stakers.
 *
 * @param data - The Stats section's data.
 * @param options - How many are listed, and the names of well-known
 *   accounts.
 * @returns The stakers with the most shares, the largest first, each
 *   with its place and its Sea Creature size. Stakers with the same
 *   shares stand in the order of their addresses.
 */
function rankedStakers(
  data: StatsData,
  options: StatsOptions,
): Array<ListedStaker> {
  const whole = data.receipts.reduce((sum, r) => sum + r.effectiveStake, 0n);
  return [...data.stakers]
    .sort(([a, x], [b, y]) => {
      if (x.effective !== y.effective) {
        return x.effective > y.effective ? -1 : 1;
      }
      return a < b ? -1 : 1;
    })
    .slice(0, Math.max(options.topStakers, options.listedStakers))
    .map(([owner, staker], index) => ({
      rank: index + 1,
      owner,
      label: options.labels.get(owner) ?? null,
      tokens: staker.staked.toString(),
      stakes: staker.stakes,
      poolShare: fractionOf(staker.effective, whole),
      seaCreature: data.stakerSizes.get(owner) ?? "",
    }));
}

/**
 * A listed staker, as the chart of the largest stakers takes it.
 *
 * @param staker - The staker, as the list has it.
 * @returns The staker, without its place and its size.
 */
function charted(staker: ListedStaker): TopStaker {
  return {
    owner: staker.owner,
    label: staker.label,
    tokens: staker.tokens,
    stakes: staker.stakes,
    poolShare: staker.poolShare,
  };
}

/**
 * The Stats section, for the page.
 *
 * @param data - What was read.
 * @param options - The Stats section's configuration.
 * @param wallet - A wallet to find among the holders; empty for none.
 * @param activity - The pool's transactions by day; `null` while the
 *   pool's past has not been read.
 * @returns The view.
 */
export function statsViewOf(
  data: StatsData,
  options: StatsOptions,
  wallet: string,
  activity: PoolActivity | null,
): StatsView {
  const { snapshot, receipts } = data;
  const nowMonth = monthOf(snapshot.chainTime);
  const unlocksAt = (receipt: StakeReceipt): bigint =>
    receipt.depositTimestamp + receipt.lockupDuration;
  const open = receipts.filter((r) => unlocksAt(r) <= snapshot.chainTime);
  const search = searchHolder(data.holders, wallet);
  const found = search.kind === "found" ? search.holder : null;
  const shown = heatmapWindow(
    data.holders,
    found,
    options.top,
    options.neighbors,
  );
  const whole = receipts.reduce((sum, r) => sum + r.effectiveStake, 0n);
  const ranked = rankedStakers(data, options);
  return {
    slot: snapshot.slot.toString(),
    readAt: data.readAt,
    holders: data.holders.length,
    stakers: data.stakers.size,
    openStakes: receipts.length,
    lockups: lockupGroups(data, options.lockupBucketDays),
    unlocks: [
      {
        month: null,
        stakes: open.length,
        tokens: open.reduce((sum, r) => sum + r.depositAmount, 0n).toString(),
      },
      ...byMonth(
        receipts,
        (r) =>
          unlocksAt(r) <= snapshot.chainTime ? null : monthOf(unlocksAt(r)),
        nowMonth,
      ),
    ],
    deposits: byMonth(receipts, (r) => monthOf(r.depositTimestamp), null),
    topStakers: ranked.slice(0, options.topStakers).map(charted),
    stakerList: ranked.slice(0, options.listedStakers),
    sizes: data.sizes,
    weightCurve: weightCurve(data),
    heatmap: {
      cells: shown.holders.map((holder) =>
        heatCell(holder, circulatingOf(snapshot), whole),
      ),
      mode: shown.mode,
      highlight: shown.highlight,
      search: search.kind,
      wallet: found?.owner ?? null,
      neighbors: options.neighbors,
    },
    activity,
    activityBehind: activity === null || activity.readAt < data.beganAt,
    timeline: poolTimelineOf(snapshot, receipts),
  };
}

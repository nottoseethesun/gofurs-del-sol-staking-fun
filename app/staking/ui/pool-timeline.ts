/**
 * The pool's timeline, in the Stats section: the stakes that are open
 * today, over the days from when each was made to when its lock-up
 * ends.
 *
 * There are too many stakes to draw each. Time is cut wherever a
 * stake starts or stops counting, and at now (`timeline-layout.ts`).
 * Each stretch between two cuts is one bar: the tokens of the stakes
 * that count in it, with what those stakes may claim now in the same
 * token on top. A stake counts from the day it was made to the end of
 * its lock-up, or to now when that is later, since it is still
 * staked. The bars after today are fainter. They say how much of
 * what is staked now is still locked on each day to come.
 *
 * What the stakes of a stretch may claim now in another token, SOL in
 * the Gofurs del Sol pool, is a thin stepped line, read against an
 * axis of its own on the right (`timeline-rewards.ts`).
 *
 * Stakes that were unstaked are not shown: they have no account left
 * on the chain (`lib/staking/pool-timeline.ts`). And no reward is
 * projected: the staking program schedules none.
 *
 * Pointing anywhere over a stretch shows its tooltip, with what its
 * amounts are worth in US dollars at today's prices, whatever its days
 * are (`stake-worth.ts`). The chart is built once and is given new
 * figures at every read.
 *
 * @module
 */
import { Chart } from "chart.js";
import type { ChartConfiguration, ChartDataset } from "chart.js";
import type { MatrixDataPoint } from "chartjs-chart-matrix";
import type { PoolSpanView } from "../../../lib/staking/pool-timeline.ts";
import type { StatsView } from "../../../lib/staking/stats.ts";
import type { PoolView } from "../../../lib/staking/view-types.ts";
import { createFigure, type TableView } from "./chart-figure.ts";
import { tooltipLook, type ChartTheme } from "./chart-theme.ts";
import { NO_OPEN_STAKES, stakesText } from "./chart-words.ts";
import type { ClientInfo } from "./client-info.ts";
import { bothTimes, countText, unitText } from "./format.ts";
import type { TokenMarks } from "./marks.ts";
import { timeLines } from "./stake-facts.ts";
import {
  WORTH_CAPTION,
  WORTH_NOTE,
  drawnRewards,
  earnedWorth,
  worthLines,
  type Valued,
} from "./stake-worth.ts";
import {
  FLAG_ROOM,
  OTHER_AXIS,
  barLayer,
  fitAxes,
  timelineAxes,
  timelineKey,
  tipWriter,
  todayMarks,
  type Bar,
  type Frame,
  type TimelineTip,
  type TipItem,
} from "./timeline-chart.ts";
import {
  dayText,
  monthStarts,
  stretchAt,
  stretchesOf,
  timeRange,
  type Stretch,
} from "./timeline-layout.ts";
import {
  amountWords,
  rewardPlaces,
  type AmountWords,
  type RewardPlaces,
} from "./timeline-rewards.ts";
import { wholeTokens, worthText, type Prices } from "./usd.ts";

/** What the timeline uses from the rest of the page. */
export interface PoolTimelineDeps {
  /** Where the timeline's figure goes. */
  readonly host: Element;
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** The charts' colors and font. */
  readonly theme: ChartTheme;
  /** Opens the help topic of a key. */
  readonly help: (key: string) => void;
}

/** The pool's timeline. */
export interface PoolTimeline {
  /** Draws the open stakes of a read, valued at today's prices. */
  readonly draw: (stats: StatsView, pool: PoolView, prices: Prices) => void;
  /** Says, in the chart's place, why there is no chart yet. */
  readonly say: (message: string) => void;
}

/** What the chart shows after a draw. */
export interface Shown {
  /** The pool: it names the tokens. */
  readonly pool: PoolView;
  /** The chain's clock, in milliseconds since 1970. */
  readonly now: number;
  /** How many stakes are open. */
  readonly count: number;
  /** The tokens they have staked, in the token's smallest unit. */
  readonly staked: bigint;
  /**
   * Today's figures: the three sums of a stretch, over every open
   * stake. No stretch holds them. The one that ends now leaves out a
   * stake made this moment, and the one that starts now leaves out
   * each stake whose lock-up is over.
   */
  readonly totals: ReadonlyArray<bigint>;
  /** Which reward vault is drawn where. */
  readonly places: RewardPlaces;
  /** Today's prices. */
  readonly prices: Prices;
  /**
   * The stretches of time. Each has three sums: the tokens staked,
   * what may be claimed now in the staked token, and what may be
   * claimed now in the other reward token.
   */
  readonly stretches: ReadonlyArray<Stretch>;
  /** Writes the amounts. */
  readonly words: AmountWords;
}

/** A set of the chart's marks: rectangles, or the stepped line. */
type PoolSet = ChartDataset<"matrix" | "line", Array<MatrixDataPoint>>;

/** The places of a stretch's three sums. */
const STAKED = 0;
const CLAIM = 1;
const OTHER_CLAIM = 2;

/**
 * The place, among the chart's sets, of the set of the staked parts
 * of the bars. The stepped line is the first set, and is drawn on
 * top.
 */
const STAKED_SET = 2;

/** The figure's title. */
const TITLE = "The Pool's Open Stakes Over Time";

/** The sentences under the title. */
const NOTE =
  "Stakes open today: when each was made, and when its lock-up ends. " +
  "Stakes that were already unstaked are not shown. On top is what " +
  "the stakes may claim now. No reward is projected, since the pool " +
  `schedules none. ${WORTH_NOTE}`;

/**
 * Reads one of a stretch's sums.
 *
 * @param stretch - The stretch.
 * @param place - The sum's place.
 * @returns The sum; 0 when the stretch has no such sum.
 */
function sumOf(stretch: Stretch, place: number): bigint {
  return stretch.sums[place] ?? 0n;
}

/**
 * Works out what the chart shows for the open stakes of a read.
 *
 * @param spans - The pool's open stakes.
 * @param pool - The pool.
 * @param marks - Writes amounts of tokens.
 * @param prices - Today's prices.
 * @returns What the chart shows.
 */
export function shownOf(
  spans: ReadonlyArray<PoolSpanView>,
  pool: PoolView,
  marks: TokenMarks,
  prices: Prices,
): Shown {
  const now = pool.chainTime;
  const places = rewardPlaces(pool);
  const claim = (span: PoolSpanView, place: number | null): bigint =>
    place === null ? 0n : BigInt(span.claimable[place] ?? "0");
  const counted = spans.map((span) => ({
    from: span.depositedAt,
    to: Math.max(span.unlocksAt, now),
    amounts: [
      BigInt(span.amount),
      claim(span, places.same),
      claim(span, places.other),
    ],
  }));
  const totals = [STAKED, CLAIM, OTHER_CLAIM].map((place) =>
    counted.reduce((sum, each) => sum + (each.amounts[place] ?? 0n), 0n),
  );
  return {
    pool,
    now,
    count: spans.length,
    staked: totals[STAKED] ?? 0n,
    totals,
    places,
    prices,
    stretches: stretchesOf(counted, [now]),
    words: amountWords(marks, pool, places),
  };
}

/**
 * Turns the stretches into the chart's bars.
 *
 * @param shown - What the chart shows.
 * @returns A bar for each stretch, in the stretches' order.
 */
export function barsOf(shown: Shown): Array<Bar> {
  const { decimals } = shown.pool.token;
  return shown.stretches.map((stretch) => ({
    from: stretch.from,
    to: stretch.to,
    base: 0,
    staked: wholeTokens(sumOf(stretch, STAKED), decimals),
    earned: wholeTokens(sumOf(stretch, CLAIM), decimals),
    planned: stretch.from >= shown.now,
  }));
}

/**
 * Lists the points of the stepped line: what the stakes of each
 * stretch may claim now in the other reward token.
 *
 * @param shown - What the chart shows.
 * @returns A point where each stretch starts, and one where the last
 *   ends; none when the pool has no other reward token.
 */
export function stepsOf(shown: Shown): Array<MatrixDataPoint> {
  const decimals = shown.places.otherToken?.decimals;
  const last = shown.stretches.at(-1);
  if (decimals === undefined || last === undefined) {
    return [];
  }
  const height = (stretch: Stretch): number =>
    wholeTokens(sumOf(stretch, OTHER_CLAIM), decimals);
  return [
    ...shown.stretches.map((stretch) => ({
      x: stretch.from,
      y: height(stretch),
    })),
    { x: last.to, y: height(last) },
  ];
}

/**
 * Works out what the chart's axes show.
 *
 * @param shown - What the chart shows: at least one stretch.
 * @param bars - The chart's bars.
 * @param steps - The points of the stepped line.
 * @returns The days the stretches span, with today among them; the
 *   highest a bar stands; and the axis of the other reward token,
 *   when something may be claimed in it.
 */
export function frameOf(
  shown: Shown,
  bars: ReadonlyArray<Bar>,
  steps: ReadonlyArray<MatrixDataPoint>,
): Frame {
  const first = shown.stretches[0]?.from ?? shown.now;
  const last = shown.stretches.at(-1)?.to ?? shown.now;
  const { otherToken } = shown.places;
  const most = steps.reduce((top, step) => Math.max(top, Number(step.y)), 0);
  return {
    range: timeRange(Math.min(first, shown.now), Math.max(last, shown.now)),
    top: bars.reduce((top, bar) => Math.max(top, bar.staked + bar.earned), 0),
    other:
      otherToken !== null && most > 0
        ? { title: `${unitText(otherToken)} to Claim Now`, top: most }
        : null,
  };
}

/**
 * Gathers a stretch's sums, for their values in US dollars.
 *
 * @param stretch - The stretch.
 * @param shown - What the chart shows.
 * @returns What its stakes have staked, and what they may claim now.
 */
function valuedOf(stretch: Stretch, shown: Shown): Valued {
  const { pool, places } = shown;
  return {
    staked: { amount: sumOf(stretch, STAKED), token: pool.token },
    earned: drawnRewards(
      pool,
      places,
      sumOf(stretch, CLAIM),
      sumOf(stretch, OTHER_CLAIM),
    ),
    verb: "To Claim Now",
  };
}

/**
 * Writes a stretch's tooltip.
 *
 * @param stretch - The stretch.
 * @param shown - What the chart shows.
 * @returns The tooltip's lines.
 */
export function tipOf(stretch: Stretch, shown: Shown): TimelineTip {
  const { places, words } = shown;
  return {
    title: [
      stretch.from >= shown.now
        ? `${stakesText(stretch.stakes)} still locked`
        : `${countText(stretch.stakes)} of today's open stakes`,
    ],
    amounts: [
      `Staked ${words.staked(sumOf(stretch, STAKED))}`,
      ...(places.same === null
        ? []
        : [`To Claim Now ${words.staked(sumOf(stretch, CLAIM))}`]),
      ...(places.other === null
        ? []
        : [`To Claim Now ${words.other(sumOf(stretch, OTHER_CLAIM))}`]),
    ],
    worth: worthLines(valuedOf(stretch, shown), shown.prices),
    more: [...timeLines("From", stretch.from), ...timeLines("To", stretch.to)],
  };
}

/**
 * Lists the pool's open stakes as a table: a row for today, and one
 * for the start of each month the chart spans. Today's row counts
 * every open stake, whether its lock-up is over or not. A table of no
 * stake has no row. The headings name the tokens, and the cells hold
 * numbers alone.
 *
 * @param shown - What the chart shows.
 * @param staked - How the staked token is named in text.
 * @returns The table.
 */
export function tableOf(shown: Shown, staked: string): TableView {
  const { places, prices, words, now } = shown;
  const paysNone = places.same === null && places.other === null;
  const first = shown.stretches[0]?.from ?? now;
  const last = shown.stretches.at(-1)?.to ?? now;
  const today: Stretch | undefined =
    shown.count === 0
      ? undefined
      : { from: now, to: now, stakes: shown.count, sums: shown.totals };
  const moments = [...monthStarts(first, last).filter((at) => at !== now), now]
    .sort((one, other) => one - other)
    .flatMap((at) => {
      const stretch = at === now ? today : stretchAt(shown.stretches, at);
      return stretch === undefined ? [] : [{ at, stretch }];
    });
  return {
    caption:
      `${TITLE}, at the start of each month in UTC, and today. ` +
      WORTH_CAPTION,
    columns: [
      { heading: "Moment", numeric: false },
      { heading: "Stakes", numeric: true },
      { heading: `Staked (${staked})`, numeric: true },
      { heading: "Staked, in $usd", numeric: true, usd: true },
      ...(places.same === null
        ? []
        : [{ heading: `${staked} to Claim Now`, numeric: true }]),
      ...(places.otherToken === null
        ? []
        : [
            {
              heading: `${unitText(places.otherToken)} to Claim Now`,
              numeric: true,
            },
          ]),
      ...(paysNone
        ? []
        : [{ heading: "To Claim Now, in $usd", numeric: true, usd: true }]),
    ],
    rows: moments.map(({ at, stretch }) => {
      const { staked: held, earned } = valuedOf(stretch, shown);
      return {
        cells: [
          at === now ? `Today: ${bothTimes(at)}` : bothTimes(at),
          countText(stretch.stakes),
          words.stakedNumber(sumOf(stretch, STAKED)),
          worthText([held], prices),
          ...(places.same === null
            ? []
            : [words.stakedNumber(sumOf(stretch, CLAIM))]),
          ...(places.other === null
            ? []
            : [words.otherNumber(sumOf(stretch, OTHER_CLAIM))]),
          ...(paysNone ? [] : [earnedWorth({ earned }, prices)]),
        ],
        marked: at === now,
      };
    }),
  };
}

/**
 * Says the chart's main finding in words.
 *
 * @param shown - What the chart shows.
 * @returns The sentences a screen reader says for the chart.
 */
export function summaryOf(shown: Shown): string {
  const first = shown.stretches[0];
  const last = shown.stretches.at(-1);
  const today = stretchAt(shown.stretches, shown.now);
  if (first === undefined || last === undefined) {
    return NO_OPEN_STAKES;
  }
  const { words } = shown;
  const one = shown.count === 1;
  return (
    `Timeline of the pool's ${stakesText(shown.count)} that ` +
    `${one ? "is" : "are"} open today, with ` +
    `${words.staked(shown.staked)} staked, from ` +
    `${dayText(first.from)} to ${dayText(last.to)}, in UTC. ` +
    (one ? lockOfOne(today, last) : locksOfMany(today, last, words))
  );
}

/**
 * Says whether a pool's one open stake is still locked.
 *
 * @param today - The stretch that starts now; none when the stake's
 *   lock-up is over.
 * @param last - The last stretch.
 * @returns The sentence.
 */
function lockOfOne(today: Stretch | undefined, last: Stretch): string {
  return today === undefined
    ? "Its lock-up has ended."
    : `It is still locked today. Its lock-up ends on ${dayText(last.to)}.`;
}

/**
 * Says how many of a pool's open stakes are still locked.
 *
 * @param today - The stretch that starts now; none when every lock-up
 *   is over.
 * @param last - The last stretch.
 * @param words - Writes the amounts.
 * @returns The sentences.
 */
function locksOfMany(
  today: Stretch | undefined,
  last: Stretch,
  words: AmountWords,
): string {
  if (today === undefined) {
    return "The lock-up of every one has ended.";
  }
  return (
    `${countText(today.stakes)} of them ` +
    `${today.stakes === 1 ? "is" : "are"} still locked today, with ` +
    `${words.staked(sumOf(today, STAKED))} staked. The last lock-up ` +
    `ends on ${dayText(last.to)}.`
  );
}

/**
 * Builds the chart's key.
 *
 * @param shown - What the chart shows.
 * @param frame - What the chart's axes show.
 * @param staked - How the staked token is named in text.
 * @returns The key's items.
 */
function keyItems(shown: Shown, frame: Frame, staked: string): Array<Element> {
  return timelineKey({
    staked: `${staked} Staked`,
    earned: shown.places.same === null ? null : `${staked} to Claim Now`,
    other:
      frame.other === null
        ? null
        : {
            swatch: "gofurs-legend-swatch-step",
            label: `${frame.other.title} (Right-Hand Scale)`,
          },
    planned: shown.stretches.some((stretch) => stretch.from >= shown.now)
      ? "Days Still to Come"
      : null,
  });
}

/**
 * Builds the pool's timeline, in a figure of its own.
 *
 * @param deps - What the timeline uses from the rest of the page.
 * @returns The timeline.
 * @throws When the page lacks the template the figure is copied from,
 *   or the charts were not set up first (`setUpCharts` of
 *   `charts.ts`).
 */
export function createPoolTimeline(deps: PoolTimelineDeps): PoolTimeline {
  const { theme, info, marks } = deps;
  const figure = createFigure(deps.host, {
    title: TITLE,
    note: NOTE,
    info: {
      label: "About the Timeline of the Pool's Open Stakes",
      open: () => {
        deps.help("chart-pool-timeline");
      },
    },
  });
  figure.root.classList.add("gofurs-figure-wide");
  /*- What the chart shows; nothing before the first draw. */
  let shown: Shown | null = null;

  /*- A bar that is pointed at is lit by Chart.js itself, so no bar is
      lit otherwise. */
  const bars = barLayer(theme, () => false, true);
  const line: ChartDataset<"line", Array<MatrixDataPoint>> = {
    type: "line",
    data: [],
    yAxisID: OTHER_AXIS,
    stepped: "before",
    borderColor: theme.timeline.other,
    hoverBorderColor: theme.timeline.other,
    borderWidth: 2,
    pointRadius: 0,
    pointHoverRadius: 0,
    pointHitRadius: 0,
  };
  const sets: Array<PoolSet> = [line, bars.earned, bars.staked];
  const tipAt = (item: TipItem | undefined): TimelineTip | null => {
    const stretch =
      item === undefined ? undefined : shown?.stretches[item.dataIndex];
    return shown === null || stretch === undefined
      ? null
      : tipOf(stretch, shown);
  };
  const config: ChartConfiguration<
    "matrix" | "line",
    Array<MatrixDataPoint>
  > = {
    type: "matrix",
    data: { datasets: sets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "x", intersect: false },
      layout: { padding: { top: FLAG_ROOM, right: 6 } },
      plugins: {
        annotation: todayMarks(theme, () => shown?.now ?? null, null),
        tooltip: {
          ...tooltipLook(theme),
          filter: (item) => item.datasetIndex === STAKED_SET,
          callbacks: tipWriter(theme, tipAt),
        },
      },
      scales: timelineAxes(theme, info.tokenText),
    },
  };
  const chart = new Chart<"matrix" | "line", Array<MatrixDataPoint>>(
    figure.canvas,
    config,
  );

  return {
    draw: (stats, pool, prices) => {
      const next = shownOf(stats.timeline, pool, marks, prices);
      const drawn = barsOf(next);
      const steps = stepsOf(next);
      const frame = frameOf(next, drawn, steps);
      shown = next;
      bars.set(drawn);
      line.data = frame.other === null ? [] : steps;
      if (drawn.length > 0) {
        fitAxes(chart.options.scales, frame);
      }
      chart.update();
      figure.setSummary(summaryOf(next));
      figure.setEmpty(drawn.length === 0 ? NO_OPEN_STAKES : null);
      figure.setLegend(keyItems(next, frame, info.tokenText));
      figure.setTable(tableOf(next, info.tokenText));
    },
    say: (message) => {
      figure.setEmpty(message);
    },
  };
}

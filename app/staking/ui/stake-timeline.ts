/**
 * The timeline of a wallet's stakes: every stake the wallet made, past
 * and present, as a bar over the days it was staked.
 *
 * A bar's lower part is the tokens staked, and its top part is what
 * they earned in the same token. Stakes that were staked at the same
 * time stand on each other, the oldest at the bottom
 * (`timeline-layout.ts`). The days of an open stake that are still to
 * come, to the end of its lock-up, are drawn fainter. A thin line
 * marks today. What a stake earned in another token, SOL in the Gofurs
 * del Sol pool, is a pin at the end of its bar, read against an axis
 * of its own on the right.
 *
 * No reward is projected: the staking program schedules none
 * (`stake-facts.ts`). What a stake is worth in US dollars is said at
 * today's prices, whatever its days are (`stake-worth.ts`).
 *
 * Pointing at any part of a stake lights the whole stake and shows its
 * tooltip. A click on it, or the stake's button under the chart, shows
 * the stake in full under the chart (`stake-detail.ts`). The buttons
 * are what a keyboard and a screen reader use: the chart itself is one
 * image to them. Each button carries its stake's name, which no other
 * stake shares (`stake-facts.ts`), and the buttons stand in the
 * stakes' order, the oldest first. The stake of the button that has
 * the focus is lit too. The stake chosen stays chosen while the
 * figures are read again.
 *
 * The chart is built once and is given new stakes at every draw: it is
 * never taken down and built again.
 *
 * @module
 */
import { Chart } from "chart.js";
import type { ChartConfiguration, Plugin } from "chart.js";
import type { MatrixDataPoint } from "chartjs-chart-matrix";
import type {
  PoolView,
  StakeSpanView,
} from "../../../lib/staking/view-types.ts";
import { setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { createFigure } from "./chart-figure.ts";
import { tooltipLook, type ChartTheme } from "./chart-theme.ts";
import type { ClientInfo } from "./client-info.ts";
import { unitText } from "./format.ts";
import type { TokenMarks } from "./marks.ts";
import { createStakeDetail, detailOf } from "./stake-detail.ts";
import {
  drawnStakes,
  earnedWord,
  keyOf,
  paidKnown,
  spansOf,
  summaryOf,
  tableOf,
  tipOf,
  type DrawnStakes,
  type PaidKnown,
} from "./stake-facts.ts";
import { WORTH_NOTE } from "./stake-worth.ts";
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
  type MatrixSet,
  type TimelineTip,
  type TipItem,
} from "./timeline-chart.ts";
import {
  barPieces,
  highestTop,
  pinsOf,
  timeRange,
  type BarPiece,
  type Pin,
  type Span,
} from "./timeline-layout.ts";
import { amountWords, type AmountWords } from "./timeline-rewards.ts";
import { wholeTokens, type Prices } from "./usd.ts";

/** What the timeline uses from the rest of the page. */
export interface StakeTimelineDeps {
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

/** What the timeline draws. */
export interface StakeTimelineData {
  /** The pool: it names the tokens. */
  readonly pool: PoolView;
  /** The wallet's stakes, oldest first. */
  readonly stakes: ReadonlyArray<StakeSpanView>;
  /** The chain's clock, in milliseconds since 1970. */
  readonly now: number;
  /** Today's prices. */
  readonly prices: Prices;
}

/** The timeline of a wallet's stakes. */
export interface StakeTimeline {
  /** Draws the stakes of a read. */
  readonly draw: (data: StakeTimelineData) => void;
  /** Says, in the chart's place, why there is no chart. */
  readonly say: (message: string) => void;
}

/** What the chart shows after a draw. */
export interface Shown {
  /** The stakes, with what the timeline says of each. */
  readonly drawn: DrawnStakes;
  /** Where each stake's bar lies. */
  readonly spans: ReadonlyArray<Span>;
  /** The pieces of the stakes' bars. */
  readonly pieces: ReadonlyArray<BarPiece>;
  /** The pins of the stakes that earned in the other token. */
  readonly pins: ReadonlyArray<Pin>;
  /** Writes the amounts. */
  readonly words: AmountWords;
}

/** A set of rectangles that is read against the axis on the right. */
type PinSet = MatrixSet & { readonly yAxisID: string };

/**
 * The chart's sets, the first drawn on top: the heads of the pins, the
 * rings around the heads, the stems of the pins, and then the two
 * parts of the bars. These are the place of the rings among them, and
 * how many of them draw pins.
 */
const RINGS = 1;
const PIN_SETS = 3;

/** How wide the round head of a pin is, in pixels. */
const HEAD = 9;

/** How wide the head of a pin of a lit stake is. */
const HEAD_LIT = 11;

/** The ring of the surface's color around a pin's head. */
const RING = 2;

/** How wide the stem of a pin is. */
const STEM = 2;

/** How wide the surface is kept clear at each side of a stem. */
const STEM_CLEAR = 1;

/** The figure's title. */
const TITLE = "Your Stakes Over Time";

/** The sentences under the title. */
const NOTE =
  "Each bar is one stake over its days: the tokens staked, with what " +
  "they earned on top. No reward is projected, since the pool " +
  "schedules none.";

/** What the note adds, by how much of the stakes' payments is known. */
const PAID_NOTES: Readonly<Record<PaidKnown, string>> = {
  all: "",
  some:
    "What some of the stakes were paid is not read yet: of those, the " +
    "chart shows only what the open ones may claim now.",
  none:
    "What the stakes were paid is not read yet, so the chart shows " +
    "only what they may claim now.",
};

/**
 * What a stake's tooltip says of how to see the stake in full. It is
 * one short line: a tooltip can be no larger than the chart, which is
 * low.
 */
const CHOOSE_HINT = "Click or tap for more, below";

/** What the chart says for a wallet that never staked. */
const NO_STAKES = "This wallet has made no stake.";

/**
 * Writes the note under the title.
 *
 * @param drawn - The stakes of a draw.
 * @returns The sentences.
 */
export function noteOf(drawn: DrawnStakes): string {
  const symbol = drawn.places.otherToken?.symbol;
  return [
    NOTE,
    ...(symbol === undefined
      ? []
      : [`A pin at a bar's end is the ${symbol} its stake earned.`]),
    PAID_NOTES[paidKnown(drawn)],
    WORTH_NOTE,
  ]
    .filter((sentence) => sentence !== "")
    .join(" ");
}

/**
 * Builds the chart's key.
 *
 * @param shown - What the chart shows.
 * @param staked - How the staked token is named in text.
 * @returns The key's items.
 */
function keyItems(shown: Shown, staked: string): Array<Element> {
  const { drawn } = shown;
  const verb = earnedWord(drawn);
  const { otherToken } = drawn.places;
  return timelineKey({
    staked: `${staked} Staked`,
    earned: drawn.places.same === null ? null : `${staked} ${verb}`,
    other:
      otherToken === null || shown.pins.length === 0
        ? null
        : {
            swatch: "gofurs-legend-swatch-pin",
            label: `${unitText(otherToken)} ${verb} (Right-Hand Scale)`,
          },
    planned: shown.pieces.some((piece) => piece.planned)
      ? "Days Still to Come"
      : null,
  });
}

/**
 * Turns the pieces of the stakes' bars into the chart's bars.
 *
 * @param shown - What the chart shows.
 * @returns A bar for each piece, in the pieces' order.
 */
export function barsOf(shown: Shown): Array<Bar> {
  const { decimals } = shown.drawn.pool.token;
  return shown.pieces.map((piece) => {
    const facts = shown.drawn.stakes[piece.span];
    return {
      from: piece.from,
      to: piece.to,
      base: piece.base,
      staked: wholeTokens(BigInt(facts?.stake.amount ?? "0"), decimals),
      earned: wholeTokens(facts?.earned ?? 0n, decimals),
      planned: piece.planned,
    };
  });
}

/**
 * Works out what the chart shows for the stakes of a read.
 *
 * @param data - The stakes, the pool and the chain's clock.
 * @param marks - Writes amounts of tokens.
 * @returns What the chart shows.
 */
export function shownOf(data: StakeTimelineData, marks: TokenMarks): Shown {
  const drawn = drawnStakes(data.pool, data.stakes, data.now, data.prices);
  const spans = spansOf(drawn);
  const otherDecimals = drawn.places.otherToken?.decimals ?? 0;
  return {
    drawn,
    spans,
    pieces: barPieces(spans),
    pins: pinsOf(
      spans,
      drawn.stakes.map((facts) =>
        wholeTokens(facts.other ?? 0n, otherDecimals),
      ),
    ),
    words: amountWords(marks, data.pool, drawn.places),
  };
}

/**
 * Works out what the chart's axes show.
 *
 * @param shown - What the chart shows: at least one stake.
 * @returns The days the stakes span, with today among them; the
 *   highest the bars stand; and the axis of the other reward token,
 *   when a stake earned in it.
 */
export function frameOf(shown: Shown): Frame {
  const { spans, pins, drawn } = shown;
  const tallest = pins[0];
  const { otherToken } = drawn.places;
  return {
    range: timeRange(
      Math.min(drawn.now, ...spans.map((span) => span.from)),
      Math.max(drawn.now, ...spans.map((span) => span.to)),
    ),
    top: highestTop(spans, shown.pieces),
    other:
      otherToken === null || tallest === undefined
        ? null
        : {
            title: `${unitText(otherToken)} ${earnedWord(drawn)}`,
            top: tallest.height,
          },
  };
}

/** What the button of one stake says, under the chart. */
export interface StakeButton {
  /** The stake, told from every other. */
  readonly key: string;
  /** Its name. */
  readonly name: string;
  /** Whether the button adds that the stake is unstaked. */
  readonly ended: boolean;
}

/**
 * Lists what the stakes' buttons say. The buttons are made anew only
 * when this has changed.
 *
 * @param drawn - The stakes of a draw.
 * @returns A button for each stake, in the stakes' order.
 */
export function buttonsOf(drawn: DrawnStakes): Array<StakeButton> {
  return drawn.stakes.map((facts) => ({
    key: keyOf(facts.stake),
    name: facts.name,
    ended: facts.state === "unstaked",
  }));
}

/**
 * Finds a stake of an earlier draw among the stakes of a later one.
 *
 * @param stake - The stake; `undefined` for none.
 * @param drawn - The stakes of the later draw.
 * @returns The stake's place among them; `null` when it is not there.
 */
export function placeOf(
  stake: StakeSpanView | undefined,
  drawn: DrawnStakes,
): number | null {
  if (stake === undefined) {
    return null;
  }
  const key = keyOf(stake);
  const place = drawn.stakes.findIndex((facts) => keyOf(facts.stake) === key);
  return place < 0 ? null : place;
}

/**
 * Builds the timeline of a wallet's stakes, in a figure of its own.
 *
 * @param deps - What the timeline uses from the rest of the page.
 * @returns The timeline.
 * @throws When the page lacks a template the timeline is copied from,
 *   or the charts were not set up first (`setUpCharts` of
 *   `charts.ts`).
 */
export function createStakeTimeline(deps: StakeTimelineDeps): StakeTimeline {
  const { theme, info, marks } = deps;
  const figure = createFigure(deps.host, {
    title: TITLE,
    note: NOTE,
    info: {
      label: "About the Timeline of Your Stakes",
      open: () => {
        deps.help("timeline");
      },
    },
  });
  const under = cloneTemplate("gofurs-timeline-under-template", HTMLDivElement);
  /*- The stakes' buttons with the line over them, and the row of the
      buttons alone. */
  const choices = part(under, "choices", HTMLDivElement);
  const row = part(under, "stakes", HTMLDivElement);
  const detail = createStakeDetail(part(under, "detail", HTMLElement), {
    info,
    marks,
  });
  figure.plot.after(under);

  /*- What the chart shows; nothing before the first draw. */
  let shown: Shown | null = null;
  /*- The place, among the stakes, of the stake pointed at, and of the
      stake shown in full; `null` for none. */
  let pointed: number | null = null;
  let chosen: number | null = null;
  /*- The place of the stake whose button has the focus; `null` when
      none has. Its bar is lit like one that is pointed at. */
  let focused: number | null = null;
  /*- The stakes' buttons, and what they say, as text. Buttons that say
      the same are left alone. */
  let buttons: ReadonlyArray<HTMLButtonElement> = [];
  let listed = "";

  const isLit = (stake: number | undefined): boolean =>
    stake !== undefined &&
    (stake === pointed || stake === chosen || stake === focused);
  const bars = barLayer(theme, (at) => isLit(shown?.pieces[at]?.span), false);
  const headWidth = (at: number): number =>
    isLit(shown?.pins[at]?.span) ? HEAD_LIT : HEAD;
  const pinLook = {
    yAxisID: OTHER_AXIS,
    anchorX: "center",
    borderColor: theme.surface,
    hoverBorderColor: theme.surface,
    backgroundColor: theme.timeline.other,
    hoverBackgroundColor: theme.timeline.other,
  } as const;
  /*- A disc, drawn as a square whose corners are as round as can be:
      it is as wide as a pin's head and so much more. */
  const disc = (more: number): PinSet => ({
    ...pinLook,
    data: [],
    clip: HEAD_LIT + more,
    anchorY: "center",
    width: (context) => headWidth(context.dataIndex) + more,
    height: (context) => headWidth(context.dataIndex) + more,
    borderRadius: (context) => (headWidth(context.dataIndex) + more) / 2,
  });
  /*- A pin's head, and the ring of the surface's color that keeps it
      clear of what it stands over. */
  const heads = disc(0);
  const rings: PinSet = {
    ...disc(2 * RING),
    backgroundColor: theme.surface,
    hoverBackgroundColor: theme.surface,
  };
  /*- A pin's stem: from its head down to the foot of the chart. */
  const stems: PinSet = {
    ...pinLook,
    data: [],
    anchorY: "top",
    width: STEM + 2 * STEM_CLEAR,
    height: (context) => {
      const axis = context.chart.scales[OTHER_AXIS];
      const pin = shown?.pins[context.dataIndex];
      return axis === undefined || pin === undefined
        ? 0
        : Math.max(
            0,
            axis.getPixelForValue(0) - axis.getPixelForValue(pin.height),
          );
    },
    borderWidth: { left: STEM_CLEAR, right: STEM_CLEAR },
  };

  /*- Notes the stake pointed at, and tells whether it is another
      than before: the chart is then to be drawn again. */
  const point = (stake: number | null): boolean => {
    const moved = stake !== pointed;
    pointed = stake;
    figure.canvas.classList.toggle("gofurs-plot-link", stake !== null);
    return moved;
  };
  /*- Shows the stake chosen in full, and marks its button. */
  const showChosen = (): void => {
    const facts = chosen === null ? undefined : shown?.drawn.stakes[chosen];
    buttons.forEach((button, at) => {
      button.setAttribute("aria-pressed", String(at === chosen));
    });
    detail.show(
      shown === null || facts === undefined
        ? null
        : detailOf(facts, shown.drawn, info.tokenText),
    );
  };
  /*- Chooses a stake, or lets go of the one chosen when it is chosen
      again. The chart is then to be drawn again. */
  const choose = (stake: number): void => {
    chosen = stake === chosen ? null : stake;
    showChosen();
  };
  /*- The place, among the stakes, of the stake a mark belongs to. */
  const stakeOf = (
    set: number | undefined,
    at: number | undefined,
  ): number | null => {
    if (shown === null || set === undefined || at === undefined) {
      return null;
    }
    const mark = set < PIN_SETS ? shown.pins[at] : shown.pieces[at];
    return mark?.span ?? null;
  };
  const tipAt = (item: TipItem | undefined): TimelineTip | null => {
    const stake = stakeOf(item?.datasetIndex, item?.dataIndex);
    const facts = stake === null ? undefined : shown?.drawn.stakes[stake];
    if (shown === null || facts === undefined) {
      return null;
    }
    const tip = tipOf(facts, shown.drawn, shown.words);
    return stake === chosen
      ? tip
      : { ...tip, more: [...tip.more, CHOOSE_HINT] };
  };
  /*- Chart.js keeps the mark the pointer is on. After each event it
      has handled, this lights the whole stake of that mark, and puts
      it out once the pointer has left: a move of the pointer, a touch,
      and the last event again after a draw. A click on a mark chooses
      its stake. The chart is drawn again here, after the event, and
      not while Chart.js handles it: only then does the draw write the
      tooltip again, which says how to choose a stake that is not
      chosen. */
  const lighter: Plugin<"matrix"> = {
    id: "gofursLitStake",
    afterEvent: (lit, args) => {
      const hit = lit.getActiveElements()[0];
      const stake = stakeOf(hit?.datasetIndex, hit?.index);
      const moved = point(stake);
      const clicked =
        stake !== null &&
        args.event.type === "click" &&
        args.inChartArea &&
        !args.replay;
      if (clicked) {
        choose(stake);
      }
      if (moved || clicked) {
        lit.update("none");
      }
    },
  };

  const config: ChartConfiguration<"matrix", Array<MatrixDataPoint>> = {
    type: "matrix",
    data: { datasets: [heads, rings, stems, bars.earned, bars.staked] },
    plugins: [lighter],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "nearest", intersect: true },
      layout: { padding: { top: FLAG_ROOM, right: 6 } },
      plugins: {
        annotation: todayMarks(theme, () => shown?.drawn.now ?? null, RINGS),
        tooltip: {
          ...tooltipLook(theme),
          filter: (_item, at) => at === 0,
          callbacks: tipWriter(theme, tipAt),
        },
      },
      scales: timelineAxes(theme, info.tokenText),
    },
  };
  const chart = new Chart<"matrix", Array<MatrixDataPoint>>(
    figure.canvas,
    config,
  );

  /*- Notes the stake whose button has the focus, and lights it. */
  const setFocused = (stake: number | null): void => {
    focused = stake;
    chart.update("none");
  };
  const listButtons = (drawn: DrawnStakes): void => {
    const wanted = buttonsOf(drawn);
    const text = JSON.stringify(wanted);
    if (text === listed) {
      return;
    }
    listed = text;
    /*- A person who stands on a stake's button stays on that stake:
        its button among those made here takes the focus. */
    const stays = focused;
    buttons = wanted.map(({ name, ended }, at) => {
      const button = cloneTemplate(
        "gofurs-timeline-stake-template",
        HTMLButtonElement,
      );
      part(button, "name", HTMLSpanElement).textContent = name;
      /*- The button's own markup says that a stake is unstaked. Every
          other place that names a stake has its state beside it. */
      setVisible(part(button, "ended", HTMLSpanElement), ended);
      button.addEventListener("click", () => {
        choose(at);
        chart.update("none");
      });
      button.addEventListener("focus", () => {
        setFocused(at);
      });
      button.addEventListener("blur", () => {
        /*- A button that was taken off the page says nothing more. */
        if (buttons[at] === button) {
          setFocused(null);
        }
      });
      return button;
    });
    row.replaceChildren(...buttons);
    if (stays !== null) {
      buttons[stays]?.focus();
    }
  };

  setVisible(choices, false);

  return {
    draw: (data) => {
      const before = shown?.drawn.stakes;
      const next = shownOf(data, marks);
      const { stakes } = next.drawn;
      /*- The stake pointed at, the stake chosen and the stake whose
          button has the focus stay so while they are still there. */
      const kept = (place: number | null): number | null =>
        placeOf(
          place === null ? undefined : before?.[place]?.stake,
          next.drawn,
        );
      pointed = kept(pointed);
      chosen = kept(chosen);
      focused = kept(focused);
      shown = next;
      bars.set(barsOf(next));
      for (const set of [heads, rings, stems]) {
        set.data = next.pins.map((pin) => ({ x: pin.at, y: pin.height }));
      }
      if (stakes.length > 0) {
        fitAxes(chart.options.scales, frameOf(next));
      }
      chart.update();
      figure.setNote(noteOf(next.drawn));
      figure.setSummary(summaryOf(next.drawn, next.words));
      figure.setEmpty(stakes.length === 0 ? NO_STAKES : null);
      figure.setLegend(keyItems(next, info.tokenText));
      figure.setTable(tableOf(next.drawn, next.words, info, TITLE));
      listButtons(next.drawn);
      setVisible(choices, stakes.length > 0);
      showChosen();
    },
    say: (message) => {
      figure.setEmpty(message);
      setVisible(choices, false);
      detail.show(null);
      focused = null;
    },
  };
}

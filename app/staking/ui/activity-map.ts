/**
 * The staking activity map of the Stats section: a calendar of
 * squares, one for each day, colored by how many transactions named
 * the stake pool on that day.
 *
 * The map is markup and not a drawing: a table whose columns are weeks
 * and whose rows are the days of the week, copied from the page's
 * templates. So a square is a cell that a keyboard can reach and a
 * screen reader can name, its color is the stylesheet's alone, and a
 * year of squares, which is wider than a small window, scrolls inside the
 * figure. `activity-days.ts` works out which squares there are.
 *
 * The map shows a year at a time: the last twelve months at first, and
 * a row of buttons chooses any calendar year the count reaches. The
 * line above the squares counts the transactions of the days shown.
 *
 * One square at a time takes the Tab key. From it the arrow keys move
 * the focus: up and down by a day, left and right by a week. Home and
 * End go to the first and the last day. The line under the squares
 * tells the day and the count of one square: the one that last took
 * the focus, or the one the pointer last moved onto, whichever came
 * later.
 *
 * @module
 */
import type { PoolActivity } from "../../../lib/staking/history.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import {
  DAY_MS,
  WEEK,
  WEEKDAYS,
  boundsOf,
  dateText,
  dayName,
  spanText,
  spansOf,
  stepText,
  totalText,
  transactionsText,
  viewOf,
  weekdayOf,
  type ActivityView,
  type DaySquare,
  type Span,
} from "./activity-days.ts";
import {
  createFigure,
  legendItem,
  legendLead,
  type TableView,
} from "./chart-figure.ts";
import { bothTimes, countText } from "./format.ts";

/** What the activity map uses from the rest of the page. */
export interface ActivityMapDeps {
  /** Where the map's figure goes. */
  readonly host: Element;
  /** Opens the help topic of a key. */
  readonly help: (key: string) => void;
}

/** The staking activity map. */
export interface ActivityMap {
  /**
   * Shows the days of a read; `null` while the server has not read the
   * pool's history.
   */
  readonly draw: (activity: PoolActivity | null) => void;
  /** Says, in the map's place, why there is no map yet. */
  readonly say: (message: string) => void;
}

/** The figure's title. */
const TITLE = "Staking Activity Map";

/** The key of the help topic the figure's circled "i" opens. */
const HELP_KEY = "chart-activity";

/** The sentences under the title that hold for every read. */
const NOTE =
  "One square for each day, in UTC. A lighter square had more " +
  "transactions with the stake pool: stakes, claims and unstakes " +
  "together.";

/** What stands in the map's place while the history is not read. */
const NOT_READ =
  "The pool's history is not read yet. The app keeps asking for it, and " +
  "the map appears here by itself.";

/** What the line under the squares says while it tells of no day. */
const HINT =
  "Point at a square to see its day and its count. With a keyboard, " +
  "the arrow keys move from square to square.";

/** The days of the week whose rows are named: every second one. */
const NAMED: ReadonlyArray<number> = [1, 3, 5];

/** The fewest weeks a month's name has room over. */
const NAME_WEEKS = 2;

/** How many days each arrow key moves the focus. */
const MOVES: ReadonlyMap<string, number> = new Map([
  ["ArrowLeft", -WEEK],
  ["ArrowRight", WEEK],
  ["ArrowUp", -1],
  ["ArrowDown", 1],
]);

/**
 * Finds the day a key moves the focus to.
 *
 * @param key - The key that was pressed.
 * @param from - The day that has the focus.
 * @param first - The first day that has a square.
 * @param last - The last day that has a square.
 * @returns The day, which is `from` itself where the key would leave
 *   the squares; `null` when the key is not one of the map's.
 */
function landing(
  key: string,
  from: number,
  first: number,
  last: number,
): number | null {
  if (key === "Home") {
    return first;
  }
  if (key === "End") {
    return last;
  }
  const by = MOVES.get(key);
  if (by === undefined) {
    return null;
  }
  return from + by < first || from + by > last ? from : from + by;
}

/**
 * Builds the row of the months' names.
 *
 * @param view - What the map shows.
 * @returns The row's cells. The first stands over the names of the
 *   days of the week.
 */
function monthCells(view: ActivityView): Array<Element> {
  const cell = (): HTMLTableCellElement =>
    cloneTemplate("gofurs-activity-month-template", HTMLTableCellElement);
  const corner = cell();
  corner.classList.add("gofurs-activity-weekday");
  return [
    corner,
    ...view.months.map((run) => {
      const name = cell();
      name.colSpan = run.weeks;
      name.textContent = run.weeks >= NAME_WEEKS ? run.name : "";
      return name;
    }),
  ];
}

/**
 * Builds the row of one day of the week. A day outside the count has
 * a place in its week, as wide as a square's, and no square.
 *
 * @param weekday - The day of the week, from 0 for Sunday.
 * @param view - What the map shows.
 * @param dayCell - Builds the cell of a day that has a square.
 * @returns The row, not yet in the page.
 */
function weekdayRow(
  weekday: number,
  view: ActivityView,
  dayCell: (square: DaySquare) => Element,
): Element {
  const row = cloneTemplate(
    "gofurs-activity-week-template",
    HTMLTableRowElement,
  );
  part(row, "name", HTMLTableCellElement).textContent = NAMED.includes(weekday)
    ? (WEEKDAYS[weekday] ?? "").slice(0, 3)
    : "";
  for (const week of view.weeks) {
    const square = week[weekday] ?? null;
    row.append(
      square === null
        ? cloneTemplate("gofurs-activity-gap-template", HTMLTableCellElement)
        : dayCell(square),
    );
  }
  return row;
}

/**
 * Writes the figure's note for a read.
 *
 * @param activity - The pool's transactions by day.
 * @returns What the squares are, where the count starts, and when it
 *   was last brought up to date.
 */
function noteOf(activity: PoolActivity): string {
  const read = bothTimes(activity.readAt);
  if (!activity.complete) {
    return (
      `${NOTE} The pool's earlier history is not read yet, so the map ` +
      `starts on ${activity.from}. Counted up to ${read}.`
    );
  }
  return activity.days.length === 0
    ? `${NOTE} Counted up to ${read}.`
    : `${NOTE} The count runs from ${activity.from}, the day of the ` +
        `pool's first transaction, to ${read}.`;
}

/**
 * Builds the map's key: each color, with the counts it stands for.
 *
 * @param bounds - The least count of each step.
 * @returns The legend's items.
 */
function legendOf(bounds: ReadonlyArray<number>): Array<Element> {
  const swatch = (step: number): ReadonlyArray<string> => [
    "gofurs-legend-swatch-activity",
    `gofurs-activity-step-${step}`,
  ];
  return [
    legendLead("Transactions in a Day:"),
    legendItem(swatch(0), "None"),
    ...bounds.map((_least, at) =>
      legendItem(swatch(at + 1), stepText(at + 1, bounds)),
    ),
  ];
}

/**
 * Lists the days that had a transaction as a table.
 *
 * @param view - What the map shows.
 * @param span - The span it shows.
 * @returns The table: a row for each such day, the oldest first.
 */
function tableOf(view: ActivityView, span: Span): TableView {
  return {
    caption: `The days that had a transaction ${spanText(span)}, in UTC`,
    columns: [
      { heading: "Day", numeric: false },
      { heading: "Day of the Week", numeric: false },
      { heading: "Transactions", numeric: true },
    ],
    rows: view.active.map((day) => ({
      cells: [
        dayName(day.at),
        WEEKDAYS[weekdayOf(day.at)] ?? "",
        countText(day.transactions),
      ],
      marked: false,
    })),
  };
}

/**
 * Builds the staking activity map, in a figure of its own.
 *
 * @param deps - What the map uses from the rest of the page.
 * @returns The map.
 * @throws When the page lacks one of the templates the map is copied
 *   from.
 */
export function createActivityMap(deps: ActivityMapDeps): ActivityMap {
  const figure = createFigure(deps.host, {
    title: TITLE,
    note: NOTE,
    info: {
      label: "About the Staking Activity Map",
      open: () => deps.help(HELP_KEY),
    },
  });
  const body = cloneTemplate("gofurs-activity-template", HTMLDivElement);
  const ranges = part(body, "ranges", HTMLDivElement);
  const total = part(body, "total", HTMLParagraphElement);
  const scroll = part(body, "squares", HTMLDivElement);
  const grid = part(body, "grid", HTMLTableElement);
  const months = part(body, "months", HTMLTableRowElement);
  const days = part(body, "days", HTMLTableSectionElement);
  const count = part(body, "count", HTMLSpanElement);
  const when = part(body, "when", HTMLSpanElement);
  const more = part(body, "more", HTMLSpanElement);
  figure.root.classList.add("gofurs-figure-wide");
  figure.plot.classList.add("gofurs-plot-activity");
  figure.setBody(body);

  /*- The days of the latest read; none yet. */
  let activity: PoolActivity | null = null;
  /*- What the map shows, and the buttons that choose it. */
  let span: Span = "recent";
  let buttons = new Map<Span, HTMLButtonElement>();
  let listed = "";
  /*- The squares in the page: each day's cell, and each cell's day. */
  let cells = new Map<number, HTMLTableCellElement>();
  let squares = new Map<Element, DaySquare>();
  /*- What the squares were last built from, as text, and what they
      show. Squares whose text is the same are left alone. */
  let built = "";
  let view: ActivityView | null = null;
  /*- The day whose square takes the Tab key. */
  let current: number | null = null;
  /*- Whether a square has the focus, and which square is pointed at. */
  let held = false;
  let pointed: DaySquare | null = null;
  /*- The cell the line under the squares tells of. */
  let told: Element | null = null;

  const tell = (square: DaySquare | null): void => {
    told?.classList.remove("gofurs-activity-told");
    told = square === null ? null : (cells.get(square.at) ?? null);
    told?.classList.add("gofurs-activity-told");
    count.textContent =
      square === null ? "" : transactionsText(square.transactions);
    when.textContent = square === null ? "" : `on ${dateText(square.at)}`;
    more.textContent =
      square === null
        ? HINT
        : `A day in UTC. It began at ${bothTimes(square.at * DAY_MS)}.`;
  };
  const squareOf = (target: EventTarget | null): DaySquare | undefined => {
    const cell = target instanceof Element ? target.closest("td") : null;
    return cell === null ? undefined : squares.get(cell);
  };
  const focused = (): DaySquare | null => {
    const cell = held && current !== null ? cells.get(current) : undefined;
    return cell === undefined ? null : (squares.get(cell) ?? null);
  };
  const setCurrent = (at: number): void => {
    if (current !== null) {
      cells.get(current)?.setAttribute("tabindex", "-1");
    }
    current = at;
    cells.get(at)?.setAttribute("tabindex", "0");
  };

  /*- Builds the squares of a view. The square that took the Tab key
      takes it again if its day is still shown. Otherwise the key goes
      to the day the squares start at: the latest of the last twelve
      months, or the first of a calendar year. */
  const build = (next: ActivityView): void => {
    const had = held;
    const keep = current;
    const start = span === "recent" ? next.last : next.first;
    cells = new Map();
    squares = new Map();
    pointed = null;
    current = null;
    held = false;
    const dayCell = (square: DaySquare): Element => {
      const cell = cloneTemplate(
        "gofurs-activity-day-template",
        HTMLTableCellElement,
      );
      cell.setAttribute(
        "aria-label",
        `${dateText(square.at)}: ${transactionsText(square.transactions)}`,
      );
      part(cell, "square", HTMLSpanElement).classList.add(
        `gofurs-activity-step-${square.step}`,
      );
      cells.set(square.at, cell);
      squares.set(cell, square);
      return cell;
    };
    months.replaceChildren(...monthCells(next));
    days.replaceChildren(
      ...WEEKDAYS.map((_name, weekday) => weekdayRow(weekday, next, dayCell)),
    );
    tell(null);
    const first = keep !== null && cells.has(keep) ? keep : start;
    if (first !== null) {
      setCurrent(first);
      if (had) {
        cells.get(first)?.focus();
      }
    }
  };

  /*- Shows the days of a read. `moved` is set when the person chose
      another span: the squares then start where the span reads from. */
  const render = (shown: PoolActivity, moved: boolean): void => {
    const spans = spansOf(shown);
    if (!spans.includes(span)) {
      span = "recent";
    }
    const names = spans.join(" ");
    if (names !== listed) {
      listed = names;
      buttons = new Map(spans.map((value) => [value, rangeButton(value)]));
      ranges.replaceChildren(...buttons.values());
    }
    for (const [value, button] of buttons) {
      button.setAttribute("aria-pressed", String(value === span));
    }
    const bounds = boundsOf(shown);
    const next = viewOf(shown, span, bounds);
    const text = JSON.stringify([span, next]);
    if (text !== built) {
      const first = built === "";
      built = text;
      view = next;
      build(next);
      if (first || moved) {
        /*- The last twelve months start at their end, where the latest
            days are. A calendar year starts at its January. */
        scroll.scrollLeft = span === "recent" ? scroll.scrollWidth : 0;
      }
    }
    total.textContent = totalText(next, span);
    grid.setAttribute(
      "aria-label",
      `Transactions with the stake pool, day by day, ${spanText(span)}. ` +
        `The arrow keys move from day to day.`,
    );
    figure.setNote(noteOf(shown));
    figure.setLegend(legendOf(bounds));
    figure.setTable(tableOf(next, span));
  };

  const rangeButton = (value: Span): HTMLButtonElement => {
    const button = cloneTemplate(
      "gofurs-activity-range-template",
      HTMLButtonElement,
    );
    button.textContent = value === "recent" ? "Last 12 Months" : String(value);
    button.addEventListener("click", () => {
      if (activity !== null && value !== span) {
        span = value;
        render(activity, true);
      }
    });
    return button;
  };

  grid.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const first = view?.first ?? null;
    const last = view?.last ?? null;
    if (current === null || first === null || last === null) {
      return;
    }
    const to = landing(event.key, current, first, last);
    if (to === null) {
      return;
    }
    /*- The key is the map's own, so it scrolls nothing. */
    event.preventDefault();
    setCurrent(to);
    cells.get(to)?.focus();
  });
  grid.addEventListener("focusin", (event) => {
    const square = squareOf(event.target);
    if (square !== undefined) {
      held = true;
      setCurrent(square.at);
      tell(square);
    }
  });
  grid.addEventListener("focusout", () => {
    held = false;
    tell(pointed);
  });
  /*- Only a pointer that moves chooses a square. When the squares
      scroll under a pointer that rests, as a key press can make them,
      the line goes on telling of the square that has the focus. */
  grid.addEventListener("pointermove", (event) => {
    const square = squareOf(event.target);
    if (square !== undefined && square !== pointed) {
      pointed = square;
      tell(square);
    }
  });
  grid.addEventListener("pointerleave", () => {
    pointed = null;
    tell(focused());
  });
  /*- A tap or a click gives the square the focus, in every browser, so
      the line under the squares goes on telling of it. */
  grid.addEventListener("click", (event) => {
    const square = squareOf(event.target);
    if (square !== undefined) {
      cells.get(square.at)?.focus();
    }
  });
  tell(null);

  return {
    draw: (next) => {
      activity = next;
      if (next === null) {
        figure.setEmpty(NOT_READ);
        return;
      }
      figure.setEmpty(null);
      render(next, false);
    },
    say: (message) => {
      figure.setEmpty(message);
    },
  };
}

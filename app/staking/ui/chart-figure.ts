/**
 * A figure of the Stats section: a chart with its title, its note, its
 * legend, and a table that holds the same figures.
 *
 * Each figure is a copy of the page's `gofurs-chart-template`. The
 * chart is drawn on the figure's canvas, which a screen reader meets as
 * one image. So the figure says the chart's main finding in words, as
 * the image's label, and gives every figure again in a table a person
 * can open. A chart with nothing to draw says so in its place, and
 * then shows no legend and no table.
 *
 * One figure is not drawn: the staking activity map is markup
 * (`activity-map.ts`). It takes the canvas's place, and the rest of
 * the figure serves it as it serves a chart.
 *
 * A table is described by its text alone ({@link TableView}), and its
 * rows are copies of the page's own templates. The table is built
 * again only when its text changes. So a person reading it keeps their
 * place while the figures are read again.
 *
 * @module
 */
import { setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { sizeMark } from "./size-mark.ts";

/** A cell that links to a wallet on the block explorer. */
export interface LinkCell {
  /** What stands before the link: a wallet's name, or nothing. */
  readonly lead: string;
  /** The link's text. */
  readonly text: string;
  /** Where the link leads. */
  readonly href: string;
  /** The wallet's whole address: shown when the link is pointed at. */
  readonly title: string;
}

/** A cell that holds a Sea Creature size. */
export interface SizeCell {
  /** The size, as the server names it. */
  readonly size: string;
}

/** What a cell of a table holds: text, a link, or a size. */
export type Cell = string | LinkCell | SizeCell;

/** A column of a table. */
export interface Column {
  /** The column's heading. */
  readonly heading: string;
  /** Whether it holds numbers, which line up from their end. */
  readonly numeric: boolean;
  /**
   * Whether it holds values in US dollars, which have a color of their
   * own. A column that does not say so holds none.
   */
  readonly usd?: boolean;
}

/** A row of a table. */
export interface Row {
  /** A cell for each column. The first is the row's heading. */
  readonly cells: ReadonlyArray<Cell>;
  /** Whether to mark the row, as the row of a wallet searched for. */
  readonly marked: boolean;
}

/** A chart's figures, as a table. */
export interface TableView {
  /** What the table holds, in a few words. */
  readonly caption: string;
  /** The columns. */
  readonly columns: ReadonlyArray<Column>;
  /** The rows. */
  readonly rows: ReadonlyArray<Row>;
}

/** A figure's circled "i". */
export interface FigureInfo {
  /** What a screen reader says for the button. */
  readonly label: string;
  /** Opens the help topic that explains the figure. */
  readonly open: () => void;
}

/** What a figure is made with. */
export interface FigureSpec {
  /** The figure's title. */
  readonly title: string;
  /** A sentence on what the chart shows. */
  readonly note: string;
  /** The figure's circled "i"; `null` for a figure without one. */
  readonly info: FigureInfo | null;
}

/** A figure, in the page. */
export interface Figure {
  /** The whole figure. */
  readonly root: HTMLElement;
  /** The box the chart is drawn in: its size is the chart's. */
  readonly plot: HTMLDivElement;
  /** What the chart is drawn on. */
  readonly canvas: HTMLCanvasElement;
  /**
   * Puts markup in the canvas's place, for a figure that is made of
   * markup and not drawn. The canvas is then no part of the page.
   */
  readonly setBody: (body: Element) => void;
  /** Sets the figure's title. */
  readonly setTitle: (title: string) => void;
  /** Sets the sentence under the title. */
  readonly setNote: (note: string) => void;
  /** Sets the chart's main finding in words: the image's label. */
  readonly setSummary: (summary: string) => void;
  /**
   * Says, in the chart's place, why there is no chart; `null` shows
   * the chart. The legend and the table view show only with a chart.
   */
  readonly setEmpty: (message: string | null) => void;
  /** Replaces the legend's items; none hides the legend. */
  readonly setLegend: (items: ReadonlyArray<Element>) => void;
  /** Fills the table. */
  readonly setTable: (table: TableView) => void;
}

/**
 * Builds a cell's content.
 *
 * @param cell - What the cell holds.
 * @returns Text as it is, a size with its symbol, or a link to the
 *   explorer after the words that lead to it.
 */
function cellContent(cell: Cell): Array<string | Element> {
  if (typeof cell === "string") {
    return [cell];
  }
  if ("size" in cell) {
    return [sizeMark(cell.size)];
  }
  const link = cloneTemplate("gofurs-holder-link-template", HTMLAnchorElement);
  link.href = cell.href;
  link.title = cell.title;
  link.textContent = cell.text;
  return cell.lead === "" ? [link] : [`${cell.lead} `, link];
}

/**
 * Builds a table's row of headings.
 *
 * @param columns - The columns.
 * @returns A heading for each column.
 */
function headCells(columns: ReadonlyArray<Column>): Array<Element> {
  return columns.map((column) => {
    const cell = cloneTemplate(
      "gofurs-table-head-template",
      HTMLTableCellElement,
    );
    part(cell, "text", HTMLSpanElement).textContent = column.heading;
    cell.classList.toggle("gofurs-number", column.numeric);
    return cell;
  });
}

/**
 * Builds one row of a table.
 *
 * @param row - The row.
 * @param columns - The table's columns.
 * @returns The row, not yet in the page.
 */
function bodyRow(row: Row, columns: ReadonlyArray<Column>): Element {
  const line = cloneTemplate("gofurs-table-row-template", HTMLTableRowElement);
  const [name, ...others] = row.cells;
  if (name !== undefined) {
    part(line, "name", HTMLTableCellElement).replaceChildren(
      ...cellContent(name),
    );
  }
  others.forEach((cell, at) => {
    const box = cloneTemplate(
      "gofurs-table-cell-template",
      HTMLTableCellElement,
    );
    box.replaceChildren(...cellContent(cell));
    const column = columns[at + 1];
    box.classList.toggle("gofurs-number", column?.numeric === true);
    box.classList.toggle("gofurs-usd", column?.usd === true);
    line.append(box);
  });
  if (row.marked) {
    line.dataset["found"] = "true";
  }
  return line;
}

/**
 * Builds an item of a legend: a swatch, and what it stands for.
 *
 * @param swatch - The classes that shape and color the swatch.
 * @param label - What the swatch stands for.
 * @returns The item, not yet in the page.
 */
export function legendItem(
  swatch: ReadonlyArray<string>,
  label: string,
): Element {
  const item = cloneTemplate("gofurs-legend-template", HTMLSpanElement);
  part(item, "swatch", HTMLSpanElement).classList.add(...swatch);
  part(item, "label", HTMLSpanElement).textContent = label;
  return item;
}

/**
 * Builds the words a legend starts with: what its swatches measure.
 *
 * @param text - The words.
 * @returns The item, not yet in the page.
 */
export function legendLead(text: string): Element {
  const item = cloneTemplate("gofurs-legend-template", HTMLSpanElement);
  part(item, "swatch", HTMLSpanElement).remove();
  part(item, "label", HTMLSpanElement).textContent = text;
  return item;
}

/**
 * Builds the item of a legend that explains a color scale: what the
 * darkest color stands for, the colors, and what the lightest stands
 * for. A screen reader says the one sentence instead.
 *
 * @param swatch - The class that draws the colors.
 * @param low - What the darkest color stands for.
 * @param high - What the lightest color stands for.
 * @param sentence - The whole scale, in one sentence.
 * @returns The item, not yet in the page.
 */
export function scaleItem(
  swatch: string,
  low: string,
  high: string,
  sentence: string,
): Element {
  const item = cloneTemplate("gofurs-scale-template", HTMLSpanElement);
  item.setAttribute("aria-label", sentence);
  part(item, "low", HTMLSpanElement).textContent = low;
  part(item, "swatch", HTMLSpanElement).classList.add(swatch);
  part(item, "high", HTMLSpanElement).textContent = high;
  return item;
}

/**
 * Builds a figure, and puts it at the end of its place in the page.
 *
 * @param host - Where the figure goes.
 * @param spec - The figure's title, its note and its circled "i".
 * @returns The figure.
 * @throws When the page's template lacks a part the figure fills.
 */
export function createFigure(host: Element, spec: FigureSpec): Figure {
  const root = cloneTemplate("gofurs-chart-template", HTMLElement);
  const title = part(root, "title", HTMLHeadingElement);
  const note = part(root, "note", HTMLParagraphElement);
  const legend = part(root, "legend", HTMLDivElement);
  const plot = part(root, "plot", HTMLDivElement);
  const canvas = part(root, "canvas", HTMLCanvasElement);
  const empty = part(root, "empty", HTMLParagraphElement);
  const table = part(root, "table", HTMLDetailsElement);
  const scroll = part(root, "scroll", HTMLElement);
  const caption = part(root, "caption", HTMLTableCaptionElement);
  const head = part(root, "head", HTMLTableRowElement);
  const rows = part(root, "rows", HTMLTableSectionElement);
  const info = part(root, "info", HTMLButtonElement);
  /*- The table as it was last filled, as text. A table whose text is
      the same is left alone. */
  let filled = "";
  /*- The markup that stands in the canvas's place; none for a chart. */
  let body: Element | null = null;
  /*- Whether words stand in the chart's place, and whether the legend
      has items. The legend and the table go with a chart: while there
      is none, there is nothing for them to explain or to list. */
  let lacking = false;
  let keyed = false;
  const showParts = (): void => {
    setVisible(legend, keyed && !lacking);
    setVisible(table, !lacking);
  };

  const setTitle = (text: string): void => {
    title.textContent = text;
    scroll.setAttribute("aria-label", `Table: ${text}`);
  };

  if (spec.info === null) {
    info.remove();
  } else {
    info.setAttribute("aria-label", spec.info.label);
    info.addEventListener("click", spec.info.open);
  }
  setTitle(spec.title);
  note.textContent = spec.note;
  canvas.setAttribute("aria-label", spec.title);
  host.append(root);

  return {
    root,
    plot,
    canvas,
    setBody: (markup) => {
      (body ?? canvas).replaceWith(markup);
      body = markup;
    },
    setTitle,
    setNote: (text) => {
      note.textContent = text;
    },
    setSummary: (summary) => {
      canvas.setAttribute("aria-label", summary);
    },
    setEmpty: (message) => {
      empty.textContent = message ?? "";
      setVisible(empty, message !== null);
      /*- The message stands for the chart, so a screen reader is told
          the one and not the other. Markup in the chart's place is
          taken away whole, so that no key reaches it either. */
      if (body !== null) {
        setVisible(body, message === null);
      } else if (message === null) {
        canvas.removeAttribute("aria-hidden");
      } else {
        canvas.setAttribute("aria-hidden", "true");
      }
      lacking = message !== null;
      showParts();
    },
    setLegend: (items) => {
      legend.replaceChildren(...items);
      keyed = items.length > 0;
      showParts();
    },
    setTable: (table) => {
      const text = JSON.stringify(table);
      if (text === filled) {
        return;
      }
      filled = text;
      caption.textContent = table.caption;
      head.replaceChildren(...headCells(table.columns));
      rows.replaceChildren(
        ...table.rows.map((row) => bodyRow(row, table.columns)),
      );
    },
  };
}

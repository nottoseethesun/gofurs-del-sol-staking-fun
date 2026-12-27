/**
 * A list whose rows a person ranks. They drag a row up or down by its
 * grip, or press the buttons that move it by one place.
 *
 * - **The other rows stay where they are during a drag.** The dragged
 *   row is lifted and follows the pointer, and a line shows where it
 *   would land. The order changes once, when the row is let go.
 * - **One pointer drags.** A second finger neither starts a drag of its
 *   own nor ends the one under way.
 * - **A drag can be given up.** Escape does so, and so does whatever
 *   takes the pointer away, such as another window. The row then goes
 *   back, nothing has changed, and the caller is told, so that it can
 *   say so.
 * - **The list scrolls by itself** while the pointer is near its upper
 *   or lower edge, so that every place can be reached on a small screen.
 * - **The buttons do what a drag does**, for the keyboard, for a screen
 *   reader and for anyone who would rather press. One that can do
 *   nothing says so (`aria-disabled`), and keeps the focus.
 * - **A row glides to its new place**, unless the person asked their
 *   system for less motion.
 *
 * The rows are the caller's. Each is an `li` with three parts: `grip`,
 * which takes the pointer, and the buttons `up` and `down`. The caller
 * says which rows the list shows, in which order, and is told when the
 * person has moved one. Rows it brings during a drag wait until the
 * drag is over.
 *
 * The arithmetic is in `rank-geometry.ts`. The stylesheet draws the rows
 * and the line, by the classes and the two custom properties below.
 *
 * @module
 */
import {
  landingLine,
  landingPlace,
  scrollSpeed,
  shiftWithin,
  type RowBox,
} from "./rank-geometry.ts";
import { part } from "./template.ts";

/** What a list is made from. */
export interface RankListDeps {
  /** The list. */
  readonly list: HTMLOListElement;
  /** What scrolls when the list is longer than its place. */
  readonly scroller: HTMLElement;
  /** Told once the person has moved a row, with the rows in order. */
  readonly moved: (
    row: HTMLLIElement,
    rows: ReadonlyArray<HTMLLIElement>,
  ) => void;
  /** Told once a drag was given up, or its pointer was taken away. */
  readonly givenUp: () => void;
}

/** A list whose rows a person ranks. */
export interface RankList {
  /**
   * Shows rows, in an order. A row that stands where it belongs is not
   * touched, and one that moves keeps what is in it.
   */
  readonly show: (rows: ReadonlyArray<HTMLLIElement>) => void;
  /** Lets the person move the rows, or keeps them from it. */
  readonly allow: (isAllowed: boolean) => void;
  /** Ends a drag with nothing changed, as when a dialog closes. */
  readonly letGo: () => void;
}

/** A drag under way. */
interface Drag {
  readonly row: HTMLLIElement;
  readonly grip: HTMLElement;
  /** The pointer that drags. */
  readonly pointer: number;
  /** The height in the list at which it took the row. */
  readonly from: number;
  /** The pointer's height in the window now. */
  y: number;
  /** Whether the pointer has moved since. */
  hasMoved: boolean;
  /** Where the row would land. */
  place: number;
  /** The frame in which the list may scroll next, and when the last was. */
  frame: number;
  at: number;
  /** What there is to scroll, while it is less than a pixel. */
  due: number;
  /** Ends what listens for the pointer and the keyboard. */
  readonly listening: AbortController;
}

/** A list that can move a row without taking it out of the page. */
interface MovingList extends HTMLOListElement {
  moveBefore: (row: Node, before: Node | null) => void;
}

/** The class of the row that is dragged. */
const LIFTED = "gofurs-rank-lifted";

/** The class of the list while it shows where the row would land. */
const MARKED = "gofurs-rank-marked";

/** The class of the page while a row is dragged. */
const DRAGGING = "gofurs-dragging";

/** How far the dragged row has moved. */
const SHIFT = "--gofurs-rank-shift";

/** Where in the list the line stands. */
const LINE = "--gofurs-rank-line";

/** How long a row glides to its new place, in ms. */
const GLIDE_MS = 200;

/** The longest time one frame scrolls for, in ms. */
const LONGEST_FRAME_MS = 50;

/**
 * Whether the browser can move a row without taking it out of the page,
 * and so leaves the focus in it.
 *
 * @param list - The list.
 * @returns `true` when it can.
 */
function canMoveRows(list: HTMLOListElement): list is MovingList {
  return "moveBefore" in list;
}

/**
 * Where a row stands in its list, however far a drag or a glide shows it
 * from there.
 *
 * @param row - The row.
 * @returns Its place in the layout.
 */
function boxOf(row: HTMLElement): RowBox {
  return { top: row.offsetTop, height: row.offsetHeight };
}

/**
 * Finds the part of a row in which something happened.
 *
 * @param event - What happened.
 * @param names - The parts that count.
 * @returns The part and its row; `null` when it was in none of them.
 */
function partHit(
  event: Event,
  names: ReadonlyArray<string>,
): { readonly part: HTMLElement; readonly row: HTMLLIElement } | null {
  const hit =
    event.target instanceof Element
      ? event.target.closest(
          names.map((name) => `[data-part="${name}"]`).join(","),
        )
      : null;
  const row = hit?.closest("li") ?? null;
  return hit instanceof HTMLElement && row !== null ? { part: hit, row } : null;
}

/**
 * Has the click that a release makes press nothing: it ends a drag. In
 * some browsers it would count as a press beside the dialog that the
 * list is in, and close it.
 */
function dropNextClick(): void {
  const listening = new AbortController();
  document.addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, signal: listening.signal },
  );
  /*- The browser makes that click before it runs another timer. */
  window.setTimeout(() => {
    listening.abort();
  }, 0);
}

/**
 * Builds a list whose rows a person ranks.
 *
 * @param deps - The list, and who is told of a move.
 * @returns The list, with the rows it has in the page's markup.
 */
export function createRankList(deps: RankListDeps): RankList {
  const { list, scroller } = deps;
  let drag: Drag | null = null;
  let isAllowed = true;
  /*- The rows the caller brought during a drag. */
  let waiting: ReadonlyArray<HTMLLIElement> | null = null;
  /*- The glides under way. */
  const glides = new WeakMap<Element, Animation>();

  const rowsNow = (): ReadonlyArray<HTMLLIElement> =>
    [...list.children].filter((row) => row instanceof HTMLLIElement);

  /** Says which buttons can do nothing now. */
  const markButtons = (): void => {
    const rows = rowsNow();
    for (const [at, row] of rows.entries()) {
      const ends = { up: at === 0, down: at === rows.length - 1 };
      for (const [name, isEnd] of Object.entries(ends)) {
        part(row, name, HTMLButtonElement).setAttribute(
          "aria-disabled",
          String(!isAllowed || isEnd),
        );
      }
    }
  };

  /** Puts a row above another, or at the end. The focus stays in it. */
  const put = (row: HTMLLIElement, before: Element | null): void => {
    const had = document.activeElement;
    if (row.parentElement === list && canMoveRows(list)) {
      list.moveBefore(row, before);
      return;
    }
    list.insertBefore(row, before);
    /*- Safari knows this property by its older name alone. */
    part(row, "grip", HTMLElement).style.setProperty(
      "-webkit-user-select",
      "none",
    );
    if (had instanceof HTMLElement && row.contains(had)) {
      had.focus({ preventScroll: true });
    }
  };

  /**
   * Changes the order, and has each row glide from where it was seen to
   * where it now stands.
   *
   * @param change - Changes the order.
   * @param moved - The row the person moved: it is kept in view, and
   *   glides above the others.
   */
  const glide = (change: () => void, moved: HTMLLIElement | null): void => {
    const seen = new Map(
      rowsNow().map((row) => [row, row.getBoundingClientRect().top]),
    );
    change();
    const rows = rowsNow();
    for (const row of rows) {
      glides.get(row)?.cancel();
    }
    markButtons();
    moved?.scrollIntoView({ block: "nearest" });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const steps = rows.map((row) => {
      const { top } = row.getBoundingClientRect();
      return { row, from: (seen.get(row) ?? top) - top };
    });
    for (const { row, from } of steps) {
      if (from !== 0) {
        const above = row === moved ? "1" : "0";
        glides.set(
          row,
          row.animate(
            { translate: [`0 ${from}px`, "0 0"], zIndex: [above, above] },
            { duration: GLIDE_MS, easing: "ease-out" },
          ),
        );
      }
    }
  };

  const show = (rows: ReadonlyArray<HTMLLIElement>): void => {
    if (drag !== null) {
      waiting = rows;
      return;
    }
    waiting = null;
    const now = rowsNow();
    if (
      now.length === rows.length &&
      now.every((row, at) => row === rows[at])
    ) {
      return;
    }
    glide(() => {
      for (const row of now) {
        if (!rows.includes(row)) {
          row.remove();
        }
      }
      for (const [at, row] of rows.entries()) {
        const standing = list.children[at] ?? null;
        if (standing !== row) {
          put(row, standing);
        }
      }
    }, null);
  };

  /** Moves a row to a place among the others, and tells the caller. */
  const moveTo = (row: HTMLLIElement, place: number): void => {
    const others = rowsNow().filter((other) => other !== row);
    glide(() => {
      endDrag();
      put(row, others[place] ?? null);
    }, row);
    /*- What waited is older than the move. */
    waiting = null;
    deps.moved(row, rowsNow());
  };

  /** The pointer's height in the list. */
  const heightIn = (y: number): number =>
    y - list.getBoundingClientRect().top - list.clientTop;

  /** Shows the row under the pointer, and where it would land. */
  const follow = (): void => {
    if (drag === null) {
      return;
    }
    const { row } = drag;
    const rows = rowsNow();
    const others = rows.filter((other) => other !== row).map(boxOf);
    const pointer = heightIn(drag.y);
    drag.place = landingPlace(others, pointer);
    list.classList.toggle(MARKED, drag.place !== rows.indexOf(row));
    list.style.setProperty(LINE, `${landingLine(others, drag.place)}px`);
    row.style.setProperty(
      SHIFT,
      `${shiftWithin(pointer - drag.from, boxOf(row), list.clientHeight)}px`,
    );
  };

  /** Scrolls a little, frame by frame, while the pointer is at an edge. */
  const scroll = (now: number): void => {
    if (drag === null) {
      return;
    }
    const view = scroller.getBoundingClientRect();
    const zone = Math.min(drag.row.offsetHeight, view.height / 3);
    const passed = Math.min(Math.max(now - drag.at, 0), LONGEST_FRAME_MS);
    drag.at = now;
    /*- A press alone scrolls nothing, wherever the row stands. */
    if (drag.hasMoved) {
      drag.due += scrollSpeed(drag.y, view, zone) * passed;
    }
    const whole = Math.trunc(drag.due);
    if (whole !== 0) {
      drag.due -= whole;
      scroller.scrollTop += whole;
      follow();
    }
    drag.frame = window.requestAnimationFrame(scroll);
  };

  /** Ends the drag, and leaves no trace of it. */
  const endDrag = (): void => {
    if (drag === null) {
      return;
    }
    const { row, grip, pointer, frame, listening } = drag;
    drag = null;
    listening.abort();
    window.cancelAnimationFrame(frame);
    if (grip.hasPointerCapture(pointer)) {
      grip.releasePointerCapture(pointer);
    }
    document.documentElement.classList.remove(DRAGGING);
    list.classList.remove(MARKED);
    list.style.removeProperty(LINE);
    row.classList.remove(LIFTED);
    row.style.removeProperty(SHIFT);
  };

  const letGo = (): void => {
    if (drag === null) {
      return;
    }
    glide(endDrag, drag.row);
    if (waiting !== null) {
      show(waiting);
    }
  };

  const drop = (): void => {
    follow();
    dropNextClick();
    if (drag !== null && drag.place !== rowsNow().indexOf(drag.row)) {
      moveTo(drag.row, drag.place);
    } else {
      letGo();
    }
  };

  /** Listens for what moves the drag on, until it ends. */
  const listen = (pointer: number, signal: AbortSignal): void => {
    const on = (
      type:
        "lostpointercapture" | "pointercancel" | "pointermove" | "pointerup",
      act: (event: PointerEvent) => void,
    ): void => {
      document.addEventListener(
        type,
        (event) => {
          if (event.pointerId === pointer) {
            act(event);
          }
        },
        { signal },
      );
    };
    on("pointermove", (event) => {
      if (drag !== null) {
        drag.hasMoved = drag.hasMoved || event.clientY !== drag.y;
        drag.y = event.clientY;
        follow();
      }
    });
    on("pointerup", (event) => {
      if (drag !== null) {
        drag.y = event.clientY;
        drop();
      }
    });
    const giveUp = (): void => {
      letGo();
      deps.givenUp();
    };
    on("pointercancel", giveUp);
    on("lostpointercapture", giveUp);
    scroller.addEventListener("scroll", follow, { signal });
    /*- Caught on its way down, so that Escape ends the drag and leaves
        the dialog open. */
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          giveUp();
        }
      },
      { capture: true, signal },
    );
  };

  list.addEventListener("pointerdown", (event) => {
    const hit = partHit(event, ["grip"]);
    if (
      hit === null ||
      drag !== null ||
      !isAllowed ||
      !event.isPrimary ||
      event.button !== 0 ||
      event.ctrlKey ||
      rowsNow().length < 2
    ) {
      return;
    }
    const { row, part: grip } = hit;
    glides.get(row)?.cancel();
    grip.setPointerCapture(event.pointerId);
    const listening = new AbortController();
    drag = {
      row,
      grip,
      pointer: event.pointerId,
      from: heightIn(event.clientY),
      y: event.clientY,
      hasMoved: false,
      place: rowsNow().indexOf(row),
      frame: window.requestAnimationFrame(scroll),
      at: performance.now(),
      due: 0,
      listening,
    };
    row.classList.add(LIFTED);
    document.documentElement.classList.add(DRAGGING);
    listen(event.pointerId, listening.signal);
    follow();
  });
  /*- Else a drag with the mouse could mark the text it passes. */
  list.addEventListener("mousedown", (event) => {
    if (partHit(event, ["grip"]) !== null) {
      event.preventDefault();
    }
  });
  list.addEventListener("click", (event) => {
    const hit = partHit(event, ["up", "down"]);
    if (hit === null || drag !== null || !isAllowed) {
      return;
    }
    const rows = rowsNow();
    const by = hit.part.dataset["part"] === "up" ? -1 : 1;
    const place = rows.indexOf(hit.row) + by;
    if (place >= 0 && place < rows.length) {
      moveTo(hit.row, place);
    }
  });

  return {
    show,
    allow: (allowed) => {
      isAllowed = allowed;
      if (!allowed) {
        letGo();
      }
      markButtons();
    },
    letGo,
  };
}

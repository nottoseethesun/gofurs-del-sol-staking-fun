/**
 * The arithmetic of a list whose rows a person drags up and down
 * (`rank-list.ts`): where a dragged row would land, where the line that
 * shows it stands, and how fast the list scrolls while the pointer is
 * near its edge.
 *
 * Lengths are in CSS pixels, and a height in the list is counted from
 * the list's top. The rows stand one below the other. A place counts
 * the rows beside the dragged one: 0 is above the first of them, and
 * their number is below the last.
 *
 * @module
 */

/** Where a row stands in its list. */
export interface RowBox {
  /** From the list's top to the row's. */
  readonly top: number;
  readonly height: number;
}

/** The part of the window in which a list is seen. */
export interface ViewBox {
  readonly top: number;
  readonly bottom: number;
}

/** How far the line stands from the first row, or from the last. */
const LINE_OFF = 5;

/** The fastest a list scrolls by itself, in pixels per millisecond. */
const TOP_SPEED = 0.9;

/**
 * Finds the place at which a dragged row would land: above the first of
 * the other rows whose middle is below the pointer.
 *
 * @param others - The other rows, from the top.
 * @param pointer - The pointer's height in the list. It can be outside.
 * @returns The place.
 */
export function landingPlace(
  others: ReadonlyArray<RowBox>,
  pointer: number,
): number {
  const at = others.findIndex(({ top, height }) => pointer < top + height / 2);
  return at === -1 ? others.length : at;
}

/**
 * Finds the height of the line that shows where a dragged row would
 * land: the middle of the gap between the two rows it would stand
 * between.
 *
 * @param others - The other rows, from the top.
 * @param place - The place at which the row would land.
 * @returns The line's height in the list.
 */
export function landingLine(
  others: ReadonlyArray<RowBox>,
  place: number,
): number {
  const above = others[place - 1];
  const below = others[place];
  if (above === undefined) {
    return below === undefined ? 0 : below.top - LINE_OFF;
  }
  const end = above.top + above.height;
  return below === undefined ? end + LINE_OFF : (end + below.top) / 2;
}

/**
 * Keeps a dragged row in its list: it goes no higher than the list's
 * top, and no lower than its end.
 *
 * @param shift - How far the pointer has moved the row; less than 0 is
 *   up.
 * @param row - Where the row stands while it is not moved.
 * @param height - The list's height.
 * @returns How far the row is moved.
 */
export function shiftWithin(
  shift: number,
  row: RowBox,
  height: number,
): number {
  const most = Math.max(0, height - row.top - row.height);
  return Math.min(Math.max(shift, -row.top), most);
}

/**
 * Finds how fast a list scrolls by itself while a row is dragged: not at
 * all while the pointer is well inside, and faster the closer it is to
 * the edge, or the farther beyond.
 *
 * @param pointer - The pointer's height in the window.
 * @param view - Where in the window the list is seen.
 * @param zone - How far from the edge it begins to scroll.
 * @returns Pixels per millisecond; less than 0 is up.
 */
export function scrollSpeed(
  pointer: number,
  view: ViewBox,
  zone: number,
): number {
  const above = view.top + zone - pointer;
  const below = pointer - (view.bottom - zone);
  const deep = Math.max(above, below);
  if (zone <= 0 || deep <= 0) {
    return 0;
  }
  const speed = Math.min(TOP_SPEED, (deep / zone) * (TOP_SPEED / 2));
  return above > below ? -speed : speed;
}

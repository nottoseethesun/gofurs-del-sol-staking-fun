/**
 * Whose turn it is among the changes of a list that a person asks for.
 *
 * Each change goes to the server. For some of them the server checks a
 * provider first, which takes up to some seconds. A move of a row needs
 * no check, and is over in a moment.
 *
 * - **One change at a time.** While one is under way, nothing else can be
 *   asked for.
 * - **A move holds nothing up.** A newer move takes its place, since each
 *   names the whole order. Any other change waits until the move is
 *   over, however it ends.
 * - **One change waits at most.** While one does, nothing else can be
 *   asked for. So none is dropped without a word.
 *
 * `spec/settings.pml` checks these rules in every order of events.
 *
 * @module
 */

/** A change, as far as its turn goes. */
export interface Turning {
  /** Whether it moves a row, which needs no check. */
  readonly isMove: boolean;
}

/** The changes a person asks for, one at a time. */
export interface ChangeTurns<Change extends Turning> {
  /** The change under way; `null` when there is none. */
  readonly underWay: () => Change | null;
  /** Whether nothing can be asked for now. */
  readonly areOver: () => boolean;
  /**
   * Takes a change that the person asks for.
   *
   * @returns `now` when it is under way from here on; `later` when it
   *   waits for the move under way; `never` when nothing can be asked
   *   for now.
   */
  readonly take: (change: Change) => "later" | "never" | "now";
  /**
   * Ends the change under way, however it went.
   *
   * @returns The change that waited for it, which is under way from here
   *   on; `null` when none did.
   */
  readonly end: () => Change | null;
}

/**
 * Begins the turns.
 *
 * @returns The turns, with no change under way.
 */
export function createChangeTurns<
  Change extends Turning,
>(): ChangeTurns<Change> {
  let underWay: Change | null = null;
  let waiting: Change | null = null;

  const areOver = (): boolean =>
    waiting !== null || (underWay !== null && !underWay.isMove);
  return {
    underWay: () => underWay,
    areOver,
    take: (change) => {
      if (areOver()) {
        return "never";
      }
      if (underWay !== null && !change.isMove) {
        waiting = change;
        return "later";
      }
      underWay = change;
      return "now";
    },
    end: () => {
      underWay = waiting;
      waiting = null;
      return underWay;
    },
  };
}

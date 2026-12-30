/**
 * The next of the reads that a page makes again and again.
 *
 * What a page shows ages, so each read has the next one made after a
 * while. Nobody looks at a page that is out of view, as one in another
 * tab. A read that comes due there would cost the server and the
 * network's endpoints a request for nothing. So it waits, and is made as
 * soon as the page is seen again.
 *
 * The page's entry reads the pool and the wallet this way. The Stats
 * section reads its figures so, and the pool's past. Each of the three has
 * a timer of its own.
 *
 * @module
 */

/** What is taken from the browser's window. */
export interface ReadWindow {
  readonly setTimeout: (run: () => void, ms: number) => number;
  readonly clearTimeout: (timer: number) => void;
  readonly document: {
    readonly visibilityState: DocumentVisibilityState;
    readonly addEventListener: (
      type: "visibilitychange",
      heard: () => void,
    ) => void;
  };
}

/** The next read. */
export interface NextRead {
  /** Has the next read made after this many ms, in place of any other. */
  readonly arm: (waitMs: number) => void;
  /** Drops the next read, as when one is being made. */
  readonly disarm: () => void;
}

/**
 * Sets up the timer of a page's reads. None is armed yet.
 *
 * @param read - Makes a read. It arms the next one once it is over.
 * @param view - The browser's window.
 * @returns The next read.
 */
export function nextRead(
  read: () => void,
  view: ReadWindow = window,
): NextRead {
  /*- The one timer: it waits for the next read. */
  let timer: number | null = null;
  /*- Set when a read came due while the page was out of view. */
  let isOverdue = false;
  const isSeen = (): boolean => view.document.visibilityState === "visible";

  const disarm = (): void => {
    if (timer !== null) {
      view.clearTimeout(timer);
      timer = null;
    }
    isOverdue = false;
  };

  view.document.addEventListener("visibilitychange", () => {
    if (isOverdue && isSeen()) {
      isOverdue = false;
      read();
    }
  });

  return {
    arm: (waitMs) => {
      disarm();
      timer = view.setTimeout(() => {
        timer = null;
        if (isSeen()) {
          read();
        } else {
          isOverdue = true;
        }
      }, waitMs);
    },
    disarm,
  };
}

/**
 * Test helper: a browser that says something of itself, for the tests
 * of the page code that asks it (`lib/ui/browser.ts`,
 * `lib/ui/browser-store.ts`).
 *
 * That code reads the browser's `navigator`: its user agent, the marks
 * a browser adds to it, and its storage manager. Node has a
 * `navigator` of its own, which says little. So a stand-in takes its
 * place for the length of one call, and holds what the test gives it.
 *
 * A test file that uses {@link withNavigator} restores the mocks after
 * each test as well (`mock.restoreAll()` of `node:test`), should a
 * test end on the way.
 *
 * Node has no `window` and no `location` at all. {@link withWindow} and
 * {@link withLocation} give it one for the length of one call: for the
 * page code that takes the browser's local storage and its `storage`
 * event from the window, and for the page's log, which knows the page's
 * own address. {@link whileWindow} gives it a window until work that
 * waits is over: for the page code that takes its timers from there.
 *
 * @module
 */
import { mock } from "node:test";

/**
 * Runs work in a browser whose `navigator` is the test's own.
 *
 * @param stand - What stands in for `navigator`.
 * @param work - The work that reads it.
 * @returns What the work returned.
 */
export function withNavigator<T>(stand: object, work: () => T): T {
  /*-
   *  TEST-ONLY global swap: the functions under test are the page's
   *  own reads of the browser's `navigator`, which they take from no
   *  caller, so there is no seam for it. The global's getter is
   *  swapped, and restored pristine in the `finally` below,
   *  immediately after the work that needed it.
   */
  const swapped = mock.method(globalThis, "navigator", () => stand, {
    getter: true,
  });
  try {
    return work();
  } finally {
    swapped.mock.restore();
  }
}

/**
 * Runs work while there is a global that Node does not have.
 *
 * @param name - The global.
 * @param stand - What stands in for it.
 * @param work - The work that reads it.
 * @returns What the work returned.
 */
function withGlobal<T>(name: string, stand: object, work: () => T): T {
  /*-
   *  TEST-ONLY global swap: the functions under test are the page's
   *  own reads of the browser's globals, which they take from no
   *  caller, so there is no seam for them. Node has none of the name.
   *  One is defined for the length of the work, and removed in the
   *  `finally` below, immediately after the work that needed it, so
   *  that the next test finds none again.
   */
  Object.defineProperty(globalThis, name, { value: stand, configurable: true });
  try {
    return work();
  } finally {
    Reflect.deleteProperty(globalThis, name);
  }
}

/**
 * Runs work in a browser that has a `window`, the test's own.
 *
 * @param stand - What stands in for `window`.
 * @param work - The work that reads it.
 * @returns What the work returned.
 */
export function withWindow<T>(stand: object, work: () => T): T {
  return withGlobal("window", stand, work);
}

/**
 * Runs work that waits in a browser that has a `window`, the test's own.
 *
 * @param stand - What stands in for `window`, until the work is over.
 * @param work - The work that reads it.
 * @returns What the work returned.
 */
export async function whileWindow<T>(
  stand: object,
  work: () => Promise<T>,
): Promise<T> {
  /*-
   *  TEST-ONLY global swap: the page code under test takes the
   *  browser's timers from `window` itself, and none from its caller,
   *  so there is no seam for them. Node has no `window`. One is defined
   *  until the work is over, and removed in the `finally` below.
   */
  Object.defineProperty(globalThis, "window", {
    value: stand,
    configurable: true,
  });
  try {
    return await work();
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
}

/**
 * Runs work in a page that has a `location`, the test's own.
 *
 * @param stand - What stands in for `location`.
 * @param work - The work that reads it.
 * @returns What the work returned.
 */
export function withLocation<T>(
  stand: Pick<Location, "origin">,
  work: () => T,
): T {
  return withGlobal("location", stand, work);
}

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
 * Node has no `window` at all. {@link withWindow} gives it one for the
 * length of one call, for the page code that takes the browser's local
 * storage and its `storage` event from it.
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
 * Runs work in a browser that has a `window`, the test's own.
 *
 * @param stand - What stands in for `window`.
 * @param work - The work that reads it.
 * @returns What the work returned.
 */
export function withWindow<T>(stand: object, work: () => T): T {
  /*-
   *  TEST-ONLY global swap: the functions under test are the page's
   *  own reads of the browser's `window`, which they take from no
   *  caller, so there is no seam for it. Node has no `window`. One is
   *  defined for the length of the work, and removed in the `finally`
   *  below, immediately after the work that needed it, so that the
   *  next test finds none again.
   */
  Object.defineProperty(globalThis, "window", {
    value: stand,
    configurable: true,
  });
  try {
    return work();
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
}

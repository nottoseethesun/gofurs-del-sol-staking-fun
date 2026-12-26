/**
 * Types for `@bcoe/v8-coverage`, which ships none: the one function
 * this project calls. `scripts/test-coverage/measure.ts` imports it.
 */

declare module "@bcoe/v8-coverage" {
  import type { Profiler } from "node:inspector";

  /**
   * Puts together what several processes noted of one script.
   *
   * @param scripts - What each noted. The script's code must have been
   *   the same in all of them.
   * @returns What they noted together; `undefined` for none.
   */
  export function mergeScriptCovs(
    scripts: ReadonlyArray<Profiler.ScriptCoverage>,
  ): Profiler.ScriptCoverage | undefined;
}

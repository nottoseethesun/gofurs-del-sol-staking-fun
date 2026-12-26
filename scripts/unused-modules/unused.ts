/**
 * The check behind `npm run lint:unused-modules`. It covers the
 * project's own code. It finds each module there that no part of that
 * code loads.
 *
 * knip's pass over unused files (`npm run lint:knip`) counts every test
 * as an entry point. It must. Otherwise it would call the test helpers
 * unused, and the packages only the tests use. So a module that only
 * its own tests load passes knip. Yet no part of the project's own
 * code can ever run it. This check walks from the project's entry
 * points alone (`entries.ts`, `walk.ts`). It reports each module the
 * walk does not reach.
 *
 * @module
 */
import { entryFiles } from "./entries.ts";
import { reachedFrom, type WalkDeps } from "./walk.ts";

/** The folders of the project's own code: everything but its tests. */
export const MODULE_ROOTS: ReadonlyArray<string> = ["lib", "app", "scripts"];

/** A module of TypeScript, not a declaration file. */
const MODULE = /(?<!\.d)\.(?:ts|tsx|mts)$/;

/** What the check reads of the project. */
export interface Project extends WalkDeps {
  /** The repository's files. */
  readonly files: ReadonlyArray<string>;
  /** `knip.json`'s `entry` globs. */
  readonly knipEntries: ReadonlyArray<string>;
  /** `package.json`'s scripts. */
  readonly scripts: Readonly<Record<string, string>>;
}

/**
 * Says whether a file is a module of the project's own code.
 *
 * @param file - A repository file.
 * @returns Whether it is.
 */
export function isAppModule(file: string): boolean {
  return (
    MODULE_ROOTS.some((root) => file.startsWith(`${root}/`)) &&
    MODULE.test(file)
  );
}

/**
 * Finds the modules of the project's code that no entry point reaches.
 *
 * @param project - The project, as read.
 * @returns The modules checked, and those not reached, each sorted.
 */
export function unusedModules(project: Project): {
  readonly checked: ReadonlyArray<string>;
  readonly unused: ReadonlyArray<string>;
} {
  const entries = entryFiles(
    project.knipEntries,
    project.scripts,
    project.files,
  );
  const reached = reachedFrom(entries, project);
  const checked = project.files.filter(isAppModule);
  return { checked, unused: checked.filter((file) => !reached.has(file)) };
}

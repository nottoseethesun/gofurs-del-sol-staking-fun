/**
 * The walk behind `npm run lint:unused-modules`. It starts from the
 * project's entry points. It goes through every module each one
 * imports, to every module the project can load. TypeScript's own
 * scanner reads each file's imports. So a type-only import and an
 * `export … from` both count. A dynamic import of a literal path counts
 * as well. They count for the type check and the bundler too. The walk
 * needs no package beyond TypeScript, which the type check brings.
 *
 * Only relative imports are followed. They are written with their
 * extension, as this repository writes them (`./apps.ts`). A package's
 * import names no file of the repository.
 *
 * @module
 */
import { posix } from "node:path";
import ts from "typescript";

/** The files the walk reads for imports. */
const SOURCE = /\.(?:ts|tsx|mts)$/;

/** What the walk reads of the repository. */
export interface WalkDeps {
  /** A file's text. */
  readonly text: (file: string) => string;
  /** Whether a path, from the repository's root, names a file. */
  readonly isFile: (file: string) => boolean;
}

/**
 * Reads the specifiers a file imports.
 *
 * @param text - The file's text.
 * @returns Each specifier, as written.
 */
export function specifiersOf(text: string): Array<string> {
  return ts
    .preProcessFile(text, true, true)
    .importedFiles.map((file) => file.fileName);
}

/**
 * Resolves a relative specifier to the file it names.
 *
 * @param from - The importing file, from the repository's root.
 * @param specifier - The specifier, as written.
 * @param isFile - Whether a path names a file.
 * @returns The file, from the repository's root. It is `null` for a
 *   package, or for a path that names no file.
 */
export function resolvedSpecifier(
  from: string,
  specifier: string,
  isFile: (file: string) => boolean,
): string | null {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
    return null;
  }
  const base = posix.normalize(posix.join(posix.dirname(from), specifier));
  return (
    [base, `${base}.ts`, `${base}/index.ts`].find((file) => isFile(file)) ??
    null
  );
}

/**
 * Walks from the entry points through every import.
 *
 * @param entries - The entry points, from the repository's root.
 * @param deps - Reads the repository.
 * @returns Every file reached, the entry points among them.
 */
export function reachedFrom(
  entries: ReadonlyArray<string>,
  deps: WalkDeps,
): Set<string> {
  const reached = new Set<string>();
  const waiting = [...entries];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (reached.has(file)) {
      continue;
    }
    reached.add(file);
    if (!SOURCE.test(file)) {
      continue;
    }
    for (const specifier of specifiersOf(deps.text(file))) {
      const next = resolvedSpecifier(file, specifier, deps.isFile);
      if (next !== null && !reached.has(next)) {
        waiting.push(next);
      }
    }
  }
  return reached;
}

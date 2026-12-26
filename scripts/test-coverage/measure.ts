/**
 * How much of the project's code the tests ran, line by line, worked
 * out from what V8 noted.
 *
 * V8 is the engine that runs JavaScript in Node.js. Given a folder in
 * `NODE_V8_COVERAGE`, each Node.js process writes a note there as it
 * ends: which stretches of each script it ran, and how often. That
 * covers the test files, and each program that a test starts.
 *
 * What V8 ran is not what the project wrote. `tsx` first makes
 * JavaScript of each TypeScript file, without its types and comments,
 * and gives a source map with it, which leads back to the lines. Three
 * libraries do the work, the ones that the coverage tool `c8` is made
 * of: `@bcoe/v8-coverage` puts the notes of many processes together,
 * `v8-to-istanbul` leads them back to the lines, and
 * `istanbul-lib-coverage` holds the result. `c8` itself brings a
 * matcher of file patterns that npm has warnings about, so it is not
 * used.
 *
 * - **A file that no test loads counts**, with none of its lines run.
 * - **A line without code of its own**, such as a comment, counts as
 *   run once its file is loaded, unless it is inside a function that
 *   never ran.
 *
 * @module
 */
import type { Profiler } from "node:inspector";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mergeScriptCovs } from "@bcoe/v8-coverage";
import libCoverage, {
  type CoverageMap,
  type CoverageMapData,
} from "istanbul-lib-coverage";
import v8ToIstanbul from "v8-to-istanbul";

/** The source map of one script, as Node.js keeps it in a note. */
interface KeptMap {
  /** How long each line is of the code that V8 ran. */
  readonly lineLengths: ReadonlyArray<number>;
  /** The source map; `null` when Node.js could not read it. */
  readonly data: SourceMapData | null;
}

/** A source map, as far as the measure looks into it. */
interface SourceMapData {
  readonly version: 3;
  readonly sources: Array<string | null>;
  readonly names: Array<string>;
  readonly mappings: string;
}

/** One process's note. */
interface Note {
  readonly result: ReadonlyArray<Profiler.ScriptCoverage>;
  readonly "source-map-cache"?: Readonly<Record<string, KeptMap | undefined>>;
}

/** What the processes that ran the same code of one file noted of it. */
interface Shape {
  readonly file: string;
  readonly map: KeptMap | null;
  readonly scripts: Array<Profiler.ScriptCoverage>;
}

/** The code that is counted. */
export interface CountedCode {
  /** The repository's root directory. */
  readonly root: string;
  /** Each file, by its path from the root. */
  readonly files: ReadonlyArray<string>;
  /** Reads a file's text. */
  readonly read: (file: string) => string;
}

/** What the tests ran. */
export interface Measured {
  /** Each file's lines and branches, by its path on the disk. */
  readonly map: CoverageMap;
  /** How many notes were cut short, and so are not in it. */
  readonly cutShort: number;
}

/** What marks a file that no process loaded, for `v8-to-istanbul`. */
const NOT_LOADED: Profiler.FunctionCoverage = {
  functionName: "(empty-report)",
  isBlockCoverage: true,
  ranges: [{ startOffset: 0, endOffset: Number.MAX_SAFE_INTEGER, count: 0 }],
};

/**
 * Reads one process's note.
 *
 * @param text - The note, as V8 wrote it.
 * @returns The note; `null` when the process was ended while it wrote.
 */
function noteIn(text: string): Note | null {
  try {
    return JSON.parse(text) as Note;
  } catch {
    return null;
  }
}

/**
 * Files away what one note says of the counted code. Two processes may
 * have been given different code for one file, as when one of them
 * loaded it without `tsx`. The stretches of one mean nothing in the
 * other, so each such shape of a file is kept by itself.
 *
 * @param note - The note.
 * @param files - Each counted file, by its address.
 * @param shapes - Where it goes, by the file and the code's shape.
 */
function fileAway(
  note: Note,
  files: ReadonlyMap<string, string>,
  shapes: Map<string, Shape>,
): void {
  for (const script of note.result) {
    const file = files.get(script.url);
    if (file === undefined) {
      continue;
    }
    const map = note["source-map-cache"]?.[script.url] ?? null;
    const key = `${file} ${map?.lineLengths.join() ?? "as written"}`;
    const shape = shapes.get(key);
    if (shape === undefined) {
      shapes.set(key, { file, map, scripts: [script] });
    } else {
      shape.scripts.push(script);
    }
  }
}

/**
 * Leads stretches of the code that ran back to a file's lines.
 *
 * @param path - The file's path on the disk.
 * @param text - The file's text.
 * @param map - The source map of the code that ran; `null` when that is
 *   the file as it was written.
 * @param functions - The stretches, and how often each ran.
 * @returns The file's lines and branches.
 */
async function linesOf(
  path: string,
  text: string,
  map: KeptMap | null,
  functions: ReadonlyArray<Profiler.FunctionCoverage>,
): Promise<CoverageMapData> {
  /*- The code that ran is not in the note. Only the lengths of its
      lines matter, so lines of dots stand in for it. */
  const sources =
    map === null || map.data === null
      ? { source: text }
      : {
          source: map.lineLengths.map((long) => ".".repeat(long)).join("\n"),
          originalSource: text,
          sourceMap: { sourcemap: map.data },
        };
  const converter = v8ToIstanbul(path, 0, sources);
  await converter.load();
  converter.applyCoverage(functions);
  return converter.toIstanbul();
}

/**
 * Measures which lines ran.
 *
 * @param notes - What each process noted, as V8 wrote it. They are read
 *   one at a time: together they can be hundreds of megabytes.
 * @param code - The code that is counted.
 * @returns What ran of it.
 */
export async function measure(
  notes: Iterable<string>,
  code: CountedCode,
): Promise<Measured> {
  const files = new Map(
    code.files.map((file) => [pathToFileURL(join(code.root, file)).href, file]),
  );
  const shapes = new Map<string, Shape>();
  let cutShort = 0;
  for (const text of notes) {
    const note = noteIn(text);
    if (note === null) {
      cutShort += 1;
    } else {
      fileAway(note, files, shapes);
    }
  }
  const map = libCoverage.createCoverageMap({});
  const add = async (
    file: string,
    kept: KeptMap | null,
    functions: ReadonlyArray<Profiler.FunctionCoverage>,
  ): Promise<void> => {
    const path = join(code.root, file);
    map.merge(await linesOf(path, code.read(file), kept, functions));
  };
  const loaded = new Set<string>();
  for (const { file, map: kept, scripts } of shapes.values()) {
    await add(file, kept, mergeScriptCovs(scripts)?.functions ?? []);
    loaded.add(file);
  }
  for (const file of code.files) {
    if (!loaded.has(file)) {
      await add(file, null, [NOT_LOADED]);
    }
  }
  return { map, cutShort };
}

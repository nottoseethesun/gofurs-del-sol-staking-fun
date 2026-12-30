/**
 * Builds the client from its source, once, or again at each change to it.
 *
 * esbuild bundles the client's script, `main.ts`, with the code that it
 * imports, into one ES module. Then the pages are put together
 * (`client-parts.ts`), and all of it is written into the folder that the
 * server reads (`write-client.ts`).
 *
 * The watch is esbuild's own. It looks at every file that the script is
 * bundled from, and here at every other file of the client too: the pages,
 * the User Manual and the Disclosure among them, the stylesheet and the
 * icon's files. It looks at nothing else. So a change to the server's code
 * or to a setting builds nothing. A running app takes those from its next
 * start on.
 *
 * @module
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  build,
  context,
  type BuildOptions,
  type BuildResult,
  type OutputFile,
} from "esbuild";
import type { ClientSettings } from "../../lib/config/client-settings.ts";
import { messageOf } from "../../lib/error-message.ts";
import { clientParts, plainSources } from "./client-parts.ts";
import { writeClient, type WrittenFile } from "./write-client.ts";

/** The folder of the client's source. */
export const SOURCE_FOLDER = new URL("../../app/staking/ui/", import.meta.url);

/** The entry point of the client's script, and what esbuild finds it by. */
const SCRIPT = "main.ts";
const SCRIPT_PATH = /[\\/]main\.ts$/;

/** What a build of the client works with. */
export interface ClientWork {
  /** The folder of the source. */
  readonly source: URL;
  /** The folder that the client is written into. */
  readonly built: URL;
  /** Reads the settings that the client starts with. */
  readonly settings: () => ClientSettings;
}

/** Who hears of the builds that follow the first. */
export interface BuildListener {
  /**
   * Hears of a build that went well.
   *
   * @param files - What is new in the folder since the build before. There
   *   is nothing when the change has no effect on the client.
   */
  readonly built: (files: ReadonlyArray<WrittenFile>) => void;
  /**
   * Hears of a build that failed, the first one too. The folder keeps what
   * it had.
   *
   * @param reason - Why. It is `null` for the script, where esbuild has
   *   said so in the terminal.
   */
  readonly failed: (reason: string | null) => void;
}

/** A watch over the client's source. */
export interface ClientWatch {
  /** What was new after the first build; `null` when that one failed. */
  readonly first: ReadonlyArray<WrittenFile> | null;
  /** Ends the watch, once what is being written is written. */
  readonly stop: () => Promise<void>;
}

/**
 * Says how esbuild bundles the script.
 *
 * @param source - The folder of the source.
 * @returns esbuild's options.
 */
function bundling(source: URL): BuildOptions & { readonly write: false } {
  return {
    entryPoints: [fileURLToPath(new URL(SCRIPT, source))],
    bundle: true,
    format: "esm",
    target: "es2023",
    write: false,
    logLevel: "warning",
  };
}

/**
 * Writes the client with a bundled script.
 *
 * @param work - The build.
 * @param bundles - What esbuild made: the script.
 * @returns What was written.
 */
async function written(
  { source, built, settings }: ClientWork,
  bundles: ReadonlyArray<OutputFile> | undefined,
): Promise<ReadonlyArray<WrittenFile>> {
  const [bundle] = bundles ?? [];
  if (bundle === undefined) {
    throw new Error("esbuild gave no bundle");
  }
  const parts = await clientParts({
    read: async (file) => readFile(new URL(file, source)),
    script: async () => bundle.contents,
    settings: settings(),
  });
  return writeClient(built, parts);
}

/**
 * Builds the client once.
 *
 * @param work - The build.
 * @returns What was written, in order.
 * @throws When the script cannot be bundled, or a page not put together.
 */
export async function buildClient(
  work: ClientWork,
): Promise<ReadonlyArray<WrittenFile>> {
  const { outputFiles } = await build(bundling(work.source));
  return written(work, outputFiles);
}

/**
 * Builds the client, and builds it again at each change to its source. A
 * build that fails ends nothing: the next change builds again.
 *
 * esbuild only bundles the script. The client is written afterwards, one
 * build after the other, and esbuild does not wait for that. It runs as a
 * process of its own, and a Ctrl+C in the terminal ends it at once. Were it
 * waiting for an answer then, the answer would fail this whole program.
 *
 * @param work - The build.
 * @param hear - Who hears of the builds.
 * @returns The watch, once the first build has ended.
 */
export async function watchClient(
  work: ClientWork,
  hear: BuildListener,
): Promise<ClientWatch> {
  const watchFiles = plainSources().map((file) =>
    fileURLToPath(new URL(file, work.source)),
  );
  let firstEnded: ((files: ClientWatch["first"]) => void) | null = null;
  const first = new Promise<ClientWatch["first"]>((resolve) => {
    firstEnded = resolve;
  });

  const ended = (files: ClientWatch["first"]): void => {
    if (firstEnded !== null) {
      firstEnded(files);
      firstEnded = null;
    } else if (files !== null) {
      hear.built(files);
    }
  };
  const finish = async ({
    errors,
    outputFiles,
  }: BuildResult): Promise<void> => {
    if (errors.length > 0) {
      hear.failed(null);
      ended(null);
      return;
    }
    try {
      const files = await written(work, outputFiles);
      ended(files.filter(({ isNew }) => isNew));
    } catch (error) {
      hear.failed(messageOf(error));
      ended(null);
    }
  };
  let writing = Promise.resolve();
  const watching = await context({
    ...bundling(work.source),
    plugins: [
      {
        name: "client",
        setup: (building) => {
          building.onResolve({ filter: SCRIPT_PATH }, ({ kind, path }) =>
            kind === "entry-point" ? { path, watchFiles } : undefined,
          );
          building.onEnd((result) => {
            writing = writing.then(() => finish(result));
          });
        },
      },
    ],
  });
  await watching.watch();
  return {
    first: await first,
    stop: async () => {
      await watching.dispose();
      await writing;
    },
  };
}

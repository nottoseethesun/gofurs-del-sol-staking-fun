/**
 * The logs of an app that runs until it is stopped: what its window
 * shows, a file with every line of that, and a file with the errors
 * alone.
 *
 * A window is gone once it is closed, and its lines with it. The files
 * stay. So a person can still see what an app did, and why it stopped.
 *
 * | The file     | What it holds                      | A start that succeeds  |
 * | ------------ | ---------------------------------- | ---------------------- |
 * | The log      | Every line, errors and stacks too. | Adds to it.            |
 * | The errors   | The errors, each with its stack.   | Leaves its own errors. |
 *
 * The file of errors is always kept. So the two can answer different
 * questions: what went wrong this time, and what has happened of late.
 *
 * What an earlier run left goes once this run serves the app
 * ({@link AppLogs.begin}). A start that fails takes nothing away, and
 * adds its own error to the ones before it. A second start of an app
 * that runs already ends before that too. So it adds its few lines to
 * the log, and takes nothing from it.
 *
 * @module
 */
import { dirname, join, resolve } from "node:path";
import { messageOf } from "../error-message.ts";
import { UserError } from "../user-error.ts";
import { logFile, type LogFile } from "./log-file.ts";
import { createLog, type Log } from "./log.ts";
import { errorsIn, everyLineIn, terminal } from "./places.ts";

/** What the settings say of an app's logs. */
export interface LogNames {
  /** Whether every line is kept in a file. */
  readonly enabled: boolean;
  /** That file's name. */
  readonly file: string;
  /** The name of the file of errors. */
  readonly errorFile: string;
  /** The most bytes either may take. */
  readonly maxBytes: number;
}

/** What a person asked of the logs, as they started the app. */
export interface LogWishes {
  /**
   * The path of the file for every line. `true` asks for the one the
   * settings name, also where they turn it off.
   */
  readonly logFile?: string | true;
  /** Whether the log of the earlier runs is deleted. */
  readonly deletePreExistingLogFile?: boolean;
  /** Whether each small step is logged as well. */
  readonly verbose?: boolean;
}

/** Where an app's logs go, and what goes into them. */
export interface LogPlan {
  /** The path of the file for every line; `null` for none. */
  readonly file: string | null;
  /** The path of the file of errors. */
  readonly errorFile: string;
  /** The most bytes either may take. */
  readonly maxBytes: number;
  /** Whether the log of the earlier runs is deleted. */
  readonly anew: boolean;
  /** Whether each small step is logged as well. */
  readonly verbose: boolean;
}

/** An app's logs, opened. */
export interface AppLogs {
  /** What the app logs through: its window, and the files. */
  readonly log: Log;
  /** The files alone, for what the window shows by itself. */
  readonly files: Log;
  /**
   * Makes way for this run, once it has started. The errors of the
   * earlier runs go, and so does their log when that was asked for. What
   * this run has logged so far stays.
   */
  readonly begin: () => void;
}

/**
 * Decides where an app's logs go.
 *
 * @param names - What the settings say.
 * @param folder - The folder of the app's logs, as a path.
 * @param wishes - What the person asked for. A file they name takes the
 *   file of errors along, into its own folder.
 * @returns The plan.
 * @throws {UserError} When the file they name is the file of errors.
 */
export function planLogs(
  names: LogNames,
  folder: string,
  wishes: LogWishes,
): LogPlan {
  const { logFile: asked } = wishes;
  const named = typeof asked === "string" ? resolve(asked) : null;
  const errorFile = join(
    named === null ? folder : dirname(named),
    names.errorFile,
  );
  if (named === errorFile) {
    throw new UserError(
      `The app keeps its errors in a file named ${names.errorFile}. Give ` +
        "--log-file another name.",
    );
  }
  const usual =
    names.enabled || asked === true ? join(folder, names.file) : null;
  return {
    file: named ?? usual,
    errorFile,
    maxBytes: names.maxBytes,
    anew: wishes.deletePreExistingLogFile ?? false,
    verbose: wishes.verbose ?? false,
  };
}

/**
 * A log's file that can be begun anew without a line of this run lost.
 *
 * @param file - The file.
 * @returns The file, and what deletes the lines of the earlier runs.
 */
function begunAnew(file: LogFile): {
  readonly file: LogFile;
  readonly begin: () => void;
} {
  /*- This run's text so far; `null` once the file has nothing else, so
      that no more of it is held in memory. */
  let mine: string | null = "";
  return {
    file: {
      ...file,
      append: (text) => {
        mine = mine === null ? null : mine + text;
        file.append(text);
      },
    },
    begin: () => {
      const text = mine;
      mine = null;
      if (text !== null) {
        file.clear();
      }
      if (text !== null && text !== "") {
        file.append(text);
      }
    },
  };
}

/**
 * Opens an app's logs. A file that cannot be written is told of once,
 * wherever a line still can be, and the app goes on without it.
 *
 * @param plan - Where they go.
 * @param tag - The app's log tag, such as `staking`.
 * @returns The logs.
 */
export function openLogs(plan: LogPlan, tag: string): AppLogs {
  const { maxBytes, verbose } = plan;
  const open = (path: string) =>
    logFile({
      path,
      maxBytes,
      onProblem: (error) => {
        log.warn(
          `[${tag}] the log file ${path} cannot be written: ` +
            `${messageOf(error)}. The app goes on without it.`,
        );
      },
    });
  const errors = begunAnew(open(plan.errorFile));
  const every = plan.file === null ? null : open(plan.file);
  const anew = every !== null && plan.anew ? begunAnew(every) : null;
  const kept = [
    ...(every === null ? [] : [everyLineIn(anew?.file ?? every)]),
    errorsIn(errors.file),
  ];
  const log = createLog({ places: [terminal, ...kept], verbose });
  return {
    log,
    files: createLog({ places: kept, verbose }),
    begin: () => {
      errors.begin();
      anew?.begin();
    },
  };
}

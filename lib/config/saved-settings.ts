/**
 * What a person sets in the app's Settings menu, kept from one run of
 * the app to the next: how often the prices in US dollars are asked
 * for, and the providers of the chain's past, with the keys to those
 * that need one.
 *
 * All of it is in one file, `settings.json`, in the app's data folder.
 * It is not one of the files in `config/`: those are written by a
 * person and only read by the app, and this one is written by the app.
 * What it does not hold was never set, and the app then goes by
 * `config/`.
 *
 * - **The file is checked as the files in `config/` are**, against a
 *   JSON Schema. One that does not fit stops the start with a line
 *   that names it and says what is wrong. So a list of providers is
 *   never dropped without a word. A change is checked in the same way
 *   before it is written, so the app never writes a file that its next
 *   start would refuse.
 * - **It can hold a key**, so only the account that runs the app may
 *   read it (`lib/storage/data-file.ts`), and no message repeats a key
 *   or an address from it.
 * - **A change is saved on top of what the file holds then**, one
 *   change at a time. So two changes at once are both kept.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import { messageOf } from "../error-message.ts";
import { oneAtATime } from "../one-at-a-time.ts";
import type { TextFile } from "../storage/data-file.ts";
import { UserError } from "../user-error.ts";
import { jsonMistake } from "./json-mistake.ts";
import { ConfigError, type Json } from "./load.ts";
import { MAX_ENDPOINTS } from "./rpc-settings.ts";
import {
  ENDPOINT_URL,
  NAME,
  PROVIDER_KEY,
  checked,
  invalidValue,
  strictObject,
  whole,
} from "./schema.ts";

/** The file's name, in the app's data folder. */
export const SAVED_SETTINGS_FILE = "settings.json";

/** One provider of the chain's past, as it is saved. */
export interface SavedProvider {
  /**
   * Its name: the one `rpc.json` gives it or, for one the person
   * added, the one it was given then.
   */
  readonly name: string;
  /** Its https address, when the person added it. It can hold a key. */
  readonly url?: string;
  /** The person's key, for one of `rpc.json`'s that needs a key. */
  readonly key?: string;
}

/** What is set. What was never set is missing. */
export interface SavedSettings {
  /** How often the prices in US dollars are asked for, in minutes. */
  readonly usdPriceMinutes?: number;
  /** The providers of the chain's past, in the person's own order. */
  readonly historyProviders?: ReadonlyArray<SavedProvider>;
}

/** Keeps what a person sets. */
export interface SettingsKeeper {
  /** What is set now. */
  readonly current: () => SavedSettings;
  /**
   * Saves a change: each setting named replaces what was set before.
   *
   * @throws {UserError} When the file cannot be written, or was
   *   damaged meanwhile, or could not be read again with the change in
   *   it. Nothing is changed then.
   */
  readonly save: (change: SavedSettings) => Promise<void>;
  /** Resolves once every save asked for so far has ended. */
  readonly idle: () => Promise<void>;
}

/** The status of an answer that says a setting could not be saved. */
const NOT_SAVED = 500;

/**
 * The file's schema.
 *
 * @returns The schema.
 */
export function savedSettingsSchema(): SchemaObject {
  return strictObject(
    {
      usdPriceMinutes: whole(1, 1_440),
      historyProviders: {
        type: "array",
        maxItems: MAX_ENDPOINTS,
        items: {
          type: "object",
          if: { properties: { url: {} }, required: ["url"] },
          then: strictObject({ name: NAME, url: ENDPOINT_URL }),
          else: strictObject({ name: NAME, key: PROVIDER_KEY }, ["key"]),
        },
      },
    },
    ["usdPriceMinutes", "historyProviders"],
  );
}

/**
 * Checks a text of the file.
 *
 * @param text - The text, as it is in the file or is to be written.
 * @returns What it sets.
 * @throws {ConfigError} When it is not what the app writes. No message
 *   holds a key or an address from it.
 */
function checkedText(text: string): SavedSettings {
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    throw new ConfigError(
      `config ${SAVED_SETTINGS_FILE} is not JSON: ${jsonMistake(text)}`,
    );
  }
  const saved = checked<SavedSettings>(
    SAVED_SETTINGS_FILE,
    savedSettingsSchema(),
    value,
  );
  const names = (saved.historyProviders ?? []).map(({ name }) => name);
  const again = names.findIndex((name, at) => names.indexOf(name) < at);
  if (again !== -1) {
    throw invalidValue(
      SAVED_SETTINGS_FILE,
      `historyProviders[${again}].name`,
      `repeats an earlier one: ${names[again]}`,
    );
  }
  return saved;
}

/**
 * Reads the file's text.
 *
 * @param text - The text; `null` when there is no file.
 * @param place - Where the file is, for a message.
 * @returns What is set.
 * @throws {ConfigError} When the text is not what the app writes.
 */
function parseSaved(text: string | null, place: string): SavedSettings {
  if (text === null) {
    return {};
  }
  try {
    return checkedText(text);
  } catch (error) {
    throw new ConfigError(
      `${messageOf(error)}. The app writes this file, at ${place}. Correct ` +
        "it, or delete it to go back to the settings the app comes with.",
    );
  }
}

/**
 * Opens what a person has set.
 *
 * @param file - The file.
 * @param place - Where the file is, as a message names it.
 * @returns The keeper, holding what the file holds.
 * @throws {ConfigError} When the file does not hold what the app
 *   writes, or cannot be read.
 */
export async function openSavedSettings(
  file: TextFile,
  place: string,
): Promise<SettingsKeeper> {
  const queue = oneAtATime();
  const read = async (): Promise<SavedSettings> => {
    let text: string | null;
    try {
      text = await file.read();
    } catch (error) {
      throw new ConfigError(`${place} cannot be read: ${messageOf(error)}`);
    }
    return parseSaved(text, place);
  };
  let kept = await read();
  return {
    current: () => kept,
    save: async (change) =>
      queue.run(async () => {
        try {
          const next = { ...(await read()), ...change };
          const text = `${JSON.stringify(next, null, 2)}\n`;
          checkedText(text);
          await file.write(text);
          kept = next;
        } catch (error) {
          throw new UserError(
            `The setting could not be saved: ${messageOf(error)}`,
            NOT_SAVED,
          );
        }
      }),
    idle: queue.idle,
  };
}

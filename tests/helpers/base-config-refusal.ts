/**
 * Test helper: why a loader in `lib/config/` refused its config, and
 * the checks every loader's tests share. A loader that refuses throws
 * a `ConfigError`, whose message names the file and the key. A test
 * reads that message here, and compares it whole.
 *
 * @module
 */
import assert from "node:assert/strict";
import { ConfigError, type ReadConfigText } from "../../lib/config/load.ts";
import { memory, overriding } from "./config.ts";

/**
 * A whole-number setting: its key, dotted as a refusal names it, then
 * the least and the most it may be.
 */
export type WholeBounds = readonly [key: string, least: number, most: number];

/**
 * Runs a loader that must refuse its config, and reads why.
 *
 * @param load - The loader's call.
 * @returns The message of the `ConfigError` it threw.
 * @throws {assert.AssertionError} When the loader took the config, or
 *   threw anything but a `ConfigError`.
 */
export function refusalOf(load: () => unknown): string {
  let message: string | null = null;
  try {
    load();
  } catch (error) {
    assert.ok(
      error instanceof ConfigError,
      `threw ${String(error)}, which is no ConfigError`,
    );
    message = error.message;
  }
  assert.ok(message !== null, "the config was taken, not refused");
  return message;
}

/**
 * Builds a reader over one in-memory default, and no override.
 *
 * @param file - The file's name, such as `page.json`.
 * @param content - What the file holds.
 * @returns The reader.
 */
export function onlyFile(file: string, content: unknown): ReadConfigText {
  return memory({ [`defaults/${file}`]: JSON.stringify(content) });
}

/**
 * Builds the override that sets one key.
 *
 * @param key - The key, dotted as a refusal names it, such as
 *   `priorityFee.percentile`.
 * @param value - Its value.
 * @returns The override: an object for each part of the key, the value
 *   in the innermost.
 */
function settingAt(key: string, value: unknown): unknown {
  return key
    .split(".")
    .reduceRight((inner, part) => ({ [part]: inner }), value);
}

/**
 * Checks that a loader holds each whole-number setting to its bounds.
 * Each setting is overridden alone, on top of the shipped defaults. The
 * least and the most must be taken. One below, one above, a fraction
 * and the number as text must each be refused, with a message that
 * names the file, the key and the bounds.
 *
 * @param file - The file's name, such as `page.json`.
 * @param bounds - Each setting's key and bounds.
 * @param load - The loader, given a reader.
 */
export function assertWholeBounds(
  file: string,
  bounds: ReadonlyArray<WholeBounds>,
  load: (read: ReadConfigText) => unknown,
): void {
  for (const [key, least, most] of bounds) {
    for (const value of [least, most]) {
      assert.doesNotThrow(
        () => load(overriding(file, settingAt(key, value))),
        `${key} = ${value}`,
      );
    }
    for (const value of [least - 1, most + 1, least + 0.5, String(least)]) {
      assert.equal(
        refusalOf(() => load(overriding(file, settingAt(key, value)))),
        `config ${file}: "${key}" must be a whole number from ${least} to ${most}`,
        `${key} = ${JSON.stringify(value)}`,
      );
    }
  }
}

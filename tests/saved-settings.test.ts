/**
 * Tests of what a person sets in the app's Settings menu, as it is
 * kept from one run to the next (`lib/config/saved-settings.ts`).
 *
 * A file that is missing means that nothing was set. A file the app
 * did not write as it stands is refused, with a message that names it,
 * says what is wrong, and never shows a key or an address from it. A
 * save changes only what it names, on top of what the file holds then.
 * One that the next start would refuse is refused at once.
 *
 * The file is held in memory here. `data-file.test.ts` tests the one
 * on the disk.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ConfigError } from "../lib/config/load.ts";
import {
  SAVED_SETTINGS_FILE,
  openSavedSettings,
  type SavedSettings,
} from "../lib/config/saved-settings.ts";
import type { TextFile } from "../lib/storage/data-file.ts";
import { UserError } from "../lib/user-error.ts";
import { settleAll } from "./helpers/fake-clock.ts";

/** Where the file is said to be. */
const PLACE = "/home/me/data/settings.json";

/** A key made up for these tests, with no real one's look. */
const KEY = "a-made-up-key";

/** What every refusal of the file ends with. */
const WHAT_TO_DO =
  `. The app writes this file, at ${PLACE}. Correct it, or delete it to go ` +
  "back to the settings the app comes with.";

/** A file held in memory. */
interface Memory extends TextFile {
  /** What it holds; `null` while there is none. A test may set it. */
  text: string | null;
  /** Makes the next reads or writes fail; `null` for none. */
  failing: { readonly read?: Error; readonly write?: Error } | null;
}

/**
 * Makes a file held in memory. A write takes some turns of the event
 * loop, as one on the disk does.
 *
 * @param text - What it holds at first; `null` for no file.
 * @returns The file.
 */
function memoryFile(text: string | null = null): Memory {
  const file: Memory = {
    text,
    failing: null,
    read: async () => {
      await settleAll(2);
      if (file.failing?.read !== undefined) {
        throw file.failing.read;
      }
      return file.text;
    },
    write: async (written) => {
      await settleAll(2);
      if (file.failing?.write !== undefined) {
        throw file.failing.write;
      }
      file.text = written;
    },
  };
  return file;
}

/**
 * Opens a file that holds a value as JSON.
 *
 * @param value - The value.
 * @returns What is set.
 */
async function settingsIn(value: unknown): Promise<SavedSettings> {
  const file = memoryFile(JSON.stringify(value));
  return (await openSavedSettings(file, PLACE)).current();
}

/**
 * Reads why a file is refused.
 *
 * @param text - What it holds.
 * @returns The refusal, without what to do about it.
 */
async function refusalOfText(text: string): Promise<string> {
  let refusal = "";
  await assert.rejects(
    openSavedSettings(memoryFile(text), PLACE),
    (error: unknown) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.message.endsWith(WHAT_TO_DO), error.message);
      refusal = error.message.slice(0, -WHAT_TO_DO.length);
      return true;
    },
  );
  return refusal;
}

/** A list of one provider of each kind, as the app saves it. */
const PROVIDERS = [
  { name: "rpc.mine.example", url: `https://rpc.mine.example/${KEY}` },
  { name: "The Keyed One", key: KEY },
  { name: "The Open One" },
];

describe("what is set, when the app starts", () => {
  test("is nothing when there is no file, and none is written", async () => {
    const file = memoryFile();
    const keeper = await openSavedSettings(file, PLACE);
    assert.deepEqual(keeper.current(), {});
    assert.equal(file.text, null);
  });

  test("is what the file holds: each setting may be missing", async () => {
    const whole = { usdPriceMinutes: 60, historyProviders: PROVIDERS };
    assert.deepEqual(await settingsIn(whole), whole);
    assert.deepEqual(await settingsIn({ usdPriceMinutes: 5 }), {
      usdPriceMinutes: 5,
    });
    assert.deepEqual(await settingsIn({}), {});
    assert.deepEqual(await settingsIn({ historyProviders: [] }), {
      historyProviders: [],
    });
  });

  test("a file that cannot be read stops the start, and is named", async () => {
    const file = memoryFile("{}");
    file.failing = { read: new Error("permission denied") };
    await assert.rejects(openSavedSettings(file, PLACE), (error: unknown) => {
      assert.ok(error instanceof ConfigError);
      assert.equal(error.message, `${PLACE} cannot be read: permission denied`);
      return true;
    });
  });

  test("a file that is not what the app writes stops the start: it is named, with what is wrong", async () => {
    assert.equal(SAVED_SETTINGS_FILE, "settings.json");
    const refusals: ReadonlyArray<readonly [unknown, string]> = [
      [[], "the file must be an object"],
      [
        { usdPriceMinute: 5 },
        "the file has a key it does not take: usdPriceMinute",
      ],
      [
        { usdPriceMinutes: 0 },
        '"usdPriceMinutes" must be a whole number from 1 to 1440',
      ],
      [{ historyProviders: [{}] }, '"historyProviders[0].name" is missing'],
      [
        { historyProviders: [{ name: "One", keyPage: "x" }] },
        '"historyProviders[0]" has a key it does not take: keyPage',
      ],
      [
        { historyProviders: [{ name: "One" }, { name: "One" }] },
        '"historyProviders[1].name" repeats an earlier one: One',
      ],
    ];
    for (const [value, wrong] of refusals) {
      assert.equal(
        await refusalOfText(JSON.stringify(value)),
        `config settings.json: ${wrong}`,
      );
    }
  });

  test("no refusal shows a key or an address, not even of a file that is not JSON", async () => {
    const torn = `{ "historyProviders": [{ "name": "One", "key": "${KEY}`;
    assert.equal(
      await refusalOfText(torn),
      "config settings.json is not JSON: look at line 1, column " +
        `${torn.length + 1}, or just before it`,
    );
    for (const provider of [
      { name: "One", key: `${KEY} ` },
      { name: "One", url: `http://rpc.example/${KEY}` },
      { name: "One", url: `https://rpc.example/${KEY}`, key: KEY },
    ]) {
      const refusal = await refusalOfText(
        JSON.stringify({ historyProviders: [provider] }),
      );
      assert.equal(refusal.includes(KEY), false, refusal);
      assert.match(refusal, /^config settings\.json: "historyProviders\[0\]/);
    }
  });
});

describe("a save", () => {
  test("changes what it names, keeps the rest, and is there at the next start", async () => {
    const file = memoryFile();
    const keeper = await openSavedSettings(file, PLACE);
    await keeper.save({ usdPriceMinutes: 60 });
    assert.deepEqual(keeper.current(), { usdPriceMinutes: 60 });
    await keeper.save({ historyProviders: PROVIDERS });
    const both = { usdPriceMinutes: 60, historyProviders: PROVIDERS };
    assert.deepEqual(keeper.current(), both);
    assert.equal(file.text, `${JSON.stringify(both, null, 2)}\n`);
    const next = await openSavedSettings(file, PLACE);
    assert.deepEqual(next.current(), both);
  });

  test("two at once are both kept", async () => {
    const file = memoryFile();
    const keeper = await openSavedSettings(file, PLACE);
    await Promise.all([
      keeper.save({ usdPriceMinutes: 5 }),
      keeper.save({ historyProviders: PROVIDERS }),
    ]);
    const both = { usdPriceMinutes: 5, historyProviders: PROVIDERS };
    assert.deepEqual(keeper.current(), both);
    assert.deepEqual(JSON.parse(file.text ?? ""), both);
  });

  test("goes on top of what the file holds then, which another copy of the app may have changed", async () => {
    const file = memoryFile();
    const one = await openSavedSettings(file, PLACE);
    const other = await openSavedSettings(file, PLACE);
    await one.save({ usdPriceMinutes: 5 });
    await other.save({ historyProviders: PROVIDERS });
    const both = { usdPriceMinutes: 5, historyProviders: PROVIDERS };
    assert.deepEqual(JSON.parse(file.text ?? ""), both);
    assert.deepEqual(other.current(), both);
  });

  test("that cannot be written says so, changes nothing, and stops no later one", async () => {
    const file = memoryFile(`{ "usdPriceMinutes": 60 }`);
    const keeper = await openSavedSettings(file, PLACE);
    file.failing = { write: new Error("no space left on the disk") };
    await assert.rejects(
      keeper.save({ usdPriceMinutes: 5 }),
      (error: unknown) => {
        assert.ok(error instanceof UserError);
        assert.equal(error.status, 500);
        assert.equal(
          error.message,
          "The setting could not be saved: no space left on the disk",
        );
        return true;
      },
    );
    assert.deepEqual(keeper.current(), { usdPriceMinutes: 60 });
    file.failing = null;
    await keeper.save({ usdPriceMinutes: 5 });
    assert.deepEqual(keeper.current(), { usdPriceMinutes: 5 });
  });

  test("that the next start would refuse is refused, and the file and the settings stay as they are", async () => {
    const before = `{ "usdPriceMinutes": 60 }`;
    const file = memoryFile(before);
    const keeper = await openSavedSettings(file, PLACE);
    const own = (count: number): SavedSettings["historyProviders"] =>
      Array.from({ length: count }, (_, at) => ({
        name: `node${at}.example`,
        url: `https://node${at}.example/${KEY}`,
      }));
    const refusals: ReadonlyArray<readonly [SavedSettings, RegExp]> = [
      [{ usdPriceMinutes: 0 }, /"usdPriceMinutes" must be a whole number/],
      [{ historyProviders: own(11) }, /"historyProviders" .*10/],
      [
        { historyProviders: [{ name: "One" }, { name: "One" }] },
        /"historyProviders\[1\]\.name" repeats an earlier one: One$/,
      ],
      [
        {
          historyProviders: [
            { name: "One", url: `https://one.example/${KEY}/{key}` },
          ],
        },
        /"historyProviders\[0\]\.url" /,
      ],
    ];
    for (const [change, why] of refusals) {
      await assert.rejects(keeper.save(change), (error: unknown) => {
        assert.ok(error instanceof UserError);
        assert.equal(error.status, 500);
        assert.match(
          error.message,
          /^The setting could not be saved: config settings\.json: "/,
        );
        assert.match(error.message, why);
        assert.equal(error.message.includes(KEY), false, error.message);
        return true;
      });
      assert.equal(file.text, before);
      assert.deepEqual(keeper.current(), { usdPriceMinutes: 60 });
    }
    await keeper.save({ historyProviders: own(10) });
    assert.equal(keeper.current().historyProviders?.length, 10);
  });

  test("over a file that was damaged meanwhile leaves the file as it is, and says so", async () => {
    const file = memoryFile(`{ "usdPriceMinutes": 60 }`);
    const keeper = await openSavedSettings(file, PLACE);
    file.text = "{";
    await assert.rejects(keeper.save({ usdPriceMinutes: 5 }), {
      message:
        "The setting could not be saved: config settings.json is not JSON: " +
        `look at line 1, column 2, or just before it${WHAT_TO_DO}`,
    });
    assert.equal(file.text, "{");
    assert.deepEqual(keeper.current(), { usdPriceMinutes: 60 });
  });

  test("under way is waited for by whoever waits until the keeper is idle", async () => {
    const file = memoryFile();
    const keeper = await openSavedSettings(file, PLACE);
    const saving = keeper.save({ usdPriceMinutes: 5 });
    assert.equal(file.text, null);
    await keeper.idle();
    assert.notEqual(file.text, null);
    await saving;
  });
});

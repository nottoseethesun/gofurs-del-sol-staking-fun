/**
 * Tests for the settings of the tokens' logos
 * (`lib/config/logo-settings.ts`), from `token-logo.json`: where the
 * build fetches each logo, what a logo must keep within, and the text the
 * page writes in front of an amount of the coin when it has no logo.
 *
 * The loader reads the shipped defaults, then a file of the test's
 * own, then one override at a time on top of the shipped defaults. A
 * wrong value is refused with a message that names the file and the
 * key. This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReadConfigText } from "../lib/config/load.ts";
import {
  loadLogoSettings,
  type LogoSettings,
} from "../lib/config/logo-settings.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
  type WholeBounds,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** A whole `token-logo.json` of the tests' own; no value is the shipped one. */
const LOGO_FILE = {
  url: "https://img.example/{address}/logo.png",
  text: "$test",
  stakingTokenUrl: "https://img.example/staking.png?width=64",
  maxKilobytes: 1,
  maxPixels: 16,
  timeoutSeconds: 120,
};

/** The file's whole numbers, each with the least and the most it may be. */
const LOGO_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["maxKilobytes", 1, 4_096],
  ["maxPixels", 16, 4_096],
  ["timeoutSeconds", 1, 120],
];

/**
 * Loads the settings for a made-up token.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 */
function load(read: ReadConfigText): LogoSettings {
  return loadLogoSettings(dummyAddress(11), read);
}

/**
 * Reads why `token-logo.json` is refused with one override on the
 * shipped file.
 *
 * @param override - The override.
 * @returns The refusal.
 */
function refusal(override: unknown): string {
  return refusalOf(() => load(overriding("token-logo.json", override)));
}

describe("loadLogoSettings", () => {
  test("ships the addresses of the two logos, and what a logo must keep within", () => {
    assert.deepEqual(load(shipped), {
      url:
        `https://cdn.dexscreener.com/tokens/solana/${dummyAddress(11)}.png` +
        "?size=lg&format=png",
      text: "$gofurs",
      stakingTokenUrl:
        "https://wsrv.nl/?url=https://stakegofurs.anvil.app/_/api/gofurs/" +
        "logo.png&w=128&h=128&output=png",
      maxBytes: 262_144,
      maxPixels: 1_024,
      timeoutMs: 20_000,
    });
  });

  test("fills in the token it is given, and turns kilobytes into bytes and seconds into milliseconds", () => {
    const read = onlyFile("token-logo.json", LOGO_FILE);
    assert.deepEqual(loadLogoSettings(dummyAddress(12), read), {
      url: `https://img.example/${dummyAddress(12)}/logo.png`,
      text: "$test",
      stakingTokenUrl: "https://img.example/staking.png?width=64",
      maxBytes: 1_024,
      maxPixels: 16,
      timeoutMs: 120_000,
    });
  });

  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("token-logo.json", { maxKilobytes: 512 });
    assert.deepEqual(load(read), { ...load(shipped), maxBytes: 524_288 });
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("token-logo.json", LOGO_BOUNDS, load);
  });

  test("refuses an address that is not https, or does not hold {address} exactly once", () => {
    const refused = [
      "http://img.example/{address}.png",
      "https://img.example/logo.png",
      "https://img.example/{address}/{address}.png",
      "https://img.example/{mint}.png",
    ];
    for (const url of refused) {
      assert.equal(
        refusal({ url }),
        `config token-logo.json: "url" must be an https URL holding {address} exactly once: ${url}`,
      );
    }
  });

  test("refuses an address of the staking token's logo that is not https", () => {
    for (const stakingTokenUrl of [
      "http://img.example/staking.png",
      "/staking.png",
      "",
    ]) {
      assert.match(
        refusal({ stakingTokenUrl }),
        /^config token-logo\.json: "stakingTokenUrl" must be an https URL/,
        stakingTokenUrl,
      );
    }
  });

  test("takes text of 1 to 16 characters, with a sign or a letter from any script", () => {
    for (const text of ["$", "GOFURS", "x".repeat(16), "/g/f", "\u00a2oin"]) {
      const read = overriding("token-logo.json", { text });
      assert.equal(load(read).text, text);
    }
  });

  test("refuses text with a space in it, saying what it must be", () => {
    for (const text of ["two words", " gofurs", "gofurs ", "a\tb"]) {
      assert.equal(
        refusal({ text }),
        `config token-logo.json: "text" must be text without spaces: ${text}`,
      );
    }
  });

  test("refuses text that is empty, longer than 16 characters, or no text at all", () => {
    assert.equal(
      refusal({ text: "" }),
      'config token-logo.json: "text" must be a non-empty string',
    );
    assert.equal(
      refusal({ text: "x".repeat(17) }),
      'config token-logo.json: "text" must be at most 16 characters',
    );
    assert.equal(
      refusal({ text: 5 }),
      'config token-logo.json: "text" must be a non-empty string',
    );
  });

  test("refuses a key it does not take, and a file that lacks one", () => {
    assert.equal(
      refusal({ stray: 1 }),
      "config token-logo.json: the file has a key it does not take: stray",
    );
    const { text: _left, ...lacking } = LOGO_FILE;
    assert.equal(
      refusalOf(() => load(onlyFile("token-logo.json", lacking))),
      'config token-logo.json: "text" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("token-logo.json", {
      _note: "a smaller picture",
      _maxPixels: 1,
      maxPixels: 512,
    });
    assert.equal(load(read).maxPixels, 512);
  });
});

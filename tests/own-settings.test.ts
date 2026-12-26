/**
 * Tests of what a person sets in the app's Settings menu
 * (`lib/config/own-settings.ts`): the check of what their browser kept,
 * and how often the prices are asked for.
 *
 * The same settings are checked twice, each time by code of its own.
 * The client checks by hand what its browser kept, since the server's
 * checker cannot run in a browser. The server checks what a request
 * brings along, against a JSON Schema (`lib/staking/api-schema.ts`). The
 * two must agree: a list the client takes and the server refuses would
 * fail each request of that person. So every sample here goes through
 * both.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  MOST_MINUTES,
  OWN_SETTINGS_BYTES,
  ownSettingsOf,
  priceMinutesOf,
  type OwnSettings,
} from "../lib/config/own-settings.ts";
import {
  LONGEST_ADDRESS,
  LONGEST_NAME,
  MAX_ENDPOINTS,
  isProviderKey,
} from "../lib/config/provider-shape.ts";
import { apiBodies } from "../lib/staking/api-schema.ts";
import { UserError } from "../lib/user-error.ts";
import { dummySignature } from "./helpers/chain-signing.ts";

/** A key to an rpc service, in the form of one. */
const KEY = "0b7e6a2c-55aa-4c3b-9c1d-0f1e2d3c4b5a";

/**
 * An address as long as a test needs one.
 *
 * @param length - Its length, in characters.
 * @returns The address.
 */
function addressOf(length: number): string {
  return "https://one.example/".padEnd(length, "a");
}

/**
 * Makes up a list of providers.
 *
 * @param count - How many.
 * @returns The list, each with a name of its own.
 */
function listOf(count: number): ReadonlyArray<{ readonly name: string }> {
  return Array.from({ length: count }, (_, index) => ({
    name: `Provider ${index}`,
  }));
}

/**
 * Makes up as many names as a list can hold, each as long as one can be.
 *
 * @returns The names; none comes twice.
 */
function longNames(): ReadonlyArray<string> {
  return Array.from({ length: MAX_ENDPOINTS }, (_, index) =>
    String(index).padEnd(LONGEST_NAME, "n"),
  );
}

/** What a client may keep, and send along. */
const FITS: Readonly<Record<string, OwnSettings>> = {
  "nothing at all": {},
  "how often the prices are updated": { usdPriceMinutes: 5 },
  "the least and the most minutes": { usdPriceMinutes: 1 },
  "a whole day": { usdPriceMinutes: MOST_MINUTES },
  "an order that names no endpoint": { rpcOrder: [] },
  "an order of the rpc endpoints": { rpcOrder: ["PublicNode", "Helius"] },
  "a full order of the longest names": { rpcOrder: longNames() },
  "an empty list": { historyProviders: [] },
  "a provider of the app's": { historyProviders: [{ name: "Helius" }] },
  "one with the person's key": {
    historyProviders: [{ name: "Helius", key: KEY }],
  },
  "one the person added": {
    historyProviders: [{ name: "one.example", url: "https://one.example" }],
  },
  "an address with a key in it": {
    historyProviders: [
      { name: "one.example", url: `https://one.example/v2/${KEY}?x=1` },
    ],
  },
  "a full list": { historyProviders: listOf(MAX_ENDPOINTS) },
  "the longest name and address": {
    historyProviders: [
      { name: "n".repeat(LONGEST_NAME), url: addressOf(LONGEST_ADDRESS) },
    ],
  },
  "all settings": {
    usdPriceMinutes: 60,
    rpcOrder: ["PublicNode"],
    historyProviders: [{ name: "Alchemy", key: "a2c4e6g8" }],
  },
};

/** What no client writes, and no server takes. */
const DOES_NOT_FIT: Readonly<Record<string, unknown>> = {
  "nothing, as null": null,
  "a text": "settings",
  "a list": [],
  "a setting there is none of": { theme: "light" },
  "minutes as a text": { usdPriceMinutes: "5" },
  "no minutes": { usdPriceMinutes: 0 },
  "part of a minute": { usdPriceMinutes: 2.5 },
  "more than a day": { usdPriceMinutes: MOST_MINUTES + 1 },
  "minutes that are null": { usdPriceMinutes: null },
  "an order that is none": { rpcOrder: "PublicNode" },
  "an order that is null": { rpcOrder: null },
  "an order that is too long": {
    rpcOrder: listOf(MAX_ENDPOINTS + 1).map(({ name }) => name),
  },
  "an order of endpoints instead of names": {
    rpcOrder: [{ name: "PublicNode" }],
  },
  "an order with an empty name": { rpcOrder: [""] },
  "an order with a name that is too long": {
    rpcOrder: ["n".repeat(LONGEST_NAME + 1)],
  },
  "an order with a name twice": { rpcOrder: ["Helius", "One", "Helius"] },
  "a list that is none": { historyProviders: { name: "Helius" } },
  "a list that is null": { historyProviders: null },
  "a list that is too long": { historyProviders: listOf(MAX_ENDPOINTS + 1) },
  "a provider as a text": { historyProviders: ["Helius"] },
  "a provider with no name": { historyProviders: [{ key: KEY }] },
  "an empty name": { historyProviders: [{ name: "" }] },
  "a name that is too long": {
    historyProviders: [{ name: "n".repeat(LONGEST_NAME + 1) }],
  },
  "a provider with a field there is none of": {
    historyProviders: [{ name: "Helius", limits: 5 }],
  },
  "an address and a key": {
    historyProviders: [
      { name: "one.example", url: "https://one.example", key: KEY },
    ],
  },
  "an address that is not https": {
    historyProviders: [{ name: "one.example", url: "http://one.example" }],
  },
  "an address with a slot in it": {
    historyProviders: [
      { name: "one.example", url: "https://one.example/{key}" },
    ],
  },
  "an address that is too long": {
    historyProviders: [
      { name: "one.example", url: addressOf(LONGEST_ADDRESS + 1) },
    ],
  },
  "no address, as a text": {
    historyProviders: [{ name: "one.example", url: "" }],
  },
  "a key that is too short": {
    historyProviders: [{ name: "Helius", key: "a2c4e6g" }],
  },
  "a key that is null": { historyProviders: [{ name: "Helius", key: null }] },
};

/**
 * Has the server check settings as a request brings them along.
 *
 * @param own - The settings.
 * @returns The settings it took; `null` when it refused them.
 */
function servers(own: unknown): OwnSettings | null {
  try {
    return apiBodies().overview({ own }).own ?? null;
  } catch (error) {
    assert.ok(error instanceof UserError && error.status === 400);
    return null;
  }
}

describe("ownSettingsOf, and the server's check of the same settings", () => {
  test("take what a client writes, each as it is", () => {
    for (const [what, own] of Object.entries(FITS)) {
      assert.deepEqual(ownSettingsOf(own), own, `the client: ${what}`);
      assert.deepEqual(servers(own), own, `the server: ${what}`);
    }
  });

  test("refuse what no client writes, and mend nothing", () => {
    for (const [what, value] of Object.entries(DOES_NOT_FIT)) {
      assert.equal(ownSettingsOf(value), null, `the client: ${what}`);
      assert.equal(servers(value), null, `the server: ${what}`);
    }
  });

  test("differ in one case alone: a provider twice, which the client refuses, while the server passes over the later one", () => {
    const twice = {
      historyProviders: [{ name: "Helius" }, { name: "Helius" }],
    };
    assert.equal(ownSettingsOf(twice), null);
    assert.deepEqual(servers(twice), twice);
  });

  test("a request has room for the longest settings there can be", () => {
    const longest: OwnSettings = {
      usdPriceMinutes: MOST_MINUTES,
      rpcOrder: longNames(),
      historyProviders: longNames().map((name) => ({
        name,
        url: addressOf(LONGEST_ADDRESS),
      })),
    };
    assert.deepEqual(ownSettingsOf(longest), longest);
    const bytes = Buffer.byteLength(JSON.stringify(longest));
    assert.ok(bytes < OWN_SETTINGS_BYTES, `${bytes} bytes`);
  });
});

describe("a key to an rpc service", () => {
  test("has the form of one, and a wallet's secrets do not", () => {
    for (const key of ["a2c4e6g8", KEY, "Ab_9".repeat(16)]) {
      assert.equal(isProviderKey(key), true, key);
    }
    const seedPhrase = "tuna ".repeat(12).trim();
    const secretKey = dummySignature(9).padEnd(87, "2");
    for (const text of ["", "a2c4e6g", seedPhrase, secretKey, "a2c4e6g8\n"]) {
      assert.equal(isProviderKey(text), false, JSON.stringify(text));
    }
  });
});

describe("priceMinutesOf", () => {
  /** What the app's settings say of the prices. */
  const PRICES = { updateMinutes: 10, updateChoices: [5, 10, 60] };

  test("is the person's own pick, wherever they made one", () => {
    assert.equal(priceMinutesOf({ usdPriceMinutes: 5 }, PRICES), 5);
    assert.equal(priceMinutesOf({ usdPriceMinutes: 60 }, PRICES), 60);
  });

  test("is the app's initial setting where the person made none", () => {
    assert.equal(priceMinutesOf({}, PRICES), 10);
    assert.equal(priceMinutesOf({ historyProviders: [] }, PRICES), 10);
  });

  test("is the app's initial setting where the pick is no choice any more", () => {
    assert.equal(priceMinutesOf({ usdPriceMinutes: 15 }, PRICES), 10);
  });
});

/**
 * Tests for what the rpc settings refuse
 * (`lib/config/rpc-settings.ts`), driven by one override at a time on
 * top of the shipped `rpc.json`. Each refusal names the file and the
 * key. `tests/rpc-settings.test.ts` covers what the loader gives.
 *
 * This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LONGEST_NAME, MAX_ENDPOINTS } from "../lib/config/provider-shape.ts";
import { loadRpcSettings } from "../lib/config/rpc-settings.ts";
import {
  assertWholeBounds,
  refusalOf,
  type WholeBounds,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** The network the shipped file describes. */
const MAINNET = "solana-mainnet";

/** The whole numbers every network shares, each with its bounds. */
const SHARED_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["failover.ratePercentage", 1, 100],
  ["failover.rateDurationMinutes", 1, 60],
  ["failover.stickyMinutes", 1, 1_440],
  ["failover.allEndpointsDownPauseMinutes", 0, 2_880],
  ["requests.timeoutMs", 1_000, 120_000],
  ["requests.retryDelayMs", 0, 60_000],
  ["requests.pacingMarginPercent", 0, 90],
  ["requests.retryAfterFallbackSeconds", 1, 3_600],
  ["requests.maxRateLimitPenaltyMs", 0, 3_600_000],
  ["health.maxSlotLag", 1, 1_000],
];

/** The whole numbers of the shipped network's limits, each with its bounds. */
const LIMIT_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["solana-mainnet.rateLimits.shortBurst.windowSeconds", 1, 86_400],
  ["solana-mainnet.rateLimits.shortBurst.maxRequests", 1, 1_000_000_000],
  ["solana-mainnet.rateLimits.heavyMethods.windowSeconds", 1, 86_400],
  ["solana-mainnet.rateLimits.heavyMethods.maxRequests", 1, 1_000_000_000],
  ["solana-mainnet.rateLimits.concurrentConnections", 1, 1_000],
];

/**
 * Loads the shipped network's settings with one override of `rpc.json`.
 *
 * @param override - The override.
 * @returns The settings.
 */
function withOverride(override: unknown): ReturnType<typeof loadRpcSettings> {
  return loadRpcSettings(MAINNET, overriding("rpc.json", override));
}

/**
 * Reads why `rpc.json` is refused with one override.
 *
 * @param override - The override.
 * @returns The refusal.
 */
function refusal(override: unknown): string {
  return refusalOf(() => withOverride(override));
}

/**
 * Reads why `rpc.json` is refused with one list of endpoints in place
 * of the shipped network's.
 *
 * @param endpoints - The list.
 * @returns The refusal.
 */
function endpointsRefusal(endpoints: ReadonlyArray<unknown>): string {
  return refusal({ [MAINNET]: { endpoints } });
}

/**
 * Reads why `rpc.json` is refused with one list of the providers of the
 * chain's past in place of the shipped network's.
 *
 * @param historyEndpoints - The list.
 * @returns The refusal.
 */
function historyRefusal(historyEndpoints: ReadonlyArray<unknown>): string {
  return refusal({ [MAINNET]: { historyEndpoints } });
}

/**
 * Makes a list of endpoints, each with a name and a URL of its own.
 *
 * @param count - How many.
 * @returns The list.
 */
function manyEndpoints(count: number): ReadonlyArray<unknown> {
  return Array.from({ length: count }, (_, index) => ({
    name: `endpoint ${index}`,
    http: `https://node${index}.example`,
  }));
}

describe("loadRpcSettings refuses", () => {
  test("a network the file does not describe, naming the file and the network", () => {
    assert.equal(
      refusalOf(() => loadRpcSettings("solana-devnet", shipped)),
      'config rpc.json: "solana-devnet" is missing',
    );
  });

  test("a shared key, or a name every object has, asked for as a network", () => {
    const names = ["heavyMethods", "failover", "requests", "health"];
    for (const name of [...names, "constructor", "toString"]) {
      assert.equal(
        refusalOf(() => loadRpcSettings(name, shipped)),
        `config rpc.json: "${name}" is missing`,
      );
    }
  });

  test("an endpoint that is not https, or holds a slot, without repeating it: it can hold a key", () => {
    const refused = [
      "http://node.example",
      "wss://node.example",
      "node.example",
      "https://node.example/{key}",
    ];
    for (const http of refused) {
      assert.equal(
        endpointsRefusal([{ name: "mine", http }]),
        'config rpc.json: "solana-mainnet.endpoints[0].http" must be an ' +
          "https URL, without a slot",
      );
    }
  });

  test("an empty list of endpoints, and a list of more than ten", () => {
    assert.equal(MAX_ENDPOINTS, 10);
    assert.equal(
      withOverride({ [MAINNET]: { endpoints: manyEndpoints(10) } }).endpoints
        .length,
      10,
    );
    assert.equal(
      endpointsRefusal([]),
      'config rpc.json: "solana-mainnet.endpoints" holds 0 entries; from 1 to 10 are allowed',
    );
    assert.equal(
      endpointsRefusal(manyEndpoints(11)),
      'config rpc.json: "solana-mainnet.endpoints" holds 11 entries; from 1 to 10 are allowed',
    );
  });

  test("an endpoint listed twice, by its name or by its URL", () => {
    const one = { name: "one", http: "https://one.example" };
    const two = { name: "two", http: "https://two.example" };
    assert.equal(
      endpointsRefusal([one, { ...two, name: "one" }]),
      `config rpc.json: "solana-mainnet.endpoints[1]" repeats solana-mainnet.endpoints[0]'s name or URL`,
    );
    assert.equal(
      endpointsRefusal([one, two, { name: "three", http: two.http }]),
      `config rpc.json: "solana-mainnet.endpoints[2]" repeats solana-mainnet.endpoints[1]'s name or URL`,
    );
  });

  test("an endpoint without its name or its URL, or with a key it does not take", () => {
    const http = "https://one.example";
    assert.equal(
      endpointsRefusal([{ name: "one" }]),
      'config rpc.json: "solana-mainnet.endpoints[0].http" is missing',
    );
    assert.equal(
      endpointsRefusal([{ http }]),
      'config rpc.json: "solana-mainnet.endpoints[0].name" is missing',
    );
    for (const name of ["", 1]) {
      assert.equal(
        endpointsRefusal([{ name, http }]),
        'config rpc.json: "solana-mainnet.endpoints[0].name" must be a non-empty string',
      );
    }
    assert.equal(
      endpointsRefusal([{ name: "one", http, url: http }]),
      'config rpc.json: "solana-mainnet.endpoints[0]" has a key it does not take: url',
    );
    assert.equal(
      endpointsRefusal(["https://one.example"]),
      'config rpc.json: "solana-mainnet.endpoints[0]" must be an object',
    );
  });

  test("a whole number out of its bounds, among the shared keys", () => {
    assertWholeBounds("rpc.json", SHARED_BOUNDS, (read) =>
      loadRpcSettings(MAINNET, read),
    );
  });

  test("a whole number out of its bounds, among a network's limits", () => {
    assertWholeBounds("rpc.json", LIMIT_BOUNDS, (read) =>
      loadRpcSettings(MAINNET, read),
    );
  });

  test("an endpoint's own limits out of their bounds, or without the short-window cap", () => {
    const withLimits = (rateLimits: unknown): ReadonlyArray<unknown> => [
      { name: "one", http: "https://one.example", rateLimits },
    ];
    assert.equal(
      endpointsRefusal(
        withLimits({ shortBurst: { windowSeconds: 0, maxRequests: 1 } }),
      ),
      'config rpc.json: "solana-mainnet.endpoints[0].rateLimits.shortBurst.windowSeconds" must be a whole number from 1 to 86400',
    );
    assert.equal(
      endpointsRefusal(withLimits({ concurrentConnections: 4 })),
      'config rpc.json: "solana-mainnet.endpoints[0].rateLimits.shortBurst" is missing',
    );
    assert.equal(
      endpointsRefusal(
        withLimits({
          shortBurst: { windowSeconds: 1, maxRequests: 1 },
          sustained: { windowSeconds: 60 },
        }),
      ),
      'config rpc.json: "solana-mainnet.endpoints[0].rateLimits.sustained.maxRequests" is missing',
    );
  });

  test("a list of methods with a repeat, an empty name, or more than a hundred", () => {
    assert.equal(
      refusal({ heavyMethods: ["getBalance", "getSlot", "getBalance"] }),
      'config rpc.json: "heavyMethods[2]" repeats heavyMethods[0]: getBalance',
    );
    assert.equal(
      refusal({ heavyMethods: ["getBalance", ""] }),
      'config rpc.json: "heavyMethods[1]" must be a non-empty string',
    );
    const many = Array.from({ length: 101 }, (_, index) => `method${index}`);
    assert.equal(
      refusal({ heavyMethods: many }),
      'config rpc.json: "heavyMethods" holds 101 entries; at most 100 are allowed',
    );
    assert.equal(
      endpointsRefusal([
        {
          name: "one",
          http: "https://one.example",
          unservedMethods: ["getSlot", "getSlot"],
        },
      ]),
      'config rpc.json: "solana-mainnet.endpoints[0].unservedMethods[1]" repeats solana-mainnet.endpoints[0].unservedMethods[0]: getSlot',
    );
  });

  test("a key it does not take: among the shared keys, in a network, in a cap", () => {
    assert.equal(
      refusal({ failover: { stray: 1 } }),
      'config rpc.json: "failover" has a key it does not take: stray',
    );
    assert.equal(
      refusal({ [MAINNET]: { stray: 1 } }),
      'config rpc.json: "solana-mainnet" has a key it does not take: stray',
    );
    assert.equal(
      refusal({ [MAINNET]: { rateLimits: { shortBurst: { stray: 1 } } } }),
      'config rpc.json: "solana-mainnet.rateLimits.shortBurst" has a key it does not take: stray',
    );
    assert.equal(
      refusal({ [MAINNET]: { rateLimits: { burst: null } } }),
      'config rpc.json: "solana-mainnet.rateLimits" has a key it does not take: burst',
    );
  });

  test("a key at the file's top that is no shared key and no network", () => {
    assert.equal(
      refusal({ stray: 1 }),
      'config rpc.json: "stray" must be an object',
    );
    const limitsAlone = {
      rateLimits: { shortBurst: { windowSeconds: 1, maxRequests: 1 } },
    };
    assert.equal(
      refusal({ "solana-devnet": limitsAlone }),
      'config rpc.json: "solana-devnet.endpoints" is missing',
    );
  });

  test("a shared key cleared with null, or of the wrong kind", () => {
    assert.equal(
      refusal({ health: null }),
      'config rpc.json: "health" must be an object',
    );
    assert.equal(
      refusal({ heavyMethods: "getProgramAccounts" }),
      'config rpc.json: "heavyMethods" must be an array',
    );
  });

  test("the short-window cap cannot be cleared: every endpoint has one", () => {
    assert.equal(
      refusal({ [MAINNET]: { rateLimits: { shortBurst: null } } }),
      'config rpc.json: "solana-mainnet.rateLimits.shortBurst" must be an object',
    );
  });
});

describe("loadRpcSettings refuses, among the providers of the chain's past", () => {
  /** A provider that needs no key. */
  const open = { name: "open", http: "https://open.example" };

  /** A provider that needs the person's own key. */
  const keyed = {
    name: "keyed",
    httpTemplate: "https://keyed.example/{key}",
    keyPage: "https://keyed.example/keys",
  };

  /** The list's key, as a refusal names it. */
  const LIST = 'config rpc.json: "solana-mainnet.historyEndpoints';

  test("a name longer than a person's own list can hold", () => {
    const named = (length: number): ReadonlyArray<unknown> => [
      { ...open, name: "n".repeat(length) },
      { ...keyed, name: "k".repeat(length) },
    ];
    assert.equal(
      withOverride({
        [MAINNET]: { historyEndpoints: named(LONGEST_NAME) },
      }).historyEndpoints.length,
      2,
    );
    assert.ok(
      historyRefusal(named(LONGEST_NAME + 1)).startsWith(`${LIST}[0].name"`),
    );
  });

  test("a list in which each one needs a key: the app would have no past to read", () => {
    assert.equal(
      historyRefusal([keyed]),
      `${LIST}" must hold an endpoint that needs no key`,
    );
    assert.equal(
      withOverride({ [MAINNET]: { historyEndpoints: [keyed, open] } })
        .historyEndpoints.length,
      2,
    );
  });

  test("an empty list, and one of more than ten", () => {
    assert.equal(
      historyRefusal([]),
      `${LIST}" holds 0 entries; from 1 to 10 are allowed`,
    );
    assert.equal(
      historyRefusal(manyEndpoints(11)),
      `${LIST}" holds 11 entries; from 1 to 10 are allowed`,
    );
  });

  test("one listed twice, by its name or by its address", () => {
    assert.equal(
      historyRefusal([open, { ...keyed, name: "open" }]),
      `${LIST}[1]" repeats solana-mainnet.historyEndpoints[0]'s name or URL`,
    );
    assert.equal(
      historyRefusal([keyed, open, { ...keyed, name: "again" }]),
      `${LIST}[2]" repeats solana-mainnet.historyEndpoints[0]'s name or URL`,
    );
  });

  test("an address that is not https, and a template without its one slot", () => {
    assert.equal(
      historyRefusal([{ ...open, http: "http://open.example/my-own-key" }]),
      `${LIST}[0].http" must be an https URL, without a slot`,
    );
    const templates = [
      "https://keyed.example/",
      "https://keyed.example/{key}/{key}",
      "http://keyed.example/{key}",
    ];
    for (const httpTemplate of templates) {
      assert.equal(
        historyRefusal([open, { ...keyed, httpTemplate }]),
        `${LIST}[1].httpTemplate" must be an https URL holding {key} exactly once: ${httpTemplate}`,
      );
    }
  });

  test("one that needs a key without the page on its keys, and one that needs none with it", () => {
    const { keyPage, ...lacking } = keyed;
    assert.equal(
      historyRefusal([open, lacking]),
      `${LIST}[1].keyPage" is missing`,
    );
    assert.equal(
      historyRefusal([{ ...open, keyPage }]),
      `${LIST}[0]" has a key it does not take: keyPage`,
    );
    assert.equal(
      historyRefusal([open, { ...keyed, http: "https://keyed.example" }]),
      `${LIST}[1]" has a key it does not take: http`,
    );
  });

  test("one without its name or its address", () => {
    assert.equal(
      historyRefusal([{ name: "open" }]),
      `${LIST}[0].http" is missing`,
    );
    const { name: _left, ...nameless } = keyed;
    assert.equal(historyRefusal([nameless]), `${LIST}[0].name" is missing`);
  });

  test("a key of the person's own, which has no place in the file", () => {
    assert.equal(
      historyRefusal([open, { ...keyed, key: "my-own-key" }]),
      `${LIST}[1]" has a key it does not take: key`,
    );
  });
});

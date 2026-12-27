/**
 * Tests for the rpc settings (`lib/config/rpc-settings.ts`): the
 * shipped `rpc.json`, a file of the tests' own, and what one override
 * at a time changes on top of the shipped defaults.
 * `tests/rpc-settings-refusals.test.ts` covers what the loader refuses.
 *
 * The file has two kinds of key. The shared ones say how every network
 * is asked. Every other key is a network, with its endpoints in
 * failover order, the providers of the chain's past in theirs, and the
 * limits they publish. This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadRpcSettings } from "../lib/config/rpc-settings.ts";
import { onlyFile, refusalOf } from "./helpers/base-config-refusal.ts";
import { MAINNET, rpcSettingsWith, shipped } from "./helpers/config.ts";

/** The limits the shipped network's endpoints publish. */
const SHIPPED_LIMITS = {
  shortBurst: { windowSeconds: 10, maxRequests: 40 },
  sustained: null,
  heavyMethods: { windowSeconds: 10, maxRequests: 8 },
  concurrentConnections: 8,
};

/** The shared keys of an `rpc.json` of the tests' own. */
const SHARED = {
  heavyMethods: ["getProgramAccounts"],
  urgentMethods: ["getEpochInfo"],
  failover: {
    ratePercentage: 25,
    rateDurationMinutes: 2,
    stickyMinutes: 30,
    allEndpointsDownPauseMinutes: 0,
  },
  requests: {
    timeoutMs: 5_000,
    maxAnswerBytes: 1_000_000,
    retryDelayMs: 0,
    pacingMarginPercent: 0,
    retryAfterFallbackSeconds: 2,
    maxRateLimitPenaltyMs: 0,
  },
  health: { maxSlotLag: 20 },
};

/** A network of the tests' own: its second endpoint has limits of its own. */
const TEST_NETWORK = {
  rateLimits: { shortBurst: { windowSeconds: 1, maxRequests: 5 } },
  endpoints: [
    { name: "first", http: "https://one.example" },
    {
      name: "second",
      http: "https://two.example/rpc",
      rateLimits: {
        shortBurst: { windowSeconds: 2, maxRequests: 9 },
        sustained: { windowSeconds: 60, maxRequests: 100 },
        heavyMethods: null,
        concurrentConnections: 4,
      },
      unservedMethods: ["getProgramAccounts", "getTransaction"],
    },
  ],
  historyEndpoints: [
    {
      name: "keyed",
      httpTemplate: "https://keyed.example/{key}/rpc",
      keyPage: "https://keyed.example/keys",
      rateLimits: { shortBurst: { windowSeconds: 4, maxRequests: 11 } },
    },
    { name: "open", http: "https://open.example" },
  ],
};

describe("loadRpcSettings, on the shipped file", () => {
  test("ships three public endpoints, in failover order, under the network's limits", () => {
    const { network, endpoints } = loadRpcSettings(MAINNET, shipped);
    assert.equal(network, "solana-mainnet");
    assert.deepEqual(
      endpoints.map((endpoint) => [endpoint.name, endpoint.url]),
      [
        ["Solana Foundation public rpc", "https://api.mainnet.solana.com"],
        ["PublicNode", "https://solana-rpc.publicnode.com"],
        ["Pocket Network", "https://solana.api.pocket.network"],
      ],
    );
    for (const endpoint of endpoints) {
      assert.deepEqual(endpoint.limits, SHIPPED_LIMITS, endpoint.name);
    }
  });

  test("ships the methods the later endpoints do not serve, and none for the first", () => {
    const { endpoints } = loadRpcSettings(MAINNET, shipped);
    const unserved = ["getProgramAccounts", "getTokenLargestAccounts"];
    assert.deepEqual(
      endpoints.map((endpoint) => [...endpoint.unservedMethods]),
      [[], unserved, unserved],
    );
  });

  test("ships three providers of the chain's past: one that needs no key, then two that need the person's own", () => {
    const { endpoints, historyEndpoints, limits } = loadRpcSettings(
      MAINNET,
      shipped,
    );
    assert.deepEqual(limits, SHIPPED_LIMITS);
    const [open, ...keyed] = historyEndpoints;
    assert.deepEqual(open, {
      name: endpoints[0]?.name,
      url: endpoints[0]?.url,
      keyPage: null,
      limits: SHIPPED_LIMITS,
    });
    assert.deepEqual(
      keyed.map(({ name, url }) => [name, url]),
      [
        ["Helius", "https://mainnet.helius-rpc.com/?api-key={key}"],
        ["Alchemy", "https://solana-mainnet.g.alchemy.com/v2/{key}"],
      ],
    );
    for (const { name, keyPage, limits: own } of keyed) {
      assert.match(keyPage ?? "", /^https:\/\/dashboard\./, name);
      assert.equal(own.shortBurst.windowSeconds, 1, name);
      assert.ok(own.shortBurst.maxRequests <= 10, name);
    }
  });

  test("ships what every network shares: the heavy methods, those that go ahead, the failover, the pacing", () => {
    const settings = loadRpcSettings(MAINNET, shipped);
    assert.deepEqual(
      [...settings.heavyMethods],
      [
        "sendTransaction",
        "simulateTransaction",
        "getProgramAccounts",
        "getSignaturesForAddress",
        "getTransaction",
      ],
    );
    assert.deepEqual(
      [...settings.urgentMethods],
      [
        "getLatestBlockhash",
        "getRecentPrioritizationFees",
        "simulateTransaction",
        "sendTransaction",
        "getSignatureStatuses",
        "getEpochInfo",
      ],
    );
    assert.deepEqual(settings.failover, {
      ratePercentage: 50,
      rateDurationMinutes: 5,
      stickyMinutes: 60,
      allEndpointsDownPauseMinutes: 1,
    });
    assert.deepEqual(settings.requests, {
      timeoutMs: 20_000,
      maxAnswerBytes: 32_000_000,
      retryDelayMs: 500,
      pacingMarginPercent: 10,
      retryAfterFallbackSeconds: 5,
      maxRateLimitPenaltyMs: 60_000,
    });
    assert.deepEqual(settings.health, { maxSlotLag: 150 });
  });
});

describe("loadRpcSettings, on a file of the tests' own", () => {
  test("gives an endpoint its own limits, or else the network's, and null for each cap left out", () => {
    const read = onlyFile("rpc.json", { ...SHARED, "test-net": TEST_NETWORK });
    assert.deepEqual(loadRpcSettings("test-net", read), {
      network: "test-net",
      endpoints: [
        {
          name: "first",
          url: "https://one.example",
          limits: {
            shortBurst: { windowSeconds: 1, maxRequests: 5 },
            sustained: null,
            heavyMethods: null,
            concurrentConnections: null,
          },
          unservedMethods: new Set(),
        },
        {
          name: "second",
          url: "https://two.example/rpc",
          limits: {
            shortBurst: { windowSeconds: 2, maxRequests: 9 },
            sustained: { windowSeconds: 60, maxRequests: 100 },
            heavyMethods: null,
            concurrentConnections: 4,
          },
          unservedMethods: new Set(["getProgramAccounts", "getTransaction"]),
        },
      ],
      historyEndpoints: [
        {
          name: "keyed",
          url: "https://keyed.example/{key}/rpc",
          keyPage: "https://keyed.example/keys",
          limits: {
            shortBurst: { windowSeconds: 4, maxRequests: 11 },
            sustained: null,
            heavyMethods: null,
            concurrentConnections: null,
          },
        },
        {
          name: "open",
          url: "https://open.example",
          keyPage: null,
          limits: {
            shortBurst: { windowSeconds: 1, maxRequests: 5 },
            sustained: null,
            heavyMethods: null,
            concurrentConnections: null,
          },
        },
      ],
      limits: {
        shortBurst: { windowSeconds: 1, maxRequests: 5 },
        sustained: null,
        heavyMethods: null,
        concurrentConnections: null,
      },
      heavyMethods: new Set(["getProgramAccounts"]),
      urgentMethods: new Set(["getEpochInfo"]),
      failover: SHARED.failover,
      requests: SHARED.requests,
      health: SHARED.health,
    });
  });

  test("gives each network its own endpoints, under the same shared keys", () => {
    const other = {
      rateLimits: { shortBurst: { windowSeconds: 3, maxRequests: 7 } },
      endpoints: [{ name: "third", http: "https://three.example" }],
      historyEndpoints: [{ name: "past", http: "https://past.example" }],
    };
    const read = onlyFile("rpc.json", {
      ...SHARED,
      "test-net": TEST_NETWORK,
      other,
    });
    const settings = loadRpcSettings("other", read);
    assert.deepEqual(
      settings.endpoints.map((endpoint) => endpoint.name),
      ["third"],
    );
    assert.deepEqual(
      settings.historyEndpoints.map((endpoint) => endpoint.name),
      ["past"],
    );
    assert.deepEqual(settings.failover, SHARED.failover);
  });

  test("refuses a file that lacks a shared key, or a network that lacks one of its lists or its limits", () => {
    const { health: _left, ...lacking } = SHARED;
    assert.equal(
      refusalOf(() =>
        loadRpcSettings(
          "test-net",
          onlyFile("rpc.json", { ...lacking, "test-net": TEST_NETWORK }),
        ),
      ),
      'config rpc.json: "health" is missing',
    );
    for (const key of [
      "endpoints",
      "historyEndpoints",
      "rateLimits",
    ] as const) {
      const { [key]: _gone, ...partial } = TEST_NETWORK;
      assert.equal(
        refusalOf(() =>
          loadRpcSettings(
            "test-net",
            onlyFile("rpc.json", { ...SHARED, "test-net": partial }),
          ),
        ),
        `config rpc.json: "test-net.${key}" is missing`,
      );
    }
  });
});

describe("loadRpcSettings, with an override", () => {
  test("takes the README's example: an endpoint of one's own first, a public one behind it", () => {
    const { endpoints } = rpcSettingsWith({
      [MAINNET]: {
        rateLimits: {
          shortBurst: { windowSeconds: 10, maxRequests: 40 },
          heavyMethods: { windowSeconds: 10, maxRequests: 8 },
          concurrentConnections: 8,
        },
        endpoints: [
          { name: "My endpoint", http: "https://example.invalid/my-api-key" },
          {
            name: "Solana Foundation public rpc",
            http: "https://api.mainnet.solana.com",
          },
        ],
      },
    });
    assert.deepEqual(
      endpoints.map((endpoint) => [endpoint.name, endpoint.url]),
      [
        ["My endpoint", "https://example.invalid/my-api-key"],
        ["Solana Foundation public rpc", "https://api.mainnet.solana.com"],
      ],
    );
  });

  test("an override's providers of the past replace the shipped ones whole, and leave the endpoints as shipped", () => {
    const settings = rpcSettingsWith({
      [MAINNET]: {
        historyEndpoints: [{ name: "mine", http: "https://mine.example" }],
      },
    });
    assert.deepEqual(settings.historyEndpoints, [
      {
        name: "mine",
        url: "https://mine.example",
        keyPage: null,
        limits: SHIPPED_LIMITS,
      },
    ]);
    assert.deepEqual(
      settings.endpoints,
      loadRpcSettings(MAINNET, shipped).endpoints,
    );
  });

  test("an override's endpoints replace the shipped list whole, under the shipped limits", () => {
    const { endpoints } = rpcSettingsWith({
      [MAINNET]: {
        endpoints: [{ name: "mine", http: "https://mine.example" }],
      },
    });
    assert.deepEqual(endpoints, [
      {
        name: "mine",
        url: "https://mine.example",
        limits: SHIPPED_LIMITS,
        unservedMethods: new Set(),
      },
    ]);
  });

  test("an override changes one shared value, and leaves the rest as shipped", () => {
    const settings = rpcSettingsWith({ failover: { stickyMinutes: 15 } });
    assert.deepEqual(settings, {
      ...loadRpcSettings(MAINNET, shipped),
      failover: {
        ratePercentage: 50,
        rateDurationMinutes: 5,
        stickyMinutes: 15,
        allEndpointsDownPauseMinutes: 1,
      },
    });
  });

  test("an override's heavy methods replace the shipped ones whole", () => {
    const settings = rpcSettingsWith({ heavyMethods: ["getBalance"] });
    assert.deepEqual(settings.heavyMethods, new Set(["getBalance"]));
    assert.deepEqual(
      rpcSettingsWith({ heavyMethods: [] }).heavyMethods,
      new Set(),
    );
  });

  test("an override adds a long-window cap, and clears a published one with null", () => {
    const { endpoints } = rpcSettingsWith({
      [MAINNET]: {
        rateLimits: {
          sustained: { windowSeconds: 3_600, maxRequests: 5_000 },
          heavyMethods: null,
          concurrentConnections: null,
        },
      },
    });
    for (const endpoint of endpoints) {
      assert.deepEqual(endpoint.limits, {
        shortBurst: { windowSeconds: 10, maxRequests: 40 },
        sustained: { windowSeconds: 3_600, maxRequests: 5_000 },
        heavyMethods: null,
        concurrentConnections: null,
      });
    }
  });

  test("passes over keys that start with _, at every depth", () => {
    const settings = rpcSettingsWith({
      _note: "my own node goes first",
      failover: { _stickyMinutes: 0, stickyMinutes: 15 },
      [MAINNET]: { _endpoints: [], rateLimits: { _sustained: 5 } },
    });
    assert.equal(settings.failover.stickyMinutes, 15);
    assert.equal(settings.endpoints.length, 3);
  });
});

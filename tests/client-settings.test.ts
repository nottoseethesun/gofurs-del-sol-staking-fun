/**
 * Tests of the settings the client starts with
 * (`lib/config/client-settings.ts`): what the files in `config/` say of
 * the part of the app that runs in the browser.
 *
 * Whoever opens the app can read them. So the tests hold them to what
 * they name, field by field, and to never having the address of an rpc
 * service, where a key can be.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadClientSettings } from "../lib/config/client-settings.ts";
import { loadDonationAddress } from "../lib/config/feature-settings.ts";
import type { ReadConfigText } from "../lib/config/load.ts";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** Every setting the client starts with, by name. */
const NAMES = [
  "buy",
  "donationAddress",
  "explorer",
  "keptPast",
  "liquidityPool",
  "lockupPresetDays",
  "network",
  "previewDelayMs",
  "prices",
  "refreshMs",
  "statsRefreshMs",
  "tokenText",
  "walletChain",
  "wrappedSolMint",
];

/** The key that this test's addresses hold. */
const SECRET = "a-made-up-key-of-the-host";

/** The shipped settings, with rpc endpoints that hold a key. */
const withKeyedEndpoints: ReadConfigText = overriding("rpc.json", {
  "solana-mainnet": {
    endpoints: [{ name: "Own", http: `https://own.example/${SECRET}` }],
    historyEndpoints: [
      { name: "Own past", http: `https://past.example/?key=${SECRET}` },
    ],
  },
});

describe("loadClientSettings", () => {
  test("has the settings the client uses, and no other", () => {
    assert.deepEqual(Object.keys(loadClientSettings(shipped)).sort(), NAMES);
  });

  test("ships what the files say, each time in milliseconds", () => {
    const { buy, donationAddress, explorer, liquidityPool, ...rest } =
      loadClientSettings(shipped);
    assert.deepEqual(rest, {
      network: "Solana Mainnet",
      walletChain: "solana:mainnet",
      tokenText: "$gofurs",
      wrappedSolMint: "So11111111111111111111111111111111111111112",
      refreshMs: 30_000,
      statsRefreshMs: 300_000,
      previewDelayMs: 250,
      lockupPresetDays: [90, 180, 365, 730],
      keptPast: { wallets: 20, characters: 2_000_000 },
      prices: { updateMinutes: 10, updateChoices: [5, 10, 60] },
    });
    assert.match(buy.url, /^https:\/\/raydium\.io\//);
    assert.deepEqual(liquidityPool, loadStakingSettings(shipped).liquidityPool);
    assert.equal(explorer.name, "Solscan");
    assert.equal(donationAddress, loadDonationAddress(shipped));
  });

  test("takes an override of any of its files, so that the host of the app sets what each client starts with", () => {
    const usual = loadClientSettings(shipped);
    assert.deepEqual(
      loadClientSettings(overriding("page.json", { refreshSeconds: 45 })),
      { ...usual, refreshMs: 45_000 },
    );
    assert.deepEqual(
      loadClientSettings(
        overriding("history.json", { browser: { characters: 0 } }),
      ),
      { ...usual, keptPast: { wallets: 20, characters: 0 } },
    );
    assert.deepEqual(
      loadClientSettings(
        overriding("prices.json", {
          updateMinutes: 30,
          updateChoices: [60, 30, 120],
        }),
      ).prices,
      { updateMinutes: 30, updateChoices: [30, 60, 120] },
    );
  });

  test("never has the address of an rpc service, where a key can be", () => {
    const text = JSON.stringify(loadClientSettings(withKeyedEndpoints));
    assert.ok(!text.includes(SECRET), text);
    assert.ok(!text.includes("own.example"), text);
    assert.ok(!text.includes("past.example"), text);
    assert.equal(text, JSON.stringify(loadClientSettings(shipped)));
  });
});

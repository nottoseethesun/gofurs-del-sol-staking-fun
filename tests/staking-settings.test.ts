/**
 * Tests for the staking pool's settings
 * (`loadStakingSettings` in `lib/config/staking-settings.ts`), from
 * `staking.json`. `tests/stats-settings.test.ts` covers the module's
 * other loader, for the Stats section.
 *
 * The loader reads the shipped defaults, then a file of the test's
 * own, then one override at a time on top of the shipped defaults. A
 * wrong value is refused with a message that names the file and the
 * key. The shipped addresses are checked against the pool's accounts
 * as mainnet held them (`tests/fixtures/mainnet-stake-pool.json`), so
 * no real address is written here. This machine's own overrides are
 * never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getAddressDecoder, isSignature } from "@solana/kit";
import {
  MAX_RECEIPT_SLOTS,
  loadStakingSettings,
} from "../lib/config/staking-settings.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { dummySignature } from "./helpers/chain-signing.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";

/** Base58 of 32 bytes, as an address is written. */
const BASE58_32_BYTES = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Where the shipped buy link goes, before the token's address. */
const SHIPPED_BUY_URL = "https://raydium.io/swap/?inputMint=sol&outputMint=";

/** Where the coin's logo leads, before the address of the token's pool. */
const SHIPPED_POOL_PAGES = "https://www.dextools.io/app/solana/pair-explorer/";

/**
 * A whole `staking.json` of the tests' own, every address made up.
 *
 * @returns What the file holds.
 */
function stakingFile(): Readonly<Record<string, unknown>> {
  return {
    network: "test-net",
    program: dummyAddress(9),
    stakePool: dummyAddress(10),
    mint: dummyAddress(11),
    wrappedSolMint: dummyAddress(12),
    firstTransactions: [dummySignature(1), dummySignature(2)],
    buy: { label: "Buy it", url: "https://swap.example/?out={address}" },
    liquidityPool: { label: "A pool", url: "https://pools.example/7" },
    tokens: {
      [dummyAddress(11)]: { symbol: "TEST", name: "Test Token" },
      [dummyAddress(12)]: { symbol: "wSOL", name: "Wrapped SOL" },
    },
    burnAddresses: [dummyAddress(13), dummyAddress(14)],
    receiptSlots: 12,
    holderLabels: { [dummyAddress(15)]: "A market" },
  };
}

/**
 * Makes text of a given length.
 *
 * @param length - How many characters.
 * @returns The text.
 */
function textOf(length: number): string {
  return "x".repeat(length);
}

/**
 * Reads why `staking.json` is refused with one override on the shipped
 * file.
 *
 * @param override - The override.
 * @returns The refusal.
 */
function stakingRefusal(override: unknown): string {
  return refusalOf(() =>
    loadStakingSettings(overriding("staking.json", override)),
  );
}

describe("loadStakingSettings, on the shipped file", () => {
  test("ships the program, the pool and the token of the pool saved from mainnet", () => {
    const fixture = poolFixture();
    const settings = loadStakingSettings(shipped);
    assert.equal(settings.network, "solana-mainnet");
    assert.equal(settings.program, fixture.program);
    assert.equal(
      settings.stakePool,
      poolAccount(fixture, POOL_LABELS.pool).address,
    );
    assert.equal(
      settings.mint,
      poolAccount(fixture, POOL_LABELS.token).address,
    );
  });

  test("ships the mint of the pool's SOL reward vault as the one that unwraps to SOL", () => {
    const vault = poolAccount(poolFixture(), POOL_LABELS.solRewards);
    /*- A token account begins with its mint's 32 bytes. */
    const vaultMint = getAddressDecoder().decode(vault.data.subarray(0, 32));
    assert.equal(loadStakingSettings(shipped).wrappedSolMint, vaultMint);
  });

  test("ships a name for the staked token, the staking token and wrapped SOL", () => {
    const fixture = poolFixture();
    const settings = loadStakingSettings(shipped);
    assert.deepEqual(
      settings.tokens,
      new Map([
        [settings.mint, { symbol: "GOFURS", name: "GOFURS Del Sol" }],
        [
          poolAccount(fixture, POOL_LABELS.stakeToken).address,
          { symbol: "sGOFURS", name: "Staked GOFURS" },
        ],
        [settings.wrappedSolMint, { symbol: "SOL", name: "Wrapped SOL" }],
      ]),
    );
  });

  test("ships the buy link with the staked token's address filled in", () => {
    const settings = loadStakingSettings(shipped);
    assert.deepEqual(settings.buy, {
      label: "Buy Gofurs del Sol",
      url: `${SHIPPED_BUY_URL}${settings.mint}`,
    });
  });

  test("ships the link to a page about the token's pool on an exchange", () => {
    const { label, url } = loadStakingSettings(shipped).liquidityPool;
    assert.equal(label, "DEX Liquidity Pool");
    assert.ok(url.startsWith(SHIPPED_POOL_PAGES), url);
    assert.match(url.slice(SHIPPED_POOL_PAGES.length), BASE58_32_BYTES);
  });

  test("ships the pool's first two transactions, by which a provider of the past is told", () => {
    const [oldest, second] = loadStakingSettings(shipped).firstTransactions;
    assert.equal(isSignature(oldest), true);
    assert.equal(isSignature(second), true);
    assert.notEqual(oldest, second);
  });

  test("ships one burn address, 64 stake slots, and names for two well-known holders", () => {
    const settings = loadStakingSettings(shipped);
    assert.equal(settings.burnAddresses.length, 1);
    assert.equal(settings.receiptSlots, 64);
    assert.deepEqual(
      [...settings.holderLabels.values()],
      [
        "Raydium Liquidity Pools (AMM v4 Authority)",
        "Raydium Concentrated-Liquidity Pool",
      ],
    );
    const addresses = [
      ...settings.burnAddresses,
      ...settings.holderLabels.keys(),
    ];
    for (const address of addresses) {
      assert.match(address, BASE58_32_BYTES);
    }
  });
});

describe("loadStakingSettings, on a file of the tests' own", () => {
  test("gives each map by address, and fills the token's address into the buy link", () => {
    const read = onlyFile("staking.json", stakingFile());
    assert.deepEqual(loadStakingSettings(read), {
      network: "test-net",
      program: dummyAddress(9),
      stakePool: dummyAddress(10),
      mint: dummyAddress(11),
      wrappedSolMint: dummyAddress(12),
      firstTransactions: [dummySignature(1), dummySignature(2)],
      buy: {
        label: "Buy it",
        url: `https://swap.example/?out=${dummyAddress(11)}`,
      },
      liquidityPool: { label: "A pool", url: "https://pools.example/7" },
      tokens: new Map([
        [dummyAddress(11), { symbol: "TEST", name: "Test Token" }],
        [dummyAddress(12), { symbol: "wSOL", name: "Wrapped SOL" }],
      ]),
      burnAddresses: [dummyAddress(13), dummyAddress(14)],
      receiptSlots: 12,
      holderLabels: new Map([[dummyAddress(15), "A market"]]),
    });
  });

  test("takes a file with no token named, no burn address and no holder named", () => {
    const read = onlyFile("staking.json", {
      ...stakingFile(),
      tokens: {},
      burnAddresses: [],
      holderLabels: {},
    });
    const settings = loadStakingSettings(read);
    assert.equal(settings.tokens.size, 0);
    assert.deepEqual(settings.burnAddresses, []);
    assert.equal(settings.holderLabels.size, 0);
  });

  test("refuses a file that lacks a key, in the buy link and in a token's name too", () => {
    const refusal = (file: unknown): string =>
      refusalOf(() => loadStakingSettings(onlyFile("staking.json", file)));
    const { receiptSlots: _left, ...lacking } = stakingFile();
    assert.equal(
      refusal(lacking),
      'config staking.json: "receiptSlots" is missing',
    );
    assert.equal(
      refusal({ ...stakingFile(), buy: { label: "Buy it" } }),
      'config staking.json: "buy.url" is missing',
    );
    assert.equal(
      refusal({
        ...stakingFile(),
        tokens: { [dummyAddress(11)]: { symbol: "TEST" } },
      }),
      `config staking.json: "tokens.${dummyAddress(11)}.name" is missing`,
    );
  });
});

describe("loadStakingSettings, with an override", () => {
  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("staking.json", { receiptSlots: 12 });
    assert.deepEqual(loadStakingSettings(read), {
      ...loadStakingSettings(shipped),
      receiptSlots: 12,
    });
  });

  test("an override's token is the one filled into its buy link, under the shipped label", () => {
    const read = overriding("staking.json", {
      mint: dummyAddress(11),
      buy: { url: "https://swap.example/?out={address}" },
    });
    assert.deepEqual(loadStakingSettings(read).buy, {
      label: "Buy Gofurs del Sol",
      url: `https://swap.example/?out=${dummyAddress(11)}`,
    });
  });

  test("an override names one more token, and renames a shipped one in part", () => {
    const { mint } = loadStakingSettings(shipped);
    const read = overriding("staking.json", {
      tokens: {
        [dummyAddress(11)]: { symbol: "TEST", name: "Test Token" },
        [mint]: { symbol: "GFS" },
      },
    });
    const { tokens } = loadStakingSettings(read);
    assert.equal(tokens.size, 4);
    assert.deepEqual(tokens.get(dummyAddress(11)), {
      symbol: "TEST",
      name: "Test Token",
    });
    assert.deepEqual(tokens.get(mint), {
      symbol: "GFS",
      name: "GOFURS Del Sol",
    });
  });

  test("an override names one more holder beside the shipped two", () => {
    const read = overriding("staking.json", {
      holderLabels: { [dummyAddress(15)]: "A market" },
    });
    const { holderLabels } = loadStakingSettings(read);
    assert.equal(holderLabels.size, 3);
    assert.equal(holderLabels.get(dummyAddress(15)), "A market");
  });

  test("an override's burn addresses replace the shipped list whole, up to five", () => {
    const five = [13, 14, 15, 16, 17].map(dummyAddress);
    for (const burnAddresses of [[], five.slice(0, 2), five]) {
      const read = overriding("staking.json", { burnAddresses });
      assert.deepEqual(loadStakingSettings(read).burnAddresses, burnAddresses);
    }
  });

  test("passes over keys that start with _, in a map of addresses too", () => {
    const read = overriding("staking.json", {
      _note: "my own names for the tokens",
      buy: { _label: "", label: "Buy it" },
      tokens: { _note: "no address, and no trouble" },
      holderLabels: { _note: "no address either" },
    });
    const settings = loadStakingSettings(read);
    assert.equal(settings.buy.label, "Buy it");
    assert.equal(settings.tokens.size, 3);
    assert.equal(settings.holderLabels.size, 2);
  });
});

describe("loadStakingSettings refuses", () => {
  test("a value of the wrong kind, naming the file and the key", () => {
    assert.equal(
      stakingRefusal({ network: 5 }),
      'config staking.json: "network" must be a non-empty string',
    );
    assert.equal(
      stakingRefusal({ buy: "https://swap.example/?out={address}" }),
      'config staking.json: "buy" must be an object',
    );
    assert.equal(
      stakingRefusal({ burnAddresses: dummyAddress(13) }),
      'config staking.json: "burnAddresses" must be an array',
    );
    assert.equal(
      stakingRefusal({ tokens: { [dummyAddress(11)]: "TEST" } }),
      `config staking.json: "tokens.${dummyAddress(11)}" must be an object`,
    );
    assert.equal(
      stakingRefusal({ holderLabels: { [dummyAddress(15)]: 5 } }),
      `config staking.json: "holderLabels.${dummyAddress(15)}" must be a non-empty string`,
    );
  });

  test("an address that is not base58 of 32 bytes, wherever one is given", () => {
    for (const key of ["program", "stakePool", "mint", "wrappedSolMint"]) {
      for (const value of ["nope", "1111", 5]) {
        assert.equal(
          stakingRefusal({ [key]: value }),
          `config staking.json: "${key}" must be base58, 32 bytes: ${String(value)}`,
        );
      }
    }
    assert.equal(
      stakingRefusal({ burnAddresses: [dummyAddress(13), "nope"] }),
      'config staking.json: "burnAddresses[1]" must be base58, 32 bytes: nope',
    );
    assert.equal(
      stakingRefusal({ tokens: { nope: { symbol: "TEST", name: "Test" } } }),
      'config staking.json: "tokens.nope" must be base58, 32 bytes: nope',
    );
    assert.equal(
      stakingRefusal({ holderLabels: { nope: "A market" } }),
      'config staking.json: "holderLabels.nope" must be base58, 32 bytes: nope',
    );
  });

  test("first transactions that are not two, or not two different ones, or no signatures", () => {
    const [one, two, three] = [1, 2, 3].map(dummySignature);
    const KEY = 'config staking.json: "firstTransactions';
    assert.equal(
      stakingRefusal({ firstTransactions: [one] }),
      `${KEY}" holds 1 entry; 2 are needed`,
    );
    assert.equal(
      stakingRefusal({ firstTransactions: [one, two, three] }),
      `${KEY}" holds 3 entries; 2 are needed`,
    );
    assert.equal(
      stakingRefusal({ firstTransactions: [one, one] }),
      `${KEY}[1]" repeats firstTransactions[0]: ${one}`,
    );
    assert.equal(
      stakingRefusal({ firstTransactions: [one, dummyAddress(2)] }),
      `${KEY}[1]" must be a transaction's signature: base58, 64 bytes: ${dummyAddress(2)}`,
    );
  });

  test("a key it does not take: at the file's top, in the buy link, in a token's name", () => {
    assert.equal(
      stakingRefusal({ stray: 1 }),
      "config staking.json: the file has a key it does not take: stray",
    );
    assert.equal(
      stakingRefusal({ buy: { stray: 1 } }),
      'config staking.json: "buy" has a key it does not take: stray',
    );
    const named = { symbol: "TEST", name: "Test Token", decimals: 6 };
    assert.equal(
      stakingRefusal({ tokens: { [dummyAddress(11)]: named } }),
      `config staking.json: "tokens.${dummyAddress(11)}" has a key it does not take: decimals`,
    );
  });

  test("a number of stake slots out of 1 to 80, the most one read can cover", () => {
    assert.equal(MAX_RECEIPT_SLOTS, 80);
    assertWholeBounds(
      "staking.json",
      [["receiptSlots", 1, 80]],
      loadStakingSettings,
    );
  });

  test("a pool's page whose address is not https, or holds a slot", () => {
    for (const url of [
      "http://pools.example/7",
      "https://pools.example/{address}",
      "pools.example/7",
    ]) {
      assert.equal(
        stakingRefusal({ liquidityPool: { url } }),
        `config staking.json: "liquidityPool.url" must be an https URL, without a slot: ${url}`,
      );
    }
  });

  test("a buy link that is not https, or does not hold {address} exactly once", () => {
    const refused = [
      "http://swap.example/?out={address}",
      "https://swap.example/swap",
      "https://swap.example/{address}/{address}",
      "https://swap.example/?out={mint}",
    ];
    for (const url of refused) {
      assert.equal(
        stakingRefusal({ buy: { url } }),
        `config staking.json: "buy.url" must be an https URL holding {address} exactly once: ${url}`,
      );
    }
  });

  test("a link's label that is empty, or longer than 40 characters", () => {
    for (const link of ["buy", "liquidityPool"] as const) {
      const labeled = (label: string): Record<string, unknown> => ({
        [link]: { label },
      });
      const read = overriding("staking.json", labeled(textOf(40)));
      assert.equal(loadStakingSettings(read)[link].label, textOf(40));
      assert.equal(
        stakingRefusal(labeled(textOf(41))),
        `config staking.json: "${link}.label" must be at most 40 characters`,
      );
      assert.equal(
        stakingRefusal(labeled("")),
        `config staking.json: "${link}.label" must be a non-empty string`,
      );
    }
  });

  test("a token's ticker longer than 12 characters, and a name longer than 60", () => {
    const at = dummyAddress(11);
    const longest = { symbol: textOf(12), name: textOf(60) };
    const read = overriding("staking.json", { tokens: { [at]: longest } });
    assert.deepEqual(loadStakingSettings(read).tokens.get(at), longest);
    assert.equal(
      stakingRefusal({ tokens: { [at]: { ...longest, symbol: textOf(13) } } }),
      `config staking.json: "tokens.${at}.symbol" must be at most 12 characters`,
    );
    assert.equal(
      stakingRefusal({ tokens: { [at]: { ...longest, name: textOf(61) } } }),
      `config staking.json: "tokens.${at}.name" must be at most 60 characters`,
    );
    assert.equal(
      stakingRefusal({ tokens: { [at]: { ...longest, symbol: "" } } }),
      `config staking.json: "tokens.${at}.symbol" must be a non-empty string`,
    );
  });

  test("a holder's name that is empty, or longer than 80 characters", () => {
    const at = dummyAddress(15);
    const read = overriding("staking.json", {
      holderLabels: { [at]: textOf(80) },
    });
    assert.equal(loadStakingSettings(read).holderLabels.get(at), textOf(80));
    assert.equal(
      stakingRefusal({ holderLabels: { [at]: textOf(81) } }),
      `config staking.json: "holderLabels.${at}" must be at most 80 characters`,
    );
    assert.equal(
      stakingRefusal({ holderLabels: { [at]: "" } }),
      `config staking.json: "holderLabels.${at}" must be a non-empty string`,
    );
  });

  test("more than five burn addresses, and a burn address given twice", () => {
    const six = [13, 14, 15, 16, 17, 18].map(dummyAddress);
    assert.equal(
      stakingRefusal({ burnAddresses: six }),
      'config staking.json: "burnAddresses" holds 6 entries; at most 5 are allowed',
    );
    assert.equal(
      stakingRefusal({ burnAddresses: [dummyAddress(13), dummyAddress(13)] }),
      `config staking.json: "burnAddresses[1]" repeats burnAddresses[0]: ${dummyAddress(13)}`,
    );
  });
});

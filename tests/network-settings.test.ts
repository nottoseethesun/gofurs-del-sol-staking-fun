/**
 * Tests for the two settings loaders keyed by network
 * (`lib/config/settings.ts`): a network as `chains.json` gives it, and
 * the block explorer the page links to, from `explorers.json`.
 * `tests/config-settings.test.ts` covers the module's other loaders.
 *
 * Each loader reads the shipped defaults, then a file of the test's
 * own, then one override at a time on top of the shipped defaults. A
 * wrong value is refused with a message that names the file and the
 * key. Neither file holds a number, so no test is about one out of
 * range. This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadExplorer, loadNetwork } from "../lib/config/settings.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { onlyFile, refusalOf } from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** The network the shipped files describe. */
const MAINNET = "solana-mainnet";

/** Base58 of 32 bytes, as an address or a hash is written. */
const BASE58_32_BYTES = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * A network of the tests' own, as `chains.json` holds one.
 *
 * @returns The network's settings.
 */
function testNetwork(): Readonly<Record<string, string>> {
  return {
    label: "Test Net",
    blockchain: "Solana",
    genesisHash: dummyAddress(9),
    walletChain: "solana:devnet",
    geckoTerminalNetwork: "solana-dev2",
  };
}

/** An explorer of the tests' own, as `explorers.json` holds one. */
const TEST_EXPLORER = {
  name: "Test Scan",
  address: "https://scan.example/a/{address}",
  transaction: "https://scan.example/t/{signature}",
};

/**
 * Reads why `chains.json` is refused with one override on the shipped
 * network.
 *
 * @param entry - What the override sets in the shipped network.
 * @returns The refusal.
 */
function networkRefusal(entry: unknown): string {
  return refusalOf(() =>
    loadNetwork(MAINNET, overriding("chains.json", { [MAINNET]: entry })),
  );
}

/**
 * Reads why `explorers.json` is refused with one override on the
 * shipped network's explorer.
 *
 * @param entry - What the override sets in the shipped explorer.
 * @returns The refusal.
 */
function explorerRefusal(entry: unknown): string {
  return refusalOf(() =>
    loadExplorer(MAINNET, overriding("explorers.json", { [MAINNET]: entry })),
  );
}

describe("loadNetwork", () => {
  test("ships Solana's mainnet, as the page, a wallet and the price service name it", () => {
    const { genesisHash, ...named } = loadNetwork(MAINNET, shipped);
    assert.deepEqual(named, {
      name: "solana-mainnet",
      label: "Solana Mainnet",
      blockchain: "Solana",
      walletChain: "solana:mainnet",
      geckoTerminalNetwork: "solana",
    });
    assert.match(genesisHash, BASE58_32_BYTES);
  });

  test("gives a network under the key it was asked for by", () => {
    const read = onlyFile("chains.json", { "test-net": testNetwork() });
    assert.deepEqual(loadNetwork("test-net", read), {
      name: "test-net",
      ...testNetwork(),
    });
  });

  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("chains.json", {
      [MAINNET]: { label: "My Mainnet" },
    });
    assert.deepEqual(loadNetwork(MAINNET, read), {
      ...loadNetwork(MAINNET, shipped),
      label: "My Mainnet",
    });
  });

  test("an override adds a network of its own beside the shipped one", () => {
    const read = overriding("chains.json", { "test-net": testNetwork() });
    assert.equal(loadNetwork("test-net", read).label, "Test Net");
    assert.deepEqual(loadNetwork(MAINNET, read), loadNetwork(MAINNET, shipped));
  });

  test("refuses a network the file lacks, naming the file and the network", () => {
    assert.equal(
      refusalOf(() => loadNetwork("solana-devnet", shipped)),
      'config chains.json: "solana-devnet" is missing',
    );
  });

  test("takes no name every object has for a network", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      assert.equal(
        refusalOf(() => loadNetwork(name, shipped)),
        `config chains.json: "${name}" is missing`,
      );
    }
  });

  test("refuses a value of the wrong kind, naming the file and the key", () => {
    assert.equal(
      networkRefusal({ label: 5 }),
      'config chains.json: "solana-mainnet.label" must be a non-empty string',
    );
    assert.equal(
      networkRefusal({ blockchain: "" }),
      'config chains.json: "solana-mainnet.blockchain" must be a non-empty string',
    );
    assert.equal(
      refusalOf(() =>
        loadNetwork(MAINNET, overriding("chains.json", { "test-net": "x" })),
      ),
      'config chains.json: "test-net" must be an object',
    );
  });

  test("refuses a key a network does not take, such as a name for a service the app does not ask", () => {
    assert.equal(
      networkRefusal({ stray: 1 }),
      'config chains.json: "solana-mainnet" has a key it does not take: stray',
    );
    assert.equal(
      networkRefusal({ dexToolsChain: "solana" }),
      'config chains.json: "solana-mainnet" has a key it does not take: dexToolsChain',
    );
  });

  test("refuses a network that lacks a key", () => {
    const { walletChain: _left, ...lacking } = testNetwork();
    assert.equal(
      refusalOf(() =>
        loadNetwork(
          "test-net",
          onlyFile("chains.json", { "test-net": lacking }),
        ),
      ),
      'config chains.json: "test-net.walletChain" is missing',
    );
  });

  test("refuses a genesis hash that is not base58 of 32 bytes", () => {
    for (const genesisHash of ["not base58!", "1111", 0]) {
      assert.equal(
        networkRefusal({ genesisHash }),
        `config chains.json: "solana-mainnet.genesisHash" must be base58, 32 bytes: ${String(genesisHash)}`,
      );
    }
  });

  test("refuses a wallet's name for the network that is no Wallet Standard chain id", () => {
    for (const walletChain of [
      "mainnet",
      "solana:",
      "solana:Main",
      "eip155:1",
    ]) {
      assert.equal(
        networkRefusal({ walletChain }),
        'config chains.json: "solana-mainnet.walletChain" must be a Wallet ' +
          `Standard chain id, such as solana:mainnet: ${walletChain}`,
      );
    }
  });

  test("refuses a price service's name that is not small letters, digits and hyphens", () => {
    for (const geckoTerminalNetwork of ["Solana", "solana!", "sol_ana"]) {
      assert.equal(
        networkRefusal({ geckoTerminalNetwork }),
        'config chains.json: "solana-mainnet.geckoTerminalNetwork" must be ' +
          `small letters, digits and hyphens: ${geckoTerminalNetwork}`,
      );
    }
  });

  test("checks every network in the file, and not only the one asked for", () => {
    const { label: _left, ...lacking } = testNetwork();
    const read = onlyFile("chains.json", {
      "test-net": testNetwork(),
      other: lacking,
    });
    assert.equal(
      refusalOf(() => loadNetwork("test-net", read)),
      'config chains.json: "other.label" is missing',
    );
  });

  test("passes over keys that start with _, at the file's top and inside a network", () => {
    const read = overriding("chains.json", {
      _note: "named as my wallet shows it",
      [MAINNET]: { _label: 5, label: "My Mainnet" },
    });
    assert.equal(loadNetwork(MAINNET, read).label, "My Mainnet");
  });
});

describe("loadExplorer", () => {
  test("ships Solscan, with a page for an address and one for a transaction", () => {
    assert.deepEqual(loadExplorer(MAINNET, shipped), {
      name: "Solscan",
      address: "https://solscan.io/account/{address}",
      transaction: "https://solscan.io/tx/{signature}",
    });
  });

  test("gives the explorer of the network it was asked for", () => {
    const read = onlyFile("explorers.json", {
      "test-net": TEST_EXPLORER,
      other: { ...TEST_EXPLORER, name: "Other Scan" },
    });
    assert.deepEqual(loadExplorer("test-net", read), TEST_EXPLORER);
    assert.equal(loadExplorer("other", read).name, "Other Scan");
  });

  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("explorers.json", {
      [MAINNET]: { name: "My Explorer" },
    });
    assert.deepEqual(loadExplorer(MAINNET, read), {
      ...loadExplorer(MAINNET, shipped),
      name: "My Explorer",
    });
  });

  test("refuses a network the file lacks, naming the file and the network", () => {
    assert.equal(
      refusalOf(() => loadExplorer("solana-devnet", shipped)),
      'config explorers.json: "solana-devnet" is missing',
    );
    assert.equal(
      refusalOf(() => loadExplorer("constructor", shipped)),
      'config explorers.json: "constructor" is missing',
    );
  });

  test("refuses an address page that is not https, or does not hold {address} once", () => {
    const refused = [
      "http://scan.example/a/{address}",
      "https://scan.example/a/",
      "https://scan.example/{address}/{address}",
      "https://scan.example/t/{signature}",
    ];
    for (const address of refused) {
      assert.equal(
        explorerRefusal({ address }),
        'config explorers.json: "solana-mainnet.address" must be an https ' +
          `URL holding {address} exactly once: ${address}`,
      );
    }
  });

  test("refuses a transaction page that is not https, or does not hold {signature} once", () => {
    const refused = [
      "http://scan.example/t/{signature}",
      "https://scan.example/t/",
      "https://scan.example/{signature}/{signature}",
      "https://scan.example/a/{address}",
    ];
    for (const transaction of refused) {
      assert.equal(
        explorerRefusal({ transaction }),
        'config explorers.json: "solana-mainnet.transaction" must be an ' +
          `https URL holding {signature} exactly once: ${transaction}`,
      );
    }
  });

  test("refuses a value of the wrong kind, naming the file and the key", () => {
    assert.equal(
      explorerRefusal({ name: 5 }),
      'config explorers.json: "solana-mainnet.name" must be a non-empty string',
    );
    assert.equal(
      explorerRefusal({ address: 5 }),
      'config explorers.json: "solana-mainnet.address" must be an https URL holding {address} exactly once: 5',
    );
  });

  test("refuses a key an explorer does not take, and an explorer that lacks one", () => {
    assert.equal(
      explorerRefusal({ stray: 1 }),
      'config explorers.json: "solana-mainnet" has a key it does not take: stray',
    );
    const { transaction: _left, ...lacking } = TEST_EXPLORER;
    assert.equal(
      refusalOf(() =>
        loadExplorer(
          "test-net",
          onlyFile("explorers.json", { "test-net": lacking }),
        ),
      ),
      'config explorers.json: "test-net.transaction" is missing',
    );
  });

  test("passes over keys that start with _, at the file's top and inside an explorer", () => {
    const read = overriding("explorers.json", {
      _note: "the explorer I use",
      [MAINNET]: { _name: 5, name: "My Explorer" },
    });
    assert.equal(loadExplorer(MAINNET, read).name, "My Explorer");
  });
});

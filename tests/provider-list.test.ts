/**
 * Tests of the list of the providers of the chain's past
 * (`lib/rpc/provider-list.ts`): how it is composed from what `rpc.json`
 * lists and what the person set, what the person's browser is to keep
 * after each change, and how what a person types is read.
 *
 * No message repeats what was typed, since that can hold a key.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { OwnProvider } from "../lib/config/own-settings.ts";
import {
  LONGEST_ADDRESS,
  MAX_ENDPOINTS,
} from "../lib/config/provider-shape.ts";
import {
  composeProviders,
  endpointsOf,
  keyInAddress,
  newProvider,
  providerNamed,
  readAddress,
  readKey,
  requireRoom,
  withFirst,
  withKey,
  without,
  type Provider,
} from "../lib/rpc/provider-list.ts";
import { UserError } from "../lib/user-error.ts";
import { dummySignature } from "./helpers/chain-signing.ts";
import {
  IN_PATH,
  IN_QUERY,
  KEY,
  NETWORK_LIMITS,
  OPEN,
  OTHER_KEY,
  PATH_LIMITS,
  PROVIDER_SETTINGS,
  providerNames,
} from "./helpers/history-providers.ts";

/** A provider the person added, as their browser keeps it. */
const MINE: OwnProvider = {
  name: "rpc.mine.example",
  url: `https://rpc.mine.example/${KEY}`,
};

/** What a refusal adds, in case a wallet's secret was typed. */
const NEVER_A_SECRET =
  "Never type a wallet's secret key or seed phrase anywhere in this app.";

/**
 * Composes the list from what the person set.
 *
 * @param set - What they set.
 * @returns The list.
 */
function listOf(...set: ReadonlyArray<OwnProvider>): ReadonlyArray<Provider> {
  return composeProviders(set, PROVIDER_SETTINGS);
}

/**
 * Makes providers the person added.
 *
 * @param count - How many.
 * @returns Each one, as the person's browser keeps it.
 */
function added(count: number): ReadonlyArray<OwnProvider> {
  return Array.from({ length: count }, (_, index) => ({
    name: `node${index}.example`,
    url: `https://node${index}.example/`,
  }));
}

/**
 * Finds the service of the settings that has a name.
 *
 * @param name - The name.
 * @returns The service.
 */
function service(name: string) {
  const found = PROVIDER_SETTINGS.historyEndpoints.find(
    (listed) => listed.name === name,
  );
  assert.ok(found !== undefined, name);
  return found;
}

/**
 * Reads how a change is refused.
 *
 * @param change - The change.
 * @returns The refusal's sentences and its status.
 */
function refusalOf(change: () => unknown): {
  readonly message: string;
  readonly status: number;
} {
  try {
    change();
  } catch (error) {
    assert.ok(error instanceof UserError, String(error));
    return { message: error.message, status: error.status };
  }
  throw new assert.AssertionError({ message: "it was not refused" });
}

describe("composeProviders", () => {
  test("lists what the settings list, in their order, when the person set nothing", () => {
    const list = listOf();
    assert.deepEqual(
      list.map(({ name, kind, keyPage, own }) => [name, kind, keyPage, own]),
      [
        [OPEN, "open", null, { name: OPEN }],
        [IN_PATH, "keyed", "https://path.example/keys", { name: IN_PATH }],
        [IN_QUERY, "keyed", "https://query.example/keys", { name: IN_QUERY }],
      ],
    );
    assert.deepEqual(endpointsOf(list), [
      {
        name: OPEN,
        url: "https://open.example",
        limits: NETWORK_LIMITS,
        unservedMethods: new Set(),
      },
    ]);
  });

  test("a key goes where the service's address says, and the service is asked under its own limits", () => {
    const list = listOf(
      { name: IN_PATH, key: KEY },
      { name: IN_QUERY, key: OTHER_KEY },
    );
    assert.deepEqual(
      endpointsOf(list).map(({ name, url, limits }) => [name, url, limits]),
      [
        [IN_PATH, `https://path.example/v2/${KEY}/rpc`, PATH_LIMITS],
        [
          IN_QUERY,
          `https://query.example/?api-key=${OTHER_KEY}`,
          NETWORK_LIMITS,
        ],
        [OPEN, "https://open.example", NETWORK_LIMITS],
      ],
    );
  });

  test("the person's order comes first, and what it does not name follows in the settings' order", () => {
    const list = listOf({ name: IN_QUERY }, MINE);
    assert.deepEqual(providerNames(list), [
      IN_QUERY,
      "rpc.mine.example",
      OPEN,
      IN_PATH,
    ]);
    assert.equal(list[1]?.kind, "own");
    assert.deepEqual(list[1]?.endpoint, {
      name: "rpc.mine.example",
      url: `https://rpc.mine.example/${KEY}`,
      limits: NETWORK_LIMITS,
      unservedMethods: new Set(),
    });
  });

  test("a name the settings no longer list stands for nothing", () => {
    const list = listOf({ name: "Gone", key: KEY }, { name: IN_PATH });
    assert.deepEqual(providerNames(list), [IN_PATH, OPEN, IN_QUERY]);
  });

  test("a name that comes a second time stands for nothing, whatever comes with it", () => {
    const list = listOf(
      MINE,
      { name: IN_PATH, key: KEY },
      { ...MINE, url: "https://another.example/" },
      { name: IN_PATH, key: OTHER_KEY },
    );
    assert.deepEqual(providerNames(list), [MINE.name, IN_PATH, OPEN, IN_QUERY]);
    assert.deepEqual(
      endpointsOf(list).map(({ url }) => url),
      [MINE.url, `https://path.example/v2/${KEY}/rpc`, "https://open.example"],
    );
  });

  test("a key set for a provider that needs none is not used", () => {
    const [first] = listOf({ name: OPEN, key: KEY });
    assert.equal(first?.endpoint?.url, "https://open.example");
    assert.deepEqual(first?.own, { name: OPEN });
  });

  test("what a person's browser keeps of a list composes the same list", () => {
    const list = listOf(MINE, { name: IN_PATH, key: KEY });
    const again = listOf(...list.map(({ own }) => own));
    assert.deepEqual(again, list);
  });

  test("the list ends at the most providers it may hold: one of the settings' that finds no room is left out", () => {
    const list = listOf(...added(MAX_ENDPOINTS - 1));
    assert.deepEqual(providerNames(list), [
      ...added(MAX_ENDPOINTS - 1).map(({ name }) => name),
      OPEN,
    ]);
    assert.deepEqual(
      providerNames(listOf(...added(MAX_ENDPOINTS))),
      added(MAX_ENDPOINTS).map(({ name }) => name),
    );
  });
});

describe("the changes of the list", () => {
  test("a provider moved to the front keeps its key, and the others keep their order", () => {
    const list = listOf(MINE, { name: IN_PATH, key: KEY });
    assert.deepEqual(withFirst(list, IN_PATH), [
      { name: IN_PATH, key: KEY },
      MINE,
      { name: OPEN },
      { name: IN_QUERY },
    ]);
    assert.deepEqual(withFirst(list, MINE.name), [
      MINE,
      { name: IN_PATH, key: KEY },
      { name: OPEN },
      { name: IN_QUERY },
    ]);
  });

  test("a key is set, changed and taken away, and the service keeps its place", () => {
    const list = listOf();
    const keyed = withKey(list, IN_PATH, KEY);
    assert.deepEqual(keyed, [
      { name: OPEN },
      { name: IN_PATH, key: KEY },
      { name: IN_QUERY },
    ]);
    const changed = withKey(listOf(...keyed), IN_PATH, OTHER_KEY);
    assert.deepEqual(changed[1], { name: IN_PATH, key: OTHER_KEY });
    assert.deepEqual(
      withKey(listOf(...changed), IN_PATH, null),
      list.map(({ own }) => own),
    );
  });

  test("taking out a provider the person added leaves the rest, and taking out a service takes its key away", () => {
    const list = listOf(MINE, { name: IN_PATH, key: KEY });
    assert.deepEqual(without(list, MINE.name), [
      { name: IN_PATH, key: KEY },
      { name: OPEN },
      { name: IN_QUERY },
    ]);
    assert.deepEqual(without(list, IN_PATH), [
      MINE,
      { name: IN_PATH },
      { name: OPEN },
      { name: IN_QUERY },
    ]);
  });

  test("a provider that needs no key and came with the app cannot be taken out", () => {
    assert.deepEqual(
      refusalOf(() => without(listOf(), OPEN)),
      {
        message:
          `${OPEN} comes with the app and stays in the list. Use another one ` +
          "first, and the app asks this one only when the others fail.",
        status: 422,
      },
    );
  });

  test("a name the list does not have is refused with what to do", () => {
    const refused = {
      message:
        "The list has no such provider any more. Open it again to see what " +
        "it holds.",
      status: 404,
    };
    const list = listOf();
    assert.deepEqual(
      refusalOf(() => providerNamed(list, "Gone")),
      refused,
    );
    assert.deepEqual(
      refusalOf(() => withFirst(list, "Gone")),
      refused,
    );
    assert.deepEqual(
      refusalOf(() => without(list, "Gone")),
      refused,
    );
    assert.equal(providerNamed(list, IN_PATH).name, IN_PATH);
  });
});

describe("a new provider", () => {
  test("is called by its host, with its port, and with a number when that name is taken", () => {
    const address = new URL("https://rpc.mine.example/second");
    assert.deepEqual(newProvider(listOf(), address), {
      name: "rpc.mine.example",
      url: "https://rpc.mine.example/second",
    });
    const second = newProvider(listOf(MINE), address);
    assert.equal(second.name, "rpc.mine.example (2)");
    const third = newProvider(listOf(MINE, second), address);
    assert.equal(third.name, "rpc.mine.example (3)");
    const withPort = new URL("https://rpc.mine.example:8899/");
    assert.equal(
      newProvider(listOf(MINE), withPort).name,
      "rpc.mine.example:8899",
    );
  });

  test("is refused once the list is full", () => {
    const address = new URL("https://rpc.mine.example");
    const shippedCount = PROVIDER_SETTINGS.historyEndpoints.length;
    const nearlyFull = listOf(...added(MAX_ENDPOINTS - shippedCount - 1));
    assert.equal(newProvider(nearlyFull, address).name, "rpc.mine.example");
    const full = listOf(...added(MAX_ENDPOINTS - shippedCount));
    const refused = {
      message:
        "The list holds 10 providers at most. Remove one that you added " +
        "first.",
      status: 422,
    };
    assert.deepEqual(
      refusalOf(() => newProvider(full, address)),
      refused,
    );
    assert.deepEqual(
      refusalOf(() => requireRoom(full)),
      refused,
    );
    assert.doesNotThrow(() => requireRoom(nearlyFull));
  });
});

describe("an address, as a person types it", () => {
  test("is read with the spaces around it left out", () => {
    assert.equal(
      readAddress(`  https://RPC.mine.example/${KEY}\n`).href,
      `https://rpc.mine.example/${KEY}`,
    );
  });

  test("is measured as it is written out, since that is what the browser keeps and sends", () => {
    const path = (length: number): string =>
      `https://rpc.mine.example/${"x".repeat(length - 25)}`;
    assert.equal(readAddress(path(LONGEST_ADDRESS)).href.length, 2_048);
    /*- Each of these letters takes six characters once written out. */
    const grows = `https://rpc.mine.example/${"é".repeat(400)}`;
    const long = `https://${"a.".repeat(127)}example`;
    for (const typed of [path(LONGEST_ADDRESS + 1), grows, long]) {
      assert.match(
        refusalOf(() => readAddress(typed)).message,
        /^Enter the provider's full https address/,
      );
    }
  });

  test("is refused, in words that help, when it is no full https address", () => {
    const refused: ReadonlyArray<readonly [string, string]> = [
      [
        "",
        "Enter the provider's full https address, such as " +
          "https://rpc.example.com/my-key.",
      ],
      [
        `https://rpc.mine.example/${"x".repeat(2_048)}`,
        "Enter the provider's full https address, such as " +
          "https://rpc.example.com/my-key.",
      ],
      [
        "rpc.mine.example",
        "That is not a web address. Enter the provider's full https address, " +
          `such as https://rpc.example.com/my-key. ${NEVER_A_SECRET}`,
      ],
      [
        `http://rpc.mine.example/${KEY}`,
        "The address must begin with https, so that no one on the way can " +
          "read or change what the provider answers.",
      ],
      [
        "https://rpc.mine.example/{key}",
        "The address still has a place for your key in it, in curly " +
          "brackets. Put your key there, without the brackets.",
      ],
      [
        `https://me:${KEY}@rpc.mine.example`,
        "An address with a user name or a password in it cannot be used. " +
          "Ask the provider for an address that carries a key instead.",
      ],
    ];
    for (const [typed, message] of refused) {
      assert.deepEqual(
        refusalOf(() => readAddress(typed)),
        { message, status: 422 },
      );
      assert.equal(message.includes(KEY), false);
    }
  });
});

describe("a key, as a person types it", () => {
  test("is found in the address of the service it belongs to, and in no other", () => {
    const inPath = service(IN_PATH).url;
    const inQuery = service(IN_QUERY).url;
    const path = new URL(`https://path.example/v2/${KEY}/rpc`);
    const query = new URL(`https://query.example/?api-key=${KEY}`);
    assert.equal(keyInAddress(path, inPath), KEY);
    assert.equal(keyInAddress(query, inQuery), KEY);
    assert.equal(keyInAddress(path, inQuery), null);
    assert.equal(keyInAddress(query, inPath), null);
    for (const other of [
      `https://path.example/v2/${KEY}`,
      "https://path.example/v2//rpc",
      `https://path.example/v2/${KEY}/more/rpc`,
      `https://path.example.evil.example/v2/${KEY}/rpc`,
    ]) {
      assert.equal(keyInAddress(new URL(other), inPath), null, other);
    }
  });

  test("is taken alone, or out of the whole address the service's page shows", () => {
    assert.equal(readKey(` ${KEY} `, service(IN_PATH)), KEY);
    assert.equal(
      readKey(`https://path.example/v2/${KEY}/rpc`, service(IN_PATH)),
      KEY,
    );
    assert.equal(
      readKey(`https://query.example/?api-key=${OTHER_KEY}`, service(IN_QUERY)),
      OTHER_KEY,
    );
  });

  test("is refused when it is neither: a wallet's secret, another service's address, or nothing", () => {
    const message =
      `That is not a key to ${IN_PATH}. A key is 8 to 64 letters, digits, ` +
      `dashes and underscores. Copy it from ${IN_PATH}'s page, or copy the ` +
      `whole address that page shows. ${NEVER_A_SECRET}`;
    for (const typed of [
      "",
      "short",
      "tuna ".repeat(12),
      dummySignature(7).padEnd(87, "2"),
      `https://query.example/?api-key=${KEY}`,
      "https://path.example/v2/{key}/rpc",
    ]) {
      assert.deepEqual(
        refusalOf(() => readKey(typed, service(IN_PATH))),
        { message, status: 422 },
        typed,
      );
    }
  });
});

/**
 * Tests of the changes a person makes to the providers of the chain's
 * past, under Settings, History Providers
 * (`lib/rpc/history-providers.ts`).
 *
 * A provider that is new, or has a new key, is checked before anything
 * is changed. A list is saved before it is put in force. A change that
 * is refused changes nothing, and two changes at once are made one
 * after the other. The page is told each provider's name and state,
 * and never an address or a key.
 *
 * The reads of the past are a fake here, which notes what it is asked
 * to check and to use. `chain-past-chain.test.ts` tests the real ones.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  MAX_ENDPOINTS,
  type EndpointConfig,
} from "../lib/config/rpc-settings.ts";
import type { SavedProvider } from "../lib/config/saved-settings.ts";
import {
  createHistoryProviders,
  type HistoryProviders,
} from "../lib/rpc/history-providers.ts";
import type { RpcStatus } from "../lib/rpc/rpc-decider.ts";
import { RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { UserError } from "../lib/user-error.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  IN_PATH,
  IN_QUERY,
  KEY,
  OPEN,
  OTHER_KEY,
  PROVIDER_SETTINGS,
  providerNames,
} from "./helpers/history-providers.ts";

/** A provider the person added, as it is saved. */
const MINE: SavedProvider = {
  name: "rpc.mine.example",
  url: `https://rpc.mine.example/${KEY}`,
};

/** A check no test here waits out, in milliseconds. */
const AMPLE_MS = 60_000;

/** The list of providers over fakes, and what a test reads and changes. */
interface Bench {
  /** The list, and its changes. */
  readonly providers: HistoryProviders;
  /** What was done, in order: `check NAME`, `save`, `use NAME, NAME`. */
  readonly done: Array<string>;
  /** Each provider that was checked. */
  readonly checked: Array<EndpointConfig>;
  /** Each list that was saved. */
  readonly saves: Array<ReadonlyArray<SavedProvider>>;
  /** What the fakes do, which a test may change. */
  readonly fakes: {
    /** Runs in a check's place; a check passes when it is `null`. */
    check: ((name: string, gaveUp: AbortSignal) => Promise<void>) | null;
    /** What a save throws; `null` when it is well. */
    saveFails: Error | null;
    /** How the reads say their list stands. */
    status: Pick<RpcStatus, "endpoints" | "holdRemainingMs">;
  };
}

/**
 * Opens the list over fakes.
 *
 * @param saved - What the person set before.
 * @param checkMs - How long a check may take; ample when omitted.
 * @returns The list, and what a test reads and changes.
 */
function bench(
  saved: ReadonlyArray<SavedProvider> = [],
  checkMs: number = AMPLE_MS,
): Bench {
  const done: Array<string> = [];
  const checked: Array<EndpointConfig> = [];
  const saves: Array<ReadonlyArray<SavedProvider>> = [];
  const fakes: Bench["fakes"] = {
    check: null,
    saveFails: null,
    status: { endpoints: [], holdRemainingMs: 0 },
  };
  const providers = createHistoryProviders({
    settings: PROVIDER_SETTINGS,
    saved,
    save: async (list) => {
      if (fakes.saveFails !== null) {
        throw fakes.saveFails;
      }
      done.push("save");
      saves.push(list);
    },
    checkMs,
    past: {
      check: async (endpoint, gaveUp) => {
        done.push(`check ${endpoint.name}`);
        checked.push(endpoint);
        await fakes.check?.(endpoint.name, gaveUp);
      },
      use: (endpoints) => {
        done.push(`use ${providerNames(endpoints).join(", ")}`);
      },
      status: () => ({
        network: "test-net",
        current: "",
        ...fakes.status,
      }),
    },
  });
  return { providers, done, checked, saves, fakes };
}

/**
 * Asserts that a change is refused with a sentence, and changed
 * nothing.
 *
 * @param from - The list it was asked of.
 * @param change - The change.
 * @param message - What it must say; a pattern, or the whole text.
 */
async function assertRefused(
  from: Bench,
  change: (providers: HistoryProviders) => Promise<unknown>,
  message: string | RegExp,
): Promise<void> {
  const before = from.providers.view();
  await assert.rejects(change(from.providers), (error: unknown) => {
    assert.ok(error instanceof UserError, String(error));
    if (typeof message === "string") {
      assert.equal(error.message, message);
    } else {
      assert.match(error.message, message);
    }
    assert.equal(error.message.includes(KEY), false);
    return true;
  });
  assert.deepEqual(from.providers.view(), before);
  assert.deepEqual(from.saves, []);
  assert.equal(
    from.done.some((step) => step.startsWith("use")),
    false,
  );
}

describe("what the page is shown", () => {
  test("is each provider in its order, with its state, and never an address or a key", () => {
    const { providers, fakes } = bench([MINE, { name: IN_PATH, key: KEY }]);
    fakes.status = {
      endpoints: [
        {
          name: MINE.name,
          primary: true,
          state: "down",
          why: "HTTP 503",
        },
        { name: IN_PATH, primary: false, state: "in use", why: null },
      ],
      holdRemainingMs: 1_500,
    };
    const view = providers.view();
    assert.deepEqual(view, {
      providers: [
        {
          name: MINE.name,
          kind: "own",
          keyPage: null,
          state: "down",
          why: "HTTP 503",
        },
        {
          name: IN_PATH,
          kind: "keyed",
          keyPage: "https://path.example/keys",
          state: "in use",
          why: null,
        },
        {
          name: OPEN,
          kind: "open",
          keyPage: null,
          state: "unchecked",
          why: null,
        },
        {
          name: IN_QUERY,
          kind: "keyed",
          keyPage: "https://query.example/keys",
          state: "needs a key",
          why: null,
        },
      ],
      holdRemainingMs: 1_500,
    });
    const text = JSON.stringify(view);
    assert.equal(text.includes(KEY), false);
    assert.equal(text.includes("https://rpc.mine"), false);
  });
});

describe("adding a provider", () => {
  test("checks it, saves the list with it in front, then puts that list in force", async () => {
    const { providers, done, checked, saves } = bench();
    const view = await providers.add(` https://rpc.mine.example/${KEY} `);
    assert.deepEqual(providerNames(view.providers), [
      MINE.name,
      OPEN,
      IN_PATH,
      IN_QUERY,
    ]);
    assert.deepEqual(done, [
      `check ${MINE.name}`,
      "save",
      `use ${MINE.name}, ${OPEN}`,
    ]);
    assert.equal(checked[0]?.url, MINE.url);
    assert.deepEqual(saves, [
      [MINE, { name: OPEN }, { name: IN_PATH }, { name: IN_QUERY }],
    ]);
    assert.deepEqual(providers.view(), view);
  });

  test("one that fails its check is refused with the reason, and nothing is changed", async () => {
    const from = bench();
    const reason = `${MINE.name} cannot be used: HTTP 401.`;
    from.fakes.check = async () => {
      throw new UserError(reason, 422);
    };
    await assertRefused(
      from,
      (providers) => providers.add(MINE.url ?? ""),
      reason,
    );
    assert.deepEqual(from.done, [`check ${MINE.name}`]);
  });

  test("one that does not answer in time is refused, and its check is ended", async () => {
    const from = bench([], 5);
    let ended = false;
    from.fakes.check = (_name, gaveUp) =>
      new Promise((_resolve, reject) => {
        gaveUp.addEventListener("abort", () => {
          ended = true;
          reject(new RpcStoppedError());
        });
      });
    await assertRefused(
      from,
      (providers) => providers.add(MINE.url ?? ""),
      `${MINE.name} took too long to answer, so it cannot be used now. ` +
        "Nothing was changed.",
    );
    assert.equal(ended, true);
  });

  test("a stop of the app during the check is not told as a slow provider", async () => {
    const { providers, fakes, saves } = bench();
    fakes.check = async () => {
      throw new RpcStoppedError();
    };
    await assert.rejects(providers.add(MINE.url ?? ""), RpcStoppedError);
    assert.deepEqual(saves, []);
  });

  test("an address that is no full https address is refused before anything is checked", async () => {
    const from = bench();
    await assertRefused(
      from,
      (providers) => providers.add("http://rpc.mine.example"),
      /^The address must begin with https/,
    );
    assert.deepEqual(from.done, []);
  });

  test("an address that is listed already moves its provider to the front, once it has passed its check", async () => {
    const { providers, done, saves } = bench([{ name: OPEN }, MINE]);
    const view = await providers.add(MINE.url ?? "");
    assert.deepEqual(providerNames(view.providers).slice(0, 2), [
      MINE.name,
      OPEN,
    ]);
    assert.equal(view.providers.length, 4);
    assert.equal(done[0], `check ${MINE.name}`);
    assert.deepEqual(saves[0]?.[0], MINE);
  });

  test("the address of a service that needs a key, with a key in it, sets that service's key and puts it in front", async () => {
    const { providers, checked, saves } = bench();
    const view = await providers.add(`https://query.example/?api-key=${KEY}`);
    assert.deepEqual(providerNames(view.providers), [IN_QUERY, OPEN, IN_PATH]);
    assert.equal(view.providers[0]?.kind, "keyed");
    assert.deepEqual(
      checked.map(({ name, url }) => [name, url]),
      [[IN_QUERY, `https://query.example/?api-key=${KEY}`]],
    );
    assert.deepEqual(saves[0]?.[0], { name: IN_QUERY, key: KEY });
  });
});

describe("a full list", () => {
  /** Providers the person added: as many as a list may hold. */
  const FULL: ReadonlyArray<SavedProvider> = Array.from(
    { length: MAX_ENDPOINTS },
    (_, at) => ({
      name: `node${at}.example`,
      url: `https://node${at}.example/`,
    }),
  );

  /** What one more is told. */
  const NO_ROOM =
    "The list holds 10 providers at most. Remove one that you added first.";

  test("takes no other provider, nor a service of the settings that found no room in it", async () => {
    await assertRefused(
      bench(FULL),
      async ({ add }) => add("https://rpc.other.example/"),
      NO_ROOM,
    );
    await assertRefused(
      bench(FULL),
      async ({ add }) => add(`https://path.example/v2/${KEY}/rpc`),
      NO_ROOM,
    );
  });

  test("still sets the key of a service that is in it", async () => {
    const { providers, saves } = bench([{ name: IN_PATH }, ...FULL.slice(1)]);
    await providers.add(`https://path.example/v2/${KEY}/rpc`);
    assert.deepEqual(saves, [[{ name: IN_PATH, key: KEY }, ...FULL.slice(1)]]);
  });
});

describe("setting a key", () => {
  test("checks the service with it, then saves it, and the service keeps its place", async () => {
    const { providers, done, checked, saves } = bench();
    const view = await providers.setKey(IN_PATH, KEY);
    assert.deepEqual(providerNames(view.providers), [OPEN, IN_PATH, IN_QUERY]);
    assert.deepEqual(done, [
      `check ${IN_PATH}`,
      "save",
      `use ${OPEN}, ${IN_PATH}`,
    ]);
    assert.equal(checked[0]?.url, `https://path.example/v2/${KEY}/rpc`);
    assert.deepEqual(saves, [
      [{ name: OPEN }, { name: IN_PATH, key: KEY }, { name: IN_QUERY }],
    ]);
  });

  test("a key the service does not accept is refused, and the one before it stays", async () => {
    const from = bench([{ name: IN_PATH, key: OTHER_KEY }]);
    from.fakes.check = async () => {
      throw new UserError("Path Keys cannot be used: HTTP 401.", 422);
    };
    await assertRefused(
      from,
      (providers) => providers.setKey(IN_PATH, KEY),
      "Path Keys cannot be used: HTTP 401.",
    );
    from.fakes.check = null;
    await from.providers.useFirst(OPEN);
    assert.deepEqual(from.saves[0]?.[1], { name: IN_PATH, key: OTHER_KEY });
  });

  test("a text that is no key, and a provider that takes none, are refused before anything is checked", async () => {
    const from = bench([MINE]);
    await assertRefused(
      from,
      (providers) => providers.setKey(IN_PATH, "no key"),
      /^That is not a key to Path Keys\./,
    );
    for (const name of [OPEN, MINE.name, "Gone"]) {
      await assertRefused(
        from,
        (providers) => providers.setKey(name, KEY),
        "That provider takes no key.",
      );
    }
    assert.deepEqual(from.done, []);
  });
});

describe("the order, and taking one out", () => {
  test("a provider is moved to the front without a check", async () => {
    const { providers, done } = bench([MINE]);
    const view = await providers.useFirst(OPEN);
    assert.deepEqual(providerNames(view.providers).slice(0, 2), [
      OPEN,
      MINE.name,
    ]);
    assert.deepEqual(done, ["save", `use ${OPEN}, ${MINE.name}`]);
  });

  test("a service that lacks its key cannot be first", async () => {
    await assertRefused(
      bench(),
      (providers) => providers.useFirst(IN_PATH),
      `${IN_PATH} needs your key first.`,
    );
  });

  test("a provider the person added is taken out, and a service's key is taken away", async () => {
    const { providers, done } = bench([MINE, { name: IN_PATH, key: KEY }]);
    const without = await providers.remove(MINE.name);
    assert.deepEqual(providerNames(without.providers), [
      IN_PATH,
      OPEN,
      IN_QUERY,
    ]);
    const keyless = await providers.remove(IN_PATH);
    assert.deepEqual(
      keyless.providers.map(({ name, state }) => [name, state]),
      [
        [IN_PATH, "needs a key"],
        [OPEN, "unchecked"],
        [IN_QUERY, "needs a key"],
      ],
    );
    assert.deepEqual(done, [
      "save",
      `use ${IN_PATH}, ${OPEN}`,
      "save",
      `use ${OPEN}`,
    ]);
  });

  test("the provider that needs no key, and a name that is not listed, cannot be taken out", async () => {
    await assertRefused(
      bench(),
      (providers) => providers.remove(OPEN),
      /^The Open One comes with the app and stays in the list\./,
    );
    await assertRefused(
      bench(),
      (providers) => providers.remove("Gone"),
      /^The list has no such provider any more\./,
    );
  });
});

describe("each change", () => {
  test("that cannot be saved is refused, and the list before it stays in force", async () => {
    const from = bench();
    from.fakes.saveFails = new UserError("The setting could not be saved.");
    await assertRefused(
      from,
      (providers) => providers.add(MINE.url ?? ""),
      "The setting could not be saved.",
    );
    assert.deepEqual(from.done, [`check ${MINE.name}`]);
  });

  test("starts from the list the one before it left, however long that one took", async () => {
    const { providers, fakes, saves } = bench();
    let pass: () => void = () => undefined;
    fakes.check = (name) =>
      name === MINE.name
        ? new Promise((resolve) => {
            pass = resolve;
          })
        : Promise.resolve();
    const adding = providers.add(MINE.url ?? "");
    const keying = providers.setKey(IN_PATH, KEY);
    await settleAll();
    assert.deepEqual(saves, [], "both wait for the first one's check");
    let idle = false;
    const waited = providers.idle().then(() => {
      idle = true;
    });
    await settleAll();
    assert.equal(idle, false);
    pass();
    await Promise.all([adding, keying, waited]);
    assert.deepEqual(saves.at(-1), [
      MINE,
      { name: OPEN },
      { name: IN_PATH, key: KEY },
      { name: IN_QUERY },
    ]);
  });
});

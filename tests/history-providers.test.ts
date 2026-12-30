/**
 * Tests of the changes a person makes to the providers of the chain's
 * past, under Settings, History Providers
 * (`lib/rpc/history-providers.ts`).
 *
 * The person's browser keeps the list. Each change is handed the list
 * and hands a new one back, and nothing is kept in between: two people
 * can change theirs at once. A provider that is new, or has a new key,
 * is checked before anything is changed, and a change that is refused
 * changes nothing. A view has each provider's name and state, and never
 * an address or a key.
 *
 * The lists that are read through are a fake here, which notes what it
 * is asked to check. `chain-past-lists.test.ts` tests the real ones.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { OwnProvider } from "../lib/config/own-settings.ts";
import { MAX_ENDPOINTS } from "../lib/config/provider-shape.ts";
import type { EndpointConfig } from "../lib/config/rpc-settings.ts";
import {
  createHistoryProviders,
  type HistoryProviders,
  type ProvidersChange,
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
import { underWay } from "./helpers/service-fakes.ts";

/** A person's list. */
type OwnList = ReadonlyArray<OwnProvider>;

/** A provider the person added, as their browser keeps it. */
const MINE = {
  name: "rpc.mine.example",
  url: `https://rpc.mine.example/${KEY}`,
} as const;

/** A check no test here waits out, in milliseconds. */
const AMPLE_MS = 60_000;

/** How a list is said to stand. */
type Standing = Pick<RpcStatus, "endpoints" | "holdRemainingMs">;

/** The changes over fakes, and what a test reads and changes. */
interface Bench {
  /** The view, and the changes. */
  readonly providers: HistoryProviders;
  /** Each provider that was checked, in order. */
  readonly checked: Array<EndpointConfig>;
  /** What the fakes do, which a test may change. */
  readonly fakes: {
    /** Runs in a check's place; a check passes when it is `null`. */
    check: ((name: string, gaveUp: AbortSignal) => Promise<void>) | null;
    /**
     * How each list is known to stand; `null` for one that is not in use,
     * of which nothing is known.
     */
    status: Standing | null;
    /** How a list stands once its providers have been checked. */
    checked: (own: OwnList, over: AbortSignal) => Promise<Standing>;
  };
}

/**
 * Builds the changes over fakes.
 *
 * @param checkMs - How long a check may take; ample when omitted.
 * @returns The changes, and what a test reads and changes.
 */
function bench(checkMs: number = AMPLE_MS): Bench {
  const checked: Array<EndpointConfig> = [];
  const fakes: Bench["fakes"] = {
    check: null,
    status: null,
    checked: async () => ({ endpoints: [], holdRemainingMs: 0 }),
  };
  const statusOf = (standing: Standing): RpcStatus => ({
    network: "test-net",
    current: "",
    ...standing,
  });
  const providers = createHistoryProviders({
    settings: PROVIDER_SETTINGS,
    checkMs,
    lists: {
      check: async (endpoint, gaveUp) => {
        checked.push(endpoint);
        await fakes.check?.(endpoint.name, gaveUp);
      },
      status: () => (fakes.status === null ? null : statusOf(fakes.status)),
      checked: async (own, over) => statusOf(await fakes.checked(own, over)),
    },
  });
  return { providers, checked, fakes };
}

/**
 * Asserts that a change is refused with a sentence, which shows no key.
 *
 * @param at - The changes.
 * @param change - The change.
 * @param message - What it must say; a pattern, or the whole text.
 */
async function assertRefused(
  at: Bench,
  change: (providers: HistoryProviders) => Promise<ProvidersChange>,
  message: string | RegExp,
): Promise<void> {
  await assert.rejects(change(at.providers), (error: unknown) => {
    assert.ok(error instanceof UserError, String(error));
    if (typeof message === "string") {
      assert.equal(error.message, message);
    } else {
      assert.match(error.message, message);
    }
    assert.equal(error.message.includes(KEY), false);
    return true;
  });
}

describe("what the person is shown", () => {
  test("is each provider in its order, with its state, and never an address or a key", () => {
    const { providers, fakes } = bench();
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
    const view = providers.view([MINE, { name: IN_PATH, key: KEY }]);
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

  test("of a list that is not in use is that each provider is unchecked, or needs a key", () => {
    const { providers } = bench();
    const view = providers.view([MINE]);
    assert.deepEqual(
      view.providers.map(({ name, state, why }) => [name, state, why]),
      [
        [MINE.name, "unchecked", null],
        [OPEN, "unchecked", null],
        [IN_PATH, "needs a key", null],
        [IN_QUERY, "needs a key", null],
      ],
    );
    assert.equal(view.holdRemainingMs, 0);
  });

  test("is how each stands once the list has been checked for the request, when it asks for that", async () => {
    const { providers, fakes } = bench();
    const asked: Array<unknown> = [];
    fakes.checked = async (own, over) => {
      asked.push(own, over);
      return {
        endpoints: [
          { name: MINE.name, primary: true, state: "down", why: "HTTP 503" },
          { name: OPEN, primary: false, state: "in use", why: null },
        ],
        holdRemainingMs: 0,
      };
    };
    const own = [MINE];
    const over = underWay();
    const view = await providers.checked(own, over);
    assert.deepEqual(asked, [own, over]);
    assert.deepEqual(
      view.providers.map(({ name, state, why }) => [name, state, why]),
      [
        [MINE.name, "down", "HTTP 503"],
        [OPEN, "in use", null],
        [IN_PATH, "needs a key", null],
        [IN_QUERY, "needs a key", null],
      ],
    );
  });
});

describe("adding a provider", () => {
  test("checks it, then hands back the list with it in front", async () => {
    const { providers, checked } = bench();
    const { own, view } = await providers.add([], ` ${MINE.url} `, underWay());
    assert.deepEqual(
      checked.map(({ name, url }) => [name, url]),
      [[MINE.name, MINE.url]],
    );
    assert.deepEqual(own, [
      MINE,
      { name: OPEN },
      { name: IN_PATH },
      { name: IN_QUERY },
    ]);
    assert.deepEqual(providerNames(view.providers), [
      MINE.name,
      OPEN,
      IN_PATH,
      IN_QUERY,
    ]);
    assert.deepEqual(providers.view(own), view);
  });

  test("one that fails its check is refused with the reason, and nothing is changed", async () => {
    const at = bench();
    const reason = `${MINE.name} cannot be used: HTTP 401.`;
    at.fakes.check = async () => {
      throw new UserError(reason, 422);
    };
    await assertRefused(at, ({ add }) => add([], MINE.url, underWay()), reason);
    assert.equal(at.checked.length, 1);
  });

  test("one that does not answer in time is refused, and its check is ended", async () => {
    const at = bench(5);
    let ended = false;
    at.fakes.check = (_name, gaveUp) =>
      new Promise((_resolve, reject) => {
        gaveUp.addEventListener("abort", () => {
          ended = true;
          reject(new RpcStoppedError());
        });
      });
    await assertRefused(
      at,
      ({ add }) => add([], MINE.url, underWay()),
      `${MINE.name} took too long to answer, so it cannot be used now. ` +
        "Nothing was changed.",
    );
    assert.equal(ended, true);
  });

  test("a stop of the app during the check is not told as a slow provider", async () => {
    const { providers, fakes } = bench();
    fakes.check = async () => {
      throw new RpcStoppedError();
    };
    await assert.rejects(
      providers.add([], MINE.url, underWay()),
      RpcStoppedError,
    );
  });

  test("a check ends as soon as its request is over", async () => {
    const { providers, fakes } = bench();
    fakes.check = (_name, gaveUp) =>
      new Promise((_resolve, reject) => {
        gaveUp.addEventListener("abort", () => {
          reject(new RpcStoppedError());
        });
      });
    const over = new AbortController();
    const adding = providers.add([], MINE.url, over.signal);
    const setting = providers.setKey([], IN_PATH, KEY, over.signal);
    const heard = Promise.allSettled([adding, setting]);
    await settleAll();
    over.abort();
    for (const result of await heard) {
      assert.ok(result.status === "rejected");
      assert.ok(result.reason instanceof RpcStoppedError);
    }
  });

  test("an address that is no full https address is refused before anything is checked", async () => {
    const at = bench();
    await assertRefused(
      at,
      ({ add }) => add([], "http://rpc.mine.example", underWay()),
      /^The address must begin with https/,
    );
    assert.deepEqual(at.checked, []);
  });

  test("an address that is listed already moves its provider to the front, once it has passed its check", async () => {
    const { providers, checked } = bench();
    const { own } = await providers.add(
      [{ name: OPEN }, MINE],
      MINE.url,
      underWay(),
    );
    assert.deepEqual(own, [
      MINE,
      { name: OPEN },
      { name: IN_PATH },
      { name: IN_QUERY },
    ]);
    assert.deepEqual(providerNames(checked), [MINE.name]);
  });

  test("the address of a service that needs a key, with a key in it, sets that service's key and puts it in front", async () => {
    const { providers, checked } = bench();
    const { own, view } = await providers.add(
      [],
      `https://query.example/?api-key=${KEY}`,
      underWay(),
    );
    assert.deepEqual(own, [
      { name: IN_QUERY, key: KEY },
      { name: OPEN },
      { name: IN_PATH },
    ]);
    assert.equal(view.providers[0]?.kind, "keyed");
    assert.deepEqual(
      checked.map(({ name, url }) => [name, url]),
      [[IN_QUERY, `https://query.example/?api-key=${KEY}`]],
    );
  });
});

describe("a full list", () => {
  /** Providers the person added: as many as a list may hold. */
  const FULL: OwnList = Array.from({ length: MAX_ENDPOINTS }, (_, at) => ({
    name: `node${at}.example`,
    url: `https://node${at}.example/`,
  }));

  /** What one more is told. */
  const NO_ROOM =
    "The list holds 10 providers at most. Remove one that you added first.";

  test("takes no other provider, nor a service of the settings that found no room in it", async () => {
    await assertRefused(
      bench(),
      ({ add }) => add(FULL, "https://rpc.other.example/", underWay()),
      NO_ROOM,
    );
    await assertRefused(
      bench(),
      ({ add }) => add(FULL, `https://path.example/v2/${KEY}/rpc`, underWay()),
      NO_ROOM,
    );
  });

  test("still sets the key of a service that is in it", async () => {
    const { own } = await bench().providers.add(
      [{ name: IN_PATH }, ...FULL.slice(1)],
      `https://path.example/v2/${KEY}/rpc`,
      underWay(),
    );
    assert.deepEqual(own, [{ name: IN_PATH, key: KEY }, ...FULL.slice(1)]);
  });
});

describe("setting a key", () => {
  test("checks the service with it, and the service keeps its place", async () => {
    const { providers, checked } = bench();
    const { own, view } = await providers.setKey([], IN_PATH, KEY, underWay());
    assert.deepEqual(own, [
      { name: OPEN },
      { name: IN_PATH, key: KEY },
      { name: IN_QUERY },
    ]);
    assert.deepEqual(providerNames(view.providers), [OPEN, IN_PATH, IN_QUERY]);
    assert.equal(checked[0]?.url, `https://path.example/v2/${KEY}/rpc`);
  });

  test("a key the service does not accept is refused", async () => {
    const at = bench();
    at.fakes.check = async () => {
      throw new UserError("Path Keys cannot be used: HTTP 401.", 422);
    };
    await assertRefused(
      at,
      ({ setKey }) =>
        setKey([{ name: IN_PATH, key: OTHER_KEY }], IN_PATH, KEY, underWay()),
      "Path Keys cannot be used: HTTP 401.",
    );
  });

  test("a text that is no key, and a provider that takes none, are refused before anything is checked", async () => {
    const at = bench();
    await assertRefused(
      at,
      ({ setKey }) => setKey([MINE], IN_PATH, "no key", underWay()),
      /^That is not a key to Path Keys\./,
    );
    for (const name of [OPEN, MINE.name, "Gone"]) {
      await assertRefused(
        at,
        ({ setKey }) => setKey([MINE], name, KEY, underWay()),
        "That provider takes no key.",
      );
    }
    assert.deepEqual(at.checked, []);
  });
});

describe("the order, and taking one out", () => {
  test("the providers are put into the order asked for, each with its address or its key, without a check", async () => {
    const { providers, checked } = bench();
    const before = [MINE, { name: IN_PATH, key: KEY }];
    const { own, view } = await providers.setOrder(before, [
      IN_QUERY,
      IN_PATH,
      OPEN,
      MINE.name,
    ]);
    assert.deepEqual(own, [
      { name: IN_QUERY },
      { name: IN_PATH, key: KEY },
      { name: OPEN },
      MINE,
    ]);
    assert.deepEqual(
      view.providers.map(({ name, state }) => [name, state]),
      [
        [IN_QUERY, "needs a key"],
        [IN_PATH, "unchecked"],
        [OPEN, "unchecked"],
        [MINE.name, "unchecked"],
      ],
    );
    assert.deepEqual(checked, []);
  });

  test("a provider the order leaves out comes after the others as it stood, and a name that is not listed is passed over", async () => {
    const { providers } = bench();
    const { own } = await providers.setOrder([MINE], ["Gone", IN_QUERY]);
    assert.deepEqual(providerNames(own), [IN_QUERY, MINE.name, OPEN, IN_PATH]);
  });

  test("a provider the person added is taken out, and a service's key is taken away", async () => {
    const { providers, checked } = bench();
    const without = await providers.remove(
      [MINE, { name: IN_PATH, key: KEY }],
      MINE.name,
    );
    assert.deepEqual(without.own, [
      { name: IN_PATH, key: KEY },
      { name: OPEN },
      { name: IN_QUERY },
    ]);
    const keyless = await providers.remove(without.own, IN_PATH);
    assert.deepEqual(keyless.own, [
      { name: IN_PATH },
      { name: OPEN },
      { name: IN_QUERY },
    ]);
    assert.deepEqual(
      keyless.view.providers.map(({ name, state }) => [name, state]),
      [
        [IN_PATH, "needs a key"],
        [OPEN, "unchecked"],
        [IN_QUERY, "needs a key"],
      ],
    );
    assert.deepEqual(checked, []);
  });

  test("the provider that needs no key, and a name that is not listed, cannot be taken out", async () => {
    await assertRefused(
      bench(),
      ({ remove }) => remove([], OPEN),
      /^The Open One comes with the app and stays in the list\./,
    );
    await assertRefused(
      bench(),
      ({ remove }) => remove([], "Gone"),
      /^The list has no such provider any more\./,
    );
  });
});

describe("two people's changes at once", () => {
  test("each starts from its own list and ends with its own, whichever check ends first", async () => {
    const { providers, fakes } = bench();
    let pass: () => void = () => undefined;
    fakes.check = (name) =>
      name === MINE.name
        ? new Promise((resolve) => {
            pass = resolve;
          })
        : Promise.resolve();
    const adding = providers.add([], MINE.url, underWay());
    const keyed = await providers.setKey(
      [{ name: IN_QUERY }],
      IN_PATH,
      KEY,
      underWay(),
    );
    assert.deepEqual(keyed.own, [
      { name: IN_QUERY },
      { name: OPEN },
      { name: IN_PATH, key: KEY },
    ]);
    await settleAll();
    pass();
    const added = await adding;
    assert.deepEqual(added.own, [
      MINE,
      { name: OPEN },
      { name: IN_PATH },
      { name: IN_QUERY },
    ]);
  });
});

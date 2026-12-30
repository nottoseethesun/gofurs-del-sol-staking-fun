/**
 * Tests of the routes of the rpc endpoints and of the providers of the
 * chain's past (`app/staking/server/settings-routes.ts`).
 *
 * Each request brings the person's own order or list along, since only
 * their browser keeps it. A read answers with how that one stands, checked
 * for the answer where the client asks for that. A change
 * hands on exactly what the client sent, once it fits its schema, and
 * answers with the new list: once as it is to be kept, and once as it is
 * shown. A change that is refused reaches the client as its sentence.
 * What makes the changes is a fake (`tests/helpers/server-settings.ts`),
 * with its own tests in `history-providers.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MAX_ENDPOINTS } from "../lib/config/provider-shape.ts";
import type { RpcStatus } from "../lib/rpc/rpc-decider.ts";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import { UserError } from "../lib/user-error.ts";
import {
  HOST,
  ORIGIN,
  errorOf,
  pageChange,
  pagePost,
  pageRead,
} from "./helpers/http-requests.ts";
import { SLOW_CHECK } from "../app/staking/server/settings-routes.ts";
import { settle } from "./helpers/fake-clock.ts";
import { askedIn, sampleRpcStatus, signalOf } from "./helpers/server-fakes.ts";
import {
  sampleChange,
  sampleOwn,
  sampleProviders,
  settingsWorld,
} from "./helpers/server-settings.ts";

/** A key made up for these tests, with no real one's look. */
const KEY = "a-made-up-key";

/**
 * Each change the client can ask for: its path, a body that fits, and
 * the call it makes, after the person's list.
 */
const CHANGES: ReadonlyArray<
  readonly [
    path: string,
    body: Readonly<Record<string, unknown>>,
    call: string,
    args: ReadonlyArray<unknown>,
  ]
> = [
  [
    API_PATHS.addProvider,
    { address: `https://rpc.mine.example/${KEY}` },
    "add",
    [`https://rpc.mine.example/${KEY}`],
  ],
  [
    API_PATHS.providerKey,
    { name: "The Keyed One", key: KEY },
    "setKey",
    ["The Keyed One", KEY],
  ],
  [
    API_PATHS.orderProviders,
    { names: ["The Open One", "rpc.mine.example"] },
    "setOrder",
    [["The Open One", "rpc.mine.example"]],
  ],
  [
    API_PATHS.removeProvider,
    { name: "rpc.mine.example" },
    "remove",
    ["rpc.mine.example"],
  ],
];

describe("the rpc endpoints", () => {
  test("are answered as they stand, for the order the request brings along", async () => {
    const order = ["second", "first"];
    for (const [body, asked] of [
      [{ own: { rpcOrder: order } }, order],
      [{ own: { usdPriceMinutes: 5 } }, []],
      [{}, []],
    ] as const) {
      const world = settingsWorld();
      const response = await world.handler(pageChange(API_PATHS.rpc, body));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), sampleRpcStatus());
      assert.deepEqual(world.calls, [{ name: "status", args: [asked] }]);
    }
  });

  test("are asked for afresh with each request", async () => {
    const failedOver: RpcStatus = {
      network: "testnet",
      current: "second",
      holdRemainingMs: 1_500,
      endpoints: [
        { name: "first", primary: true, state: "down", why: "no answer" },
        { name: "second", primary: false, state: "in use", why: null },
      ],
    };
    const statuses = [sampleRpcStatus(), failedOver];
    const { handler } = settingsWorld({
      status: async () => statuses.shift() ?? failedOver,
    });
    for (const expected of [sampleRpcStatus(), failedOver]) {
      const response = await handler(pageChange(API_PATHS.rpc, {}));
      assert.deepEqual(await response.json(), expected);
    }
  });

  test("an order that no browser of the app would send is refused, and nothing is asked", async () => {
    const world = settingsWorld();
    const refused: ReadonlyArray<readonly [unknown, string]> = [
      ["first", '"own/rpcOrder" must be array.'],
      [
        ["first", ""],
        '"own/rpcOrder/1" must NOT have fewer than 1 characters.',
      ],
      [
        Array.from({ length: MAX_ENDPOINTS + 1 }, (_, at) => `rpc ${at}`),
        `"own/rpcOrder" must NOT have more than ${MAX_ENDPOINTS} items.`,
      ],
    ];
    for (const [rpcOrder, sentence] of refused) {
      const response = await world.handler(
        pageChange(API_PATHS.rpc, { own: { rpcOrder } }),
      );
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, []);
  });

  test("are told to the app's own client alone, in the answer to a request that holds the order", async () => {
    const world = settingsWorld();
    const elsewhere = await world.handler(
      pagePost(API_PATHS.rpc, "{}", { origin: "https://elsewhere.example" }),
    );
    assert.equal(elsewhere.status, 403);
    const asRead = await world.handler(pageRead(API_PATHS.rpc));
    assert.equal(asRead.status, 404);
    assert.deepEqual(world.calls, []);
  });
});

describe("the providers of the chain's past", () => {
  test("are answered as they stand, for the list the request brings along", async () => {
    for (const [body, list] of [
      [{ own: { historyProviders: sampleOwn() } }, sampleOwn()],
      [{ own: { usdPriceMinutes: 5 } }, []],
      [{}, []],
    ] as const) {
      const world = settingsWorld();
      const response = await world.handler(
        pageChange(API_PATHS.providers, body),
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), sampleProviders());
      assert.deepEqual(world.calls, [{ name: "view", args: [list] }]);
    }
  });

  test("are checked first when the request asks for that, for as long as the request goes on", async () => {
    const own = { historyProviders: sampleOwn() };
    const world = settingsWorld();
    const response = await world.handler(
      pageChange(API_PATHS.providers, { check: true, own }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), sampleProviders());
    assert.deepEqual(askedIn(world.calls), [
      { name: "checked", args: [sampleOwn()] },
    ]);
    assert.equal(signalOf(world.calls[0]).aborted, false);
    for (const check of [false, null]) {
      const { handler, calls } = settingsWorld();
      await handler(pageChange(API_PATHS.providers, { check, own }));
      assert.deepEqual(calls, [{ name: "view", args: [sampleOwn()] }]);
    }
  });

  test("that take too long to check are answered 503 with a sentence, and the check is told that its request is over", async () => {
    const world = settingsWorld({
      checkDeadlineMs: 2,
      providers: { checked: () => new Promise(() => undefined) },
    });
    const response = await world.handler(
      pageChange(API_PATHS.providers, { check: true }),
    );
    assert.equal(response.status, 503);
    assert.equal(await errorOf(response), SLOW_CHECK);
    assert.equal(signalOf(world.calls[0]).aborted, true);
  });

  test("an addition or a key, whose provider is checked first, is told as soon as its browser is gone", async () => {
    const never = (): Promise<never> => new Promise(() => undefined);
    const world = settingsWorld({ providers: { add: never, setKey: never } });
    for (const [path, body] of CHANGES.slice(0, 2)) {
      const leaving = new AbortController();
      void world.handler(
        new Request(pageChange(path, body), { signal: leaving.signal }),
      );
      await settle();
      const over = signalOf(world.calls.at(-1));
      assert.equal(over.aborted, false, path);
      leaving.abort();
      assert.equal(over.aborted, true, path);
    }
    assert.equal(world.calls.length, 2);
  });

  test("each change is handed on as it was sent, with the list, and answered with the new one", async () => {
    for (const [path, body, name, args] of CHANGES) {
      for (const own of [sampleOwn(), null]) {
        const world = settingsWorld();
        const response = await world.handler(
          pageChange(
            path,
            own === null ? body : { ...body, own: { historyProviders: own } },
          ),
        );
        assert.equal(response.status, 200, path);
        assert.deepEqual(await response.json(), sampleChange(), path);
        assert.deepEqual(
          askedIn(world.calls),
          [{ name, args: [own ?? [], ...args] }],
          path,
        );
      }
    }
  });

  test("a list that no browser of the app would send is refused, and nothing of it is repeated", async () => {
    const world = settingsWorld();
    const refused: ReadonlyArray<readonly [unknown, string]> = [
      [
        [{ name: "rpc.mine.example", url: `http://rpc.mine.example/${KEY}` }],
        '"own/historyProviders/0/url" must be an https address.',
      ],
      [
        [{ name: "The Keyed One", key: `${KEY}!` }],
        '"own/historyProviders/0/key" must be a key to an rpc service.',
      ],
      [
        [{ name: "The Keyed One", secret: KEY }],
        'The request has a field it does not take: "secret".',
      ],
    ];
    for (const [historyProviders, sentence] of refused) {
      const response = await world.handler(
        pageChange(API_PATHS.providers, { own: { historyProviders } }),
      );
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, []);
    assert.equal(world.lines.join().includes(KEY), false);
  });

  test("a change that lacks a field, holds a stray one, or one of the wrong kind is refused, and the list is not asked", async () => {
    const world = settingsWorld();
    const refused: ReadonlyArray<readonly [string, unknown, string]> = [
      [API_PATHS.addProvider, {}, 'The request needs "address".'],
      [API_PATHS.addProvider, { address: 7 }, '"address" must be string.'],
      [
        API_PATHS.providerKey,
        { name: "The Keyed One" },
        'The request needs "key".',
      ],
      [API_PATHS.orderProviders, {}, 'The request needs "names".'],
      [
        API_PATHS.orderProviders,
        { names: "The Open One" },
        '"names" must be array.',
      ],
      [
        API_PATHS.removeProvider,
        { name: "rpc.mine.example", force: true },
        'The request has a field it does not take: "force".',
      ],
      [
        API_PATHS.removeProvider,
        { name: "" },
        '"name" must NOT have fewer than 1 characters.',
      ],
    ];
    for (const [path, body, sentence] of refused) {
      const response = await world.handler(pageChange(path, body));
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, []);
  });

  test("an address or a key that is too long is refused without repeating it, in the answer and in the log", async () => {
    const world = settingsWorld();
    const long = KEY.padEnd(4_097, "x");
    for (const [path, body, field] of [
      [API_PATHS.addProvider, { address: long }, "address"],
      [API_PATHS.providerKey, { name: "The Keyed One", key: long }, "key"],
    ] as const) {
      const response = await world.handler(pageChange(path, body));
      assert.equal(response.status, 400);
      assert.equal(
        await errorOf(response),
        `"${field}" must NOT have more than 4096 characters.`,
      );
    }
    assert.deepEqual(world.calls, []);
    assert.equal(world.lines.length, 2);
    assert.equal(world.lines.join().includes(KEY), false);
  });

  test("a change that is refused reaches the client as its sentence and status, and the log has the same, without the key", async () => {
    const sentence = "The Keyed One cannot be used: HTTP 401.";
    const world = settingsWorld({
      providers: {
        setKey: async () => {
          throw new UserError(sentence, 422);
        },
      },
    });
    const response = await world.handler(
      pageChange(API_PATHS.providerKey, { name: "The Keyed One", key: KEY }),
    );
    assert.equal(response.status, 422);
    assert.equal(await errorOf(response), sentence);
    assert.deepEqual(world.lines, [
      `[http] POST ${API_PATHS.providerKey}: answered 422: ${sentence}`,
    ]);
  });

  test("a change is taken from the app's own client alone", async () => {
    for (const [path, body] of CHANGES) {
      const world = settingsWorld();
      const text = JSON.stringify(body);
      const elsewhere = await world.handler(
        pagePost(path, text, { origin: "https://elsewhere.example" }),
      );
      assert.equal(elsewhere.status, 403, path);
      const unmarked = await world.handler(
        new Request(`${ORIGIN}${path}`, {
          method: "POST",
          headers: { host: HOST, origin: ORIGIN },
          body: text,
        }),
      );
      assert.equal(unmarked.status, 403, path);
      const asRead = await world.handler(pageRead(path));
      assert.equal(asRead.status, 404, path);
      assert.deepEqual(world.calls, [], path);
    }
  });
});

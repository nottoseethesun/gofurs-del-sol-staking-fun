/**
 * Tests of the routes of what a person sets in the app's Settings menu
 * (`app/staking/server/settings-routes.ts`): the providers of the
 * chain's past, and how often the prices in US dollars are asked for.
 *
 * Each read answers with what stands. Each change hands on exactly
 * what the page sent, once it fits its schema, and answers with what
 * stands from then on. A change that is refused reaches the page as
 * its sentence. The list and the frequency are fakes
 * (`tests/helpers/server-settings.ts`), with their own tests in
 * `history-providers.test.ts` and `price-frequency.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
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
import {
  sampleFrequency,
  sampleProviders,
  settingsWorld,
} from "./helpers/server-settings.ts";

/** A key made up for these tests, with no real one's look. */
const KEY = "a-made-up-key";

/**
 * Each change the page can ask for: its path, a body that fits, and
 * the call it makes.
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
    API_PATHS.firstProvider,
    { name: "The Open One" },
    "useFirst",
    ["The Open One"],
  ],
  [
    API_PATHS.removeProvider,
    { name: "rpc.mine.example" },
    "remove",
    ["rpc.mine.example"],
  ],
];

describe("the providers of the chain's past", () => {
  test("are answered as they stand, in their order", async () => {
    const world = settingsWorld();
    const response = await world.handler(pageRead(API_PATHS.providers));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), sampleProviders());
    assert.deepEqual(world.calls, [{ name: "view", args: [] }]);
  });

  test("each change is handed on as it was sent, and answered with the whole list", async () => {
    for (const [path, body, name, args] of CHANGES) {
      const world = settingsWorld();
      const response = await world.handler(pageChange(path, body));
      assert.equal(response.status, 200, path);
      assert.deepEqual(await response.json(), sampleProviders(), path);
      assert.deepEqual(world.calls, [{ name, args }], path);
    }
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
      [API_PATHS.firstProvider, {}, 'The request needs "name".'],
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

  test("a change the list refuses reaches the page as its sentence and status, and the log has the same, without the key", async () => {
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

  test("a change is taken from the app's own page alone", async () => {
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

describe("how often the prices are asked for", () => {
  test("is answered with the choices", async () => {
    const world = settingsWorld();
    const response = await world.handler(pageRead(API_PATHS.priceFrequency));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), sampleFrequency());
    assert.deepEqual(world.calls, [{ name: "frequency", args: [] }]);
  });

  test("is picked by its minutes, and answered as it stands then", async () => {
    const world = settingsWorld();
    const response = await world.handler(
      pageChange(API_PATHS.priceFrequency, { minutes: 45 }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ...sampleFrequency(),
      minutes: 45,
    });
    assert.deepEqual(world.calls, [{ name: "pick", args: [45] }]);
  });

  test("is refused when it is no whole number of minutes within a day", async () => {
    const world = settingsWorld();
    const refused: ReadonlyArray<readonly [unknown, string]> = [
      [undefined, 'The request needs "minutes".'],
      ["45", '"minutes" must be integer.'],
      [2.5, '"minutes" must be integer.'],
      [0, '"minutes" must be >= 1.'],
      [1_441, '"minutes" must be <= 1440.'],
    ];
    for (const [minutes, sentence] of refused) {
      const response = await world.handler(
        pageChange(API_PATHS.priceFrequency, { minutes }),
      );
      assert.equal(response.status, 400, String(minutes));
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, []);
  });

  test("a pick that could not be saved reaches the page as its sentence, and the log", async () => {
    const sentence = "The setting could not be saved: no space left.";
    const world = settingsWorld({
      frequency: {
        pick: async () => {
          throw new UserError(sentence, 500);
        },
      },
    });
    const response = await world.handler(
      pageChange(API_PATHS.priceFrequency, { minutes: 45 }),
    );
    assert.equal(response.status, 500);
    assert.equal(await errorOf(response), sentence);
    assert.deepEqual(world.lines, [
      `[http] POST ${API_PATHS.priceFrequency}: answered 500: ${sentence}`,
    ]);
  });
});

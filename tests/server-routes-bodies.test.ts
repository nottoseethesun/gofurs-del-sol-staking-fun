/**
 * Tests of the request bodies of the app's API
 * (`app/staking/server/routes.ts`, with the schemas in
 * `lib/staking/api-schema.ts`): a body that fits is handed to the
 * staking service or the tracker, with its amounts as whole numbers of
 * any size. A body that does not fit is refused with a 400 and a
 * sentence that names the field, before the service is asked anything.
 *
 * The service and the tracker are fakes (`tests/helpers/server-fakes.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ownSettingsOf, type OwnSettings } from "../lib/config/own-settings.ts";
import {
  LONGEST_ADDRESS,
  LONGEST_NAME,
  MAX_ENDPOINTS,
} from "../lib/config/provider-shape.ts";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import { WITH_OWN_BYTES } from "../lib/staking/api-schema.ts";
import {
  HOST,
  ORIGIN,
  errorOf,
  pageChange,
  pagePost,
} from "./helpers/http-requests.ts";
import {
  apiWorld,
  sampleOwnSettings,
  sampleWallet,
} from "./helpers/server-fakes.ts";

/** The path a signed transaction is sent to. */
const SIGNED = txPath(API_PATHS.signed, "tx-9");

/**
 * Writes a stake's body, with some of its fields changed.
 *
 * @param changes - The fields to change, or to add.
 * @returns The body.
 */
function stakeBody(changes: Readonly<Record<string, unknown>> = {}): unknown {
  return {
    wallet: sampleWallet(),
    amount: "1500000",
    lockupSeconds: 7_776_000,
    nonce: 3,
    ...changes,
  };
}

/**
 * Writes the body of a claim or an unstake, with some of its fields
 * changed.
 *
 * @param changes - The fields to change, or to add.
 * @returns The body.
 */
function actionBody(changes: Readonly<Record<string, unknown>> = {}): unknown {
  return { wallet: sampleWallet(), nonce: 3, unwrap: false, ...changes };
}

/**
 * Writes the most a person can set: a full order of the rpc endpoints,
 * and a full list of providers, each with the longest name and the
 * longest address there may be.
 *
 * @returns What their browser keeps.
 */
function mostSettings(): OwnSettings {
  const start = "https://rpc.mine.example/";
  const names = Array.from({ length: MAX_ENDPOINTS }, (_, at) =>
    `${at}`.padEnd(LONGEST_NAME, "n"),
  );
  return {
    usdPriceMinutes: 1_440,
    rpcOrder: names,
    historyProviders: names.map((name, at) => ({
      name,
      url: `${start}${at}`.padEnd(LONGEST_ADDRESS, "a"),
    })),
  };
}

/**
 * Reads the signal a prepare was handed.
 *
 * @param args - What the fake service was called with.
 * @returns The signal.
 */
function signalIn(args: ReadonlyArray<unknown> | undefined): AbortSignal {
  const signal = args?.[1];
  assert.ok(signal instanceof AbortSignal);
  return signal;
}

describe("a body that fits", () => {
  test("a stake being considered is previewed with its amount and lock-up as whole numbers, for no wallet or the one named", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const bodies = [
      { amount: "1500000", lockupSeconds: 7_776_000 },
      { amount: "1500000", lockupSeconds: 7_776_000, wallet },
      { amount: "0", lockupSeconds: 1, wallet: null },
    ];
    for (const body of bodies) {
      const response = await world.handler(pageChange(API_PATHS.preview, body));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), world.views.preview);
    }
    assert.deepEqual(world.calls, [
      { name: "preview", args: [null, 1_500_000n, 7_776_000n] },
      { name: "preview", args: [wallet, 1_500_000n, 7_776_000n] },
      { name: "preview", args: [null, 0n, 1n] },
    ]);
  });

  test("an amount of twenty digits is read exactly, where a number would lose its last digits", async () => {
    const world = apiWorld();
    const response = await world.handler(
      pageChange(API_PATHS.preview, {
        amount: "18446744073709551615",
        lockupSeconds: 10_000_000_000,
      }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(world.calls, [
      {
        name: "preview",
        args: [null, 18_446_744_073_709_551_615n, 10_000_000_000n],
      },
    ]);
  });

  test("a stake is prepared with the wallet, the amount, the lock-up and the stake's number", async () => {
    const world = apiWorld();
    const response = await world.handler(
      pageChange(API_PATHS.stake, stakeBody()),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), world.views.transaction);
    assert.equal(world.calls.length, 1);
    assert.equal(world.calls[0]?.name, "prepareStake");
    assert.deepEqual(world.calls[0]?.args[0], {
      wallet: sampleWallet(),
      amount: 1_500_000n,
      lockupSeconds: 7_776_000n,
      nonce: 3,
    });
    assert.equal(signalIn(world.calls[0]?.args).aborted, false);
  });

  test("a claim and an unstake are prepared for the stake the body names, unwrapping or not", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const claim = await world.handler(
      pageChange(API_PATHS.claim, actionBody()),
    );
    const unstake = await world.handler(
      pageChange(API_PATHS.unstake, actionBody({ nonce: 0, unwrap: true })),
    );
    assert.equal(claim.status, 200);
    assert.equal(unstake.status, 200);
    assert.deepEqual(await claim.json(), world.views.transaction);
    assert.deepEqual(
      world.calls.map((call) => [call.name, call.args[0]]),
      [
        ["prepareClaim", { wallet, nonce: 3, unwrap: false }],
        ["prepareUnstake", { wallet, nonce: 0, unwrap: true }],
      ],
    );
    for (const call of world.calls) {
      assert.equal(signalIn(call.args).aborted, false, call.name);
    }
  });

  test("the largest signed transaction the schema takes is read whole", async () => {
    const world = apiWorld();
    const response = await world.handler(
      pageChange(SIGNED, { transaction: "A".repeat(1_700) }),
    );
    assert.equal(response.status, 200);
    /*- Every four characters of base64 hold three bytes. */
    assert.deepEqual(world.calls, [
      { name: "signed", args: ["tx-9", new Uint8Array(1_275)] },
    ]);
  });
});

describe("a body that brings along what a person set", () => {
  test("hands it on with a stake being considered, a stake, a claim and an unstake, and of it only the order of the rpc endpoints with a signed transaction", async () => {
    const world = apiWorld();
    const own = sampleOwnSettings();
    const amount = { amount: "1500000", lockupSeconds: 7_776_000 };
    const asked: ReadonlyArray<readonly [string, unknown]> = [
      [API_PATHS.preview, { ...amount, own }],
      [API_PATHS.stake, stakeBody({ own })],
      [API_PATHS.claim, actionBody({ own })],
      [API_PATHS.unstake, actionBody({ own })],
      [SIGNED, { transaction: "AQID", own }],
    ];
    for (const [path, body] of asked) {
      const response = await world.handler(pageChange(path, body));
      assert.equal(response.status, 200, path);
    }
    assert.deepEqual(
      world.calls.map(({ name, args }) => [name, args.at(-1)]),
      [
        ["preview", own],
        ["prepareStake", own],
        ["prepareClaim", own],
        ["prepareUnstake", own],
        ["signed", ["second", "first"]],
      ],
    );
    /*- A claim's ask is of the stake alone. */
    assert.deepEqual(world.calls[2]?.args[0], actionBody());
  });

  test("has room for the most a person can set, beside all else it says", async () => {
    const world = apiWorld();
    const own = mostSettings();
    assert.deepEqual(ownSettingsOf(own), own, "the client would keep it");
    const response = await world.handler(
      pageChange(API_PATHS.stats, { wallet: "x".repeat(4_096), own }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(world.calls, [
      { name: "stats", args: ["x".repeat(4_096), false, own] },
    ]);
  });

  test("is refused when what it brings is not what the app's own client keeps, and no part of it is repeated", async () => {
    const world = apiWorld();
    const secret = "a-made-up-key";
    const refused: ReadonlyArray<readonly [unknown, string]> = [
      [null, '"own" must be object.'],
      [[], '"own" must be object.'],
      [{ usdPriceMinutes: 0 }, '"own/usdPriceMinutes" must be >= 1.'],
      [{ usdPriceMinutes: 2.5 }, '"own/usdPriceMinutes" must be integer.'],
      [
        { theme: "light" },
        'The request has a field it does not take: "theme".',
      ],
      [{ rpcOrder: "One" }, '"own/rpcOrder" must be array.'],
      [{ rpcOrder: [7] }, '"own/rpcOrder/0" must be string.'],
      [
        { rpcOrder: [secret, secret] },
        '"own/rpcOrder" must NOT have duplicate items (items ## 1 and 0 ' +
          "are identical).",
      ],
      [
        { historyProviders: [{ url: "https://rpc.mine.example/" }] },
        'The request needs "name".',
      ],
      [
        { historyProviders: [{ name: "One", key: `${secret} ` }] },
        '"own/historyProviders/0/key" must be a key to an rpc service.',
      ],
      [
        {
          historyProviders: [
            {
              name: "One",
              url: "https://rpc.mine.example/",
              key: secret,
            },
          ],
        },
        '"own/historyProviders/0" must NOT be valid.',
      ],
    ];
    for (const [own, sentence] of refused) {
      const response = await world.handler(
        pageChange(API_PATHS.overview, { own }),
      );
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, []);
    assert.equal(world.lines.join().includes(secret), false);
  });
});

describe("a body that does not fit", () => {
  test("is refused with a 400 that says, in the app's own words, which field is missing, unknown or of the wrong kind", async () => {
    const world = apiWorld();
    const refused: ReadonlyArray<readonly [string, unknown, string]> = [
      [API_PATHS.stake, {}, 'The request needs "wallet".'],
      [
        API_PATHS.stake,
        { wallet: sampleWallet(), amount: "5", lockupSeconds: 90 },
        'The request needs "nonce".',
      ],
      [
        API_PATHS.stake,
        stakeBody({ extra: 1 }),
        'The request has a field it does not take: "extra".',
      ],
      [
        API_PATHS.stake,
        stakeBody({ amount: 1_500_000 }),
        '"amount" must be string.',
      ],
      [
        API_PATHS.stake,
        stakeBody({ lockupSeconds: "7776000" }),
        '"lockupSeconds" must be integer.',
      ],
      [
        API_PATHS.stake,
        stakeBody({ lockupSeconds: 1.5 }),
        '"lockupSeconds" must be integer.',
      ],
      [API_PATHS.stake, stakeBody({ nonce: "3" }), '"nonce" must be integer.'],
      [API_PATHS.stake, stakeBody({ wallet: 7 }), '"wallet" must be string.'],
      [API_PATHS.preview, {}, 'The request needs "amount".'],
      [
        API_PATHS.preview,
        { amount: "5" },
        'The request needs "lockupSeconds".',
      ],
      [
        API_PATHS.preview,
        { amount: "5", lockupSeconds: 90, nonce: 3 },
        'The request has a field it does not take: "nonce".',
      ],
      [API_PATHS.claim, { nonce: 3 }, 'The request needs "wallet".'],
      [
        API_PATHS.claim,
        { wallet: sampleWallet(), nonce: 3 },
        'The request needs "unwrap".',
      ],
      [
        API_PATHS.unstake,
        actionBody({ unwrap: "yes" }),
        '"unwrap" must be boolean.',
      ],
      [
        API_PATHS.unstake,
        actionBody({ amount: "5" }),
        'The request has a field it does not take: "amount".',
      ],
      [SIGNED, {}, 'The request needs "transaction".'],
      [SIGNED, { transaction: 5 }, '"transaction" must be string.'],
    ];
    for (const [path, body, sentence] of refused) {
      const response = await world.handler(pageChange(path, body));
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence, path);
    }
    assert.deepEqual(world.calls, [], "the service is asked nothing");
  });

  test("is refused with a 400 that names the field whose value is outside what it takes, and never repeats the value", async () => {
    const world = apiWorld();
    const refused: ReadonlyArray<
      readonly [string, unknown, string, string | null]
    > = [
      [API_PATHS.stake, stakeBody({ amount: "-5000" }), "amount", "-5000"],
      [API_PATHS.stake, stakeBody({ amount: "15.75" }), "amount", "15.75"],
      [API_PATHS.stake, stakeBody({ amount: "1e30" }), "amount", "1e30"],
      [API_PATHS.stake, stakeBody({ amount: "0x10ff" }), "amount", "0x10ff"],
      [API_PATHS.stake, stakeBody({ amount: " 5000" }), "amount", " 5000"],
      [API_PATHS.stake, stakeBody({ amount: "" }), "amount", null],
      [
        API_PATHS.stake,
        stakeBody({ amount: "9".repeat(21) }),
        "amount",
        "9".repeat(21),
      ],
      [
        API_PATHS.preview,
        { amount: "5 tokens", lockupSeconds: 90 },
        "amount",
        "5 tokens",
      ],
      [API_PATHS.stake, stakeBody({ lockupSeconds: 0 }), "lockupSeconds", null],
      [
        API_PATHS.stake,
        stakeBody({ lockupSeconds: -86_400 }),
        "lockupSeconds",
        "-86400",
      ],
      [
        API_PATHS.stake,
        stakeBody({ lockupSeconds: 10_000_000_001 }),
        "lockupSeconds",
        "10000000001",
      ],
      [API_PATHS.stake, stakeBody({ nonce: -1 }), "nonce", "-1"],
      [API_PATHS.claim, actionBody({ nonce: 10_001 }), "nonce", "10001"],
      [
        API_PATHS.stake,
        stakeBody({ wallet: "<script>x</script>" }),
        "wallet",
        "script",
      ],
      [
        API_PATHS.unstake,
        actionBody({ wallet: "w".repeat(45) }),
        "wallet",
        "w".repeat(45),
      ],
      [SIGNED, { transaction: "AA*A-not-base64" }, "transaction", "not-base64"],
      [SIGNED, { transaction: "AQ" }, "transaction", "AQ"],
      [SIGNED, { transaction: "AQID\n" }, "transaction", "AQID"],
      [
        SIGNED,
        { transaction: "A".repeat(1_701) },
        "transaction",
        "A".repeat(1_701),
      ],
    ];
    for (const [path, body, field, sent] of refused) {
      const response = await world.handler(pageChange(path, body));
      const what = `${path} ${JSON.stringify(body).slice(0, 80)}`;
      assert.equal(response.status, 400, what);
      const sentence = (await errorOf(response)) ?? "";
      assert.ok(
        sentence.startsWith(`"${field}" must `),
        `${what}: ${sentence}`,
      );
      assert.ok(sentence.endsWith("."), sentence);
      if (sent !== null) {
        assert.equal(sentence.includes(sent), false, sentence);
      }
    }
    assert.deepEqual(world.calls, [], "the service is asked nothing");
  });

  test("that is not JSON is refused as such", async () => {
    const world = apiWorld();
    for (const text of ["not json", "", "{'wallet': 1}", '{"wallet":']) {
      const response = await world.handler(pagePost(API_PATHS.stake, text));
      assert.equal(response.status, 400, text);
      assert.equal(await errorOf(response), "The request is not JSON.");
    }
    assert.deepEqual(world.calls, []);
  });

  test("that is JSON but no object is refused as an object with nothing in it", async () => {
    const world = apiWorld();
    for (const text of ["[1,2]", "null", '"text"', "7", "true"]) {
      const stake = await world.handler(pagePost(API_PATHS.stake, text));
      assert.equal(stake.status, 400, text);
      assert.equal(await errorOf(stake), 'The request needs "wallet".', text);
      const signed = await world.handler(pagePost(SIGNED, text));
      assert.equal(signed.status, 400, text);
      assert.equal(
        await errorOf(signed),
        'The request needs "transaction".',
        text,
      );
    }
    assert.deepEqual(world.calls, []);
  });

  test("that is one byte larger than the limit is refused with 413, and the same body at exactly the limit is taken", async () => {
    const world = apiWorld();
    /*- JSON may end in white space, so a body that fits is padded with it. */
    const text = JSON.stringify(stakeBody());
    const over = await world.handler(
      pagePost(API_PATHS.stake, text.padEnd(WITH_OWN_BYTES + 1, " ")),
    );
    assert.equal(over.status, 413);
    assert.equal(await errorOf(over), "That upload is too large.");
    assert.equal(world.calls.length, 0, "the service is asked nothing");
    const atMost = await world.handler(
      pagePost(API_PATHS.stake, text.padEnd(WITH_OWN_BYTES, " ")),
    );
    assert.equal(atMost.status, 200);
    assert.deepEqual(
      world.calls.map((call) => call.name),
      ["prepareStake"],
    );
  });

  test("is not even read when the request is not the page's own", async () => {
    const world = apiWorld();
    const stranger = new Request(`${ORIGIN}${API_PATHS.stake}`, {
      method: "POST",
      headers: { host: HOST, origin: ORIGIN },
      body: JSON.stringify(stakeBody()),
    });
    const response = await world.handler(stranger);
    assert.equal(response.status, 403);
    assert.equal(stranger.bodyUsed, false);
    assert.deepEqual(world.calls, []);
  });
});

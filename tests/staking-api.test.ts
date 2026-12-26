/**
 * Tests for the app's API as the page and the server both know it: its
 * paths (`lib/staking/api-paths.ts`) and the check of each request's
 * body (`lib/staking/api-schema.ts`).
 *
 * The paths and the fields of each body are those the table in
 * `docs/architecture.md` lists under "The API Layer". A body the
 * schema refuses is answered with status 400 and a sentence that names
 * the field, and never repeats what the caller sent.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  API_PATHS,
  CALENDAR_FORMATS,
  txPath,
} from "../lib/staking/api-paths.ts";
import { apiBodies } from "../lib/staking/api-schema.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { refusal } from "./helpers/staking-refusal.ts";

/** A made-up wallet, in the 32 characters of the shortest address. */
const WALLET = dummyAddress(50);

/** A stake of 10 tokens for 365 days, as the wallet's first. */
const STAKE = {
  wallet: WALLET,
  amount: "10000000",
  lockupSeconds: 31_536_000,
  nonce: 0,
};

/** A claim, or an unstake, of the wallet's first stake. */
const ACTION = { wallet: WALLET, nonce: 0, unwrap: true };

/**
 * A copy of a body without one of its fields.
 *
 * @param body - The body.
 * @param field - The field to leave out.
 * @returns The copy.
 */
function without(
  body: Readonly<Record<string, unknown>>,
  field: string,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(body).filter(([name]) => name !== field),
  );
}

/**
 * A check that a body is refused for one of its fields: with status
 * 400, and a sentence that opens with the field's name.
 *
 * @param field - The field.
 * @param sent - What the caller sent in it, which must not be repeated.
 * @returns The check, for `assert.throws`.
 */
function refusedFor(field: string, sent?: string): (error: unknown) => true {
  return (error) => {
    assert.ok(error instanceof UserError, String(error));
    assert.equal(error.status, 400);
    assert.ok(error.message.startsWith(`"${field}" `), error.message);
    if (sent !== undefined) {
      assert.ok(!error.message.includes(sent), error.message);
    }
    return true;
  };
}

describe("the API's paths", () => {
  test("they are the ones the architecture document lists", () => {
    assert.deepEqual(API_PATHS, {
      app: "/api/app",
      overview: "/api/overview",
      preview: "/api/preview",
      stake: "/api/stake",
      claim: "/api/claim",
      unstake: "/api/unstake",
      transaction: "/api/tx/{id}",
      signed: "/api/tx/{id}/signed",
      declined: "/api/tx/{id}/declined",
      stats: "/api/stats",
      calendar: "/api/calendar",
      history: "/api/history",
      historyProgress: "/api/history/progress",
      kept: "/api/kept",
      rpc: "/api/rpc-endpoints",
      providers: "/api/history-providers",
      addProvider: "/api/history-providers/add",
      providerKey: "/api/history-providers/key",
      firstProvider: "/api/history-providers/first",
      removeProvider: "/api/history-providers/remove",
      priceFrequency: "/api/price-frequency",
      updates: "/api/updates",
    });
  });

  test("each name has a path of its own", () => {
    const paths = Object.values(API_PATHS);
    assert.equal(new Set(paths).size, paths.length);
    assert.ok(paths.every((path) => path.startsWith("/api/")));
  });

  test("the calendar formats are the three the document names", () => {
    assert.deepEqual(CALENDAR_FORMATS, ["ics", "google-csv", "outlook-csv"]);
  });
});

describe("a transaction's path", () => {
  test("the transaction's id takes the place of {id}", () => {
    assert.equal(txPath(API_PATHS.transaction, "tx-17"), "/api/tx/tx-17");
    assert.equal(txPath(API_PATHS.signed, "tx-17"), "/api/tx/tx-17/signed");
    assert.equal(txPath(API_PATHS.declined, "tx-17"), "/api/tx/tx-17/declined");
  });

  test("an id cannot add a segment, a query or a fragment to the path", () => {
    assert.equal(
      txPath(API_PATHS.signed, "a/b?c=d#e f"),
      "/api/tx/a%2Fb%3Fc%3Dd%23e%20f/signed",
    );
    assert.equal(txPath(API_PATHS.transaction, "../app"), "/api/tx/..%2Fapp");
    assert.equal(txPath(API_PATHS.transaction, "{id}"), "/api/tx/%7Bid%7D");
  });
});

describe("the body of a stake being considered", () => {
  const { preview } = apiBodies();

  test("an amount and a lock-up are enough, and the body is handed back", () => {
    const body = { amount: "10000000", lockupSeconds: 31_536_000 };
    assert.equal(preview(body), body);
  });

  test("it may name the wallet, or say there is none", () => {
    const named = { wallet: WALLET, amount: "1", lockupSeconds: 5_184_000 };
    assert.equal(preview(named), named);
    const none = { wallet: null, amount: "1", lockupSeconds: 5_184_000 };
    assert.equal(preview(none), none);
  });

  test("a body without one of its two fields is refused, and the field named", () => {
    assert.throws(
      () => preview({ lockupSeconds: 31_536_000 }),
      refusal('The request needs "amount".', 400),
    );
    assert.throws(
      () => preview({ amount: "10000000" }),
      refusal('The request needs "lockupSeconds".', 400),
    );
  });

  test("a field of the wrong type is refused, and the type wanted is said", () => {
    assert.throws(
      () => preview({ amount: 10_000_000, lockupSeconds: 31_536_000 }),
      refusal('"amount" must be string.', 400),
    );
    assert.throws(
      () => preview({ amount: "10000000", lockupSeconds: "31536000" }),
      refusal('"lockupSeconds" must be integer.', 400),
    );
    assert.throws(
      () => preview({ wallet: 5, amount: "1", lockupSeconds: 5_184_000 }),
      refusedFor("wallet"),
    );
  });

  test("a field the request does not take is refused, and named", () => {
    assert.throws(
      () => preview({ amount: "1", lockupSeconds: 5_184_000, nonce: 0 }),
      refusal('The request has a field it does not take: "nonce".', 400),
    );
  });

  test("anything but an object is refused", () => {
    for (const body of [null, "text", 42, true, [], undefined]) {
      assert.throws(
        () => preview(body),
        refusal('"The request" must be object.', 400),
      );
    }
  });

  test("an amount is digits only: up to twenty of them", () => {
    const lockupSeconds = 5_184_000;
    for (const amount of ["0", "7", "18446744073709551615", "9".repeat(20)]) {
      assert.equal(preview({ amount, lockupSeconds }).amount, amount);
    }
    for (const amount of [
      "",
      "1.5",
      "-1",
      "1e3",
      " 10",
      "10 ",
      "0x10",
      "1,000",
      "9".repeat(21),
    ]) {
      assert.throws(
        () => preview({ amount, lockupSeconds }),
        refusedFor("amount"),
      );
    }
  });

  test("a refusal does not repeat what the caller sent", () => {
    assert.throws(
      () => preview({ amount: "gophers-and-acorns", lockupSeconds: 5_184_000 }),
      refusedFor("amount", "gophers-and-acorns"),
    );
  });

  test("a lock-up is a whole number of seconds, from 1 to ten thousand million", () => {
    for (const lockupSeconds of [1, 5_184_000, 10_000_000_000]) {
      assert.equal(
        preview({ amount: "1", lockupSeconds }).lockupSeconds,
        lockupSeconds,
      );
    }
    for (const lockupSeconds of [0, -1, 1.5, 10_000_000_001]) {
      assert.throws(
        () => preview({ amount: "1", lockupSeconds }),
        refusedFor("lockupSeconds"),
      );
    }
  });
});

describe("the body of a new stake", () => {
  const { stake } = apiBodies();

  test("a wallet, an amount, a lock-up and the stake's number are taken", () => {
    assert.equal(stake(STAKE), STAKE);
  });

  test("a body without one of its four fields is refused, and the field named", () => {
    for (const field of ["wallet", "amount", "lockupSeconds", "nonce"]) {
      assert.throws(
        () => stake(without(STAKE, field)),
        refusal(`The request needs "${field}".`, 400),
      );
    }
  });

  test("a field of the wrong type is refused, and the type wanted is said", () => {
    const cases: ReadonlyArray<readonly [string, unknown, string]> = [
      ["wallet", 50, "string"],
      ["wallet", null, "string"],
      ["amount", 10_000_000, "string"],
      ["lockupSeconds", "31536000", "integer"],
      ["lockupSeconds", 0.5, "integer"],
      ["nonce", "0", "integer"],
      ["nonce", 1.5, "integer"],
    ];
    for (const [field, value, wanted] of cases) {
      assert.throws(
        () => stake({ ...STAKE, [field]: value }),
        refusal(`"${field}" must be ${wanted}.`, 400),
      );
    }
  });

  test("a field the request does not take is refused, and named", () => {
    assert.throws(
      () => stake({ ...STAKE, unwrap: true }),
      refusal('The request has a field it does not take: "unwrap".', 400),
    );
  });

  test("a wallet is 32 to 44 characters long", () => {
    for (const length of [32, 44]) {
      const wallet = "1".repeat(length);
      assert.equal(stake({ ...STAKE, wallet }).wallet, wallet);
    }
    for (const length of [0, 31, 45, 400]) {
      assert.throws(
        () => stake({ ...STAKE, wallet: "1".repeat(length) }),
        refusedFor("wallet"),
      );
    }
  });

  test("a stake's number is a whole number from 0 to 10,000", () => {
    for (const nonce of [0, 63, 10_000]) {
      assert.equal(stake({ ...STAKE, nonce }).nonce, nonce);
    }
    for (const nonce of [-1, 10_001]) {
      assert.throws(() => stake({ ...STAKE, nonce }), refusedFor("nonce"));
    }
  });

  test("an amount that is not digits is refused here too", () => {
    assert.throws(
      () => stake({ ...STAKE, amount: "10.5" }),
      refusedFor("amount"),
    );
    assert.throws(
      () => stake({ ...STAKE, lockupSeconds: 0 }),
      refusedFor("lockupSeconds"),
    );
  });
});

describe("the body of a claim or an unstake", () => {
  const { action } = apiBodies();

  test("a wallet, a stake's number and the unwrap choice are taken", () => {
    assert.equal(action(ACTION), ACTION);
    const kept = { ...ACTION, nonce: 7, unwrap: false };
    assert.equal(action(kept), kept);
  });

  test("a body without one of its three fields is refused, and the field named", () => {
    for (const field of ["wallet", "nonce", "unwrap"]) {
      assert.throws(
        () => action(without(ACTION, field)),
        refusal(`The request needs "${field}".`, 400),
      );
    }
  });

  test("a field of the wrong type is refused, and the type wanted is said", () => {
    const cases: ReadonlyArray<readonly [string, unknown, string]> = [
      ["wallet", ["x"], "string"],
      ["nonce", "0", "integer"],
      ["unwrap", "true", "boolean"],
      ["unwrap", 1, "boolean"],
      ["unwrap", null, "boolean"],
    ];
    for (const [field, value, wanted] of cases) {
      assert.throws(
        () => action({ ...ACTION, [field]: value }),
        refusal(`"${field}" must be ${wanted}.`, 400),
      );
    }
  });

  test("a field the request does not take is refused, and named", () => {
    assert.throws(
      () => action({ ...ACTION, amount: "1" }),
      refusal('The request has a field it does not take: "amount".', 400),
    );
  });

  test("a number or a wallet out of range is refused", () => {
    assert.throws(() => action({ ...ACTION, nonce: -1 }), refusedFor("nonce"));
    assert.throws(
      () => action({ ...ACTION, nonce: 10_001 }),
      refusedFor("nonce"),
    );
    assert.throws(
      () => action({ ...ACTION, wallet: "short" }),
      refusedFor("wallet", "short"),
    );
  });
});

describe("the body of a signed transaction", () => {
  const { signed } = apiBodies();

  test("base64 text is taken, with or without its padding", () => {
    for (const transaction of ["QUJD", "QUI=", "QQ==", "a+b/c0d9"]) {
      const body = { transaction };
      assert.equal(signed(body), body);
    }
  });

  test("the largest transaction the network takes fits", () => {
    /*- A transaction is 1,232 bytes at most. In base64 every three
        bytes take four characters: 4 × ⌈1,232 ÷ 3⌉ = 1,644, the last
        of them a padding mark, since 1,232 = 3 × 410 + 2. */
    const transaction = `${"A".repeat(1_643)}=`;
    assert.equal(signed({ transaction }).transaction.length, 1_644);
    assert.equal(
      signed({ transaction: "A".repeat(1_700) }).transaction.length,
      1_700,
    );
  });

  test("a body without the transaction is refused", () => {
    assert.throws(
      () => signed({}),
      refusal('The request needs "transaction".', 400),
    );
  });

  test("a transaction that is not text is refused", () => {
    for (const transaction of [42, null, ["QUJD"], { base64: "QUJD" }]) {
      assert.throws(
        () => signed({ transaction }),
        refusal('"transaction" must be string.', 400),
      );
    }
  });

  test("a field the request does not take is refused, and named", () => {
    assert.throws(
      () => signed({ transaction: "QUJD", wallet: WALLET }),
      refusal('The request has a field it does not take: "wallet".', 400),
    );
  });

  test("text too short or too long to be a transaction is refused", () => {
    for (const transaction of ["", "QUI", "A".repeat(1_701)]) {
      assert.throws(() => signed({ transaction }), refusedFor("transaction"));
    }
  });

  test("text that is not base64 is refused, and not repeated", () => {
    for (const transaction of [
      "QU-_",
      "QU JD",
      "=QUJD",
      "QUJD===",
      "QU=D",
      "QUJD\n",
      "<script>",
    ]) {
      assert.throws(
        () => signed({ transaction }),
        refusedFor("transaction", transaction),
      );
    }
  });
});

describe("the body of a hand-over of the kept past", () => {
  const { kept } = apiBodies();

  test("the pool's past, a wallet and the wallet's past are taken, and the body is handed back", () => {
    /*- Each past is an object here, whatever it holds. Its own check
        comes after, in `kept-schema.ts`. */
    const body = {
      pool: { counts: [3, 0, 1] },
      wallet: WALLET,
      walletPast: { numbers: [] },
    };
    assert.equal(kept(body), body);
  });

  test("each of the three may be left out, or be null", () => {
    const none = {};
    assert.equal(kept(none), none);
    const walletAlone = { wallet: WALLET };
    assert.equal(kept(walletAlone), walletAlone);
    const nulls = { pool: null, wallet: null, walletPast: null };
    assert.equal(kept(nulls), nulls);
  });

  test("a past that is not an object is refused, and the type wanted is said", () => {
    for (const field of ["pool", "walletPast"]) {
      for (const value of ["text", 42, true, [{ counts: [] }]]) {
        assert.throws(
          () => kept({ [field]: value }),
          refusal(`"${field}" must be object.`, 400),
        );
      }
    }
  });

  test("a wallet is text, 32 to 44 characters long", () => {
    for (const length of [32, 44]) {
      const wallet = "1".repeat(length);
      assert.equal(kept({ wallet }).wallet, wallet);
    }
    for (const length of [0, 31, 45, 400]) {
      assert.throws(
        () => kept({ wallet: "1".repeat(length) }),
        refusedFor("wallet"),
      );
    }
    assert.throws(
      () => kept({ wallet: 50 }),
      refusal('"wallet" must be string.', 400),
    );
  });

  test("a field the request does not take is refused, and named", () => {
    assert.throws(
      () => kept({ wallet: WALLET, history: {} }),
      refusal('The request has a field it does not take: "history".', 400),
    );
  });

  test("anything but an object is refused", () => {
    for (const body of [null, "text", 42, true, [], undefined]) {
      assert.throws(
        () => kept(body),
        refusal('"The request" must be object.', 400),
      );
    }
  });
});

describe("the checkers", () => {
  test("each call compiles checkers of its own, which agree", () => {
    const first = apiBodies();
    const second = apiBodies();
    assert.notEqual(first.stake, second.stake);
    assert.equal(first.stake(STAKE), STAKE);
    assert.equal(second.stake(STAKE), STAKE);
  });

  test("a body refused by one request's check may be another's", () => {
    const bodies = apiBodies();
    assert.equal(bodies.action(ACTION), ACTION);
    assert.throws(
      () => bodies.stake(ACTION),
      (error: unknown) => error instanceof UserError && error.status === 400,
    );
    assert.throws(
      () => bodies.signed(STAKE),
      (error: unknown) => error instanceof UserError && error.status === 400,
    );
  });
});

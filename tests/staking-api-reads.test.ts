/**
 * Tests for the check of the bodies that bring along what a person set in
 * their browser (`lib/staking/api-schema.ts`): the reads of the pool, of
 * the figures, of the pool's past and of a wallet's, a calendar file, how
 * the rpc endpoints and the providers of the chain's past stand, and the
 * changes to the person's list of providers.
 *
 * What comes along, as `own`, is tested in `own-settings.test.ts`, and
 * the paths and the other bodies in `staking-api.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CALENDAR_FORMATS } from "../lib/staking/api-paths.ts";
import { apiBodies } from "../lib/staking/api-schema.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { refusal, refusedFor, without } from "./helpers/staking-refusal.ts";

/** A made-up wallet, in the 32 characters of the shortest address. */
const WALLET = dummyAddress(50);

describe("the body of a read of the pool, of the figures or of a past", () => {
  const { overview, stats, activity, history, progress } = apiBodies();

  test("the wallet and whether to read anew are taken, and the body is handed back", () => {
    const body = { wallet: WALLET, fresh: true };
    assert.equal(overview(body), body);
    assert.equal(stats(body), body);
    assert.equal(history(body), body);
    const asked = { wallet: WALLET };
    assert.equal(progress(asked), asked);
  });

  test("the pool, the figures and the pool's past are read with no wallet too; a wallet's past is not", () => {
    const none = {};
    assert.equal(overview(none), none);
    assert.equal(stats(none), none);
    assert.equal(activity(none), none);
    for (const check of [history, progress]) {
      assert.throws(
        () => check({}),
        refusal('The request needs "wallet".', 400),
      );
    }
  });

  test("a wallet is text, 32 to 44 characters long", () => {
    for (const check of [overview, history, progress]) {
      for (const length of [0, 31, 45, 400]) {
        assert.throws(
          () => check({ wallet: "1".repeat(length) }),
          refusedFor("wallet"),
        );
      }
    }
  });

  test("the figures are searched for whatever a person typed, up to a length no address has", () => {
    for (const wallet of ["", "not a wallet", " ", "1".repeat(4_096)]) {
      assert.equal(stats({ wallet }).wallet, wallet);
    }
    assert.throws(
      () => stats({ wallet: "1".repeat(4_097) }),
      refusedFor("wallet"),
    );
    assert.throws(
      () => stats({ wallet: 50 }),
      refusal('"wallet" must be string.', 400),
    );
  });

  test("whether to read anew is yes or no, and nothing else", () => {
    for (const check of [overview, stats, history]) {
      assert.throws(
        () => check({ wallet: WALLET, fresh: "1" }),
        refusal('"fresh" must be boolean.', 400),
      );
    }
    assert.throws(
      () => activity({ fresh: "1" }),
      refusal('"fresh" must be boolean.', 400),
    );
  });

  test("a read of a past takes what the browser kept of that one, whatever it holds", () => {
    const pool = { pool: { stray: 1 }, fresh: false };
    assert.equal(activity(pool), pool);
    const wallet = { wallet: WALLET, walletPast: { stray: 1 } };
    assert.equal(history(wallet), wallet);
    assert.throws(
      () => activity({ walletPast: {} }),
      refusal('The request has a field it does not take: "walletPast".', 400),
    );
    assert.throws(
      () => history({ wallet: WALLET, pool: {} }),
      refusal('The request has a field it does not take: "pool".', 400),
    );
  });

  test("a field the request does not take is refused, and named", () => {
    for (const check of [overview, stats, history]) {
      assert.throws(
        () => check({ wallet: WALLET, zone: "UTC" }),
        refusal('The request has a field it does not take: "zone".', 400),
      );
    }
    assert.throws(
      () => progress({ wallet: WALLET, fresh: true }),
      refusal('The request has a field it does not take: "fresh".', 400),
    );
  });
});

describe("the body of a calendar file to make", () => {
  const { calendar } = apiBodies();

  /** A calendar file of the wallet's unlock dates, for a zone. */
  const FILE = { wallet: WALLET, format: "ics", zone: "Europe/Berlin" };

  test("a wallet, a format and a zone are taken, in each of the formats, with what the browser kept of the wallet's past or without", () => {
    for (const format of CALENDAR_FORMATS) {
      const body = { ...FILE, format };
      assert.equal(calendar(body), body);
      const bringing = { ...body, walletPast: { stray: 1 } };
      assert.equal(calendar(bringing), bringing);
    }
  });

  test("a body without one of its three fields is refused, and the field named", () => {
    for (const field of ["wallet", "format", "zone"]) {
      assert.throws(
        () => calendar(without(FILE, field)),
        refusal(`The request needs "${field}".`, 400),
      );
    }
  });

  test("a format the app does not write is refused, and not repeated", () => {
    assert.throws(
      () => calendar({ ...FILE, format: "outlook" }),
      refusedFor("format", "outlook"),
    );
  });

  test("a zone is text, up to 64 characters long: the service checks what it names", () => {
    const zone = "A".repeat(64);
    assert.equal(calendar({ ...FILE, zone }).zone, zone);
    assert.throws(
      () => calendar({ ...FILE, zone: `${zone}A` }),
      refusedFor("zone"),
    );
    assert.throws(
      () => calendar({ ...FILE, zone: null }),
      refusal('"zone" must be string.', 400),
    );
  });
});

describe("the bodies on the rpc endpoints and the providers of the chain's past", () => {
  const {
    endpoints,
    providers,
    addProvider,
    providerKey,
    provider,
    providerOrder,
  } = apiBodies();

  test("each takes what it needs, and the body is handed back", () => {
    const none = {};
    assert.equal(endpoints(none), none);
    assert.equal(providers(none), none);
    const added = { address: "https://rpc.example/" };
    assert.equal(addProvider(added), added);
    const keyed = { name: "A provider", key: "a-made-up-key" };
    assert.equal(providerKey(keyed), keyed);
    const named = { name: "A provider" };
    assert.equal(provider(named), named);
    for (const names of [["Two", "One"], []]) {
      const order = { names };
      assert.equal(providerOrder(order), order);
    }
  });

  test("the providers alone can be asked to be checked for the answer: yes or no", () => {
    for (const check of [true, false]) {
      assert.equal(providers({ check }).check, check);
    }
    assert.throws(
      () => providers({ check: "yes" }),
      refusal('"check" must be boolean.', 400),
    );
    assert.throws(
      () => endpoints({ check: true }),
      refusal('The request has a field it does not take: "check".', 400),
    );
  });

  test("a body without a field it needs is refused, and the field named", () => {
    assert.throws(
      () => addProvider({}),
      refusal('The request needs "address".', 400),
    );
    assert.throws(
      () => providerKey({ name: "A provider" }),
      refusal('The request needs "key".', 400),
    );
    assert.throws(
      () => provider({}),
      refusal('The request needs "name".', 400),
    );
    assert.throws(
      () => providerOrder({}),
      refusal('The request needs "names".', 400),
    );
  });

  test("an order is up to ten names, each a provider's, and none of them twice", () => {
    const names = Array.from({ length: 10 }, (_, at) => `Provider ${at}`);
    assert.deepEqual(providerOrder({ names }).names, names);
    for (const [wrong, field] of [
      [[...names, "One more"], "names"],
      [["One", "One"], "names"],
      [["One", ""], "names/1"],
      [["n".repeat(301)], "names/0"],
    ] as const) {
      assert.throws(() => providerOrder({ names: wrong }), refusedFor(field));
    }
    assert.throws(
      () => providerOrder({ names: "One" }),
      refusal('"names" must be array.', 400),
    );
  });

  test("what a person typed is taken as it is, up to 4,096 characters, and is refused later in words that help", () => {
    for (const typed of ["", "not an address", "1".repeat(4_096)]) {
      assert.equal(addProvider({ address: typed }).address, typed);
      assert.equal(providerKey({ name: "One", key: typed }).key, typed);
    }
    const long = "k".repeat(4_097);
    assert.throws(
      () => addProvider({ address: long }),
      refusedFor("address", long),
    );
    assert.throws(
      () => providerKey({ name: "One", key: long }),
      refusedFor("key", long),
    );
  });

  test("a provider's name is 1 to 300 characters long", () => {
    for (const length of [1, 300]) {
      const name = "n".repeat(length);
      assert.equal(provider({ name }).name, name);
    }
    for (const length of [0, 301]) {
      assert.throws(
        () => provider({ name: "n".repeat(length) }),
        refusedFor("name"),
      );
    }
  });
});

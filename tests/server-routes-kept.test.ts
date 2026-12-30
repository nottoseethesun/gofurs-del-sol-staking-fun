/**
 * Tests of what a browser kept of the chain's past, on its way through the
 * routes (`app/staking/server/routes.ts`): each request that needs the
 * past brings it, and the answer says what is worth keeping now.
 *
 * - Such a request's body is longer than the others'. It is read up to a
 *   limit of its own, and one larger is refused as any oversized body is.
 * - Its check looks at the outside of the kept past only: it is an
 *   object, whatever it holds. The staking service checks it apart, and
 *   passes over one that does not fit.
 * - What the app holds can change by it, so it is taken from the app's own
 *   client alone, like every change.
 *
 * The service is a fake (`tests/helpers/server-fakes.ts`). The last
 * tests put the staking service itself behind the routes, over a chain
 * held in memory (`tests/helpers/service-fakes.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import { WITH_OWN_BYTES } from "../lib/staking/api-schema.ts";
import { UserError } from "../lib/user-error.ts";
import {
  HOST,
  ORIGIN,
  errorOf,
  pageChange,
  pagePost,
} from "./helpers/http-requests.ts";
import { storedPool, storedWallet } from "./helpers/kept-samples.ts";
import {
  apiWorld,
  askedIn,
  sampleOwnSettings,
  sampleWallet,
} from "./helpers/server-fakes.ts";
import { serviceHarness } from "./helpers/service-fakes.ts";
import { serviceWorld } from "./helpers/service-world.ts";

/** What a change is told when it did not come from the app's client. */
const NOT_THE_APP = "That request did not come from the app itself.";

/** What the service says of text that is no wallet address. */
const NOT_A_WALLET = "That is not a Solana wallet address.";

/**
 * Text as long as an address, which the check of a request's body
 * lets through, and which is no address: base58 has no hyphen.
 */
const NO_ADDRESS = "not-a-wallet-but-as-long-as-one-is";

/** A request that brings what a browser kept of a past. */
interface Bringing {
  /** Its path. */
  readonly path: string;
  /** The call that the route makes. */
  readonly name: string;
  /** The rest of its body. */
  readonly rest: Readonly<Record<string, unknown>>;
  /** The field of its body that holds the past. */
  readonly field: string;
  /** A past that fits it. */
  readonly past: unknown;
}

/**
 * Each request that brings what a browser kept of a past: the read of the
 * pool's past, and the three about a wallet's.
 *
 * @returns The requests.
 */
function bringing(): ReadonlyArray<Bringing> {
  const wallet = sampleWallet();
  const ofWallet = { field: "walletPast", past: storedWallet() };
  return [
    {
      path: API_PATHS.activity,
      name: "activity",
      rest: {},
      field: "pool",
      past: storedPool(),
    },
    {
      path: API_PATHS.history,
      name: "history",
      rest: { wallet },
      ...ofWallet,
    },
    {
      path: API_PATHS.calendar,
      name: "calendar",
      rest: { wallet, format: "ics", zone: "UTC" },
      ...ofWallet,
    },
    {
      path: API_PATHS.handKept,
      name: "handKept",
      rest: { wallet },
      ...ofWallet,
    },
  ];
}

describe("a request that brings what a browser kept of the past", () => {
  test("hands it on to the service as it is, beside what the person set, and the answer is the service's", async () => {
    const own = sampleOwnSettings();
    for (const { path, name, rest, field, past } of bringing()) {
      const world = apiWorld();
      const asked = { ...rest, [field]: past };
      const response = await world.handler(pageChange(path, { ...asked, own }));
      assert.equal(response.status, 200, path);
      assert.deepEqual(askedIn(world.calls), [{ name, args: [asked, own] }]);
      const views = {
        activity: world.views.activity,
        history: world.views.history,
        calendar: world.views.calendar,
        handKept: world.views.keptTaken,
      };
      assert.deepEqual(
        await response.json(),
        views[name as keyof typeof views],
        path,
      );
    }
  });

  test("may bring none, or say so with null", async () => {
    for (const { path, name, rest, field } of bringing()) {
      const world = apiWorld();
      const bodies = [rest, { ...rest, [field]: null }];
      for (const body of bodies) {
        const response = await world.handler(pageChange(path, body));
        assert.equal(response.status, 200, path);
      }
      assert.deepEqual(
        askedIn(world.calls),
        bodies.map((body) => ({ name, args: [body] })),
      );
    }
  });

  test("hands it on whatever it holds: the service checks it, and passes over one that does not fit", async () => {
    for (const { path, name, rest, field } of bringing()) {
      const world = apiWorld();
      const body = { ...rest, [field]: { stray: 1 } };
      const response = await world.handler(pageChange(path, body));
      assert.equal(response.status, 200, path);
      assert.deepEqual(askedIn(world.calls), [{ name, args: [body] }]);
    }
  });

  test("is told as the service's sentence what the service refuses", async () => {
    const refuse = async (): Promise<never> => {
      throw new UserError(NOT_A_WALLET, 400);
    };
    const world = apiWorld({
      service: {
        activity: refuse,
        history: refuse,
        calendar: refuse,
        handKept: refuse,
      },
    });
    for (const { path, rest } of bringing()) {
      const response = await world.handler(pageChange(path, rest));
      assert.equal(response.status, 400, path);
      assert.equal(await errorOf(response), NOT_A_WALLET, path);
    }
  });
});

describe("the size of a request that brings what a browser kept", () => {
  test("may be longer than any other's: it is read whole, within a limit of its own", async () => {
    const world = apiWorld({ keptCharacters: 60_000 });
    const past = { counts: Array.from({ length: 29_000 }, () => 1) };
    for (const { path, name, rest, field } of bringing()) {
      const body = { ...rest, [field]: past };
      const text = JSON.stringify(body);
      assert.ok(text.length > WITH_OWN_BYTES);
      const response = await world.handler(pagePost(path, text));
      assert.equal(response.status, 200, path);
      assert.deepEqual(askedIn(world.calls).at(-1), { name, args: [body] });
    }
  });

  test("one byte more than what a browser keeps, with the room for the rest of the body, is refused with 413, and the same body at exactly the limit is taken", async () => {
    const most = 300 + WITH_OWN_BYTES;
    for (const { path, name, rest } of bringing()) {
      const world = apiWorld({ keptCharacters: 300 });
      /*- JSON may end in white space, so a body that fits is padded with
          it. */
      const text = JSON.stringify(rest);
      const over = await world.handler(
        pagePost(path, text.padEnd(most + 1, " ")),
      );
      assert.equal(over.status, 413, path);
      assert.equal(await errorOf(over), "That upload is too large.");
      assert.equal(world.calls.length, 0, "the service is asked nothing");
      const atMost = await world.handler(
        pagePost(path, text.padEnd(most, " ")),
      );
      assert.equal(atMost.status, 200, path);
      assert.deepEqual(
        world.calls.map((call) => call.name),
        [name],
      );
    }
  });

  test("the limit is for these alone: another request's body of that size is still refused", async () => {
    const world = apiWorld({ keptCharacters: 60_000 });
    const stake = JSON.stringify({
      wallet: sampleWallet(),
      amount: "1500000",
      lockupSeconds: 7_776_000,
      nonce: 3,
    });
    const response = await world.handler(
      pagePost(API_PATHS.stake, stake.padEnd(WITH_OWN_BYTES + 1, " ")),
    );
    assert.equal(response.status, 413);
    assert.deepEqual(world.calls, []);
  });
});

describe("a request with a kept past that does not fit", () => {
  test("is refused with a 400 that says, in the app's own words, which field is unknown or of the wrong kind", async () => {
    const world = apiWorld();
    for (const { path, rest, field, past } of bringing()) {
      const refused: ReadonlyArray<readonly [unknown, string]> = [
        [
          { ...rest, stray: 1 },
          'The request has a field it does not take: "stray".',
        ],
        [{ ...rest, [field]: "text" }, `"${field}" must be object.`],
        [{ ...rest, [field]: [past] }, `"${field}" must be object.`],
        [{ ...rest, [field]: 7 }, `"${field}" must be object.`],
      ];
      for (const [body, sentence] of refused) {
        const response = await world.handler(pageChange(path, body));
        assert.equal(response.status, 400, sentence);
        assert.equal(await errorOf(response), sentence, path);
      }
    }
    assert.deepEqual(world.calls, [], "the service is asked nothing");
  });

  test("a wallet too short or too long to be an address is refused, and what was sent is not repeated", async () => {
    const world = apiWorld();
    const ofWallets = bringing().filter(({ rest }) => "wallet" in rest);
    assert.equal(ofWallets.length, 3);
    for (const { path, rest } of ofWallets) {
      for (const wallet of ["short", "<script>x</script>", "w".repeat(45)]) {
        const response = await world.handler(
          pageChange(path, { ...rest, wallet }),
        );
        assert.equal(response.status, 400, wallet);
        const sentence = (await errorOf(response)) ?? "";
        assert.ok(sentence.startsWith('"wallet" must '), sentence);
        assert.equal(sentence.includes(wallet), false, sentence);
      }
    }
    assert.deepEqual(world.calls, []);
  });

  test("that is not JSON is refused as such", async () => {
    const world = apiWorld();
    for (const { path } of bringing()) {
      for (const text of ["not json", "", "{'pool': null}", '{"pool":']) {
        const response = await world.handler(pagePost(path, text));
        assert.equal(response.status, 400, text);
        assert.equal(await errorOf(response), "The request is not JSON.", text);
      }
    }
    assert.deepEqual(world.calls, []);
  });
});

describe("a request with a kept past that is not the client's own", () => {
  test("without the action header, without an origin, or from another origin, is refused with 403, and its body is not read", async () => {
    const world = apiWorld();
    for (const { path, rest } of bringing()) {
      const address = `${ORIGIN}${path}`;
      const body = JSON.stringify(rest);
      const strangers = [
        new Request(address, {
          method: "POST",
          headers: { host: HOST, origin: ORIGIN },
          body,
        }),
        new Request(address, {
          method: "POST",
          headers: { host: HOST, "x-gofurs": "1" },
          body,
        }),
        pagePost(path, body, { origin: "http://evil.example" }),
        pagePost(path, body, { origin: "null" }),
        pagePost(path, body, { "x-gofurs": "0" }),
      ];
      for (const stranger of strangers) {
        const response = await world.handler(stranger);
        assert.equal(response.status, 403, path);
        assert.equal(await errorOf(response), NOT_THE_APP);
        assert.equal(stranger.bodyUsed, false);
      }
    }
    assert.deepEqual(world.calls, []);
  });
});

describe("the routes over the staking service itself", () => {
  test("a wallet that is no address is refused with the service's sentence", async () => {
    const { service } = serviceHarness(serviceWorld());
    const { handKept, history, calendar } = service;
    const world = apiWorld({ service: { handKept, history, calendar } });
    for (const { path, rest } of bringing()) {
      if ("wallet" in rest) {
        const response = await world.handler(
          pageChange(path, { ...rest, wallet: NO_ADDRESS }),
        );
        assert.equal(response.status, 400, path);
        assert.equal(await errorOf(response), NOT_A_WALLET, path);
      }
    }
  });

  test("before anything is read of a wallet's past, a request with none in it is answered with no history", async () => {
    const { service } = serviceHarness(serviceWorld());
    const { handKept } = service;
    const world = apiWorld({ service: { handKept } });
    const response = await world.handler(
      pageChange(API_PATHS.handKept, { wallet: sampleWallet() }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { history: null });
  });
});

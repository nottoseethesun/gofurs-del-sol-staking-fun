/**
 * Tests of the two routes of the kept past
 * (`app/staking/server/routes.ts`): `POST /api/kept`, by which the page
 * hands over what its browser kept of the chain's past, and
 * `GET /api/kept`, by which it asks what is worth keeping now.
 *
 * - The hand-over is the one longer body of the API. It is read up to
 *   a limit of its own, and one larger is refused as any oversized body
 *   is.
 * - Its check looks at the outside of the body only: each kept past in
 *   it is an object, whatever it holds. The staking service checks each
 *   apart, and passes over one that does not fit.
 * - It changes what the app holds, so it is taken from the app's own
 *   page alone, like every change.
 *
 * The service is a fake (`tests/helpers/server-fakes.ts`). The last
 * tests put the staking service itself behind the routes, over a chain
 * held in memory (`tests/helpers/service-fakes.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MAX_JSON_BYTES } from "../lib/http/body.ts";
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
import { storedPool, storedWallet } from "./helpers/kept-samples.ts";
import { apiWorld, sampleWallet } from "./helpers/server-fakes.ts";
import { serviceHarness } from "./helpers/service-fakes.ts";
import { serviceWorld } from "./helpers/service-world.ts";

/** What a change is told when it did not come from the app's page. */
const NOT_THIS_PAGE = "That request did not come from this page.";

/** What the service says of text that is no wallet address. */
const NOT_A_WALLET = "That is not a Solana wallet address.";

/**
 * Text as long as an address, which the check of a request's body
 * lets through, and which is no address: base58 has no hyphen.
 */
const NO_ADDRESS = "not-a-wallet-but-as-long-as-one-is";

describe("handing over the kept past", () => {
  test("a body that fits is passed on to the service as it is, and the answer is the service's", async () => {
    const world = apiWorld();
    const body = {
      pool: storedPool(),
      wallet: sampleWallet(),
      walletPast: storedWallet(),
    };
    const response = await world.handler(pageChange(API_PATHS.kept, body));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), world.views.keptTaken);
    assert.deepEqual(world.calls, [{ name: "handKept", args: [body] }]);
  });

  test("each of its three parts may be left out, or be null", async () => {
    const world = apiWorld();
    const bodies = [
      {},
      { wallet: sampleWallet() },
      { pool: storedPool() },
      { pool: null, wallet: null, walletPast: null },
    ];
    for (const body of bodies) {
      const response = await world.handler(pageChange(API_PATHS.kept, body));
      assert.equal(response.status, 200, JSON.stringify(body).slice(0, 60));
    }
    assert.deepEqual(
      world.calls,
      bodies.map((body) => ({ name: "handKept", args: [body] })),
    );
  });

  test("a kept past is passed on whatever it holds: the service checks it, and passes over one that does not fit", async () => {
    const world = apiWorld();
    const body = { pool: { stray: 1 }, walletPast: { numbers: "none" } };
    const response = await world.handler(pageChange(API_PATHS.kept, body));
    assert.equal(response.status, 200);
    assert.deepEqual(world.calls, [{ name: "handKept", args: [body] }]);
  });

  test("the answer says so when the app holds nothing of the wallet's past", async () => {
    const world = apiWorld({
      service: { handKept: async () => ({ history: null }) },
    });
    const response = await world.handler(
      pageChange(API_PATHS.kept, { wallet: sampleWallet() }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { history: null });
  });

  test("what the service refuses reaches the page as its sentence", async () => {
    const world = apiWorld({
      service: {
        handKept: async () => {
          throw new UserError(NOT_A_WALLET, 400);
        },
      },
    });
    const response = await world.handler(
      pageChange(API_PATHS.kept, { wallet: NO_ADDRESS }),
    );
    assert.equal(response.status, 400);
    assert.equal(await errorOf(response), NOT_A_WALLET);
  });
});

describe("the size of a hand-over", () => {
  test("a kept past longer than any other body may be is read whole, within the limit for a hand-over", async () => {
    const world = apiWorld({ keptBodyBytes: 60_000 });
    const pool = {
      ...storedPool(),
      counts: Array.from({ length: 20_000 }, () => 1),
    };
    const text = JSON.stringify({ pool });
    assert.ok(text.length > MAX_JSON_BYTES);
    const response = await world.handler(pagePost(API_PATHS.kept, text));
    assert.equal(response.status, 200);
    assert.deepEqual(world.calls, [{ name: "handKept", args: [{ pool }] }]);
  });

  test("one byte more than the limit is refused with 413, as any oversized body is, and the same body at exactly the limit is taken", async () => {
    const world = apiWorld({ keptBodyBytes: 300 });
    /*- JSON may end in white space, so a body that fits is padded with it. */
    const text = JSON.stringify({ wallet: sampleWallet() });
    const over = await world.handler(
      pagePost(API_PATHS.kept, text.padEnd(301, " ")),
    );
    assert.equal(over.status, 413);
    assert.equal(await errorOf(over), "That upload is too large.");
    assert.equal(world.calls.length, 0, "the service is asked nothing");
    const atMost = await world.handler(
      pagePost(API_PATHS.kept, text.padEnd(300, " ")),
    );
    assert.equal(atMost.status, 200);
    assert.deepEqual(
      world.calls.map((call) => call.name),
      ["handKept"],
    );
  });

  test("the limit is for a hand-over alone: another request's body of that size is still refused", async () => {
    const world = apiWorld({ keptBodyBytes: 60_000 });
    const stake = JSON.stringify({
      wallet: sampleWallet(),
      amount: "1500000",
      lockupSeconds: 7_776_000,
      nonce: 3,
    });
    const response = await world.handler(
      pagePost(API_PATHS.stake, stake.padEnd(MAX_JSON_BYTES + 1, " ")),
    );
    assert.equal(response.status, 413);
    assert.deepEqual(world.calls, []);
  });
});

describe("a hand-over that does not fit", () => {
  test("is refused with a 400 that says, in the app's own words, which field is unknown or of the wrong kind", async () => {
    const world = apiWorld();
    const refused: ReadonlyArray<readonly [unknown, string]> = [
      [{ stray: 1 }, 'The request has a field it does not take: "stray".'],
      [
        { wallet: sampleWallet(), history: {} },
        'The request has a field it does not take: "history".',
      ],
      [{ pool: "text" }, '"pool" must be object.'],
      [{ pool: [storedPool()] }, '"pool" must be object.'],
      [{ pool: 7 }, '"pool" must be object.'],
      [{ walletPast: "text" }, '"walletPast" must be object.'],
      [{ walletPast: [storedWallet()] }, '"walletPast" must be object.'],
      [{ wallet: 7 }, '"wallet" must be string.'],
      [{ wallet: { address: sampleWallet() } }, '"wallet" must be string.'],
    ];
    for (const [body, sentence] of refused) {
      const response = await world.handler(pageChange(API_PATHS.kept, body));
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, [], "the service is asked nothing");
  });

  test("a wallet too short or too long to be an address is refused, and what was sent is not repeated", async () => {
    const world = apiWorld();
    for (const wallet of ["short", "<script>x</script>", "w".repeat(45)]) {
      const response = await world.handler(
        pageChange(API_PATHS.kept, { wallet }),
      );
      assert.equal(response.status, 400, wallet);
      const sentence = (await errorOf(response)) ?? "";
      assert.ok(sentence.startsWith('"wallet" must '), sentence);
      assert.equal(sentence.includes(wallet), false, sentence);
    }
    assert.deepEqual(world.calls, []);
  });

  test("that is JSON but no object is refused as no object, and text that is not JSON as such", async () => {
    const world = apiWorld();
    for (const text of ["[1,2]", "null", '"text"', "7", "true"]) {
      const response = await world.handler(pagePost(API_PATHS.kept, text));
      assert.equal(response.status, 400, text);
      assert.equal(
        await errorOf(response),
        '"The request" must be object.',
        text,
      );
    }
    for (const text of ["not json", "", "{'pool': null}", '{"pool":']) {
      const response = await world.handler(pagePost(API_PATHS.kept, text));
      assert.equal(response.status, 400, text);
      assert.equal(await errorOf(response), "The request is not JSON.", text);
    }
    assert.deepEqual(world.calls, []);
  });
});

describe("a hand-over that is not the page's own", () => {
  test("without the action header, without an origin, or from another origin, is refused with 403, and its body is not read", async () => {
    const world = apiWorld();
    const address = `${ORIGIN}${API_PATHS.kept}`;
    const body = JSON.stringify({ wallet: sampleWallet() });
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
      pagePost(API_PATHS.kept, body, { origin: "http://evil.example" }),
      pagePost(API_PATHS.kept, body, { origin: "null" }),
      pagePost(API_PATHS.kept, body, { "x-gofurs": "0" }),
    ];
    for (const stranger of strangers) {
      const response = await world.handler(stranger);
      assert.equal(response.status, 403);
      assert.equal(await errorOf(response), NOT_THIS_PAGE);
      assert.equal(stranger.bodyUsed, false);
    }
    assert.deepEqual(world.calls, []);
  });
});

describe("asking what is worth keeping", () => {
  test("is answered with what the service gives, for no wallet when the query names none", async () => {
    const world = apiWorld();
    const response = await world.handler(pageRead(API_PATHS.kept));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), world.views.kept);
    const empty = await world.handler(pageRead(`${API_PATHS.kept}?wallet=`));
    assert.equal(empty.status, 200);
    assert.deepEqual(world.calls, [
      { name: "kept", args: [null] },
      { name: "kept", args: [null] },
    ]);
  });

  test("is answered for the wallet the query names", async () => {
    const wallet = sampleWallet();
    const kept = { pool: storedPool(), wallet: storedWallet() };
    const world = apiWorld({ service: { kept: () => kept } });
    const response = await world.handler(
      pageRead(`${API_PATHS.kept}?wallet=${wallet}`),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), kept);
    assert.deepEqual(world.calls, [{ name: "kept", args: [wallet] }]);
  });

  test("says so when nothing is worth keeping yet", async () => {
    const world = apiWorld({
      service: { kept: () => ({ pool: null, wallet: null }) },
    });
    const response = await world.handler(pageRead(API_PATHS.kept));
    assert.deepEqual(await response.json(), { pool: null, wallet: null });
  });
});

describe("the two routes over the staking service itself", () => {
  test("a wallet that is no address is refused by both with the service's sentence", async () => {
    const { service } = serviceHarness(serviceWorld());
    const world = apiWorld({
      service: { handKept: service.handKept, kept: service.kept },
    });
    const asked = await world.handler(
      pageRead(`${API_PATHS.kept}?wallet=not-a-wallet`),
    );
    assert.equal(asked.status, 400);
    assert.equal(await errorOf(asked), NOT_A_WALLET);
    const handed = await world.handler(
      pageChange(API_PATHS.kept, { wallet: NO_ADDRESS }),
    );
    assert.equal(handed.status, 400);
    assert.equal(await errorOf(handed), NOT_A_WALLET);
  });

  test("before anything is read, nothing is worth keeping, and a hand-over with no past in it is answered with no history", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const wallet = sampleWallet();
    const routes = apiWorld({
      service: { handKept: service.handKept, kept: service.kept },
    });
    const kept = await routes.handler(
      pageRead(`${API_PATHS.kept}?wallet=${wallet}`),
    );
    assert.equal(kept.status, 200);
    assert.deepEqual(await kept.json(), { pool: null, wallet: null });
    const taken = await routes.handler(pageChange(API_PATHS.kept, { wallet }));
    assert.equal(taken.status, 200);
    assert.deepEqual(await taken.json(), { history: null });
  });
});

/**
 * Tests of how long the app's API waits for the network
 * (`app/staking/server/routes.ts`): each read and each prepare is held
 * to the read deadline, and what needs a wallet's past to a longer one
 * of its own: the past itself, and a calendar file, which names the
 * transactions found in it. Past its deadline a request is answered 503
 * with a sentence the client can show, and a prepare is told that its
 * request gave up.
 *
 * The staking service is a fake that never answers, or answers a few
 * milliseconds late (`tests/helpers/server-fakes.ts`). The waits are
 * real, and a few milliseconds long.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SLOW_HISTORY,
  SLOW_PREPARE,
  SLOW_READ,
} from "../app/staking/server/routes.ts";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import { errorOf, pageChange, pageRead } from "./helpers/http-requests.ts";
import { apiWorld, sampleViews, sampleWallet } from "./helpers/server-fakes.ts";

/** A deadline that passes almost at once, in milliseconds. */
const SHORT_MS = 2;

/**
 * Stands for a network that never answers.
 *
 * @returns A promise that never settles.
 */
function never<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

/**
 * Waits a few milliseconds of real time.
 *
 * @param ms - How long.
 * @returns Once the time has passed.
 */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Writes the request for a calendar file, as the client sends it.
 *
 * @returns The request.
 */
function calendarAsk(): Request {
  return pageChange(API_PATHS.calendar, {
    wallet: sampleWallet(),
    format: "ics",
    zone: "UTC",
  });
}

/**
 * Writes each request that prepares a transaction, as the client sends
 * it.
 *
 * @returns The requests: a stake, a claim and an unstake.
 */
function prepares(): Array<Request> {
  const wallet = sampleWallet();
  return [
    pageChange(API_PATHS.stake, {
      wallet,
      amount: "1500000",
      lockupSeconds: 7_776_000,
      nonce: 3,
    }),
    pageChange(API_PATHS.claim, { wallet, nonce: 3, unwrap: false }),
    pageChange(API_PATHS.unstake, { wallet, nonce: 3, unwrap: true }),
  ];
}

describe("the sentences for a slow network", () => {
  test("say what happened, and what the person need not or should do", () => {
    assert.match(SLOW_READ, /^The network is slow to answer/);
    assert.match(
      SLOW_READ,
      /The app keeps trying, and asks again by itself\.$/,
    );
    assert.match(SLOW_PREPARE, /^The network is slow to answer/);
    assert.match(SLOW_PREPARE, /Nothing was signed or sent\./);
    assert.match(SLOW_PREPARE, /Try again in a moment\.$/);
    assert.match(SLOW_HISTORY, /took too long to read from the network\./);
    assert.match(SLOW_HISTORY, /try again in a moment\.$/);
    assert.equal(new Set([SLOW_READ, SLOW_PREPARE, SLOW_HISTORY]).size, 3);
  });
});

describe("a read the network does not answer in time", () => {
  test("is answered 503 with the sentence for a slow read, whichever read it is, however long a wallet's past may take", async () => {
    const world = apiWorld({
      readDeadlineMs: SHORT_MS,
      historyDeadlineMs: 60_000,
      service: {
        overview: never,
        preview: never,
        stats: never,
        handKept: never,
      },
    });
    /*- The last hands over what a browser kept: the app reads the
        wallet's open stakes before it answers. */
    const reads = [
      pageChange(API_PATHS.overview, { wallet: sampleWallet() }),
      pageChange(API_PATHS.preview, { amount: "5", lockupSeconds: 90 }),
      pageChange(API_PATHS.stats, {}),
      pageChange(API_PATHS.handKept, { wallet: sampleWallet() }),
    ];
    for (const request of reads) {
      const response = await world.handler(request);
      assert.equal(response.status, 503, request.url);
      assert.equal(await errorOf(response), SLOW_READ, request.url);
    }
    assert.deepEqual(
      world.calls.map((call) => call.name),
      ["overview", "preview", "stats", "handKept"],
    );
    assert.deepEqual(
      world.lines,
      reads.map(
        ({ method, url }) =>
          `[http] ${method} ${new URL(url).pathname}: answered 503: ${SLOW_READ}`,
      ),
      "each is logged",
    );
  });

  test("is answered in full when it comes within the read deadline, however short the deadline of a wallet's past", async () => {
    const world = apiWorld({
      historyDeadlineMs: SHORT_MS,
      service: {
        overview: async () => {
          await pause(10);
          return sampleViews().overview;
        },
      },
    });
    const response = await world.handler(pageChange(API_PATHS.overview, {}));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), world.views.overview);
  });
});

describe("a transaction the network does not let the app prepare in time", () => {
  test("is answered 503 with the sentence that nothing was signed or sent, for a stake, a claim and an unstake", async () => {
    const world = apiWorld({
      readDeadlineMs: SHORT_MS,
      service: {
        prepareStake: never,
        prepareClaim: never,
        prepareUnstake: never,
      },
    });
    for (const request of prepares()) {
      const response = await world.handler(request);
      assert.equal(response.status, 503, request.url);
      assert.equal(await errorOf(response), SLOW_PREPARE, request.url);
    }
    assert.deepEqual(
      world.calls.map((call) => call.name),
      ["prepareStake", "prepareClaim", "prepareUnstake"],
    );
  });

  test("is told that its request gave up, so that it registers no transaction", async () => {
    const world = apiWorld({
      readDeadlineMs: SHORT_MS,
      service: {
        prepareStake: never,
        prepareClaim: never,
        prepareUnstake: never,
      },
    });
    for (const request of prepares()) {
      await world.handler(request);
    }
    assert.equal(world.calls.length, 3);
    for (const call of world.calls) {
      const gaveUp = call.args[1];
      assert.ok(gaveUp instanceof AbortSignal, call.name);
      assert.equal(gaveUp.aborted, true, call.name);
    }
  });

  test("is not told so when it is prepared in time: not then, and not after the deadline's time has passed", async () => {
    const world = apiWorld({ readDeadlineMs: 5 });
    for (const request of prepares()) {
      const response = await world.handler(request);
      assert.equal(response.status, 200, request.url);
    }
    await pause(15);
    assert.equal(world.calls.length, 3);
    for (const call of world.calls) {
      const gaveUp = call.args[1];
      assert.ok(gaveUp instanceof AbortSignal, call.name);
      assert.equal(gaveUp.aborted, false, call.name);
    }
  });
});

describe("the read of a wallet's past", () => {
  test("is answered 503 with its own sentence when it takes longer than its own deadline, and so is a calendar file, which waits for it", async () => {
    const world = apiWorld({
      historyDeadlineMs: SHORT_MS,
      service: { history: never, calendar: never },
    });
    for (const request of [
      pageChange(API_PATHS.history, { wallet: sampleWallet() }),
      calendarAsk(),
    ]) {
      const response = await world.handler(request);
      assert.equal(response.status, 503, request.url);
      assert.equal(await errorOf(response), SLOW_HISTORY, request.url);
    }
  });

  test("holds a calendar file longer than a read may take", async () => {
    const world = apiWorld({
      readDeadlineMs: SHORT_MS,
      service: {
        calendar: async () => {
          await pause(10);
          return sampleViews().calendar;
        },
      },
    });
    const response = await world.handler(calendarAsk());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), world.views.calendar);
  });

  test("may take longer than a read: it is held to its own deadline alone", async () => {
    const world = apiWorld({
      readDeadlineMs: SHORT_MS,
      service: {
        history: async () => {
          await pause(10);
          return sampleViews().history;
        },
      },
    });
    const response = await world.handler(
      pageChange(API_PATHS.history, { wallet: sampleWallet() }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), world.views.history);
  });
});

describe("the wait for a transaction's news", () => {
  test("is held open by the tracker, and not cut short by the read deadline", async () => {
    const world = apiWorld({
      readDeadlineMs: SHORT_MS,
      historyDeadlineMs: SHORT_MS,
      tracker: {
        wait: async (id, after) => {
          await pause(10);
          return { ...sampleViews().transaction, id, version: after + 1 };
        },
      },
    });
    const response = await world.handler(
      pageRead(`${txPath(API_PATHS.transaction, "tx-9")}?after=1`),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ...world.views.transaction,
      id: "tx-9",
      version: 2,
    });
  });
});

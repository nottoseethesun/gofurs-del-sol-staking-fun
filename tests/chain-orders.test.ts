/**
 * Tests of the chain with its rpc endpoints in the order each person set
 * (`lib/chain/chain-orders.ts`): which endpoint a request goes to, which
 * orders stay open, how each one stands, the slot no read may go behind,
 * and a shutdown.
 *
 * The endpoints are fakes, which answer as healthy nodes do unless a
 * test says otherwise. What the orders share of an endpoint is tested in
 * `rpc-decider-shared.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import {
  ORDERS_KEPT,
  createChainOrders,
  type ChainOrders,
  type OwnOrder,
} from "../lib/chain/chain-orders.ts";
import { createRpcDecider } from "../lib/rpc/rpc-decider.ts";
import { RpcStoppedError, RpcUnavailableError } from "../lib/rpc/rpc-errors.ts";
import { logInto } from "./helpers/base-log.ts";
import { dummySignature } from "./helpers/chain-signing.ts";
import { fakeClock, settleAll } from "./helpers/fake-clock.ts";
import {
  FIRST_SLOT,
  NETWORK,
  READ_SLOT,
  anAccount,
  assertNoKeys,
  drivenBy,
  endpointNamed,
  fakeEndpoints,
  genesisHash,
  linesWith,
  settingsOver,
  soon,
  type DeciderFixture,
  type FakeEndpoint,
} from "./helpers/rpc-fakes.ts";

/** The orders over fake endpoints, and what a test reads and moves. */
interface Bench extends Pick<DeciderFixture, "advance" | "drive" | "fake"> {
  /** The orders under test. */
  readonly orders: ChainOrders;
  /** Every line they logged, in order. */
  readonly lines: Array<string>;
}

/**
 * Builds the orders over fake endpoints, on a fake clock.
 *
 * @param names - The endpoints, in the order of `rpc.json`.
 * @param statusWaitMs - How long a status waits for a check, by the
 *   computer's own clock; the app's own time when omitted.
 * @returns The orders, with none started.
 */
function bench(
  names: ReadonlyArray<string> = ["a", "b", "c"],
  statusWaitMs?: number,
): Bench {
  const { clock, advance } = fakeClock();
  const { attemptFor, fake } = fakeEndpoints(clock);
  const lines: Array<string> = [];
  const orders = createChainOrders({
    settings: settingsOver(names.map((name) => endpointNamed(name))),
    deciderFor: (settings, records, log) =>
      createRpcDecider({
        settings,
        genesisHash: genesisHash(),
        records,
        log,
        clock,
        attemptFor,
      }),
    log: logInto(lines),
    clock,
    ...(statusWaitMs === undefined ? {} : { statusWaitMs }),
  });
  return { orders, lines, fake, advance, drive: drivenBy(advance) };
}

/**
 * Reads an account through the chain, as a request of the app does.
 *
 * @param chain - The chain.
 * @returns A promise that resolves once it is read.
 */
async function reads(chain: ChainClient): Promise<void> {
  await chain.accounts([anAccount()]);
}

/**
 * The requests for accounts an endpoint was sent, in order.
 *
 * @param fake - The endpoint.
 * @returns Each request's configuration.
 */
function readsAt(
  fake: FakeEndpoint,
): ReadonlyArray<{ readonly minContextSlot?: unknown }> {
  return fake.seen
    .filter(({ payload }) => payload.method === "getMultipleAccounts")
    .map(({ payload }) => payload.params[1] as { minContextSlot?: unknown });
}

/**
 * Has an endpoint answer reads of accounts, each from a slot.
 *
 * @param fake - The endpoint.
 * @param slot - The slot.
 */
function answersFrom(fake: FakeEndpoint, slot: bigint): void {
  fake.handle = (payload) =>
    payload.method === "getMultipleAccounts"
      ? {
          jsonrpc: "2.0",
          id: payload.id,
          result: { context: { slot }, value: [null] },
        }
      : undefined;
}

/**
 * Builds the orders with every endpoint answering reads of accounts.
 *
 * @param names - The endpoints, in the order of `rpc.json`.
 * @param statusWaitMs - As in {@link bench}.
 * @returns The orders, started.
 */
async function started(
  names?: ReadonlyArray<string>,
  statusWaitMs?: number,
): Promise<Bench> {
  const at = bench(names, statusWaitMs);
  for (const name of names ?? ["a", "b", "c"]) {
    answersFrom(at.fake(name), READ_SLOT);
  }
  await soon(at.orders.start());
  at.lines.length = 0;
  return at;
}

/** The lines that say an own order was opened. */
const OPENED = /^\[rpc\] own order (\d+): [a-z](?:, [a-z])*$/;

describe("a request, with the endpoints in an order", () => {
  test("goes to the first of the order of `rpc.json` when none is set, and opens nothing", async () => {
    const { orders, fake, lines } = await started();
    await soon(orders.use([], reads));
    assert.equal(readsAt(fake("a")).length, 1);
    assert.deepEqual(lines, []);
  });

  test("goes to the first of the person's order, beside another's that goes to another", async () => {
    const { orders, fake } = await started();
    await soon(
      Promise.all([
        orders.use(["c", "a", "b"], reads),
        orders.use([], reads),
        orders.use(["b"], reads),
      ]),
    );
    for (const name of ["a", "b", "c"]) {
      assert.equal(readsAt(fake(name)).length, 1, name);
    }
  });

  test("gives back what the work gives, or its failure", async () => {
    const { orders } = await started();
    assert.equal(await orders.use(["b"], async () => "found"), "found");
    await assert.rejects(
      orders.use(["b"], async () => {
        throw new Error("the work failed");
      }),
      /^Error: the work failed$/,
    );
  });

  test("begins its work in the same step", async () => {
    const { orders } = await started();
    let isBegun = false;
    const done = orders.use(["b"], async () => {
      isBegun = true;
    });
    assert.equal(isBegun, true);
    await done;
  });

  test("goes to the next of the person's order when the first is down", async () => {
    const { orders, fake, drive } = await started();
    fake("c").down = true;
    await drive(orders.use(["c", "b", "a"], reads));
    assert.equal(readsAt(fake("b")).length, 1);
    assert.equal(readsAt(fake("a")).length, 0);
  });
});

describe("the orders that are open", () => {
  test("the same order is opened once, and named by its number and its endpoints", async () => {
    const { orders, lines } = await started();
    await soon(orders.use(["c", "b"], reads));
    await soon(orders.use(["c", "b", "a"], reads));
    assert.deepEqual(
      lines.filter((line) => OPENED.test(line)),
      ["[rpc] own order 1: c, b, a"],
    );
    assert.deepEqual(linesWith(lines, "using"), ["[rpc] own order 1: using c"]);
    await soon(orders.use(["b"], reads));
    assert.deepEqual(
      linesWith(lines, "own order 2")[0],
      "[rpc] own order 2: b, a, c",
    );
    assertNoKeys(lines);
  });

  test("an order that comes to the one of `rpc.json` is that one: names that stand for none are passed over", async () => {
    const { orders, lines } = await started();
    for (const order of [
      ["a"],
      ["a", "b", "c"],
      ["gone"],
      ["gone", "a", "b"],
    ]) {
      await soon(orders.use(order, reads));
    }
    assert.deepEqual(lines, []);
  });

  /** Orders that differ, over five endpoints. */
  const MANY: ReadonlyArray<OwnOrder> = ["b", "c", "d", "e"].flatMap((first) =>
    ["a", "b", "c", "d", "e"]
      .filter((second) => second !== first)
      .map((second) => [first, second]),
  );

  /** Uses an order, and says whether it had to be opened. */
  const isOpenedBy = async (
    { orders, lines }: Bench,
    order: OwnOrder,
  ): Promise<boolean> => {
    lines.length = 0;
    await soon(orders.use(order, reads));
    return lines.some((line) => OPENED.test(line));
  };

  test("the most recently used stay open, up to a number", async () => {
    const at = await started(["a", "b", "c", "d", "e"]);
    const [first = [], second = [], ...rest] = MANY.slice(0, ORDERS_KEPT + 1);
    await isOpenedBy(at, first);
    await isOpenedBy(at, second);
    /*- Used again, the first is no longer the one used longest ago. */
    assert.equal(await isOpenedBy(at, first), false);
    for (const order of rest) {
      assert.equal(await isOpenedBy(at, order), true);
    }
    assert.equal(await isOpenedBy(at, first), false);
    assert.equal(await isOpenedBy(at, second), true);
  });

  test("one that is in use is never let go, however many others are used meanwhile", async () => {
    const at = await started(["a", "b", "c", "d", "e"]);
    const [busy = [], ...others] = MANY;
    let end: () => void = () => undefined;
    const work = at.orders.use(
      busy,
      () =>
        new Promise<void>((resolve) => {
          end = resolve;
        }),
    );
    for (const order of others) {
      await isOpenedBy(at, order);
    }
    assert.equal(await isOpenedBy(at, busy), false);
    for (const order of others.slice(-ORDERS_KEPT)) {
      await isOpenedBy(at, order);
    }
    assert.equal(await isOpenedBy(at, busy), false, "it is in use still");
    end();
    await work;
    for (const order of others.slice(0, ORDERS_KEPT)) {
      await isOpenedBy(at, order);
    }
    assert.equal(await isOpenedBy(at, busy), true, "it is used no longer");
  });
});

describe("how the endpoints of an order stand", () => {
  /** Each endpoint's name and state, in the order's own order. */
  const statesOf = async (
    { orders, drive }: Bench,
    order: OwnOrder,
  ): Promise<ReadonlyArray<string>> => {
    const { endpoints } = await drive(orders.status(order));
    return endpoints.map(({ name, state }) => `${name}: ${state}`);
  };

  test("is told in the order asked for, whose first healthy endpoint is in use", async () => {
    const at = await started();
    assert.deepEqual(await statesOf(at, []), [
      "a: in use",
      "b: standby",
      "c: standby",
    ]);
    assert.deepEqual(await statesOf(at, ["c"]), [
      "c: in use",
      "a: standby",
      "b: standby",
    ]);
    const status = await soon(at.orders.status(["b"]));
    assert.equal(status.network, NETWORK);
    assert.equal(status.current, "b");
    assert.deepEqual(
      status.endpoints.map(({ primary }) => primary),
      [true, false, false],
    );
  });

  test("is told with what is wrong with each when none is healthy", async () => {
    const at = await started(["a", "b"]);
    at.fake("a").down = true;
    at.fake("b").down = true;
    assert.deepEqual(await statesOf(at, ["b"]), ["b: down", "a: down"]);
    const { endpoints } = await at.drive(at.orders.status(["b"]));
    assert.ok(endpoints.every(({ why }) => why?.includes("ECONNREFUSED")));
  });

  test("is told after a while, though the first endpoint has not answered its check by then", async () => {
    const at = await started(["a", "b"], 1);
    at.fake("b").handle = () => new Promise(() => {});
    assert.deepEqual(
      (await at.orders.status(["b"])).endpoints.map(
        ({ name, state }) => `${name}: ${state}`,
      ),
      ["b: standby", "a: standby"],
    );
    /*- Ends the check that is still under way. */
    at.orders.stopWaiting();
  });
});

describe("the slot no read may go behind", () => {
  test("is an order's own until it is raised, and then the newest seen in any order", async () => {
    const at = await started();
    const { orders, fake } = at;
    answersFrom(fake("c"), 130n);
    await soon(orders.use(["c"], reads));
    assert.equal(orders.slotSeen(), 130n);
    await soon(orders.use([], reads));
    assert.equal(readsAt(fake("a")).at(-1)?.minContextSlot, FIRST_SLOT);
    orders.raiseFloor();
    await soon(orders.use([], reads));
    await soon(orders.use(["b"], reads));
    assert.equal(readsAt(fake("a")).at(-1)?.minContextSlot, 130n);
    assert.equal(readsAt(fake("b")).at(-1)?.minContextSlot, 130n);
  });

  test("is that of the block a transaction landed in, once an endpoint has told of it", async () => {
    const { orders, fake } = await started();
    const { handle } = fake("a");
    fake("a").handle = (payload) =>
      payload.method === "getSignatureStatuses"
        ? {
            jsonrpc: "2.0",
            id: payload.id,
            result: {
              /*- The node answers from a newer slot, not confirmed yet. */
              context: { slot: 140n },
              value: [
                {
                  slot: 125n,
                  confirmations: 1,
                  err: null,
                  confirmationStatus: "confirmed",
                },
              ],
            },
          }
        : handle?.(payload);
    await soon(
      orders.use([], async (chain) => chain.status(dummySignature(1))),
    );
    orders.raiseFloor();
    await soon(orders.use(["b"], reads));
    assert.equal(readsAt(fake("b")).at(-1)?.minContextSlot, 125n);
  });

  test("goes on rising with what an order's own endpoints answer", async () => {
    const { orders, fake } = await started();
    answersFrom(fake("a"), 300n);
    await soon(orders.use([], reads));
    orders.raiseFloor();
    answersFrom(fake("a"), 400n);
    await soon(orders.use([], reads));
    await soon(orders.use([], reads));
    assert.deepEqual(
      readsAt(fake("a")).map(({ minContextSlot }) => minContextSlot),
      [FIRST_SLOT, 300n, 400n],
    );
  });
});

describe("the start and the end", () => {
  test("the start checks every endpoint, and is refused when none is healthy", async () => {
    const { orders, fake, drive } = bench(["a", "b"]);
    fake("a").down = true;
    fake("b").down = true;
    await assert.rejects(drive(orders.start()), RpcUnavailableError);
    fake("b").down = false;
    await drive(orders.start());
    assert.equal((await soon(orders.status([]))).current, "b");
  });

  test("a shutdown ends what waits in every order, and in one that is opened after it", async () => {
    const { orders, fake } = await started(["a", "b"]);
    /*- The one in the order of `rpc.json` waits for its next try, and the
        other for the check of its first endpoint. */
    fake("a").down = true;
    fake("b").handle = () => new Promise(() => {});
    const waiting = [orders.use([], reads), orders.use(["b"], reads)];
    await settleAll();
    orders.stopWaiting();
    await Promise.all(
      waiting.map(async (request) =>
        assert.rejects(soon(request), RpcStoppedError),
      ),
    );
    const later = await started(["a", "b"]);
    later.orders.stopWaiting();
    await assert.rejects(soon(later.orders.use(["b"], reads)), RpcStoppedError);
  });
});

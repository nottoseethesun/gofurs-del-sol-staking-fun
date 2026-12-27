/**
 * The chain, with its rpc endpoints in the order each person set.
 *
 * `rpc.json` gives one order for everyone. A person can rank the
 * endpoints anew in the app's Settings. Their order is kept in their
 * browser (`lib/config/own-settings.ts`), comes along with each request,
 * and is used for that request alone. So the app may ask its endpoints
 * in several orders at once.
 *
 * - **An order is made of names.** Each names an endpoint of
 *   `rpc.json`. One that the order leaves out comes after the others, so
 *   an endpoint that is new to the app is never missed. A name that
 *   stands for none is passed over (`lib/rpc/ranked.ts`).
 * - **Each order has an rpc decider of its own**
 *   (`lib/rpc/rpc-decider.ts`): the endpoint in use, and when to change
 *   it for the next one, depend on the order. What is known of the
 *   endpoints themselves is shared, and so are their limits
 *   (`lib/rpc/endpoint-records.ts`).
 * - **The order of `rpc.json` is always open.** It is opened as the app
 *   starts, for everyone who set none.
 * - **Of the others, the most recently used stay open**, up to a set
 *   number. One that is in use is never let go: a transaction may be on
 *   its way through it.
 *
 * The endpoints are the same in every order, and so is what they tell.
 * So the app keeps one copy of what it reads, whoever's order it was
 * read in (`lib/staking/service.ts`).
 *
 * @module
 */
import type { RpcSettings } from "../config/rpc-settings.ts";
import { throughLog, type Log } from "../log/log.ts";
import {
  createEndpointRecords,
  type EndpointRecords,
} from "../rpc/endpoint-records.ts";
import { systemClock, type QueueClock } from "../rpc/lanes.ts";
import { ranked } from "../rpc/ranked.ts";
import type { RpcDecider, RpcStatus } from "../rpc/rpc-decider.ts";
import { settledWithin } from "../settled-within.ts";
import { connectChain, type ChainClient } from "./chain-client.ts";

/**
 * The names of the rpc endpoints, in the order a person set; empty when
 * none is set.
 */
export type OwnOrder = ReadonlyArray<string>;

/** The chain, with its endpoints in any order. */
export interface ChainOrders {
  /**
   * Checks every endpoint, and picks one for the order of `rpc.json`;
   * throws when none is healthy.
   */
  readonly start: () => Promise<void>;
  /**
   * Does work with the chain, its endpoints in an order. The work begins
   * in the same step.
   */
  readonly use: <T>(
    order: OwnOrder,
    work: (chain: ChainClient) => Promise<T>,
  ) => Promise<T>;
  /**
   * Which endpoint an order uses, and each one's state. An order that
   * uses none yet has its endpoints checked first, for a while.
   */
  readonly status: (order: OwnOrder) => Promise<RpcStatus>;
  /**
   * Has every later read, in any order, answered from the newest slot
   * the app has seen so far, or from a later one.
   */
  readonly raiseFloor: () => void;
  /** The highest slot seen at any endpoint; 0 before any. */
  readonly slotSeen: () => bigint;
  /** Ends holds, retries and health checks, for a shutdown. */
  readonly stopWaiting: () => void;
}

/** What the orders are made from. */
export interface ChainOrdersDeps {
  /** The rpc settings, with the endpoints in the order of `rpc.json`. */
  readonly settings: RpcSettings;
  /**
   * Builds the rpc decider of an order, which shares `records` with the
   * others, and logs through `log`.
   */
  readonly deciderFor: (
    settings: RpcSettings,
    records: EndpointRecords,
    log: Log,
  ) => RpcDecider;
  /** The log. */
  readonly log: Log;
  /** The clock and timers; tests pass their own. */
  readonly clock?: QueueClock;
  /**
   * How long a status waits for an order's first check, in
   * milliseconds; {@link STATUS_WAIT_MS} when omitted.
   */
  readonly statusWaitMs?: number;
}

/** An order that is open. */
interface Open {
  readonly decider: RpcDecider;
  readonly chain: ChainClient;
  /** How many use it now. */
  uses: number;
}

/** How many orders stay open besides the one of `rpc.json`. */
export const ORDERS_KEPT = 8;

/** How long a status waits for an order's first check, in ms. */
const STATUS_WAIT_MS = 5_000;

/** The tag of the deciders' log lines. */
const TAG = "[rpc] ";

/**
 * Builds the orders.
 *
 * @param deps - The endpoints, and how an order's decider is built.
 * @returns The orders, with only the one of `rpc.json` open.
 */
export function createChainOrders(deps: ChainOrdersDeps): ChainOrders {
  const { settings, log } = deps;
  const records = createEndpointRecords(
    deps.clock ?? systemClock(),
    settings.requests,
  );
  /*- The slot that no read in any order may go behind. */
  let floor = 0n;
  let stopped = false;
  /*- How many orders of a person's own were opened: each has a number in
      the log. */
  let opened = 0;

  const build = (endpoints: RpcSettings["endpoints"], say: Log): Open => {
    const decider = deps.deciderFor({ ...settings, endpoints }, records, say);
    const chain = connectChain({
      rpc: decider.rpc,
      slotFloor: () => {
        const seen = decider.slotFloor();
        return floor > seen ? floor : seen;
      },
    });
    return { decider, chain, uses: 0 };
  };

  const shipped = build(settings.endpoints, log);
  const keyOf = (endpoints: RpcSettings["endpoints"]): string =>
    JSON.stringify(endpoints.map(({ name }) => name));
  const shippedKey = keyOf(settings.endpoints);
  /*- The orders that people set, the most recently used last. */
  const own = new Map<string, Open>();

  /** Opens an order that a person set. */
  const openOwn = (endpoints: RpcSettings["endpoints"]): Open => {
    opened += 1;
    const tag = `${TAG}own order ${opened}: `;
    log.info(tag + endpoints.map(({ name }) => name).join(", "));
    const order = build(
      endpoints,
      throughLog(log, (line) =>
        line.startsWith(TAG) ? tag + line.slice(TAG.length) : line,
      ),
    );
    if (stopped) {
      order.decider.stopWaiting();
    }
    return order;
  };

  /** Lets go of the orders used longest ago, but for any in use. */
  const trim = (): void => {
    for (const [key, { uses }] of own) {
      if (own.size <= ORDERS_KEPT) {
        return;
      }
      if (uses === 0) {
        own.delete(key);
      }
    }
  };

  /** Finds an order, or opens it, and marks it as the last one used. */
  const orderOf = (names: OwnOrder): Open => {
    const endpoints = ranked(settings.endpoints, names);
    const key = keyOf(endpoints);
    if (key === shippedKey) {
      return shipped;
    }
    const order = own.get(key) ?? openOwn(endpoints);
    own.delete(key);
    own.set(key, order);
    return order;
  };

  const using = async <T>(
    names: OwnOrder,
    work: (order: Open) => Promise<T>,
  ): Promise<T> => {
    const order = orderOf(names);
    order.uses += 1;
    try {
      return await work(order);
    } finally {
      order.uses -= 1;
      trim();
    }
  };

  return {
    start: async () => shipped.decider.start(),
    use: async (names, work) => using(names, async ({ chain }) => work(chain)),
    status: async (names) =>
      using(names, async ({ decider }) => {
        /*- When none is healthy, the status says what is wrong with each. */
        const checked = decider.begin().catch(() => undefined);
        await settledWithin(checked, deps.statusWaitMs ?? STATUS_WAIT_MS);
        return decider.status();
      }),
    raiseFloor: () => {
      floor = records.slotSeen();
    },
    slotSeen: records.slotSeen,
    stopWaiting: () => {
      stopped = true;
      for (const { decider } of [shipped, ...own.values()]) {
        decider.stopWaiting();
      }
    },
  };
}

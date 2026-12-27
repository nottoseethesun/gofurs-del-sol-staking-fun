/**
 * Test helper: the chain with its rpc endpoints in any order
 * (`lib/chain/chain-orders.ts`), where every order reaches one chain
 * client, held in memory.
 *
 * It keeps each order it was asked for, so a test can show that the
 * order a person set is the one their request was answered in. The real
 * orders, with endpoints of their own, are tested in
 * `tests/chain-orders.test.ts`.
 *
 * @module
 */
import type { ChainClient } from "../../lib/chain/chain-client.ts";
import type { ChainOrders, OwnOrder } from "../../lib/chain/chain-orders.ts";

/** The chain in any order, and what it was asked for. */
export interface FakeOrders {
  /** What the code under test is given. */
  readonly orders: Pick<ChainOrders, "use" | "raiseFloor">;
  /** The order of each piece of work, as the work began. */
  readonly used: Array<OwnOrder>;
  /** How many pieces of work were under way at each raising of the floor. */
  readonly raised: Array<number>;
  /** How many pieces of work are under way now. */
  readonly underWay: () => number;
}

/**
 * Has every order reach one chain client.
 *
 * @param chain - The client.
 * @returns The orders, and what they were asked for.
 */
export function fakeOrders(chain: ChainClient): FakeOrders {
  const used: Array<OwnOrder> = [];
  const raised: Array<number> = [];
  let underWay = 0;
  return {
    used,
    raised,
    underWay: () => underWay,
    orders: {
      use: async (order, work) => {
        used.push(order);
        underWay += 1;
        try {
          return await work(chain);
        } finally {
          underWay -= 1;
        }
      },
      raiseFloor: () => {
        raised.push(underWay);
      },
    },
  };
}

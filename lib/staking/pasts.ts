/**
 * What the app holds of the chain's past, held apart for each list of
 * providers it was read through (`lib/chain/past-lists.ts`).
 *
 * Every request that brings no list of its own shares what the providers
 * of `rpc.json` told. A list that a request brought has a state of its
 * own: the pool's past, the wallets' pasts, and the exchange of both with
 * the browser. So what a provider of one person's choosing says is no
 * part of what the others are shown. One case joins the two: when a
 * person gives up a list of their own, their browser hands the past that
 * it stored to the shared state.
 *
 * - **A state goes with its list.** So that of a list that a request
 *   brought goes as the request is over. The request brings what the
 *   browser kept of the past, and its answer has what the browser is to
 *   keep: the next request goes on from there.
 * - **A settled transaction is news to all.** The kept read of its
 *   wallet's past is forgotten in every state, in one step.
 *
 * @module
 */
import type { EndingReads } from "../chain/past-chain.ts";
import type { PastLists } from "../chain/past-lists.ts";
import type { OwnSettings } from "../config/own-settings.ts";
import type { PoolHistory } from "./history.ts";
import type { KeptExchange } from "./kept-exchange.ts";
import type { WalletPasts } from "./wallet-pasts.ts";

/** What is held of the past, as one list of providers told it. */
export interface HeldPast {
  /** What it says of the pool. */
  readonly history: PoolHistory;
  /** The wallets' pasts. */
  readonly wallets: WalletPasts;
  /** The exchange of the kept past with a browser. */
  readonly exchange: KeptExchange;
}

/** What is held of the chain's past, for each list. */
export interface Pasts {
  /**
   * Does the work of a request with what is held for its list.
   *
   * @param own - What the person set, as the request brought it.
   * @param over - Aborts when the request is over before the work is.
   * @param work - The work.
   * @returns What the work gives.
   */
  readonly use: <T>(
    own: OwnSettings,
    over: AbortSignal,
    work: (held: HeldPast) => Promise<T>,
  ) => Promise<T>;
  /** Forgets the kept read of a wallet's past, whoever told it. */
  readonly forget: (wallet: string) => void;
}

/** What the states are made from. */
export interface PastsDeps {
  /** The lists through which the past is read. */
  readonly lists: Pick<PastLists, "use">;
  /** Opens what is held of one list's reads, holding nothing yet. */
  readonly open: (past: EndingReads) => HeldPast;
}

/**
 * Builds the states.
 *
 * @param deps - The lists, and how a list's state is opened.
 * @returns The states, with none of them open.
 */
export function createPasts(deps: PastsDeps): Pasts {
  const states = new Map<EndingReads, HeldPast>();

  const heldOf = (past: EndingReads): HeldPast => {
    const known = states.get(past);
    if (known !== undefined) {
      return known;
    }
    const held = deps.open(past);
    states.set(past, held);
    past.ended.addEventListener(
      "abort",
      () => {
        states.delete(past);
      },
      { once: true },
    );
    return held;
  };

  return {
    use: async (own, over, work) =>
      deps.lists.use(own.historyProviders ?? [], over, async (past) =>
        work(heldOf(past)),
      ),
    forget: (wallet) => {
      for (const { wallets } of states.values()) {
        wallets.forget(wallet);
      }
    },
  };
}

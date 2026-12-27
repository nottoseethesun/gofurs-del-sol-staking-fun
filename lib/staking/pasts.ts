/**
 * What the app holds of the chain's past, held apart for each list of
 * providers it was read through (`lib/chain/past-lists.ts`).
 *
 * Whoever sets no list of their own shares what the providers of
 * `rpc.json` told. A person's own list has a state of its own: the
 * pool's past, the wallets' pasts, and the exchange of both with the
 * person's browser. So what a provider of one person's choosing says is
 * no part of what the others are shown. One case joins the two: when a
 * person gives up a list of their own, their browser hands the past that
 * it stored to the shared state.
 *
 * - **A state lasts as long as its list is in use.** Once the list is
 *   let go, so is the state. The next use of the list starts anew, and
 *   the browser hands back what it kept.
 * - **The pool's past keeps up with the figures.** The Stats section's
 *   figures come from other endpoints, and are the same for everyone. A
 *   list's past is brought up to date once for each read of them, beside
 *   it and only so long: the activity map is then as fresh as the rest,
 *   and a provider that is slow, or out of reach, does not hold the
 *   figures up. The map is answered for once the past is read.
 * - **A settled transaction is news to all.** The kept read of its
 *   wallet's past is forgotten in every state, in one step.
 *
 * @module
 */
import type { EndingReads } from "../chain/past-chain.ts";
import type { PastLists } from "../chain/past-lists.ts";
import type { OwnSettings } from "../config/own-settings.ts";
import { settledWithin } from "../settled-within.ts";
import type { PoolHistory } from "./history.ts";
import type { KeptExchange } from "./kept-exchange.ts";
import type { WalletPasts } from "./wallet-pasts.ts";

/** What the chain's past says of the pool, as the service uses it. */
export type PoolKeeper = Pick<
  PoolHistory,
  "openedAt" | "activity" | "catchUp" | "seed" | "kept"
>;

/** What is held of the past, as one list of providers told it. */
export interface HeldPast {
  /** What it says of the pool. */
  readonly history: PoolKeeper;
  /** The wallets' pasts. */
  readonly wallets: WalletPasts;
  /** The exchange of the kept past with a browser. */
  readonly exchange: KeptExchange;
}

/** That, with the pool's past kept up with the figures. */
export interface PastState extends HeldPast {
  /**
   * Brings the pool's past up to date with a read of the figures, once
   * for each, and waits for it a while. It never rejects.
   *
   * @param read - Which read of the figures it is, counted from 1; 0
   *   before the first.
   */
  readonly keepUp: (read: number) => Promise<void>;
}

/** What is held of the chain's past, for each list. */
export interface Pasts {
  /** Does work with what is held for the list a person set. */
  readonly use: <T>(
    own: OwnSettings,
    work: (state: PastState) => Promise<T>,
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
  /** How long the figures wait for the pool's past, in milliseconds. */
  readonly statsWaitMs: number;
}

/**
 * Keeps the pool's past up with the figures.
 *
 * @param history - The pool's past.
 * @param waitMs - How long the figures wait for it, in milliseconds.
 * @returns What brings it up to date with a read of them.
 */
function keepingUp(history: PoolKeeper, waitMs: number): PastState["keepUp"] {
  /*- The latest read of the figures the past was brought up to. */
  let upTo = 0;
  /*- Requests that arrive together share one wait. */
  let waiting: Promise<unknown> = Promise.resolve();
  return async (read) => {
    if (read > upTo) {
      upTo = read;
      waiting = settledWithin(history.catchUp(), waitMs);
    }
    await waiting;
  };
}

/**
 * Builds the states.
 *
 * @param deps - The lists, and how a list's state is opened.
 * @returns The states, with none of them open.
 */
export function createPasts(deps: PastsDeps): Pasts {
  const states = new Map<EndingReads, PastState>();

  const stateOf = (past: EndingReads): PastState => {
    const known = states.get(past);
    if (known !== undefined) {
      return known;
    }
    const held = deps.open(past);
    const state: PastState = {
      ...held,
      keepUp: keepingUp(held.history, deps.statsWaitMs),
    };
    states.set(past, state);
    past.ended.addEventListener(
      "abort",
      () => {
        states.delete(past);
      },
      { once: true },
    );
    return state;
  };

  return {
    use: async (own, work) =>
      deps.lists.use(own.historyProviders ?? [], async (past) =>
        work(stateOf(past)),
      ),
    forget: (wallet) => {
      for (const { wallets } of states.values()) {
        wallets.forget(wallet);
      }
    },
  };
}

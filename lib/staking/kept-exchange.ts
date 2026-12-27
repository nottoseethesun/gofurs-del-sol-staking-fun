/**
 * The exchange of the kept past between the app and a page's browser.
 *
 * The app holds what it has read of the chain's past only while it
 * runs. A page's browser keeps the final part of it
 * (`kept-past.ts`), and the two pass it back and forth:
 *
 * - **Taken from a browser** when the page hands it over, before the
 *   page asks for anything the past is read for. The app takes what
 *   reaches further than what it holds (`kept-join.ts`), and then reads
 *   only what is newer.
 * - **Given to a browser** once a read of the past is over, to keep
 *   for the next visit.
 *
 * What a browser hands over is checked before it is used: against the
 * stored shape (`kept-schema.ts`), and against the network, the pool,
 * the wallet and the pool's reward vaults it was read of. What does
 * not fit is passed over, with a line in the log, and is never an
 * error: the past is then read from the network, as it is with
 * nothing kept. It is not checked against the chain again. So it is
 * used only to show the past, and never to build a transaction.
 *
 * An app whose settings have browsers keep nothing (`history.json`)
 * takes nothing from them either. So where several people use one copy
 * of the app, no one's browser can tell the others a false past.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { Log } from "../log/log.ts";
import type { HandKeptBody } from "./api-paths.ts";
import type { PoolHistory } from "./history.ts";
import {
  keptPoolOf,
  keptWalletOf,
  poolPastOf,
  walletKeptOf,
  type KeptOf,
} from "./kept-past.ts";
import type { KeptChecker } from "./kept-schema.ts";
import type { PoolSnapshot } from "./pool-reader.ts";
import type { HistoryView, KeptTakenView, KeptView } from "./view-types.ts";
import type { WalletPast } from "./wallet-history.ts";
import {
  pastOfKept,
  type SnapshotOf,
  type WalletPasts,
} from "./wallet-pasts.ts";

/** What the exchange uses. */
export interface KeptExchangeDeps {
  /** Checks what a browser hands over against the stored shape. */
  readonly checker: KeptChecker;
  /** Whether anything a browser hands over is taken. */
  readonly takes: boolean;
  /** Which pool, on which network, a kept past must be of. */
  readonly of: KeptOf;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The pool's past, as the app holds it. */
  readonly history: Pick<PoolHistory, "seed" | "kept">;
  /** The wallets' pasts, as the app holds them. */
  readonly walletPasts: Pick<WalletPasts, "seed" | "kept">;
  /** Tells a wallet's stakes over time from its past. */
  readonly spansOf: (
    snapshot: PoolSnapshot,
    wallet: Address,
    past: WalletPast,
    readAt: number,
  ) => HistoryView;
  /** Reads a wallet's address as the page wrote it. */
  readonly walletAddress: (text: string) => Address;
  /** Writes a line to the log. */
  readonly log: Log;
}

/** The exchange of the kept past. */
export interface KeptExchange {
  /**
   * Takes what a browser kept.
   *
   * @param handed - The pool's past, a wallet, and the wallet's past:
   *   each may be left out.
   * @param snapshotOf - Tells the pool with the wallet's open stakes.
   * @returns The wallet's stakes over time as the app holds them now,
   *   with no read of the wallet's past; `null` when it holds none.
   */
  readonly take: (
    handed: HandKeptBody,
    snapshotOf: SnapshotOf,
  ) => Promise<KeptTakenView>;
  /**
   * Gives what is worth keeping.
   *
   * @param wallet - The wallet whose past is asked for too; `null` for
   *   the pool's alone.
   * @returns The final part of each past, where it has been read.
   */
  readonly give: (wallet: string | null) => KeptView;
}

/**
 * Builds the exchange of the kept past.
 *
 * @param deps - The pasts the app holds, and the checks.
 * @returns The exchange.
 */
export function createKeptExchange(deps: KeptExchangeDeps): KeptExchange {
  const { checker, of, history, walletPasts } = deps;
  /*- A page hands its kept past over before each read, so what does
      not fit is said once in a run, and not at each read. */
  const said = new Set<string>();
  const unfit = (whose: string): void => {
    if (!said.has(whose)) {
      said.add(whose);
      deps.log.warn(
        `[history] what a browser kept of ${whose} does not fit this ` +
          "pool: it is read from the network instead",
      );
    }
  };

  /*- Says that a kept past was taken, and as of when. */
  const took = (whose: string, readAt: number): void => {
    deps.log.info(
      `[history] ${whose} is taken as a browser kept it, read ` +
        `${new Date(readAt).toISOString()}: only what is newer is read`,
    );
  };

  const takePool = (handed: unknown): void => {
    const kept = checker.pool(handed);
    const past = kept === null ? null : poolPastOf(kept, of);
    if (past === null) {
      unfit("the pool's past");
    } else if (history.seed(past)) {
      took("the pool's past", past.readAt);
    }
  };

  const takeWallet = async (
    wallet: Address,
    handed: unknown,
    snapshotOf: SnapshotOf,
  ): Promise<HistoryView | null> => {
    const snapshot = await snapshotOf(wallet);
    const kept = handed === null ? null : checker.wallet(handed);
    const taken =
      kept === null
        ? null
        : await walletKeptOf(kept, {
            ...of,
            stakePool: deps.stakePool,
            program: snapshot.shape.program,
            wallet,
            rewardVaults: snapshot.shape.rewards.map(({ vault }) => vault),
          });
    if (taken !== null) {
      if (walletPasts.seed(wallet, taken)) {
        took(`the past of ${wallet}`, taken.readAt);
      }
    } else if (handed !== null) {
      unfit("a wallet's past");
    }
    const held = walletPasts.kept(wallet);
    return held === null
      ? null
      : deps.spansOf(snapshot, wallet, pastOfKept(held), held.readAt);
  };

  return {
    take: async (handed, snapshotOf) => {
      /*- The check of a body lets `null` stand for a part left out. */
      const wallet = handed.wallet ?? null;
      const { pool = null, walletPast = null } = deps.takes ? handed : {};
      if (pool !== null) {
        takePool(pool);
      }
      return {
        history:
          wallet === null
            ? null
            : await takeWallet(
                deps.walletAddress(wallet),
                walletPast,
                snapshotOf,
              ),
      };
    },
    give: (wallet) => {
      const past = history.kept();
      const held =
        wallet === null ? null : walletPasts.kept(deps.walletAddress(wallet));
      return {
        pool: past === null ? null : keptPoolOf(past, of),
        wallet:
          held === null || wallet === null
            ? null
            : keptWalletOf(wallet, held, of),
      };
    },
  };
}

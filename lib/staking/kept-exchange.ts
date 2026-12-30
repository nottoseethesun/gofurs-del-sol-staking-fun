/**
 * The exchange of the kept past between the app and a page's browser.
 *
 * The app holds what it has read of the chain's past only while it
 * runs. What it read through a list that a request brought, it holds only
 * for that request (`pasts.ts`). A page's browser keeps the final part of
 * the past (`kept-past.ts`), and the two pass it back and forth:
 *
 * - **Taken from a browser** with each request that the past is read for.
 *   The app takes what reaches further than what it holds
 *   (`kept-join.ts`), and then reads only what is newer.
 * - **Given to a browser** with the answer, once the read is over, to
 *   keep for the next one.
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
 * takes nothing from them either, and gives them nothing. So where
 * several people use one copy of the app, no one's browser can tell the
 * others a false past.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { Log } from "../log/log.ts";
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
import type { KeptView } from "./view-types.ts";
import type { WalletPasts } from "./wallet-pasts.ts";

/** What the exchange uses. */
export interface KeptExchangeDeps {
  /** Checks what a browser hands over against the stored shape. */
  readonly checker: KeptChecker;
  /** Whether browsers keep anything at all. */
  readonly isKept: boolean;
  /** Which pool, on which network, a kept past must be of. */
  readonly of: KeptOf;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The pool's past, as the app holds it. */
  readonly history: Pick<PoolHistory, "seed" | "kept">;
  /** The wallets' pasts, as the app holds them. */
  readonly walletPasts: Pick<WalletPasts, "seed" | "kept">;
  /** Writes a line to the log. */
  readonly log: Log;
}

/** The exchange of the kept past. */
export interface KeptExchange {
  /**
   * Takes the pool's past as a browser kept it.
   *
   * @param handed - What the browser kept; `null` for nothing.
   */
  readonly takePool: (handed: unknown) => void;
  /**
   * Takes a wallet's past as a browser kept it.
   *
   * @param wallet - The wallet.
   * @param handed - What the browser kept; `null` for nothing.
   * @param snapshot - The pool, as last read.
   */
  readonly takeWallet: (
    wallet: Address,
    handed: unknown,
    snapshot: PoolSnapshot,
  ) => Promise<void>;
  /**
   * Gives what is worth keeping.
   *
   * @param wallet - The wallet whose past is asked for too; `null` for
   *   the pool's alone.
   * @returns The final part of each past, where it has been read.
   */
  readonly give: (wallet: Address | null) => KeptView;
}

/**
 * Builds the exchange of the kept past.
 *
 * @param deps - The pasts the app holds, and the checks.
 * @returns The exchange.
 */
export function createKeptExchange(deps: KeptExchangeDeps): KeptExchange {
  const { checker, of, history, walletPasts } = deps;
  /*- A page hands its kept past over with each read, so what does not
      fit is said once, and not at each read. */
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

  return {
    takePool: (handed) => {
      if (handed === null || !deps.isKept) {
        return;
      }
      const kept = checker.pool(handed);
      const past = kept === null ? null : poolPastOf(kept, of);
      if (past === null) {
        unfit("the pool's past");
      } else if (history.seed(past)) {
        took("the pool's past", past.readAt);
      }
    },
    takeWallet: async (wallet, handed, snapshot) => {
      if (handed === null || !deps.isKept) {
        return;
      }
      const kept = checker.wallet(handed);
      const past =
        kept === null
          ? null
          : await walletKeptOf(kept, {
              ...of,
              stakePool: deps.stakePool,
              program: snapshot.shape.program,
              wallet,
              rewardVaults: snapshot.shape.rewards.map(({ vault }) => vault),
            });
      if (past === null) {
        unfit("a wallet's past");
      } else if (walletPasts.seed(wallet, past)) {
        took(`the past of ${wallet}`, past.readAt);
      }
    },
    give: (wallet) => {
      const past = deps.isKept ? history.kept() : null;
      const held =
        deps.isKept && wallet !== null ? walletPasts.kept(wallet) : null;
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

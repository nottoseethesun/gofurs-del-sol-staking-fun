/**
 * What the app reads of the pool as it is now, each read kept for a
 * while (`lib/cached.ts`): the accounts the pool names, the pool with a
 * wallet's place in it, and the figures of the Stats section.
 *
 * Everyone shares the kept reads. A read is made through the rpc
 * endpoints in the order of the person whose request began it
 * (`lib/chain/chain-orders.ts`). The endpoints are the same in every
 * order, and so is what they tell.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import { cached, type Cached } from "../cached.ts";
import type { ChainClient } from "../chain/chain-client.ts";
import type { Log } from "../log/log.ts";
import type { SeaCreatures } from "../prices/sea-creature.ts";
import { recentOf } from "../recent.ts";
import { statsLine, walletLine } from "./log-lines.ts";
import {
  ShapeChangedError,
  readShape,
  readSnapshot,
  type PoolSettings,
  type PoolShape,
  type PoolSnapshot,
} from "./pool-reader.ts";
import { readStats, type StatsData, type StatsOptions } from "./stats.ts";

/** What the kept reads are made from. */
export interface PoolReadsDeps {
  /** The pool. */
  readonly pool: PoolSettings;
  /** What the figures are made of. */
  readonly statsOptions: StatsOptions;
  /** How long a read of the figures is kept, in milliseconds. */
  readonly statsCacheMs: number;
  /** How long a read of the pool and a wallet is kept, in milliseconds. */
  readonly overviewCacheMs: number;
  /** How many wallets' reads are kept at once. */
  readonly walletsKept: number;
  /** Names shares by their Sea Creature size. */
  readonly creatures: SeaCreatures;
  /** The log. */
  readonly log: Log;
  /** The time, in milliseconds. */
  readonly now: () => number;
}

/** The kept reads of the pool. */
export interface PoolReads {
  /**
   * The pool with a wallet's place in it.
   *
   * @param chain - The chain, for a read that begins now.
   * @param wallet - The wallet; `null` for the pool alone.
   * @param fresh - `true` for a read made after this ask.
   */
  readonly snapshot: (
    chain: ChainClient,
    wallet: Address | null,
    fresh: boolean,
  ) => Promise<PoolSnapshot>;
  /**
   * The figures of the Stats section. A read of them that is due begins
   * in the same step.
   */
  readonly figures: (chain: ChainClient, fresh: boolean) => Promise<StatsData>;
  /** How many reads of the figures have begun. */
  readonly figuresRead: () => number;
  /** Forgets what a settled transaction of a wallet has changed. */
  readonly forget: (wallet: string) => void;
}

/**
 * Builds the kept reads.
 *
 * @param deps - The pool, how long a read is kept, and the log.
 * @returns The reads, with none made yet.
 */
export function createPoolReads(deps: PoolReadsDeps): PoolReads {
  const { pool, log, now } = deps;
  const shape: Cached<PoolShape, [ChainClient]> = cached(
    async (chain) => readShape(chain, pool),
    Number.POSITIVE_INFINITY,
    now,
  );
  const snapshots = new Map<string, Cached<PoolSnapshot, [ChainClient]>>();
  let figuresRead = 0;
  const figures: Cached<StatsData, [ChainClient]> = cached(
    async (chain) => {
      figuresRead += 1;
      const began = now();
      const data = await readStats(
        chain,
        pool,
        await shape.get(false, chain),
        deps.statsOptions,
        deps.creatures,
        now,
      );
      log.info(statsLine(data, data.readAt - began));
      /*- Counted from the ask, before the pool's shape was read. A past
          that is brought up to date beside the figures began then too. */
      return { ...data, beganAt: began };
    },
    deps.statsCacheMs,
    now,
  );

  /**
   * The kept reads of the pool with one wallet. The first read of a
   * wallet says in the log what the wallet has. The ones after it say
   * so only when every small step is asked for: a page reads again
   * and again.
   */
  const readsOf = (
    wallet: Address | null,
  ): Cached<PoolSnapshot, [ChainClient]> =>
    recentOf(
      snapshots,
      wallet ?? "",
      () => {
        let write = log.info;
        return cached(
          async (chain: ChainClient) => {
            const read = await readSnapshot(
              chain,
              pool,
              await shape.get(false, chain),
              wallet,
            );
            if (read.wallet !== null) {
              write(walletLine(read, read.wallet));
              write = log.verbose;
            }
            return read;
          },
          deps.overviewCacheMs,
          now,
        );
      },
      deps.walletsKept,
      (reads) => reads.isReading(),
    );

  /**
   * Runs a read; when the pool names other accounts than before, reads
   * its shape again and runs the read once more.
   */
  const withShape = async <T>(
    chain: ChainClient,
    read: (fresh: boolean) => Promise<T>,
    fresh: boolean,
  ): Promise<T> => {
    try {
      return await read(fresh);
    } catch (error) {
      if (!(error instanceof ShapeChangedError)) {
        throw error;
      }
      log.info(
        "[staking] the pool names other accounts than before: read again",
      );
      await shape.get(true, chain);
      return read(true);
    }
  };

  return {
    snapshot: async (chain, wallet, fresh) =>
      withShape(
        chain,
        async (again) => readsOf(wallet).get(again, chain),
        fresh,
      ),
    figures: async (chain, fresh) =>
      withShape(chain, async (again) => figures.get(again, chain), fresh),
    figuresRead: () => figuresRead,
    forget: (wallet) => {
      snapshots.get(wallet)?.forget();
      snapshots.get("")?.forget();
      figures.forget();
    },
  };
}

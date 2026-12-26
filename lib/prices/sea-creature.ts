/**
 * Sea Creature sizes: the name `crypto-price-fetchers` gives a holding
 * by the share it is of a whole, from "Silent Shell" to "Wide Ocean".
 *
 * The sizes and their bounds are that package's own. This module holds
 * none of them. It runs the package's `getSeaCreatureSize`, the same
 * function a spreadsheet calls, through the package's runner. The
 * runner loads the package's script in a worker thread, which
 * {@link SeaCreatures.close} stops.
 *
 * The package's other use here is the prices
 * (`lib/prices/usd-prices.ts`).
 *
 * @module
 */
import { openAppsScript } from "crypto-price-fetchers/apps-script-runner";

/** The package's script, from the folder its runner is in. */
const SCRIPT_FROM_RUNNER =
  "../crypto-price-fetchers/src/crypto-price-fetchers.gs";

/** The script function that names a share. */
const SIZE_FUNCTION = "getSeaCreatureSize";

/** Names shares by their Sea Creature size. */
export interface SeaCreatures {
  /**
   * Names a share.
   *
   * @param fraction - The share, as a fraction: 0.0005 for 0.05%.
   * @returns The size, such as "🐬 Dabbing Dolphin".
   */
  readonly sizeOf: (fraction: number) => Promise<string>;
  /** Stops the worker thread. */
  readonly close: () => Promise<void>;
}

/** A script the runner has opened. */
export interface OpenScript {
  /** Calls one of the script's functions. */
  readonly call: (
    name: string,
    ...args: ReadonlyArray<unknown>
  ) => Promise<unknown>;
  /** Stops the script. */
  readonly close: () => Promise<void>;
}

/**
 * Where the package keeps its script.
 *
 * @param runnerUrl - The resolved address of the package's runner.
 * @returns The script's address.
 */
export function seaCreatureScript(runnerUrl: string): URL {
  return new URL(SCRIPT_FROM_RUNNER, runnerUrl);
}

/**
 * Names shares with a script already opened.
 *
 * @param script - The opened script.
 * @returns The namer.
 */
export function seaCreaturesFrom(script: OpenScript): SeaCreatures {
  return {
    sizeOf: async (fraction) => {
      const size = await script.call(
        SIZE_FUNCTION,
        Number.isFinite(fraction) && fraction > 0 ? fraction : 0,
      );
      if (typeof size !== "string") {
        throw new Error(`${SIZE_FUNCTION} gave no size`);
      }
      return size;
    },
    close: async () => script.close(),
  };
}

/**
 * Opens the package's script, in a worker thread.
 *
 * @returns The namer; close it when the app stops.
 */
export async function openSeaCreatures(): Promise<SeaCreatures> {
  const runner = import.meta
    .resolve("crypto-price-fetchers/apps-script-runner");
  return seaCreaturesFrom(await openAppsScript(seaCreatureScript(runner)));
}

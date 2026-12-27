/**
 * Types for the parts of `crypto-price-fetchers` this project imports.
 * The package ships none. `lib/prices/sea-creature.ts` imports the
 * runner, and `lib/prices/usd-prices.ts` the GeckoTerminal client. The
 * install test, `scripts/test-install/`, imports the steps of a test in
 * a container of LXD.
 */

declare module "crypto-price-fetchers/apps-script-runner" {
  /** A script the runner has opened in a worker thread. */
  export interface OpenAppsScript {
    /** Calls one of the script's functions. */
    call(name: string, ...args: ReadonlyArray<unknown>): Promise<unknown>;
    /** Stops the script's worker thread. */
    close(): Promise<void>;
  }

  /**
   * Loads a Sheets script in a worker thread.
   *
   * @param scriptPath - The `.gs` file.
   * @returns The open script.
   */
  export function openAppsScript(
    scriptPath: string | URL,
  ): Promise<OpenAppsScript>;
}

declare module "crypto-price-fetchers/lib/lxd-system-test" {
  /** How a program ended. */
  export interface ProgramEnd {
    /** Its exit code; `null` when it did not start, or was ended. */
    readonly status: number | null;
    /** What it printed, its errors among it. */
    readonly output: string;
    /** What it printed, without its errors. */
    readonly stdout: string;
  }

  /** The image of Ubuntu that `launch` starts a container from. */
  export const IMAGE: string;

  /** The ordinary account of Ubuntu's image: its number and its home. */
  export const GUEST_USER: { readonly id: string; readonly home: string };

  /** Why LXD cannot run a container here; `null` when it can. */
  export function lxdUnavailable(): string | null;

  /** The line for a test that LXD cannot run here. */
  export function lxdNotice(test: string, reason: string): string;

  /** The last lines a program printed. */
  export function lastLines(output: string): string;

  /** How a program is run: its limit, and the folder it runs in. */
  export interface RunOptions {
    readonly limitMs: number;
    readonly cwd?: string;
  }

  /** Runs a program, which is ended at its limit. */
  export function run(
    program: string,
    args: ReadonlyArray<string>,
    options: RunOptions,
  ): Promise<ProgramEnd>;

  /**
   * Runs a program that must succeed, and resolves with what it printed.
   * It throws when the program fails, with the step's name and the last
   * lines the program printed.
   */
  export function mustRun(
    step: string,
    program: string,
    args: ReadonlyArray<string>,
    options: RunOptions,
  ): Promise<string>;

  /** Launches a container of stock Ubuntu, and waits until it has booted. */
  export function launch(name: string, limitMs: number): Promise<void>;

  /** Deletes a container, running or not. */
  export function remove(name: string): Promise<ProgramEnd>;

  /**
   * Copies a repository's files into a folder of the container, as git
   * sees them in the working copy, and makes the folder a repository
   * with one commit.
   */
  export function copyRepo(
    name: string,
    options: {
      readonly repoTop: string;
      readonly guestFolder: string;
      readonly limitMs: number;
    },
  ): Promise<void>;
}

declare module "crypto-price-fetchers/dex-prices/geckoterminal" {
  /** How GeckoTerminal is asked; the package completes what is left out. */
  export interface GeckoTerminalSettings {
    readonly apiUrl: string;
    readonly timeoutMs: number;
    readonly sleep: (ms: number) => Promise<void>;
    readonly fetch: (url: string, options: RequestInit) => Promise<Response>;
  }

  /** A pool that trades a token. */
  export interface TokenPool {
    readonly address: string;
    readonly name: string;
    readonly liquidityUsd: number;
    readonly volume24hUsd: number;
    readonly side: "base" | "quote" | null;
  }

  /**
   * A candle: its open time in unix seconds, then its open, high, low
   * and close prices, then the volume traded.
   */
  export type Candle = ReadonlyArray<number>;

  /** What a request for candles names. */
  export interface CandleQuery {
    readonly network: string;
    readonly pool: string;
    readonly timeframe: "minute" | "hour" | "day";
    readonly token?: string | null;
    readonly currency?: "usd" | "token";
    readonly beforeSeconds?: number | null;
    readonly limit?: number;
  }

  /** A page of a pool's candles. */
  export interface CandlePage {
    readonly candles: ReadonlyArray<Candle>;
    readonly base: string | null;
    readonly quote: string | null;
    readonly received: number;
    readonly outOfReach: boolean;
  }

  /** Completes a caller's settings for GeckoTerminal. */
  export function geckoTerminalSettings(
    settings?: Partial<GeckoTerminalSettings>,
  ): GeckoTerminalSettings;

  /** Lists the pools that trade a token, in GeckoTerminal's order. */
  export function tokenPools(
    query: { readonly network: string; readonly token: string },
    settings: GeckoTerminalSettings,
  ): Promise<Array<TokenPool>>;

  /** The pools the token is on one side of, deepest first. */
  export function poolsByLiquidity(
    pools: ReadonlyArray<TokenPool>,
    considered: number,
  ): Array<TokenPool>;

  /** Asks GeckoTerminal for a page of a pool's candles. */
  export function candlePage(
    query: CandleQuery,
    settings: GeckoTerminalSettings,
  ): Promise<CandlePage>;

  /** Reads one of a candle's prices by its name. */
  export function candlePrice(
    candle: Candle,
    name: "open" | "high" | "low" | "close",
  ): number;
}

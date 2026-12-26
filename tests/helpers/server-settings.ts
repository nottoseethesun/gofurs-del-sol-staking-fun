/**
 * Test helper: the routes of what a person sets in the app's Settings
 * menu (`app/staking/server/settings-routes.ts`), over fakes.
 *
 * The routes read a request, ask the list of history providers or the
 * price frequency, and answer in JSON. So a test of them needs neither
 * a provider nor a settings file: fakes note each call and answer with
 * views of a test's own. A test may replace any method, as with one
 * that refuses.
 *
 * Every name and address here is made up.
 *
 * @module
 */
import {
  settingsRoutes,
  type SettingsRouteDeps,
} from "../../app/staking/server/settings-routes.ts";
import type { Handler } from "../../lib/http/node-adapter.ts";
import { createPageHandler } from "../../lib/http/page-handler.ts";
import type { PriceFrequencyView } from "../../lib/prices/price-frequency.ts";
import type { HistoryProvidersView } from "../../lib/rpc/history-providers.ts";
import { apiBodies } from "../../lib/staking/api-schema.ts";
import { logInto } from "./base-log.ts";
import { LISTEN } from "./http-requests.ts";
import type { Call } from "./server-fakes.ts";

/** What a test may set of the routes' surroundings. */
export interface SettingsWorldOptions {
  /** Methods of the providers' list, in place of the fake's own. */
  readonly providers?: Partial<SettingsRouteDeps["providers"]>;
  /** Methods of the price frequency, in place of the fake's own. */
  readonly frequency?: Partial<SettingsRouteDeps["frequency"]>;
}

/** The settings routes over fakes, and what a test hears from them. */
export interface SettingsWorld {
  /** What the routes are built from. */
  readonly deps: SettingsRouteDeps;
  /** The routes behind the app's handler, on the tests' address. */
  readonly handler: Handler;
  /** Each call the routes made, oldest first. */
  readonly calls: ReadonlyArray<Call>;
  /** Each line the handler logged, oldest first. */
  readonly lines: ReadonlyArray<string>;
}

/**
 * A list of history providers with one of each kind.
 *
 * @returns The list, as the page is given it.
 */
export function sampleProviders(): HistoryProvidersView {
  return {
    providers: [
      {
        name: "rpc.mine.example",
        kind: "own",
        keyPage: null,
        state: "in use",
        why: null,
      },
      {
        name: "The Open One",
        kind: "open",
        keyPage: null,
        state: "down",
        why: "HTTP 503",
      },
      {
        name: "The Keyed One",
        kind: "keyed",
        keyPage: "https://keyed.example/keys",
        state: "needs a key",
        why: null,
      },
    ],
    holdRemainingMs: 0,
  };
}

/**
 * How often the prices are asked for, with no shipped value in it.
 *
 * @returns The view, as the page is given it.
 */
export function sampleFrequency(): PriceFrequencyView {
  return { minutes: 15, choices: [15, 45] };
}

/**
 * Builds the settings routes over fakes, with the real body checkers,
 * behind the app's handler.
 *
 * @param options - A test's own methods.
 * @returns The routes, and what the test hears from them.
 */
export function settingsWorld(
  options: SettingsWorldOptions = {},
): SettingsWorld {
  const calls: Array<Call> = [];
  const lines: Array<string> = [];
  const note = (name: string, args: ReadonlyArray<unknown>): void => {
    calls.push({ name, args });
  };
  const providers: SettingsRouteDeps["providers"] = {
    view: sampleProviders,
    add: async () => sampleProviders(),
    setKey: async () => sampleProviders(),
    useFirst: async () => sampleProviders(),
    remove: async () => sampleProviders(),
    ...options.providers,
  };
  const frequency: SettingsRouteDeps["frequency"] = {
    view: sampleFrequency,
    pick: async (minutes) => ({ ...sampleFrequency(), minutes }),
    ...options.frequency,
  };
  const deps: SettingsRouteDeps = {
    providers: {
      view: () => {
        note("view", []);
        return providers.view();
      },
      add: (address) => {
        note("add", [address]);
        return providers.add(address);
      },
      setKey: (name, key) => {
        note("setKey", [name, key]);
        return providers.setKey(name, key);
      },
      useFirst: (name) => {
        note("useFirst", [name]);
        return providers.useFirst(name);
      },
      remove: (name) => {
        note("remove", [name]);
        return providers.remove(name);
      },
    },
    frequency: {
      view: () => {
        note("frequency", []);
        return frequency.view();
      },
      pick: (minutes) => {
        note("pick", [minutes]);
        return frequency.pick(minutes);
      },
    },
    bodies: apiBodies(),
  };
  const handler = createPageHandler({
    listen: LISTEN,
    files: new Map(),
    read: async () => {
      throw new Error("no page file is served here");
    },
    routes: settingsRoutes(deps),
    log: logInto(lines),
  });
  return { deps, handler, calls, lines };
}

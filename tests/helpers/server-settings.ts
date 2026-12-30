/**
 * Test helper: the routes of the rpc endpoints, and of the providers of
 * the chain's past (`app/staking/server/settings-routes.ts`), over
 * fakes.
 *
 * The routes read a request, with the person's own order or list in it,
 * ask what tells how each stands or makes the changes of a list, and
 * answer in JSON. So a test of them needs no endpoint: a fake notes each
 * call and answers with a view of a test's own. A test may replace any
 * method, as with one that refuses.
 *
 * Every name and address here is made up.
 *
 * @module
 */
import {
  settingsRoutes,
  type SettingsRouteDeps,
} from "../../app/staking/server/settings-routes.ts";
import type { OwnProvider } from "../../lib/config/own-settings.ts";
import type { Handler } from "../../lib/http/node-adapter.ts";
import { createPageHandler } from "../../lib/http/page-handler.ts";
import type {
  HistoryProvidersView,
  ProvidersChange,
} from "../../lib/rpc/history-providers.ts";
import { apiBodies } from "../../lib/staking/api-schema.ts";
import { logInto } from "./base-log.ts";
import { LISTEN } from "./http-requests.ts";
import { sampleRpcStatus, type Call } from "./server-fakes.ts";

/** What a test may set of the routes' surroundings. */
export interface SettingsWorldOptions {
  /** Methods of the providers' list, in place of the fake's own. */
  readonly providers?: Partial<SettingsRouteDeps["providers"]>;
  /** How the endpoints stand, in place of the sample status. */
  readonly status?: SettingsRouteDeps["orders"]["status"];
  /** How long the check of a list may take; ample when omitted. */
  readonly checkDeadlineMs?: number;
}

/** A deadline no test's work comes near, in milliseconds. */
const AMPLE_MS = 60_000;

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
 * @returns The list, as the client is given it.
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
 * That list, as a person's browser keeps it.
 *
 * @returns The list, with the address the person added.
 */
export function sampleOwn(): ReadonlyArray<OwnProvider> {
  return [
    { name: "rpc.mine.example", url: "https://rpc.mine.example/" },
    { name: "The Open One" },
    { name: "The Keyed One" },
  ];
}

/**
 * What comes of a change, whichever one was asked for.
 *
 * @returns The new list, for keeping and for showing.
 */
export function sampleChange(): ProvidersChange {
  return { own: sampleOwn(), view: sampleProviders() };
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
    checked: async () => sampleProviders(),
    add: async () => sampleChange(),
    setKey: async () => sampleChange(),
    setOrder: async () => sampleChange(),
    remove: async () => sampleChange(),
    ...options.providers,
  };
  const status = options.status ?? (async () => sampleRpcStatus());
  const deps: SettingsRouteDeps = {
    orders: {
      status: async (order) => {
        note("status", [order]);
        return status(order);
      },
    },
    providers: {
      view: (own) => {
        note("view", [own]);
        return providers.view(own);
      },
      checked: (own, over) => {
        note("checked", [own, over]);
        return providers.checked(own, over);
      },
      add: (own, address, over) => {
        note("add", [own, address, over]);
        return providers.add(own, address, over);
      },
      setKey: (own, name, key, over) => {
        note("setKey", [own, name, key, over]);
        return providers.setKey(own, name, key, over);
      },
      setOrder: (own, names) => {
        note("setOrder", [own, names]);
        return providers.setOrder(own, names);
      },
      remove: (own, name) => {
        note("remove", [own, name]);
        return providers.remove(own, name);
      },
    },
    bodies: apiBodies(),
    checkDeadlineMs: options.checkDeadlineMs ?? AMPLE_MS,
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

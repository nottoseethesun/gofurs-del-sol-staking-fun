/**
 * The routes of what a person sets in the app's Settings menu: the
 * providers of the chain's past, and how often the prices in US dollars
 * are asked for.
 *
 * As every route of the app, each reads the request, calls what does
 * the work, and answers in JSON. A change of the providers answers with
 * the whole list as it now stands. A change that is refused reaches the
 * page as a sentence it can show, and has changed nothing.
 *
 * No answer holds a provider's address or a key
 * (`lib/rpc/history-providers.ts`).
 *
 * @module
 */
import { readJsonObject } from "../../../lib/http/body.ts";
import { idPath } from "../../../lib/http/id-path.ts";
import type { Route } from "../../../lib/http/page-handler.ts";
import { json } from "../../../lib/http/respond.ts";
import type { PriceFrequency } from "../../../lib/prices/price-frequency.ts";
import type { HistoryProviders } from "../../../lib/rpc/history-providers.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import type { ApiBodies } from "../../../lib/staking/api-schema.ts";

/** What the routes use. */
export interface SettingsRouteDeps {
  /** The providers of the chain's past, and their changes. */
  readonly providers: Omit<HistoryProviders, "idle">;
  /** How often the prices are asked for. */
  readonly frequency: Pick<PriceFrequency, "view" | "pick">;
  /** Checks each request's body. */
  readonly bodies: Pick<
    ApiBodies,
    "addProvider" | "providerKey" | "provider" | "priceFrequency"
  >;
}

/**
 * Builds the routes.
 *
 * @param deps - What a person sets, and the body checkers.
 * @returns The routes, for `createPageHandler`.
 */
export function settingsRoutes(deps: SettingsRouteDeps): ReadonlyArray<Route> {
  const { providers, frequency, bodies } = deps;
  return [
    {
      method: "GET",
      path: idPath(API_PATHS.providers),
      handle: async () => json(200, providers.view()),
    },
    {
      method: "POST",
      path: idPath(API_PATHS.addProvider),
      handle: async (request) => {
        const { address } = bodies.addProvider(await readJsonObject(request));
        return json(200, await providers.add(address));
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.providerKey),
      handle: async (request) => {
        const { name, key } = bodies.providerKey(await readJsonObject(request));
        return json(200, await providers.setKey(name, key));
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.firstProvider),
      handle: async (request) => {
        const { name } = bodies.provider(await readJsonObject(request));
        return json(200, await providers.useFirst(name));
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.removeProvider),
      handle: async (request) => {
        const { name } = bodies.provider(await readJsonObject(request));
        return json(200, await providers.remove(name));
      },
    },
    {
      method: "GET",
      path: idPath(API_PATHS.priceFrequency),
      handle: async () => json(200, frequency.view()),
    },
    {
      method: "POST",
      path: idPath(API_PATHS.priceFrequency),
      handle: async (request) => {
        const { minutes } = bodies.priceFrequency(
          await readJsonObject(request),
        );
        return json(200, await frequency.pick(minutes));
      },
    },
  ];
}

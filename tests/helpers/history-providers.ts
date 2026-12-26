/**
 * Test helper: what an `rpc.json` of the tests' own says of the
 * providers of the chain's past, for the tests of the list the app
 * makes of them (`lib/rpc/provider-list.ts`) and of its changes
 * (`lib/rpc/history-providers.ts`).
 *
 * One provider needs no key, and two need the person's own: one takes
 * it in its path, the other in its query. Every name, address and key
 * here is made up.
 *
 * @module
 */
import type { RateLimits } from "../../lib/config/rpc-settings.ts";
import type {
  Provider,
  ProviderSettings,
} from "../../lib/rpc/provider-list.ts";
import { UNLIMITED } from "./rpc-fakes.ts";

/** What an endpoint allows that gives no limits of its own. */
export const NETWORK_LIMITS: RateLimits = {
  ...UNLIMITED,
  concurrentConnections: 3,
};

/** What the service that takes its key in its path allows. */
export const PATH_LIMITS: RateLimits = {
  ...UNLIMITED,
  concurrentConnections: 5,
};

/** The provider that needs no key. */
export const OPEN = "The Open One";

/** The service that takes its key in its path. */
export const IN_PATH = "Path Keys";

/** The service that takes its key in its query. */
export const IN_QUERY = "Query Keys";

/** A key a person might have, made up. */
export const KEY = "a-made-up-key";

/** Another one. */
export const OTHER_KEY = "0b7e6a2c-made-up";

/** What the settings say of the providers. */
export const PROVIDER_SETTINGS: ProviderSettings = {
  historyEndpoints: [
    {
      name: OPEN,
      url: "https://open.example",
      keyPage: null,
      limits: NETWORK_LIMITS,
    },
    {
      name: IN_PATH,
      url: "https://path.example/v2/{key}/rpc",
      keyPage: "https://path.example/keys",
      limits: PATH_LIMITS,
    },
    {
      name: IN_QUERY,
      url: "https://query.example/?api-key={key}",
      keyPage: "https://query.example/keys",
      limits: NETWORK_LIMITS,
    },
  ],
  limits: NETWORK_LIMITS,
};

/**
 * Lists the names of providers.
 *
 * @param providers - The list.
 * @returns Each one's name, in order.
 */
export function providerNames(
  providers: ReadonlyArray<Pick<Provider, "name">>,
): ReadonlyArray<string> {
  return providers.map(({ name }) => name);
}

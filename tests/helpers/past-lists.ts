/**
 * Test helper: the lists of providers through which the chain's past is
 * read (`lib/chain/past-lists.ts`), over fake providers, and requests that
 * read through them.
 *
 * The providers are fakes under the real rpc decider
 * (`past-providers.ts`). `rpc.json` gives a provider named `a`, and a
 * service named `keyed`, which needs a key.
 *
 * @module
 */
import assert from "node:assert/strict";
import type { EndingReads } from "../../lib/chain/past-chain.ts";
import {
  createPastLists,
  type OwnList,
  type PastLists,
} from "../../lib/chain/past-lists.ts";
import type { OwnProvider } from "../../lib/config/own-settings.ts";
import type { RateLimits } from "../../lib/config/rpc-settings.ts";
import { levelsInto, type KeptLine } from "./base-log.ts";
import { settleAll } from "./fake-clock.ts";
import {
  LISTED,
  listsRead,
  neverAnswerLists,
  pastProviders,
  readPast,
  type PastProviders,
} from "./past-providers.ts";
import { UNLIMITED, endpointNamed, settingsOver, soon } from "./rpc-fakes.ts";
import { underWay } from "./service-fakes.ts";

/** The lists over fakes, and what a test reads and changes. */
export interface ListsBench extends Omit<PastProviders, "lines" | "log"> {
  /** The lists. */
  readonly lists: PastLists;
  /** Every line logged, with its level: the small steps as well. */
  readonly kept: Array<KeptLine>;
}

/**
 * Builds the lists over fake providers.
 *
 * @param limits - What each provider allows; anything when omitted.
 * @returns The lists, and what a test reads and changes.
 */
export function listsBench(limits: RateLimits = UNLIMITED): ListsBench {
  const providers = pastProviders();
  const { sharingFor, clock, pause } = providers;
  const kept: Array<KeptLine> = [];
  const lists = createPastLists({
    settings: {
      historyEndpoints: [
        {
          name: "a",
          url: endpointNamed("a").url,
          keyPage: null,
          limits,
        },
        {
          name: "keyed",
          url: "https://keyed.example/{key}",
          keyPage: "https://keyed.example/keys",
          limits,
        },
      ],
      limits,
      requests: settingsOver([]).requests,
    },
    deciderFor: sharingFor,
    log: levelsInto(kept),
    clock,
    pause,
  });
  return { ...providers, lists, kept };
}

/**
 * Makes a provider a person added.
 *
 * @param name - The first part of its host's name.
 * @returns The provider, as the person's browser keeps it.
 */
export function added(name: string): OwnProvider {
  return { name: `${name}.example`, url: endpointNamed(name).url };
}

/**
 * Makes a request that reads through a list, and is answered.
 *
 * @param lists - The lists.
 * @param own - The list it brings; none when omitted.
 * @returns The reads it was given.
 */
export async function readThrough(
  lists: PastLists,
  own: OwnList = [],
): Promise<EndingReads> {
  return soon(
    lists.use(own, underWay(), async (past) => {
      assert.deepEqual(await readPast(past), [LISTED]);
      return past;
    }),
  );
}

/** A request that waits for an answer its provider never gives. */
export interface Waiting {
  /** What becomes of its read. */
  readonly read: Promise<unknown>;
  /** The reads it was given. */
  readonly past: EndingReads;
  /** Ends the request, as a browser does that is closed. */
  readonly leave: () => void;
}

/**
 * Makes a request that waits on a provider for as long as a test likes.
 *
 * @param at - The lists and their providers.
 * @param name - The provider's name, as in {@link added}.
 * @returns The request.
 */
export async function waitOn(at: ListsBench, name: string): Promise<Waiting> {
  const over = new AbortController();
  let given: EndingReads | null = null;
  const read = at.lists.use([added(name)], over.signal, async (past) => {
    given = past;
    await past.tip("confirmed");
    neverAnswerLists(at.fake(name));
    return readPast(past);
  });
  read.catch(() => undefined);
  await settleAll();
  assert.ok(given !== null);
  assert.equal(listsRead(at.fake(name)), 1);
  return {
    read,
    past: given,
    leave: () => {
      over.abort();
    },
  };
}

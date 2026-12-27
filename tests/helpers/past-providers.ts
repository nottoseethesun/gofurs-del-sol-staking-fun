/**
 * Test helper: fake providers of the chain's past, for the tests of the
 * reads through one list of them (`lib/chain/past-chain.ts`) and of the
 * lists that are open at once (`lib/chain/past-lists.ts`).
 *
 * The providers are fake rpc endpoints on a fake clock (`rpc-fakes.ts`),
 * under the real rpc decider. A provider is made the first time a list
 * names it, and two lists that name the same address reach the same
 * one. Each keeps the pool's whole past unless a test says otherwise.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { DeciderFor, PastReads } from "../../lib/chain/past-chain.ts";
import type { PastListsDeps } from "../../lib/chain/past-lists.ts";
import type { Log } from "../../lib/log/log.ts";
import type { QueueClock } from "../../lib/rpc/lanes.ts";
import {
  createRpcDecider,
  type RpcDeciderDeps,
} from "../../lib/rpc/rpc-decider.ts";
import { dummyAddress } from "./addresses.ts";
import { logInto } from "./base-log.ts";
import { dummySignature } from "./chain-signing.ts";
import { fakeClock, settleAll } from "./fake-clock.ts";
import {
  fakeEndpoints,
  genesisHash,
  result,
  settingsOver,
  type FakeEndpoint,
  type Payload,
} from "./rpc-fakes.ts";

/** The pool whose first transactions a provider's check asks for. */
const POOL = dummyAddress(8);

/** The pool's first two transactions, oldest first. */
const FIRST_TWO: readonly [string, string] = [
  dummySignature(1),
  dummySignature(2),
];

/** The transaction each provider lists for any other question. */
export const LISTED = dummySignature(9);

/** The slot each provider has got to, unless a test sets another. */
export const TIP = 500n;

/** A read of a whole list, from its newest entry to its oldest. */
const WHOLE = { before: null, until: null };

/** Fake providers of the past, and what a test reads and changes. */
export interface PastProviders {
  /** Builds the decider of one list, which shares nothing. */
  readonly deciderFor: DeciderFor;
  /**
   * Builds the decider of a list that shares what is known of the
   * providers with others, as the app's entry point does.
   */
  readonly sharingFor: PastListsDeps["deciderFor"];
  /** The clock they all read. */
  readonly clock: QueueClock;
  /** Finds a provider by the first part of its host's name. */
  readonly fake: (name: string) => FakeEndpoint;
  /** The log the reads write to. */
  readonly log: Log;
  /** Every line logged, in order. */
  readonly lines: Array<string>;
  /** Notes a wait for a provider that is behind, and ends it at once. */
  readonly pause: (ms: number) => Promise<void>;
  /** Each such wait, in milliseconds. */
  readonly pauses: Array<number>;
  /** How far each provider has got, by its name; {@link TIP} if missing. */
  readonly tips: Map<string, bigint>;
  /** Lets some time pass, and all that waits on it go on. */
  readonly later: (ms: number) => Promise<void>;
}

/**
 * Answers as a provider that keeps the pool's whole past does.
 *
 * @param payload - The request.
 * @param slot - The slot the provider has got to.
 * @returns The envelope; `undefined` for a method any endpoint answers.
 */
export function wholePast(payload: Payload, slot: bigint): unknown {
  const listed = (signature: string): unknown =>
    result(payload, [{ signature, slot: 7n, blockTime: 1_000n, err: null }]);
  const record = { meta: { err: null, innerInstructions: [] } };
  switch (payload.method) {
    case "getEpochInfo":
      return result(payload, { absoluteSlot: slot, blockHeight: slot - 1n });
    case "getSignaturesForAddress": {
      const options = payload.params[1] as { readonly before?: string };
      return listed(options.before === FIRST_TWO[1] ? FIRST_TWO[0] : LISTED);
    }
    case "getTransaction":
      return result(
        payload,
        payload.params[0] === FIRST_TWO[0] ? record : null,
      );
    default:
      return undefined;
  }
}

/**
 * Makes fake providers of the past, and the real decider over them.
 *
 * @returns The providers, and what a test reads and changes.
 */
export function pastProviders(): PastProviders {
  const { clock, advance } = fakeClock();
  const { attemptFor, fake } = fakeEndpoints(clock);
  const lines: Array<string> = [];
  const pauses: Array<number> = [];
  const tips = new Map<string, bigint>();
  /*- What each decider is built from, but for its list and its log. */
  const common: Omit<RpcDeciderDeps, "settings" | "log"> = {
    genesisHash: genesisHash(),
    past: {
      address: POOL,
      firstTransactions: FIRST_TWO,
      page: { asked: 1_000, fewest: 1 },
    },
    attemptFor: (url, limits) => {
      const attempt = attemptFor(url, limits);
      const name = new URL(url).hostname.split(".")[0] ?? "";
      const provider = fake(name);
      provider.handle ??= (payload) =>
        wholePast(payload, tips.get(name) ?? TIP);
      return attempt;
    },
  };
  return {
    deciderFor: (endpoints, log) =>
      createRpcDecider({
        ...common,
        settings: settingsOver(endpoints),
        log,
        clock,
      }),
    sharingFor: (endpoints, records, log) =>
      createRpcDecider({
        ...common,
        settings: settingsOver(endpoints),
        log,
        records,
      }),
    clock,
    fake,
    log: logInto(lines),
    lines,
    pause: async (ms) => {
      pauses.push(ms);
    },
    pauses,
    tips,
    later: async (ms) => {
      await settleAll();
      await advance(ms);
      await settleAll();
    },
  };
}

/**
 * Tells whether a request is for a list that a read asks for. The lists
 * a provider's check asks for are of the pool, and a read's are not.
 *
 * @param payload - The request.
 * @returns Whether it is.
 */
export function isListRead(payload: Payload): boolean {
  return (
    payload.method === "getSignaturesForAddress" && payload.params[0] !== POOL
  );
}

/**
 * Counts the lists that reads asked a provider for.
 *
 * @param provider - The provider.
 * @returns How many.
 */
export function listsRead(provider: FakeEndpoint): number {
  return provider.seen.filter(({ payload }) => isListRead(payload)).length;
}

/**
 * Reads an address's past.
 *
 * @param past - The reads.
 * @param signal - Ends the read early.
 * @returns The signatures listed.
 */
export async function readPast(
  past: PastReads,
  signal?: AbortSignal,
): Promise<ReadonlyArray<string>> {
  const address: Address = dummyAddress(5);
  const listed = await past.signatures(address, WHOLE, signal);
  return listed.map(({ signature }) => signature);
}

/**
 * Makes a provider answer no read of the past, for as long as a test
 * likes: such a read stays under way until something ends it.
 *
 * @param provider - The provider.
 */
export function neverAnswerLists(provider: FakeEndpoint): void {
  const { handle } = provider;
  provider.handle = (payload) =>
    isListRead(payload) ? new Promise(() => undefined) : handle?.(payload);
}

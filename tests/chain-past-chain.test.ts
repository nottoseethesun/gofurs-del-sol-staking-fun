/**
 * Tests of the reads of the chain's past, which go to a list of
 * providers of their own (`lib/chain/past-chain.ts`).
 *
 * No provider is read from before the list is checked. A new list takes
 * over at once, and a read under way is asked again of it. A stop ends
 * every read. A single provider is checked before it joins the list,
 * and a provider that is behind the rest of the app is waited for, but
 * not for long. A list that is read once the final slot is known is
 * never taken from a provider that has not got to that slot.
 *
 * The providers are fake rpc endpoints on a fake clock
 * (`tests/helpers/rpc-fakes.ts`), under the real rpc decider. Each one
 * keeps the pool's whole past unless a test says otherwise.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import { createPastChain, type PastChain } from "../lib/chain/past-chain.ts";
import { createRpcDecider } from "../lib/rpc/rpc-decider.ts";
import { RpcStoppedError, RpcUnavailableError } from "../lib/rpc/rpc-errors.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { logInto } from "./helpers/base-log.ts";
import { dummySignature } from "./helpers/chain-signing.ts";
import { fakeClock, settleAll } from "./helpers/fake-clock.ts";
import {
  assertNoKeys,
  endpointNamed,
  fakeEndpoints,
  genesisHash,
  result,
  rpcError,
  settingsOver,
  soon,
  type FakeEndpoint,
  type Payload,
} from "./helpers/rpc-fakes.ts";

/** The pool whose past is read. */
const POOL = dummyAddress(8);

/** The pool's first two transactions, oldest first. */
const FIRST_TWO: readonly [string, string] = [
  dummySignature(1),
  dummySignature(2),
];

/** The transaction each provider lists for any other question. */
const LISTED = dummySignature(9);

/** A read of a whole list, from its newest entry to its oldest. */
const WHOLE = { before: null, until: null };

/** The slot each provider has got to, unless a test sets another. */
const TIP = 500n;

/** Longer than a provider is left alone before it is asked again, in ms. */
const ASKED_AGAIN_MS = 1_000;

/** The reads of the past over fakes, and what a test reads and changes. */
interface Bench {
  /** The reads. */
  readonly past: PastChain;
  /** Finds a fake provider by its name. */
  readonly fake: (name: string) => FakeEndpoint;
  /** Every line logged, in order. */
  readonly lines: Array<string>;
  /** Each wait for a provider that is behind, in milliseconds. */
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
function keeper(payload: Payload, slot: bigint): unknown {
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
 * Builds the reads of the past over fake providers.
 *
 * @param names - The first list, in failover order.
 * @returns The reads, and what a test reads and changes.
 */
function bench(names: ReadonlyArray<string>): Bench {
  const { clock, advance } = fakeClock();
  const { attemptFor, fake } = fakeEndpoints(clock);
  const lines: Array<string> = [];
  const pauses: Array<number> = [];
  const tips = new Map<string, bigint>();
  const past = createPastChain({
    endpoints: names.map((name) => endpointNamed(name)),
    deciderFor: (endpoints, log) =>
      createRpcDecider({
        settings: settingsOver(endpoints),
        genesisHash: genesisHash(),
        past: {
          address: POOL,
          firstTransactions: FIRST_TWO,
          page: { asked: 1_000, fewest: 1 },
        },
        log,
        clock,
        attemptFor: (url, timeoutMs) => {
          const attempt = attemptFor(url, timeoutMs);
          const name = new URL(url).hostname.split(".")[0] ?? "";
          const provider = fake(name);
          provider.handle ??= (payload) =>
            keeper(payload, tips.get(name) ?? TIP);
          return attempt;
        },
      }),
    log: logInto(lines),
    pause: async (ms) => {
      pauses.push(ms);
    },
  });
  const later = async (ms: number): Promise<void> => {
    await settleAll();
    await advance(ms);
    await settleAll();
  };
  return { past, fake, lines, pauses, tips, later };
}

/**
 * Tells whether a request is for a list that a read asks for. The lists
 * a provider's check asks for are of the pool, and a read's are not.
 *
 * @param payload - The request.
 * @returns Whether it is.
 */
function isListRead(payload: Payload): boolean {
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
function listsRead(provider: FakeEndpoint): number {
  return provider.seen.filter(({ payload }) => isListRead(payload)).length;
}

/**
 * Reads an address's past through the list in force.
 *
 * @param past - The reads.
 * @param signal - Ends the read early.
 * @returns The signatures listed.
 */
async function read(
  past: PastChain,
  signal?: AbortSignal,
): Promise<ReadonlyArray<string>> {
  const address: Address = dummyAddress(5);
  const listed = await past.signatures(address, WHOLE, signal);
  return listed.map(({ signature }) => signature);
}

/**
 * Makes a provider answer no read of the past, for as long as a test
 * likes: such a read stays under way until its caller ends it.
 *
 * @param provider - The provider.
 */
function neverAnswerLists(provider: FakeEndpoint): void {
  const { handle } = provider;
  provider.handle = (payload) =>
    isListRead(payload) ? new Promise(() => undefined) : handle?.(payload);
}

describe("the first list", () => {
  test("is asked nothing until it is started or read, and then checked before the first read", async () => {
    const { past, fake, lines } = bench(["a", "b"]);
    await settleAll();
    assert.deepEqual(fake("a").seen, []);
    assert.deepEqual(
      past.status().endpoints.map(({ state }) => state),
      ["unchecked", "unchecked"],
    );
    assert.deepEqual(await soon(read(past)), [LISTED]);
    assert.deepEqual(
      fake("a").seen.map(({ payload }) => payload.method),
      [
        "getGenesisHash",
        "getHealth",
        "getSlot",
        "getSignaturesForAddress",
        "getTransaction",
        "getSignaturesForAddress",
        "getSignaturesForAddress",
      ],
    );
    /*- All but the last are the check's. */
    assert.equal(listsRead(fake("a")), 1);
    assert.equal(listsRead(fake("b")), 0);
    assert.deepEqual(
      past.status().endpoints.map(({ state }) => state),
      ["in use", "standby"],
    );
    assert.equal(lines.at(-1), "[rpc] history: using a");
    assert.ok(lines.every((line) => line.startsWith("[rpc] history: ")));
  });

  test("is checked once for reads that arrive together, and in the background once started", async () => {
    const { past, fake } = bench(["a"]);
    past.start();
    const reads = await soon(Promise.all([read(past), read(past)]));
    assert.deepEqual(reads, [[LISTED], [LISTED]]);
    assert.equal(
      fake("a").seen.filter(({ payload }) => payload.method === "getHealth")
        .length,
      1,
    );
    assert.equal(listsRead(fake("a")), 2);
  });

  test("a provider that keeps only a part of the past is passed over, and the next one is read", async () => {
    const { past, fake, tips } = bench(["a", "b"]);
    fake("a").handle = (payload) =>
      payload.method === "getSignaturesForAddress"
        ? result(payload, [])
        : keeper(payload, tips.get("a") ?? TIP);
    assert.deepEqual(await soon(read(past)), [LISTED]);
    assert.equal(listsRead(fake("a")), 0);
    assert.deepEqual(past.status().endpoints, [
      {
        name: "a",
        primary: true,
        state: "down",
        why: "it does not keep the pool's whole past",
      },
      { name: "b", primary: false, state: "in use", why: null },
    ]);
  });

  test("with none that can be used, a read says what is wrong with each, and the next read has them checked again", async () => {
    const { past, fake, lines } = bench(["a", "b"]);
    fake("a").down = true;
    const { handle } = fake("b");
    fake("b").handle = (payload) =>
      payload.method === "getGenesisHash"
        ? result(payload, dummyAddress(9))
        : handle?.(payload);
    await assert.rejects(soon(read(past)), (error: unknown) => {
      assert.ok(error instanceof RpcUnavailableError);
      assert.equal(
        error.message,
        "The chain's past cannot be read right now. " +
          "a: fetch failed: connect ECONNREFUSED a. " +
          "b: it serves another network. Check this computer's connection, " +
          "then the list under Settings, History Providers.",
      );
      return true;
    });
    assertNoKeys(lines);
    fake("a").down = false;
    assert.deepEqual(await soon(read(past)), [LISTED]);
    assert.equal(past.status().current, "a");
  });

  test("with none that can be used when the app starts, the log says so in one line, and nothing else fails", async () => {
    const { past, fake, lines } = bench(["a"]);
    fake("a").down = true;
    past.start();
    await settleAll();
    assert.deepEqual(lines, [
      "[rpc] history: a: unreachable: fetch failed: connect ECONNREFUSED a",
      "[rpc] history: no provider can be used yet; they are checked again " +
        "when the past is next read",
    ]);
  });
});

describe("a new list", () => {
  test("takes over a read under way: it is ended at the old provider and asked of the new one", async () => {
    const { past, fake, lines } = bench(["a"]);
    await soon(read(past));
    neverAnswerLists(fake("a"));
    const reading = read(past);
    await settleAll();
    assert.equal(listsRead(fake("a")), 2);
    past.use([endpointNamed("b")]);
    assert.deepEqual(await soon(reading), [LISTED]);
    assert.equal(listsRead(fake("a")), 2, "the old provider is asked no more");
    assert.equal(listsRead(fake("b")), 1);
    assert.ok(lines.includes("[rpc] history: a new list of providers: b"));
    assert.equal(past.status().current, "b");
  });

  test("is checked in the background, and a read meanwhile waits for it", async () => {
    const { past, fake } = bench(["a"]);
    await soon(read(past));
    past.use([endpointNamed("b"), endpointNamed("a")]);
    assert.deepEqual(await soon(read(past)), [LISTED]);
    assert.equal(listsRead(fake("b")), 1);
    assert.deepEqual(
      past.status().endpoints.map(({ name, state }) => [name, state]),
      [
        ["b", "in use"],
        ["a", "standby"],
      ],
    );
  });

  test("silences the list before it: what that one still finds is not logged", async () => {
    const { past, lines } = bench(["a"]);
    past.start();
    past.use([endpointNamed("b")]);
    await settleAll();
    assert.deepEqual(lines, [
      "[rpc] history: a new list of providers: b",
      "[rpc] history: b: healthy, slot 90",
      "[rpc] history: using b",
    ]);
  });
});

describe("a stop, and a caller who gives up", () => {
  test("a stop ends a read under way, refuses every later one, and takes no new list", async () => {
    const { past, fake, lines } = bench(["a"]);
    await soon(read(past));
    neverAnswerLists(fake("a"));
    const reading = read(past);
    const heard = assert.rejects(reading, RpcStoppedError);
    await settleAll();
    past.stopWaiting();
    await soon(heard);
    const logged = lines.length;
    past.use([endpointNamed("b")]);
    await assert.rejects(soon(read(past)));
    assert.equal(past.status().current, "a");
    assert.equal(lines.length, logged);
  });

  test("a stop during the check of the list ends the read that waits for it", async () => {
    const { past, fake } = bench(["a"]);
    fake("a").handle = () => new Promise(() => undefined);
    const heard = assert.rejects(read(past), RpcStoppedError);
    await settleAll();
    past.stopWaiting();
    await soon(heard);
  });

  test("a caller who gives up ends their own read alone", async () => {
    const { past, fake } = bench(["a"]);
    await soon(read(past));
    neverAnswerLists(fake("a"));
    const gaveUp = new AbortController();
    const heard = assert.rejects(read(past, gaveUp.signal));
    await settleAll();
    gaveUp.abort(new Error("the page was closed"));
    await soon(heard);
    assert.equal(past.status().endpoints[0]?.state, "in use");
    assert.equal(past.status().endpoints[0]?.why, null);
  });
});

describe("the check of one provider", () => {
  test("that keeps the whole past passes, and leaves the list as it is", async () => {
    const { past, lines } = bench(["a"]);
    await soon(past.check(endpointNamed("b"), new AbortController().signal));
    assert.deepEqual(lines, ["[rpc] history: b passed its check"]);
    assert.equal(past.status().endpoints.length, 1);
  });

  test("that cannot be used says why, in the log too, and shows no key", async () => {
    const { past, fake, lines } = bench(["a", "b"]);
    fake("b").down = true;
    await assert.rejects(
      soon(past.check(endpointNamed("b"), new AbortController().signal)),
      (error: unknown) => {
        assert.ok(error instanceof UserError);
        assert.equal(error.status, 422);
        assert.equal(
          error.message,
          "b cannot be used: fetch failed: connect ECONNREFUSED b. Check " +
            "the address or the key. Nothing was changed.",
        );
        return true;
      },
    );
    assert.deepEqual(lines, [
      "[rpc] history: b failed its check: fetch failed: connect ECONNREFUSED b",
    ]);
  });

  test("ends when its caller gives up, and when the app stops", async () => {
    for (const end of ["caller", "app"] as const) {
      const { past, fake } = bench(["a", "b"]);
      fake("b").handle = () => new Promise(() => undefined);
      const gaveUp = new AbortController();
      const heard = assert.rejects(
        past.check(endpointNamed("b"), gaveUp.signal),
        RpcStoppedError,
      );
      await settleAll();
      if (end === "caller") {
        gaveUp.abort();
      } else {
        past.stopWaiting();
      }
      await soon(heard);
    }
  });

  test("is not begun once the app has stopped, or its caller has given up", async () => {
    const { past, fake } = bench(["a", "b"]);
    await assert.rejects(
      soon(past.check(endpointNamed("b"), AbortSignal.abort())),
      RpcStoppedError,
    );
    past.stopWaiting();
    await assert.rejects(
      soon(past.check(endpointNamed("b"), new AbortController().signal)),
      RpcStoppedError,
    );
    assert.deepEqual(fake("b").seen, []);
  });
});

describe("a provider that is behind", () => {
  /**
   * Counts how often a provider was asked how far it has got.
   *
   * @param provider - The provider.
   * @returns How often.
   */
  const askedHowFar = (provider: FakeEndpoint): number =>
    provider.seen.filter(({ payload }) => payload.method === "getEpochInfo")
      .length;

  test("is not waited for once it has reached the slot, and is not asked twice for the same one", async () => {
    const { past, fake, pauses } = bench(["a"]);
    await soon(past.reach(TIP));
    assert.deepEqual(pauses, []);
    assert.equal(askedHowFar(fake("a")), 1);
    await soon(past.reach(TIP - 1n));
    assert.equal(askedHowFar(fake("a")), 1);
  });

  test("is asked again every half second until it has got there, and the read after it names that slot", async () => {
    const { past, fake, pauses, tips } = bench(["a"]);
    tips.set("a", 495n);
    const { handle } = fake("a");
    fake("a").handle = (payload) => {
      if (payload.method === "getEpochInfo") {
        tips.set("a", (tips.get("a") ?? 0n) + 2n);
      }
      return handle?.(payload);
    };
    await soon(past.reach(TIP));
    /*- It says 497, then 499, then 501. */
    assert.deepEqual(pauses, [500, 500]);
    await soon(read(past));
    const { payload } = fake("a").seen.at(-1) ?? {};
    const options = payload?.params[1] as { readonly minContextSlot?: bigint };
    assert.equal(options.minContextSlot, TIP);
  });

  test("and stays behind is not waited for longer than ten seconds, and the log says so", async () => {
    const { past, fake, lines, pauses, tips } = bench(["a"]);
    tips.set("a", 400n);
    await soon(past.reach(TIP));
    assert.equal(askedHowFar(fake("a")), 20);
    assert.equal(
      pauses.reduce((sum, ms) => sum + ms, 0),
      9_500,
    );
    assert.equal(
      lines.at(-1),
      "[rpc] history: a is still behind slot 500: what is read now may " +
        "lack the newest transactions",
    );
  });
});

describe("the final slot", () => {
  /**
   * Reads which slot the last read asked to be answered from.
   *
   * @param provider - The provider that was asked.
   * @returns The slot, or a later one; `undefined` when none was named.
   */
  const floorOfLast = (provider: FakeEndpoint): bigint | undefined => {
    const { payload } = provider.seen.at(-1) ?? {};
    const options = payload?.params[1] as { readonly minContextSlot?: bigint };
    return options.minContextSlot;
  };

  test("once told, is named by each read after it; the newest slot is not", async () => {
    const { past, fake } = bench(["a"]);
    await soon(past.tip("confirmed"));
    await soon(read(past));
    const before = floorOfLast(fake("a"));
    assert.ok(before !== undefined && before < TIP);
    assert.equal((await soon(past.tip("finalized"))).slot, TIP);
    await soon(read(past));
    assert.equal(floorOfLast(fake("a")), TIP);
  });

  test("an older one, told later, takes nothing back", async () => {
    const { past, fake, tips } = bench(["a"]);
    await soon(past.tip("finalized"));
    tips.set("a", TIP - 20n);
    await soon(past.tip("finalized"));
    await soon(read(past));
    assert.equal(floorOfLast(fake("a")), TIP);
  });

  test("is kept across a change of the list: a new provider that is behind it is not believed", async () => {
    const { past, fake, tips, later } = bench(["a"]);
    await soon(past.tip("finalized"));
    past.use([endpointNamed("b")]);
    tips.set("b", TIP - 1n);
    await later(0);
    await soon(read(past));
    assert.equal(floorOfLast(fake("b")), TIP);
  });

  test("a provider that takes over, and is behind it, is not believed until it has got there", async () => {
    const { past, fake, tips, later } = bench(["a", "b"]);
    await soon(past.tip("finalized"));
    fake("a").down = true;
    /*- Behind the slot, `b` has no word of the newest transaction. It
        gets one slot further each time it is asked for a list. */
    tips.set("b", TIP - 2n);
    const { handle } = fake("b");
    const answers: Array<string> = [];
    fake("b").handle = (payload) => {
      if (!isListRead(payload)) {
        return handle?.(payload);
      }
      const options = payload.params[1] as {
        readonly minContextSlot?: bigint;
      } | null;
      const at = tips.get("b") ?? 0n;
      tips.set("b", at + 1n);
      if (at < (options?.minContextSlot ?? 0n)) {
        answers.push("not yet");
        return rpcError(payload, -32016, "Minimum context slot not reached");
      }
      answers.push(at < TIP ? "a list with nothing in it" : "the list");
      return at < TIP ? result(payload, []) : handle?.(payload);
    };
    const list = read(past);
    await later(ASKED_AGAIN_MS);
    await later(ASKED_AGAIN_MS);
    assert.deepEqual(await soon(list), [LISTED]);
    assert.deepEqual(answers, ["not yet", "not yet", "the list"]);
  });
});

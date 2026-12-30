/**
 * Tests of the reads of the chain's past through one list of providers
 * (`lib/chain/past-chain.ts`).
 *
 * No provider is read from before the list is checked. An end ends every
 * read, with the reason it is given, and silences the list. A provider
 * that is behind the rest of the app is waited for, but not for long. A
 * list that is read once the final slot is known is never taken from a
 * provider that has not got to that slot.
 *
 * The providers are fakes under the real rpc decider
 * (`tests/helpers/past-providers.ts`). Which lists are open, and for how
 * long, is tested in `chain-past-lists.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createPastChain, type PastChain } from "../lib/chain/past-chain.ts";
import {
  PastListEndedError,
  RpcStoppedError,
  RpcUnavailableError,
} from "../lib/rpc/rpc-errors.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  LISTED,
  TIP,
  isListRead,
  listsRead,
  neverAnswerLists,
  pastProviders,
  readPast,
  wholePast,
  type PastProviders,
} from "./helpers/past-providers.ts";
import {
  assertNoKeys,
  endpointNamed,
  result,
  rpcError,
  soon,
  type FakeEndpoint,
} from "./helpers/rpc-fakes.ts";

/** Longer than a provider is left alone before it is asked again, in ms. */
const ASKED_AGAIN_MS = 1_000;

/** The reads through one list over fakes, and what a test changes. */
interface Bench extends PastProviders {
  /** The reads. */
  readonly past: PastChain;
}

/**
 * Builds the reads through one list of fake providers.
 *
 * @param names - The list, in failover order.
 * @returns The reads, and what a test reads and changes.
 */
function bench(names: ReadonlyArray<string>): Bench {
  const providers = pastProviders();
  const { deciderFor, log, pause } = providers;
  const past = createPastChain({
    endpoints: names.map((name) => endpointNamed(name)),
    deciderFor,
    log,
    pause,
  });
  return { ...providers, past };
}

describe("a list", () => {
  test("is asked nothing until it is started or read, and then checked before the first read", async () => {
    const { past, fake, lines } = bench(["a", "b"]);
    await settleAll();
    assert.deepEqual(fake("a").seen, []);
    assert.deepEqual(
      past.status().endpoints.map(({ state }) => state),
      ["unchecked", "unchecked"],
    );
    assert.deepEqual(await soon(readPast(past)), [LISTED]);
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
      ["in use", "unchecked"],
    );
    assert.equal(lines.at(-1), "[rpc] history: using a");
    assert.ok(lines.every((line) => line.startsWith("[rpc] history: ")));
  });

  test("is checked once for reads that arrive together, and in the background once started", async () => {
    const { past, fake } = bench(["a"]);
    past.start();
    const reads = await soon(Promise.all([readPast(past), readPast(past)]));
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
        : wholePast(payload, tips.get("a") ?? TIP);
    assert.deepEqual(await soon(readPast(past)), [LISTED]);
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
    await assert.rejects(soon(readPast(past)), (error: unknown) => {
      assert.ok(error instanceof RpcUnavailableError);
      assert.equal(
        error.message,
        "The network's past cannot be read right now. " +
          "a: fetch failed: connect ECONNREFUSED a. " +
          "b: it serves another network. Look at the list under Settings, " +
          "History Providers. If you run the app yourself, check this " +
          "computer's connection too.",
      );
      return true;
    });
    assertNoKeys(lines);
    fake("a").down = false;
    assert.deepEqual(await soon(readPast(past)), [LISTED]);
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

describe("an end, and a caller who gives up", () => {
  test("an end fails a read under way with its reason, and every later one", async () => {
    const { past, fake } = bench(["a"]);
    await soon(readPast(past));
    neverAnswerLists(fake("a"));
    assert.equal(past.ended.aborted, false);
    const heard = assert.rejects(readPast(past), PastListEndedError);
    await settleAll();
    past.end(new PastListEndedError());
    await soon(heard);
    assert.equal(past.ended.aborted, true);
    const asked = fake("a").seen.length;
    await assert.rejects(soon(readPast(past)), PastListEndedError);
    await assert.rejects(soon(past.tip("finalized")), PastListEndedError);
    await assert.rejects(soon(past.reach(TIP)), PastListEndedError);
    assert.equal(fake("a").seen.length, asked, "it is asked nothing more");
  });

  test("an end during the check of the list fails the read that waits for it", async () => {
    const { past, fake } = bench(["a"]);
    fake("a").handle = () => new Promise(() => undefined);
    const heard = assert.rejects(readPast(past), RpcStoppedError);
    await settleAll();
    past.end(new RpcStoppedError());
    await soon(heard);
  });

  test("the first reason stands, however often the list is ended", async () => {
    const { past } = bench(["a"]);
    past.end(new PastListEndedError());
    past.end(new RpcStoppedError());
    await assert.rejects(soon(readPast(past)), PastListEndedError);
  });

  test("an ended list is silent: what its providers' check still finds is not logged", async () => {
    const { past, lines } = bench(["a"]);
    past.start();
    past.end(new PastListEndedError());
    await settleAll();
    assert.deepEqual(lines, []);
  });

  test("a caller who gives up ends their own read alone", async () => {
    const { past, fake } = bench(["a"]);
    await soon(readPast(past));
    neverAnswerLists(fake("a"));
    const gaveUp = new AbortController();
    const heard = assert.rejects(readPast(past, gaveUp.signal));
    await settleAll();
    gaveUp.abort(new Error("the client is gone"));
    await soon(heard);
    assert.equal(past.ended.aborted, false);
    assert.equal(past.status().endpoints[0]?.state, "in use");
    assert.equal(past.status().endpoints[0]?.why, null);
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
    await soon(readPast(past));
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
    await soon(readPast(past));
    const before = floorOfLast(fake("a"));
    assert.ok(before !== undefined && before < TIP);
    assert.equal((await soon(past.tip("finalized"))).slot, TIP);
    await soon(readPast(past));
    assert.equal(floorOfLast(fake("a")), TIP);
  });

  test("an older one, told later, takes nothing back", async () => {
    const { past, fake, tips } = bench(["a"]);
    await soon(past.tip("finalized"));
    tips.set("a", TIP - 20n);
    await soon(past.tip("finalized"));
    await soon(readPast(past));
    assert.equal(floorOfLast(fake("a")), TIP);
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
    const list = readPast(past);
    await later(ASKED_AGAIN_MS);
    await later(ASKED_AGAIN_MS);
    assert.deepEqual(await soon(list), [LISTED]);
    assert.deepEqual(answers, ["not yet", "not yet", "the list"]);
  });
});

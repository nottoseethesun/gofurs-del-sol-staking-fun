/**
 * Tests of the lists of providers through which the chain's past is read
 * at one time (`lib/chain/past-lists.ts`): the one `rpc.json` gives, for
 * everyone who set none, and one for each browser that brings a list of
 * its own.
 *
 * Lists never mix. Of the people's own, the most recently used stay
 * open, up to a set number, and a list its person changed is let go at
 * once. A single provider is checked before it joins a list. What all of
 * them share is each provider's pace, and the rest it asks for.
 *
 * The providers are fakes under the real rpc decider
 * (`tests/helpers/past-providers.ts`). An address holds a key, so a test
 * can check that no log line shows one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EndingReads } from "../lib/chain/past-chain.ts";
import {
  createPastLists,
  type OwnList,
  type PastLists,
} from "../lib/chain/past-lists.ts";
import type { OwnProvider } from "../lib/config/own-settings.ts";
import type { RateLimits } from "../lib/config/rpc-settings.ts";
import { PastListEndedError, RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { UserError } from "../lib/user-error.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  LISTED,
  listsRead,
  neverAnswerLists,
  pastProviders,
  readPast,
  type PastProviders,
} from "./helpers/past-providers.ts";
import {
  UNLIMITED,
  assertNoKeys,
  endpointNamed,
  failOnce,
  gapsOf,
  httpError,
  linesWith,
  settingsOver,
  soon,
} from "./helpers/rpc-fakes.ts";

/** The key a person has to the shipped service that needs one. */
const PERSONS_KEY = "key-of-a-person";

/** The lists over fakes, and what a test reads and changes. */
interface Bench extends PastProviders {
  /** The lists. */
  readonly lists: PastLists;
}

/**
 * Builds the lists over fake providers. `rpc.json` gives a provider
 * named `a`, and a service named `keyed`, which needs a key.
 *
 * @param most - How many lists of people's own stay open.
 * @param limits - What each provider allows; anything when omitted.
 * @returns The lists, and what a test reads and changes.
 */
function bench(most = 2, limits: RateLimits = UNLIMITED): Bench {
  const providers = pastProviders();
  const { sharingFor, clock, log, pause } = providers;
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
    most,
    deciderFor: sharingFor,
    log,
    clock,
    pause,
  });
  return { ...providers, lists };
}

/**
 * Makes a provider a person added.
 *
 * @param name - The first part of its host's name.
 * @returns The provider, as the person's browser keeps it.
 */
function added(name: string): OwnProvider {
  return { name: `${name}.example`, url: endpointNamed(name).url };
}

/**
 * Reads through a list, and tells which reads it was given.
 *
 * @param lists - The lists.
 * @param own - The person's list; none when omitted.
 * @returns The list's reads.
 */
async function readThrough(
  lists: PastLists,
  own: OwnList = [],
): Promise<EndingReads> {
  return soon(
    lists.use(own, async (past) => {
      assert.deepEqual(await readPast(past), [LISTED]);
      return past;
    }),
  );
}

/**
 * Begins a read through a list that its provider never answers.
 *
 * @param at - The lists and their providers.
 * @param name - The provider's name, as in {@link added}.
 * @returns The read, and the reads of the list.
 */
async function readForever(
  at: Bench,
  name: string,
): Promise<{ readonly read: Promise<unknown>; readonly past: EndingReads }> {
  const past = await readThrough(at.lists, [added(name)]);
  neverAnswerLists(at.fake(name));
  const read = at.lists.use([added(name)], async (reads) => readPast(reads));
  read.catch(() => undefined);
  await settleAll();
  return { read, past };
}

describe("the list of rpc.json", () => {
  test("is checked as the app starts, and is one for everyone who set none", async () => {
    const { lists, fake, lines } = bench();
    lists.start();
    const one = await readThrough(lists);
    const other = await readThrough(lists);
    assert.equal(one, other);
    assert.equal(listsRead(fake("a")), 2);
    assert.equal(
      fake("a").seen.filter(({ payload }) => payload.method === "getHealth")
        .length,
      1,
      "it is checked once",
    );
    assert.deepEqual(linesWith(lines, "a list of a person's own"), []);
  });

  test("stays open however many lists of people's own are used, and whatever is put in its place", async () => {
    const { lists } = bench(1);
    const shipped = await readThrough(lists);
    await readThrough(lists, [added("b")]);
    await readThrough(lists, [added("c")]);
    lists.replaced([], [added("b")]);
    assert.equal(shipped.ended.aborted, false);
    assert.equal(await readThrough(lists), shipped);
  });

  test("leaves out a service that lacks its key: the status does not name it, and no request can reach it", async () => {
    const { lists, fake } = bench();
    lists.start();
    await readThrough(lists);
    assert.deepEqual(
      lists.status([]).endpoints.map(({ name }) => name),
      ["a"],
    );
    /*- A provider is made as a list that names it is opened. */
    assert.throws(() => fake("keyed"), /no fake endpoint is named keyed/);
  });
});

describe("a list of a person's own", () => {
  test("is opened with the first request that brings it, and asked in the person's order", async () => {
    const { lists, fake, lines } = bench();
    await readThrough(lists, [added("b")]);
    assert.equal(listsRead(fake("b")), 1);
    assert.equal(listsRead(fake("a")), 0);
    assert.deepEqual(
      lists
        .status([added("b")])
        .endpoints.map(({ name, state }) => [name, state]),
      [
        ["b.example", "in use"],
        ["a", "standby"],
      ],
    );
    assert.deepEqual(linesWith(lines, "a list of a person's own"), [
      "[rpc] history: a list of a person's own: b.example, a",
    ]);
    assertNoKeys(lines);
  });

  test("is shared by all who set the same, and by no one else", async () => {
    const { lists, fake } = bench(3);
    const mine = await readThrough(lists, [added("b")]);
    const same = await readThrough(lists, [added("b"), { name: "a" }]);
    const other = await readThrough(lists, [added("c")]);
    const shipped = await readThrough(lists);
    assert.equal(mine, same);
    assert.equal(new Set([mine, other, shipped]).size, 3);
    assert.equal(listsRead(fake("b")), 2);
    assert.equal(listsRead(fake("c")), 1);
    assert.equal(listsRead(fake("a")), 1);
  });

  test("with another key to the same service is another list: no one reads with someone else's key", async () => {
    const { lists, lines } = bench();
    const keyed = (key: string): OwnList => [{ name: "keyed", key }];
    const mine = await readThrough(lists, keyed(PERSONS_KEY));
    const other = await readThrough(lists, keyed("key-of-another"));
    assert.notEqual(mine, other);
    assertNoKeys(lines);
    assert.equal(lines.join().includes(PERSONS_KEY), false);
  });

  test("is let go when one too many is opened, and the one used longest ago goes", async () => {
    const { lists } = bench(2);
    const b = await readThrough(lists, [added("b")]);
    const c = await readThrough(lists, [added("c")]);
    await readThrough(lists, [added("b")]);
    const d = await readThrough(lists, [added("d")]);
    assert.deepEqual(
      [b, c, d].map(({ ended }) => ended.aborted),
      [false, true, false],
    );
    const again = await readThrough(lists, [added("c")]);
    assert.notEqual(again, c, "asked for again, it is opened anew");
    assert.equal(b.ended.aborted, true);
  });

  test("that is being read through stays while another can go", async () => {
    const at = bench(2);
    const { past: busy } = await readForever(at, "b");
    const idle = await readThrough(at.lists, [added("c")]);
    await readThrough(at.lists, [added("d")]);
    assert.equal(busy.ended.aborted, false);
    assert.equal(idle.ended.aborted, true);
  });

  test("goes when all the others are being read through too, and its read is told to ask again", async () => {
    const at = bench(1);
    const { read } = await readForever(at, "b");
    await readThrough(at.lists, [added("c")]);
    await assert.rejects(soon(read), (error: unknown) => {
      assert.ok(error instanceof PastListEndedError);
      assert.ok(error instanceof UserError);
      assert.equal(error.status, 503);
      return true;
    });
  });
});

describe("a list that its person changed", () => {
  test("is let go at once, so that a provider taken out is asked nothing more", async () => {
    const at = bench();
    const { read, past } = await readForever(at, "b");
    at.lists.replaced([added("b")], []);
    await assert.rejects(soon(read), PastListEndedError);
    assert.equal(past.ended.aborted, true);
    const asked = at.fake("b").seen.length;
    await settleAll();
    assert.equal(at.fake("b").seen.length, asked);
  });

  test("stays when the list in its place is the same, or was never open", async () => {
    const { lists } = bench();
    const past = await readThrough(lists, [added("b")]);
    lists.replaced([added("b")], [added("b"), { name: "a" }]);
    lists.replaced([added("c")], []);
    assert.equal(past.ended.aborted, false);
    assert.equal(await readThrough(lists, [added("b")]), past);
  });
});

describe("what the lists and the checks share of a provider", () => {
  /** Two requests in a second, so one each 500 ms. */
  const LIMITS: RateLimits = {
    ...UNLIMITED,
    shortBurst: { windowSeconds: 1, maxRequests: 2 },
  };

  test("is its pace: together they stay under its limits", async () => {
    const { lists, fake, later } = bench(2, LIMITS);
    const { signal } = new AbortController();
    const all = Promise.all([
      lists.use([added("b")], async (past) => readPast(past)),
      lists.use([added("b"), added("c")], async (past) => readPast(past)),
      lists.check(endpointNamed("b", LIMITS), signal),
    ]);
    await later(60_000);
    await soon(all);
    const gaps = gapsOf(fake("b").seen.map(({ atMs }) => atMs));
    /*- Three checks of six requests each, and two reads. The heavy ones
        among them are further apart. */
    assert.equal(gaps.length, 3 * 6 + 2 - 1);
    assert.equal(Math.min(...gaps), 500);
  });

  test("is the rest it asks for: told to one, it is taken by all", async () => {
    const { lists, fake } = bench();
    await readThrough(lists, [added("b")]);
    fake("b").handle = failOnce(
      httpError(429, { "Retry-After": "1800" }),
      "getSignaturesForAddress",
    );
    await readThrough(lists, [added("b")]);
    const asked = fake("b").seen.length;
    /*- Another list that names it first, and a check of it. */
    await readThrough(lists, [added("b"), added("c")]);
    assert.equal(listsRead(fake("c")), 1);
    await assert.rejects(
      soon(lists.check(endpointNamed("b"), new AbortController().signal)),
      {
        name: "UserError",
        status: 422,
        message:
          "b cannot be used: it asks for a rest of 30 min. Check the " +
          "address or the key. Nothing was changed.",
      },
    );
    assert.equal(fake("b").seen.length, asked);
  });
});

describe("the check of one provider", () => {
  test("waits for no one: the ninth at once is refused, until one of the others is over", async () => {
    const { lists, fake } = bench();
    await readThrough(lists, [added("b")]);
    fake("b").handle = () => new Promise(() => undefined);
    const gaveUp = new AbortController();
    const { signal } = new AbortController();
    const first = lists.check(endpointNamed("b"), gaveUp.signal);
    const others = Array.from({ length: 7 }, async () =>
      lists.check(endpointNamed("b"), signal),
    );
    const heard = Promise.allSettled([first, ...others]);
    await settleAll();
    await assert.rejects(soon(lists.check(endpointNamed("c"), signal)), {
      name: "UserError",
      status: 503,
      message:
        "The app is checking other history providers right now. Try again " +
        "in a moment. Nothing was changed.",
    });
    gaveUp.abort();
    await settleAll();
    await soon(lists.check(endpointNamed("c"), signal));
    lists.stopWaiting();
    await soon(heard);
  });

  test("that keeps the whole past passes, and joins no list by it", async () => {
    const { lists, lines, fake } = bench();
    await soon(lists.check(endpointNamed("b"), new AbortController().signal));
    assert.deepEqual(lines, ["[rpc] history: b passed its check"]);
    assert.equal(listsRead(fake("b")), 0);
  });

  test("that cannot be used says why, in the log too, and shows no key", async () => {
    const { lists, fake, lines } = bench();
    await readThrough(lists, [added("b")]);
    fake("b").down = true;
    lines.length = 0;
    await assert.rejects(
      soon(lists.check(endpointNamed("b"), new AbortController().signal)),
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
      const { lists, fake } = bench();
      await readThrough(lists, [added("b")]);
      fake("b").handle = () => new Promise(() => undefined);
      const gaveUp = new AbortController();
      const heard = assert.rejects(
        lists.check(endpointNamed("b"), gaveUp.signal),
        RpcStoppedError,
      );
      await settleAll();
      if (end === "caller") {
        gaveUp.abort();
      } else {
        lists.stopWaiting();
      }
      await soon(heard);
    }
  });

  test("is not begun once the app has stopped, or its caller has given up", async () => {
    const { lists, fake } = bench();
    await assert.rejects(
      soon(lists.check(endpointNamed("b"), AbortSignal.abort())),
      RpcStoppedError,
    );
    lists.stopWaiting();
    await assert.rejects(
      soon(lists.check(endpointNamed("b"), new AbortController().signal)),
      RpcStoppedError,
    );
    assert.deepEqual(fake("b").seen, []);
  });
});

describe("a stop of the app", () => {
  test("ends every read through every list, and no list is opened after it", async () => {
    const at = bench();
    const shipped = await readThrough(at.lists);
    const { read, past } = await readForever(at, "b");
    at.lists.stopWaiting();
    await assert.rejects(soon(read), RpcStoppedError);
    assert.equal(shipped.ended.aborted, true);
    assert.equal(past.ended.aborted, true);
    const logged = at.lines.length;
    for (const own of [[], [added("b")], [added("c")]]) {
      await assert.rejects(readThrough(at.lists, own), RpcStoppedError);
    }
    assert.deepEqual(at.fake("c").seen, []);
    assert.equal(at.lines.length, logged);
  });
});

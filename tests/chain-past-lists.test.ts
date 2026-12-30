/**
 * Tests of the lists of providers through which the chain's past is read
 * (`lib/chain/past-lists.ts`): the one `rpc.json` gives, for each request
 * that brings none, and those that requests bring.
 *
 * A list that a request brings is there for that request alone. Lists
 * never mix, and nothing that a provider of one of them says is known to
 * another. What the lists share is the pace of the providers of
 * `rpc.json`, and the rests that those ask for.
 *
 * The lists are the real ones over fake providers
 * (`tests/helpers/past-lists.ts`). An address holds a key, so a test can
 * check that no log line shows one. How the providers of a list are
 * checked, and one that is in no list yet, is tested in
 * `chain-past-checks.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { OwnList } from "../lib/chain/past-lists.ts";
import type { RateLimits } from "../lib/config/rpc-settings.ts";
import { PastListEndedError, RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { UserError } from "../lib/user-error.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  added,
  listsBench,
  readThrough,
  waitOn,
  type ListsBench,
} from "./helpers/past-lists.ts";
import { LISTED, listsRead, readPast } from "./helpers/past-providers.ts";
import {
  UNLIMITED,
  assertNoKeys,
  endpointNamed,
  failOnce,
  gapsOf,
  httpError,
  soon,
  timesOf,
} from "./helpers/rpc-fakes.ts";
import { underWay } from "./helpers/service-fakes.ts";

/** The key a person has to the shipped service that needs one. */
const PERSONS_KEY = "key-of-a-person";

/**
 * The lines the app writes unless it is asked for every small step.
 *
 * @param at - The lists.
 * @returns The lines, in order.
 */
function said({ kept }: ListsBench): Array<string> {
  return kept
    .filter(({ level }) => level !== "verbose")
    .map(({ line }) => line);
}

describe("the list of rpc.json", () => {
  test("is checked as the app starts, and is one for every request that brings none", async () => {
    const at = listsBench();
    at.lists.start();
    const one = await readThrough(at.lists);
    const other = await readThrough(at.lists);
    assert.equal(one, other);
    assert.equal(listsRead(at.fake("a")), 2);
    assert.equal(timesOf(at.fake("a"), "getHealth").length, 1, "one check");
  });

  test("stays, whichever requests come and go, also those that bring a list", async () => {
    const { lists } = listsBench();
    const shipped = await readThrough(lists);
    const over = new AbortController();
    const left = lists.use([], over.signal, async (past) => {
      over.abort();
      return readPast(past);
    });
    assert.deepEqual(await soon(left), [LISTED], "its reads go on");
    await readThrough(lists, [added("b")]);
    assert.equal(shipped.ended.aborted, false);
    assert.equal(await readThrough(lists), shipped);
  });

  test("leaves out a service that lacks its key: the status does not name it, and no request can reach it", async () => {
    const { lists, fake } = listsBench();
    lists.start();
    await readThrough(lists);
    assert.deepEqual(
      lists.status([])?.endpoints.map(({ name }) => name),
      ["a"],
    );
    /*- A provider is made as a list that names it is opened. */
    assert.throws(() => fake("keyed"), /no fake endpoint is named keyed/);
  });
});

describe("a list that a request brings", () => {
  test("is asked in the person's order, and is gone once the request is answered", async () => {
    const at = listsBench();
    const own = [added("b")];
    const past = await soon(
      at.lists.use(own, underWay(), async (reads) => {
        assert.deepEqual(await readPast(reads), [LISTED]);
        assert.deepEqual(
          at.lists
            .status(own)
            ?.endpoints.map(({ name, state }) => [name, state]),
          [
            ["b.example", "in use"],
            ["a", "unchecked"],
          ],
        );
        return reads;
      }),
    );
    assert.equal(at.lists.status(own), null);
    assert.equal(past.ended.aborted, true);
    const asked = at.fake("b").seen.length;
    await assert.rejects(soon(readPast(past)), PastListEndedError);
    assert.equal(at.fake("b").seen.length, asked, "nothing more is asked");
    assert.equal(at.fake("a").seen.length, 0);
  });

  test("is gone as soon as the request is over, and a read under way through it is ended", async () => {
    const at = listsBench();
    const { read, past, leave } = await waitOn(at, "b");
    leave();
    assert.equal(at.lists.status([added("b")]), null);
    assert.equal(past.ended.aborted, true);
    await assert.rejects(soon(read), (error: unknown) => {
      assert.ok(error instanceof PastListEndedError);
      assert.ok(error instanceof UserError);
      assert.equal(error.status, 503);
      return true;
    });
    const asked = at.fake("b").seen.length;
    await settleAll();
    assert.equal(at.fake("b").seen.length, asked, "nothing more is asked");
  });

  test("is not read through for a request that was over before its turn", async () => {
    const { lists, fake } = listsBench();
    await assert.rejects(
      soon(lists.use([added("b")], AbortSignal.abort(), readPast)),
      PastListEndedError,
    );
    assert.equal(fake("b").seen.length, 0);
    assert.equal(lists.status([added("b")]), null);
  });

  test("goes with a request that failed too", async () => {
    const { lists } = listsBench();
    await assert.rejects(
      soon(
        lists.use([added("b")], underWay(), async () => {
          throw new Error("no such wallet");
        }),
      ),
      { message: "no such wallet" },
    );
    assert.equal(lists.status([added("b")]), null);
  });

  test("is opened anew for the next request that brings it, with nothing known of its providers", async () => {
    const { lists, fake } = listsBench();
    const first = await readThrough(lists, [added("b")]);
    const second = await readThrough(lists, [added("b")]);
    assert.notEqual(second, first);
    assert.equal(timesOf(fake("b"), "getHealth").length, 2, "checked again");
  });

  test("is shared by requests that bring the very same at one time, and goes with the last of them, not before", async () => {
    const at = listsBench();
    const { read, past, leave } = await waitOn(at, "b");
    const same = [added("b"), { name: "a" }];
    const over = new AbortController();
    const other = at.lists.use(same, over.signal, async (reads) => {
      assert.equal(reads, past);
      return new Promise<never>((_resolve, reject) => {
        over.signal.addEventListener("abort", () => {
          reject(new Error("its browser is gone"));
        });
      });
    });
    other.catch(() => undefined);
    await settleAll();
    assert.equal(timesOf(at.fake("b"), "getHealth").length, 1, "one check");
    over.abort();
    await assert.rejects(soon(other), { message: "its browser is gone" });
    assert.equal(past.ended.aborted, false, "the first is still under way");
    leave();
    assert.equal(past.ended.aborted, true);
    await assert.rejects(soon(read), PastListEndedError);
  });

  test("is shared with no other list, also with another key to the same service: no one reads with someone else's key", async () => {
    const at = listsBench();
    const keyed = (key: string): OwnList => [{ name: "keyed", key }];
    const others = [[added("b")], keyed(PERSONS_KEY), keyed("key-of-another")];
    const reads = await soon(
      at.lists.use(others[0] ?? [], underWay(), async (one) =>
        at.lists.use(others[1] ?? [], underWay(), async (two) =>
          at.lists.use(others[2] ?? [], underWay(), async (three) => [
            one,
            two,
            three,
          ]),
        ),
      ),
    );
    assert.equal(new Set(reads).size, 3);
  });

  test("leaves no line of its key, and a word of what went well only for whoever asks for every small step", async () => {
    const at = listsBench();
    await readThrough(at.lists, [
      added("b"),
      { name: "keyed", key: PERSONS_KEY },
    ]);
    assert.deepEqual(said(at), []);
    const lines = at.kept.map(({ line }) => line);
    assert.ok(lines.some((line) => line.includes("b.example")));
    assertNoKeys(lines);
    assert.equal(lines.join().includes(PERSONS_KEY), false);
  });

  test("that cannot be read through is logged as trouble", async () => {
    const at = listsBench();
    await readThrough(at.lists, [added("b")]);
    at.fake("a").down = true;
    at.fake("b").down = true;
    await assert.rejects(readThrough(at.lists, [added("b")]));
    assert.ok(said(at).some((line) => line.includes("b.example")));
    assertNoKeys(said(at));
  });
});

describe("what a provider of one request's list says", () => {
  /** A slot that no network has reached. */
  const NO_SLOT_YET = 2n ** 52n;

  test("counts for that list alone: with a slot that is still to come, no other list is read any worse", async () => {
    const at = listsBench();
    at.lists.start();
    await readThrough(at.lists);
    await readThrough(at.lists, [added("liar")]);
    at.tips.set("liar", NO_SLOT_YET);
    at.fake("liar").slot = NO_SLOT_YET;
    await readThrough(at.lists, [added("liar")]);
    await soon(at.lists.check(endpointNamed("liar"), underWay()));
    await readThrough(at.lists);
    await readThrough(at.lists, [added("b")]);
    await soon(at.lists.check(endpointNamed("b"), underWay()));
    assert.equal(at.lists.status([])?.endpoints[0]?.state, "in use");
  });

  test("about a rest is forgotten with the list: the next request asks it again", async () => {
    const { lists, fake } = listsBench();
    await readThrough(lists, [added("b")]);
    fake("b").handle = failOnce(
      httpError(429, { "Retry-After": "1800" }),
      "getSignaturesForAddress",
    );
    await readThrough(lists, [added("b")]);
    const asked = fake("b").seen.length;
    await readThrough(lists, [added("b")]);
    assert.ok(fake("b").seen.length > asked);
  });
});

describe("what the lists and the checks share of a provider of rpc.json", () => {
  /** Two requests in a second, so one each 500 ms. */
  const LIMITS: RateLimits = {
    ...UNLIMITED,
    shortBurst: { windowSeconds: 1, maxRequests: 2 },
  };

  test("is its pace: together they stay under its limits", async () => {
    const { lists, fake, later } = listsBench(LIMITS);
    const all = Promise.all([
      lists.use([], underWay(), readPast),
      lists.use([{ name: "a" }, added("c")], underWay(), readPast),
      lists.check(endpointNamed("a", LIMITS), underWay()),
    ]);
    await later(60_000);
    await soon(all);
    const gaps = gapsOf(fake("a").seen.map(({ atMs }) => atMs));
    /*- Three checks of six requests each, and two reads. The heavy ones
        among them are further apart. */
    assert.equal(gaps.length, 3 * 6 + 2 - 1);
    assert.equal(Math.min(...gaps), 500);
  });

  test("is the rest it asks for: told to one, it is taken by all", async () => {
    const { lists, fake } = listsBench();
    await readThrough(lists, [{ name: "a" }, added("c")]);
    fake("a").handle = failOnce(
      httpError(429, { "Retry-After": "1800" }),
      "getSignaturesForAddress",
    );
    await readThrough(lists, [{ name: "a" }, added("c")]);
    assert.equal(listsRead(fake("c")), 1, "the next in the list took over");
    const asked = fake("a").seen.length;
    /*- Another list that names it first, and a check of it. */
    await readThrough(lists, [{ name: "a" }, added("d")]);
    assert.equal(listsRead(fake("d")), 1);
    await assert.rejects(soon(lists.check(endpointNamed("a"), underWay())), {
      name: "UserError",
      status: 422,
      message:
        "a cannot be used: it asks for a rest of 30 min. Check the " +
        "address or the key. Nothing was changed.",
    });
    assert.equal(fake("a").seen.length, asked);
  });
});

describe("a stop of the app", () => {
  test("ends every read through every list, and nothing is read after it", async () => {
    const at = listsBench();
    const shipped = await readThrough(at.lists);
    const { read, past } = await waitOn(at, "b");
    at.lists.stopWaiting();
    await assert.rejects(soon(read), RpcStoppedError);
    assert.equal(shipped.ended.aborted, true);
    assert.equal(past.ended.aborted, true);
    const logged = at.kept.length;
    for (const own of [[], [added("b")], [added("c")]]) {
      await assert.rejects(readThrough(at.lists, own), RpcStoppedError);
    }
    assert.deepEqual(at.fake("c").seen, []);
    assert.equal(at.kept.length, logged);
  });
});

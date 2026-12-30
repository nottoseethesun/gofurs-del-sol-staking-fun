/**
 * Tests of how the providers of the chain's past are checked
 * (`lib/chain/past-lists.ts`): those of a list that a request brings, for
 * a person who looks at how they stand; and a single provider that is in
 * no list yet, before it joins one.
 *
 * The lists are the real ones over fake providers
 * (`tests/helpers/past-lists.ts`). What a list is for a request that reads
 * through it is tested in `chain-past-lists.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PastListEndedError, RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { UserError } from "../lib/user-error.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  added,
  listsBench,
  readThrough,
  waitOn,
} from "./helpers/past-lists.ts";
import { listsRead } from "./helpers/past-providers.ts";
import { endpointNamed, soon } from "./helpers/rpc-fakes.ts";
import { underWay } from "./helpers/service-fakes.ts";

describe("how the providers of a request's list stand", () => {
  test("is found out for the request, in order, until one can be used; and the list goes with it", async () => {
    const at = listsBench();
    await readThrough(at.lists, [added("b")]);
    at.fake("b").down = true;
    const own = [added("b"), added("c"), added("d")];
    const { endpoints } = await soon(at.lists.checked(own, underWay()));
    assert.deepEqual(
      endpoints.map(({ name, state }) => [name, state]),
      [
        ["b.example", "down"],
        ["c.example", "in use"],
        ["d.example", "unchecked"],
        ["a", "unchecked"],
      ],
    );
    assert.equal(at.lists.status(own), null);
  });

  test("is told also when none of them can be used", async () => {
    const at = listsBench();
    await readThrough(at.lists, [added("b"), { name: "a" }]);
    await readThrough(at.lists);
    at.fake("b").down = true;
    at.fake("a").down = true;
    const { endpoints } = await soon(
      at.lists.checked([added("b")], underWay()),
    );
    assert.deepEqual(
      endpoints.map(({ state }) => state),
      ["down", "down"],
    );
  });

  test("comes from the one check of a read that is under way through the same list", async () => {
    const at = listsBench();
    const { read, leave } = await waitOn(at, "b");
    const asked = at.fake("b").seen.length;
    const { endpoints } = await soon(
      at.lists.checked([added("b")], underWay()),
    );
    assert.equal(endpoints[0]?.state, "in use");
    assert.equal(at.fake("b").seen.length, asked);
    leave();
    await assert.rejects(soon(read), PastListEndedError);
  });

  test("is told as far as it is known when the request is over before the check", async () => {
    const at = listsBench();
    await readThrough(at.lists, [added("b")]);
    at.fake("b").handle = () => new Promise(() => undefined);
    const over = new AbortController();
    const checked = at.lists.checked([added("b")], over.signal);
    await settleAll();
    over.abort();
    const { endpoints } = await soon(checked);
    assert.deepEqual(
      endpoints.map(({ name }) => name),
      ["b.example", "a"],
    );
  });

  test("is known at once of those of rpc.json, which are asked nothing for it", async () => {
    const at = listsBench();
    at.lists.start();
    await readThrough(at.lists);
    const asked = at.fake("a").seen.length;
    const { endpoints } = await soon(at.lists.checked([], underWay()));
    assert.deepEqual(
      endpoints.map(({ name, state }) => [name, state]),
      [["a", "in use"]],
    );
    assert.equal(at.fake("a").seen.length, asked);
  });
});

describe("the check of one provider", () => {
  test("waits for no one: the ninth at once is refused, until one of the others is over", async () => {
    const { lists, fake } = listsBench();
    await readThrough(lists, [added("b")]);
    fake("b").handle = () => new Promise(() => undefined);
    const gaveUp = new AbortController();
    const first = lists.check(endpointNamed("b"), gaveUp.signal);
    const others = Array.from({ length: 7 }, async () =>
      lists.check(endpointNamed("b"), underWay()),
    );
    const heard = Promise.allSettled([first, ...others]);
    await settleAll();
    await assert.rejects(soon(lists.check(endpointNamed("c"), underWay())), {
      name: "UserError",
      status: 503,
      message:
        "The app is checking other history providers right now. Try again " +
        "in a moment. Nothing was changed.",
    });
    gaveUp.abort();
    await settleAll();
    await soon(lists.check(endpointNamed("c"), underWay()));
    lists.stopWaiting();
    await soon(heard);
  });

  test("that keeps the whole past passes, and joins no list by it", async () => {
    const at = listsBench();
    await soon(at.lists.check(endpointNamed("b"), underWay()));
    assert.deepEqual(at.kept, [
      { level: "info", line: "[rpc] history: b passed its check" },
    ]);
    assert.equal(listsRead(at.fake("b")), 0);
  });

  test("that cannot be used says why, in the log too, and shows no key", async () => {
    const at = listsBench();
    await readThrough(at.lists, [added("b")]);
    at.fake("b").down = true;
    at.kept.length = 0;
    await assert.rejects(
      soon(at.lists.check(endpointNamed("b"), underWay())),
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
    assert.deepEqual(at.kept, [
      {
        level: "warn",
        line:
          "[rpc] history: b failed its check: fetch failed: connect " +
          "ECONNREFUSED b",
      },
    ]);
  });

  test("ends when its caller gives up, and when the app stops", async () => {
    for (const end of ["caller", "app"] as const) {
      const { lists, fake } = listsBench();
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
    const { lists, fake } = listsBench();
    await assert.rejects(
      soon(lists.check(endpointNamed("b"), AbortSignal.abort())),
      RpcStoppedError,
    );
    lists.stopWaiting();
    await assert.rejects(
      soon(lists.check(endpointNamed("b"), underWay())),
      RpcStoppedError,
    );
    assert.deepEqual(fake("b").seen, []);
  });
});

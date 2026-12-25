/**
 * Tests for which rpc endpoint is in use (`lib/rpc/selection.ts`). They
 * cover the start, and moving only once the failure rate says so. They
 * cover checking an endpoint before moving to it, and the hold when no
 * endpoint passes its check. They cover the return to the first
 * endpoint, and each endpoint's state as the page shows it. Health
 * checks are scripted, and a fake clock moves time.
 *
 * The rule that a move and the return never overlap, and a shutdown,
 * are tested in `rpc-selection-decisions.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RpcUnavailableError } from "../lib/rpc/rpc-errors.ts";
import { settle } from "./helpers/fake-clock.ts";
import {
  BEHIND,
  DOWN,
  ELSEWHERE,
  HEALTHY,
  HOLD_MS,
  STICKY_MS,
  namesOf,
  selectionFixture,
} from "./helpers/rpc-selection-fixture.ts";

describe("createSelection: the start", () => {
  test("refuses a list with no endpoint", () => {
    assert.throws(
      () => selectionFixture([]),
      /^Error: an rpc selection needs at least one endpoint$/,
    );
  });

  test("names the first endpoint until it is started", () => {
    const { selection, probed } = selectionFixture();
    assert.equal(selection.current().name, "a");
    assert.deepEqual(probed, []);
  });

  test("checks every endpoint, and starts on the first healthy one", async () => {
    const { selection, health, probed, lines } = selectionFixture();
    health.set("a", DOWN);
    await selection.start();
    assert.equal(selection.current().name, "b");
    assert.deepEqual(probed, ["a", "b", "c"]);
    assert.deepEqual(lines, [
      "[rpc] a: unreachable: HTTP 503",
      "[rpc] b: healthy, slot 100",
      "[rpc] c: healthy, slot 100",
      "[rpc] using b",
    ]);
  });

  test("sets aside an endpoint serving another network, for the run", async () => {
    const { selection, health, lines, probed, advance } = selectionFixture();
    health.set("a", ELSEWHERE);
    await selection.start();
    assert.equal(selection.current().name, "b");
    assert.deepEqual(lines, [
      "[rpc] a serves another network (genesis other), not test-net: not used",
      "[rpc] b: healthy, slot 100",
      "[rpc] c: healthy, slot 100",
      "[rpc] using b",
    ]);
    assert.deepEqual(namesOf(selection.endpoints()), ["a", "b", "c"]);
    assert.deepEqual(namesOf(selection.usable()), ["b", "c"]);
    assert.deepEqual(selection.status(), [
      { name: "a", primary: true, state: "other network" },
      { name: "b", primary: false, state: "in use" },
      { name: "c", primary: false, state: "standby" },
    ]);
    /*- The second endpoint is now the first in use: nothing to return to. */
    health.set("a", HEALTHY);
    await advance(STICKY_MS);
    selection.current();
    await settle();
    assert.equal(selection.current().name, "b");
    assert.equal(probed.length, 3);
  });

  test("refuses to start when no endpoint is healthy, and says what to check", async () => {
    const { selection, health } = selectionFixture();
    health.set("a", DOWN);
    health.set("b", BEHIND);
    health.set("c", ELSEWHERE);
    await assert.rejects(selection.start(), (error: unknown) => {
      assert.ok(error instanceof RpcUnavailableError);
      assert.equal(error.status, 503);
      assert.equal(
        error.message,
        "No rpc endpoint for test-net answered as a healthy node of that " +
          "network: tried 3. Check this machine's connection, then the " +
          "endpoints in config/defaults/rpc.json.",
      );
      return true;
    });
  });

  test("a start on a later endpoint tries the first again after the sticky window", async () => {
    const { selection, health, probed, lines, advance } = selectionFixture();
    health.set("a", DOWN);
    await selection.start();
    health.set("a", HEALTHY);
    probed.length = 0;
    await advance(STICKY_MS - 1);
    selection.current();
    await settle();
    assert.deepEqual(probed, []);
    await advance(1);
    assert.equal(selection.current().name, "b");
    await settle();
    assert.deepEqual(probed, ["a"]);
    assert.equal(selection.current().name, "a");
    assert.equal(lines.at(-1), "[rpc] back to a, from b");
  });
});

describe("createSelection: moving off a failing endpoint", () => {
  test("stays while failures are under the rate", async () => {
    const { selection, window, byName, fail, probed } = selectionFixture();
    await selection.start();
    probed.length = 0;
    for (let n = 0; n < 3; n += 1) {
      window.note(byName("a").id, true);
    }
    /*- One failure in four requests is 25%: under the 40% set. */
    await fail("a");
    assert.equal(selection.current().name, "a");
    assert.deepEqual(probed, []);
  });

  test("moves at the rate, to the next healthy endpoint, and says so", async () => {
    const { selection, window, byName, fail, lines, holds } =
      selectionFixture();
    await selection.start();
    for (let n = 0; n < 3; n += 1) {
      window.note(byName("a").id, true);
    }
    await fail("a");
    /*- The second failure makes two in five requests: 40%. */
    await fail("a");
    assert.equal(selection.current().name, "b");
    assert.equal(
      lines.at(-1),
      "[rpc] FAILOVER: a failed 2 of 5 requests (40%) in 3 min; now using b for 30 min",
    );
    assert.deepEqual(holds, []);
  });

  test("the endpoint left is judged afresh when it is used again", async () => {
    const { selection, window, byName, fail } = selectionFixture();
    await selection.start();
    await fail("a");
    assert.deepEqual(window.tally(byName("a").id), { ok: 0, failed: 0 });
    assert.equal(window.outOfService(byName("a").id), false);
  });

  test("eight failures at once move it once", async () => {
    const { selection, fail, probed, lines } = selectionFixture();
    await selection.start();
    probed.length = 0;
    await Promise.all(Array.from({ length: 8 }, () => fail("a")));
    assert.equal(selection.current().name, "b");
    assert.deepEqual(probed, ["b"]);
    assert.equal(lines.filter((line) => line.includes("FAILOVER")).length, 1);
  });

  test("a failure reported from an endpoint not in use changes nothing", async () => {
    const { selection, fail, probed } = selectionFixture();
    await selection.start();
    await fail("a");
    probed.length = 0;
    await fail("a");
    await fail("c");
    assert.equal(selection.current().name, "b");
    assert.deepEqual(probed, []);
  });

  test("skips an endpoint that fails its check, and says why", async () => {
    const { selection, health, fail, lines } = selectionFixture();
    await selection.start();
    health.set("b", BEHIND);
    await fail("a");
    assert.equal(selection.current().name, "c");
    assert.deepEqual(lines.slice(-2), [
      "[rpc] b cannot take over: unhealthy: 60 slots behind",
      "[rpc] FAILOVER: a failed 1 of 1 requests (100%) in 3 min; now using c for 30 min",
    ]);
  });

  test("sets aside a candidate that serves another network", async () => {
    const { selection, health, fail, lines } = selectionFixture();
    await selection.start();
    health.set("b", ELSEWHERE);
    await fail("a");
    assert.equal(selection.current().name, "c");
    assert.ok(
      lines.includes(
        "[rpc] b serves another network (genesis other), not test-net: not used",
      ),
    );
    assert.deepEqual(namesOf(selection.usable()), ["a", "c"]);
    assert.equal(selection.status()[1]?.state, "other network");
  });

  test("checks the endpoints after the failing one, then those before it", async () => {
    const { selection, health, fail, probed, lines, advance } =
      selectionFixture(["a", "b", "c", "d"]);
    health.set("a", DOWN);
    await selection.start();
    assert.equal(selection.current().name, "b");
    health.set("a", HEALTHY);
    health.set("c", DOWN);
    health.set("d", DOWN);
    probed.length = 0;
    await fail("b");
    assert.deepEqual(probed, ["c", "d", "a"]);
    assert.equal(selection.current().name, "a");
    /*- The first endpoint is where selection belongs: no sticky window. */
    assert.equal(
      lines.at(-1),
      "[rpc] FAILOVER: b failed 1 of 1 requests (100%) in 3 min; now using a",
    );
    probed.length = 0;
    await advance(STICKY_MS);
    selection.current();
    await settle();
    assert.deepEqual(probed, []);
  });

  test("a list of one never moves, and never holds", async () => {
    const { selection, fail, holds, probed } = selectionFixture(["a"]);
    await selection.start();
    probed.length = 0;
    await fail("a");
    await fail("a");
    assert.equal(selection.current().name, "a");
    assert.deepEqual(holds, []);
    assert.deepEqual(probed, []);
  });

  test("a list with one endpoint left in use never moves", async () => {
    const { selection, health, fail, holds, probed } = selectionFixture([
      "a",
      "b",
    ]);
    health.set("b", ELSEWHERE);
    await selection.start();
    probed.length = 0;
    await fail("a");
    assert.equal(selection.current().name, "a");
    assert.deepEqual(holds, []);
    assert.deepEqual(probed, []);
  });
});

describe("createSelection: the hold", () => {
  test("stays on the failing endpoint if it alone passes its check", async () => {
    const { selection, health, window, byName, fail, holds, lines, probed } =
      selectionFixture();
    await selection.start();
    health.set("b", DOWN);
    health.set("c", DOWN);
    probed.length = 0;
    await fail("a");
    assert.equal(selection.current().name, "a");
    assert.deepEqual(probed, ["b", "c", "a"]);
    assert.deepEqual(holds, []);
    assert.equal(
      lines.at(-1),
      "[rpc] no other endpoint is healthy; staying on a, which passes its health check",
    );
    assert.deepEqual(window.tally(byName("a").id), { ok: 0, failed: 0 });
  });

  test("holds every request once no endpoint passes its check, the failing one checked last", async () => {
    const { selection, health, window, byName, fail, holds, lines, probed } =
      selectionFixture();
    await selection.start();
    for (const name of ["a", "b", "c"]) {
      health.set(name, DOWN);
    }
    probed.length = 0;
    await fail("a");
    assert.deepEqual(probed, ["b", "c", "a"]);
    assert.deepEqual(holds, [HOLD_MS]);
    assert.equal(
      lines.at(-1),
      "[rpc] ALL 3 RPC ENDPOINT(S) FAILED; LAST WAS a. HOLDING EVERY RPC " +
        "REQUEST FOR 7 MIN, UNTIL 2026-10-07T12:07:00.000Z, THEN STARTING " +
        "OVER FROM a.",
    );
    assert.equal(selection.current().name, "a");
    assert.deepEqual(window.tally(byName("a").id), { ok: 0, failed: 0 });
  });

  test("after a hold on a later endpoint, starts over from the first", async () => {
    const { selection, health, fail, advance, lines, probed, holds } =
      selectionFixture();
    await selection.start();
    await fail("a");
    assert.equal(selection.current().name, "b");
    for (const name of ["a", "b", "c"]) {
      health.set(name, DOWN);
    }
    probed.length = 0;
    await fail("b");
    assert.deepEqual(probed, ["c", "a", "b"]);
    assert.deepEqual(holds, [HOLD_MS]);
    assert.equal(
      lines.at(-1),
      "[rpc] ALL 3 RPC ENDPOINT(S) FAILED; LAST WAS b. HOLDING EVERY RPC " +
        "REQUEST FOR 7 MIN, UNTIL 2026-10-07T12:07:00.000Z, THEN STARTING " +
        "OVER FROM a.",
    );
    await advance(HOLD_MS - 1);
    assert.equal(selection.current().name, "b");
    await advance(1);
    assert.equal(selection.current().name, "a");
    assert.equal(selection.current().name, "a");
    assert.equal(
      lines.filter(
        (line) => line === "[rpc] the hold is over: starting over from a",
      ).length,
      1,
    );
    /*- Starting over checks nothing: the first request tells. */
    assert.deepEqual(probed, ["c", "a", "b"]);
  });

  test("with no hold set, starts over from the first at once", async () => {
    const { selection, health, fail, holds, lines } = selectionFixture(
      ["a", "b"],
      0,
    );
    await selection.start();
    await fail("a");
    assert.equal(selection.current().name, "b");
    health.set("a", DOWN);
    health.set("b", DOWN);
    await fail("b");
    assert.deepEqual(holds, []);
    assert.equal(selection.current().name, "a");
    assert.equal(
      lines.at(-1),
      "[rpc] ALL 2 RPC ENDPOINT(S) FAILED; LAST WAS b. NO HOLD IS SET: " +
        "STARTING OVER FROM a NOW.",
    );
  });

  test("a hold counts only the endpoints of this network", async () => {
    const { selection, health, fail, holds, lines } = selectionFixture();
    health.set("c", ELSEWHERE);
    await selection.start();
    health.set("a", DOWN);
    health.set("b", DOWN);
    await fail("a");
    assert.deepEqual(holds, [HOLD_MS]);
    assert.ok(
      lines
        .at(-1)
        ?.startsWith("[rpc] ALL 2 RPC ENDPOINT(S) FAILED; LAST WAS a. HOLDING"),
      lines.at(-1),
    );
  });
});

describe("createSelection: the return to the first endpoint", () => {
  test("a later endpoint is used for the sticky window, then the first is checked", async () => {
    const { selection, fail, advance, probed, lines } = selectionFixture();
    await selection.start();
    await fail("a");
    probed.length = 0;
    await advance(STICKY_MS - 1);
    assert.equal(selection.current().name, "b");
    await settle();
    assert.deepEqual(probed, []);
    await advance(1);
    /*- Traffic stays where it is while the first endpoint is checked. */
    assert.equal(selection.current().name, "b");
    await settle();
    assert.deepEqual(probed, ["a"]);
    assert.equal(selection.current().name, "a");
    assert.equal(lines.at(-1), "[rpc] back to a, from b");
  });

  test("stays another window while the first still fails its check", async () => {
    const { selection, health, fail, advance, probed, lines } =
      selectionFixture();
    await selection.start();
    await fail("a");
    health.set("a", DOWN);
    await advance(STICKY_MS);
    selection.current();
    await settle();
    assert.equal(selection.current().name, "b");
    assert.equal(
      lines.at(-1),
      "[rpc] a is still unreachable: HTTP 503; staying on b another 30 min",
    );
    health.set("a", HEALTHY);
    probed.length = 0;
    await advance(STICKY_MS - 1);
    selection.current();
    await settle();
    assert.deepEqual(probed, []);
    await advance(1);
    selection.current();
    await settle();
    assert.equal(selection.current().name, "a");
  });

  test("sets the first aside when the return finds it on another network", async () => {
    const { selection, health, fail, advance, probed, lines } =
      selectionFixture();
    await selection.start();
    await fail("a");
    health.set("a", ELSEWHERE);
    await advance(STICKY_MS);
    selection.current();
    await settle();
    assert.equal(selection.current().name, "b");
    assert.equal(
      lines.at(-1),
      "[rpc] a serves another network (genesis other), not test-net: not used",
    );
    assert.equal(selection.status()[0]?.state, "other network");
    probed.length = 0;
    await advance(STICKY_MS);
    selection.current();
    await settle();
    assert.deepEqual(probed, []);
  });
});

describe("createSelection: each endpoint's state", () => {
  test("reports each endpoint's place and state", async () => {
    const { selection, fail } = selectionFixture();
    await selection.start();
    await fail("a");
    assert.deepEqual(selection.status(), [
      { name: "a", primary: true, state: "standby" },
      { name: "b", primary: false, state: "in use" },
      { name: "c", primary: false, state: "standby" },
    ]);
  });

  test("an endpoint whose last check failed is reported down", async () => {
    const { selection, health } = selectionFixture();
    health.set("b", BEHIND);
    health.set("c", DOWN);
    await selection.start();
    assert.deepEqual(
      selection.status().map(({ name, state }) => [name, state]),
      [
        ["a", "in use"],
        ["b", "down"],
        ["c", "down"],
      ],
    );
  });

  test("an endpoint not in use whose requests fail at the rate is reported failing", async () => {
    const { selection, health, window, byName } = selectionFixture();
    health.set("c", DOWN);
    await selection.start();
    window.note(byName("b").id, false);
    window.note(byName("c").id, false);
    assert.deepEqual(
      selection.status().map(({ name, state }) => [name, state]),
      [
        ["a", "in use"],
        ["b", "failing"],
        ["c", "failing"],
      ],
    );
  });

  test("the endpoint in use is reported in use, whatever its failures", async () => {
    const { selection, fail } = selectionFixture(["a"]);
    await selection.start();
    await fail("a");
    assert.deepEqual(selection.status(), [
      { name: "a", primary: true, state: "in use" },
    ]);
  });
});

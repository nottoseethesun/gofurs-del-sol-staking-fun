/**
 * Tests of the gist of the network connection, as the Network
 * Connection dialog words it (`rpcGist` of
 * `app/staking/ui/settings-dialogs.ts`).
 *
 * The gist is a dot and a sentence: connected through the first
 * endpoint, connected through a standby because the first was
 * failing, reading through one that fails now, or held because no
 * endpoint answers. The sentence names
 * the network as the page shows it, such as "Solana Mainnet", and
 * never by the key the settings know it by. An endpoint is named by
 * its name.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { rpcGist } from "../app/staking/ui/settings-dialogs.ts";
import type { RpcStatus } from "../lib/rpc/rpc-decider.ts";

/** The network's name, as the page shows it. */
const NETWORK = "Test Network";

/** The key the settings know the network by. */
const NETWORK_KEY = "test-network-key";

/**
 * Makes up the state of the rpc endpoints: two of them, with the
 * first in use.
 *
 * @param changes - The fields a test sets itself.
 * @returns The state, as the server gives it.
 */
function statusOf(changes: Partial<RpcStatus> = {}): RpcStatus {
  return {
    network: NETWORK_KEY,
    current: "First Endpoint",
    holdRemainingMs: 0,
    endpoints: [
      { name: "First Endpoint", primary: true, state: "in use", why: null },
      { name: "Second Endpoint", primary: false, state: "standby", why: null },
    ],
    ...changes,
  };
}

/** The first endpoint failing, and the second in use in its place. */
const ON_STANDBY = statusOf({
  current: "Second Endpoint",
  endpoints: [
    { name: "First Endpoint", primary: true, state: "failing", why: null },
    { name: "Second Endpoint", primary: false, state: "in use", why: null },
  ],
});

describe("rpcGist", () => {
  test("says which endpoint the app is connected through, with a good dot", () => {
    assert.deepEqual(rpcGist(statusOf(), NETWORK), {
      dot: "gofurs-dot-good",
      says: "Connected to Test Network through First Endpoint.",
    });
  });

  test("warns when a standby is in use, and says which endpoint was failing", () => {
    assert.deepEqual(rpcGist(ON_STANDBY, NETWORK), {
      dot: "gofurs-dot-warning",
      says: "Connected to Test Network through Second Endpoint, a standby: First Endpoint was failing.",
    });
  });

  test("warns while the endpoint in use fails, and does not call that connected", () => {
    const status = statusOf({
      endpoints: [
        {
          name: "First Endpoint",
          primary: true,
          state: "in use",
          why: "HTTP 503",
        },
      ],
    });
    assert.deepEqual(rpcGist(status, NETWORK), {
      dot: "gofurs-dot-warning",
      says: "The app reads Test Network through First Endpoint, which fails now. It keeps trying.",
    });
  });

  test("says that no endpoint answers while requests are held, and when the app tries again", () => {
    assert.deepEqual(rpcGist(statusOf({ holdRemainingMs: 5_000 }), NETWORK), {
      dot: "gofurs-dot-error",
      says: "No endpoint of Test Network answers. The app tries again in 5 s. Nothing is lost meanwhile.",
    });
  });

  test("counts a started second of a hold as a whole one", () => {
    const seconds = [1, 999, 1_000, 1_001, 4_200, 30_000].map((ms) => {
      const { says } = rpcGist(statusOf({ holdRemainingMs: ms }), NETWORK);
      return /in (\d+) s\./.exec(says)?.[1];
    });
    assert.deepEqual(seconds, ["1", "1", "1", "2", "5", "30"]);
  });

  test("says the hold first, whatever endpoint was last in use", () => {
    const held = { ...ON_STANDBY, holdRemainingMs: 2_500 };
    assert.deepEqual(rpcGist(held, NETWORK), {
      dot: "gofurs-dot-error",
      says: "No endpoint of Test Network answers. The app tries again in 3 s. Nothing is lost meanwhile.",
    });
  });

  test("names the network as the page shows it, and never by its key in the settings", () => {
    const held = statusOf({ holdRemainingMs: 5_000 });
    for (const status of [statusOf(), ON_STANDBY, held]) {
      const { says } = rpcGist(status, "Solana Mainnet");
      assert.ok(says.includes("Solana Mainnet"), says);
      assert.ok(!says.includes(NETWORK_KEY), says);
    }
  });

  test("finds the first endpoint by its mark, wherever the list has it", () => {
    const status = statusOf({
      current: "Third Endpoint",
      endpoints: [
        {
          name: "Second Endpoint",
          primary: false,
          state: "down",
          why: "no answer",
        },
        { name: "Third Endpoint", primary: false, state: "in use", why: null },
        {
          name: "First Endpoint",
          primary: true,
          state: "down",
          why: "no answer",
        },
      ],
    });
    assert.equal(
      rpcGist(status, NETWORK).says,
      "Connected to Test Network through Third Endpoint, a standby: First Endpoint was failing.",
    );
  });
});

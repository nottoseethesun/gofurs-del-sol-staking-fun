/**
 * Test helper: several rpc deciders that ask the same fake endpoints,
 * each in an order of its own, and share what is known of them
 * (`lib/rpc/endpoint-records.ts`).
 *
 * The endpoints, their settings and the clock are those of
 * `rpc-fakes.ts`.
 *
 * @module
 */
import { ranked } from "../../lib/rpc/ranked.ts";
import {
  createEndpointRecords,
  type EndpointRecords,
} from "../../lib/rpc/endpoint-records.ts";
import {
  createRpcDecider,
  type RpcDecider,
} from "../../lib/rpc/rpc-decider.ts";
import { logInto } from "./base-log.ts";
import { fakeClock } from "./fake-clock.ts";
import {
  drivenBy,
  endpointNamed,
  fakeEndpoints,
  genesisHash,
  settingsOver,
  type DeciderFixture,
  type DeciderOptions,
} from "./rpc-fakes.ts";

/** Fake endpoints, and the deciders that ask them. */
export interface SharedFixture extends Pick<
  DeciderFixture,
  "advance" | "clock" | "drive" | "fake"
> {
  /** What is known of the endpoints. */
  readonly records: EndpointRecords;
  /**
   * Builds a decider that asks the endpoints in an order, and logs into
   * the lines given.
   */
  readonly deciderOf: (
    order: ReadonlyArray<string>,
    lines?: Array<string>,
  ) => RpcDecider;
}

/**
 * Makes fake endpoints for several deciders, on a fake clock.
 *
 * @param options - The endpoints, and any setting of the test's own.
 * @returns The endpoints, the clock, and the way to build a decider.
 */
export function sharedFixture(
  options: Omit<DeciderOptions, "seenElsewhere"> = {},
): SharedFixture {
  const { clock, advance } = fakeClock();
  const { attemptFor, fake } = fakeEndpoints(clock);
  const endpoints = (options.names ?? ["a", "b"]).map((name) =>
    endpointNamed(name, options.limits, options.unserved?.get(name)),
  );
  const { requests } = settingsOver(endpoints, options);
  const records = createEndpointRecords(clock, requests);
  /*- Each fake is there from the start, for a test to set up. */
  for (const { url } of endpoints) {
    attemptFor(url, requests);
  }
  return {
    records,
    fake,
    clock,
    advance,
    drive: drivenBy(advance),
    deciderOf: (order, lines = []) =>
      createRpcDecider({
        settings: settingsOver(ranked(endpoints, order), options),
        genesisHash: genesisHash(),
        records,
        log: logInto(lines),
        clock,
        attemptFor,
      }),
  };
}

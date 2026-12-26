/**
 * Test helper: one fake rpc endpoint behind the real Rpc Decider, for
 * tests of the chain client. A test names what the endpoint answers to
 * each rpc method, and then reads the JSON-RPC requests the endpoint
 * was sent.
 *
 * @module
 */
import type { Rpc, SolanaRpcApi } from "@solana/kit";
import {
  deciderFixture,
  result,
  soon,
  type DeciderFixture,
  type FakeEndpoint,
} from "./rpc-fakes.ts";

/** What the endpoint answers, by rpc method: each a JSON-RPC result. */
export type Answers = Readonly<Record<string, unknown>>;

/** A started decider over one fake endpoint. */
export interface Answering {
  /** The decider's RPC, which the chain client is built over. */
  readonly rpc: Rpc<SolanaRpcApi>;
  /** The endpoint, which records what it was sent. */
  readonly fake: FakeEndpoint;
}

/**
 * Starts a decider over one fake endpoint that gives a test's answers.
 * A method the test names no answer for is answered as a healthy
 * endpoint answers it.
 *
 * @param answers - What the endpoint answers, by rpc method.
 * @param fixture - The decider to start, whose one endpoint is `a`; a
 *   fresh one when omitted.
 * @returns The decider's RPC, and the endpoint.
 */
export async function answering(
  answers: Answers,
  fixture: DeciderFixture = deciderFixture({ names: ["a"] }),
): Promise<Answering> {
  await soon(fixture.decider.start());
  const fake = fixture.fake("a");
  fake.handle = (payload) =>
    Object.hasOwn(answers, payload.method)
      ? result(payload, answers[payload.method])
      : undefined;
  return { rpc: fixture.decider.rpc, fake };
}

/**
 * The parameters of each request for one method that an endpoint was
 * sent.
 *
 * @param fake - The endpoint.
 * @param method - The rpc method.
 * @returns Each request's parameters, in order.
 */
export function askedOf(
  fake: FakeEndpoint,
  method: string,
): Array<ReadonlyArray<unknown>> {
  return fake.seen
    .filter(({ payload }) => payload.method === method)
    .map(({ payload }) => payload.params);
}

/**
 * The options of a request: the object among its parameters that says
 * how the method is to answer.
 *
 * @param params - The request's parameters.
 * @param place - Where the method takes its options, from 0.
 * @returns The options; none when the request was sent without any.
 */
export function optionsOf(
  params: ReadonlyArray<unknown>,
  place: number,
): Record<string, unknown> {
  const options = params[place];
  return typeof options === "object" && options !== null ? { ...options } : {};
}

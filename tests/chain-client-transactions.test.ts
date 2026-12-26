/**
 * Tests of the chain client's dealings with transactions
 * (`lib/chain/chain-client.ts`): the list of an address's past
 * transactions, the reading of one, the send of a signed one, its
 * status, and the fees paid lately. The slot floor and the reads of
 * accounts are tested in `chain-client.test.ts`.
 *
 * The client runs on the real Rpc Decider and on kit's own RPC layer,
 * over a fake endpoint. An endpoint's whole numbers are written here
 * as kit reads them from a node's answer: as big integers.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Base64EncodedWireTransaction } from "@solana/kit";
import {
  SIGNATURES_PER_READ,
  chainClientFromRpc,
  type ChainClient,
} from "../lib/chain/chain-client.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  answering,
  askedOf,
  optionsOf,
  type Answers,
} from "./helpers/chain-endpoint.ts";
import { dummySignature } from "./helpers/chain-signing.ts";
import {
  result,
  rpcError,
  soon,
  type FakeEndpoint,
} from "./helpers/rpc-fakes.ts";

/** A signed transaction's bytes, as base64; the endpoint never reads them. */
const WIRE = "AQID" as Base64EncodedWireTransaction;

/** A floor, to show which requests leave it out. */
const FLOOR = 4_242n;

/**
 * A chain client over a fake endpoint that gives a test's answers.
 *
 * @param answers - What the endpoint answers, by rpc method.
 * @returns The client, which names the floor {@link FLOOR}, and the
 *   endpoint.
 */
async function clientOver(
  answers: Answers,
): Promise<{ readonly client: ChainClient; readonly fake: FakeEndpoint }> {
  const { rpc, fake } = await answering(answers);
  return { client: chainClientFromRpc(rpc, () => FLOOR), fake };
}

/**
 * A status, as an endpoint lists one.
 *
 * @param confirmationStatus - How settled its block is, as the endpoint
 *   says it.
 * @param err - The chain's record of its failure.
 * @returns The endpoint's answer to a read of one transaction's status.
 */
function statusAnswer(
  confirmationStatus: string | null,
  err: unknown = null,
): unknown {
  return {
    context: { slot: 500n },
    value: [
      {
        slot: 480n,
        confirmations: confirmationStatus === "finalized" ? null : 3n,
        err,
        status: err === null ? { Ok: null } : { Err: err },
        confirmationStatus,
      },
    ],
  };
}

describe("chain client: an address's past transactions", () => {
  test("lists each with its slot, its block's time, and whether it failed", async () => {
    const { client } = await clientOver({
      getSignaturesForAddress: [
        {
          signature: dummySignature(1),
          slot: 50n,
          blockTime: 1_700_000_000n,
          err: null,
          memo: null,
          confirmationStatus: "finalized",
        },
        {
          signature: dummySignature(2),
          slot: 49n,
          blockTime: null,
          err: { InstructionError: [0n, { Custom: 6_001n }] },
          memo: null,
          confirmationStatus: "confirmed",
        },
      ],
    });
    const listed = await soon(
      client.signatures(dummyAddress(1), { before: null, until: null }),
    );
    assert.deepEqual(listed, [
      {
        signature: dummySignature(1),
        slot: 50n,
        blockTime: 1_700_000_000n,
        failed: false,
      },
      {
        signature: dummySignature(2),
        slot: 49n,
        blockTime: null,
        failed: true,
      },
    ]);
  });

  test("asks for a thousand at most, at the confirmed state and the floor", async () => {
    const { client, fake } = await clientOver({ getSignaturesForAddress: [] });
    assert.equal(SIGNATURES_PER_READ, 1000);
    const listed = await soon(
      client.signatures(dummyAddress(1), { before: null, until: null }),
    );
    assert.deepEqual(listed, []);
    assert.deepEqual(askedOf(fake, "getSignaturesForAddress"), [
      [
        dummyAddress(1),
        { commitment: "confirmed", minContextSlot: FLOOR, limit: 1000 },
      ],
    ]);
  });

  test("names the bounds of the part asked for", async () => {
    const { client, fake } = await clientOver({ getSignaturesForAddress: [] });
    await soon(
      client.signatures(dummyAddress(1), {
        before: dummySignature(8),
        until: null,
      }),
    );
    await soon(
      client.signatures(dummyAddress(1), {
        before: dummySignature(8),
        until: dummySignature(3),
      }),
    );
    assert.deepEqual(
      askedOf(fake, "getSignaturesForAddress").map((params) => {
        const { before, until } = optionsOf(params, 1);
        return [before, until];
      }),
      [
        [dummySignature(8), undefined],
        [dummySignature(8), dummySignature(3)],
      ],
    );
  });

  /** One transaction of an address, as an endpoint lists it. */
  const ENTRY = {
    signature: dummySignature(1),
    slot: 50n,
    blockTime: 1_700_000_000n,
    err: null,
    memo: null,
    confirmationStatus: "finalized",
  };

  /**
   * A client over an endpoint that refuses each list with a place to
   * stop, and gives {@link ENTRY} for a list with none.
   *
   * @param code - The JSON-RPC code of the refusal.
   * @returns The client, and the endpoint.
   */
  async function refusingStops(code: number): ReturnType<typeof clientOver> {
    const made = await clientOver({});
    made.fake.handle = (payload) => {
      if (payload.method !== "getSignaturesForAddress") {
        return undefined;
      }
      return "until" in optionsOf(payload.params, 1)
        ? rpcError(payload, code, "Transaction 5x5 not found")
        : result(payload, [ENTRY]);
    };
    return made;
  }

  test("an endpoint that has no record of the place to stop is asked again, for the list with none", async () => {
    const { client, fake } = await refusingStops(-32020);
    const listed = await soon(
      client.signatures(dummyAddress(1), {
        before: dummySignature(8),
        until: dummySignature(3),
      }),
    );
    assert.deepEqual(
      listed.map(({ signature }) => signature),
      [ENTRY.signature],
    );
    assert.deepEqual(
      askedOf(fake, "getSignaturesForAddress").map((params) => {
        const { before, until } = optionsOf(params, 1);
        return [before, until];
      }),
      [
        [dummySignature(8), dummySignature(3)],
        [dummySignature(8), undefined],
      ],
    );
  });

  test("any other refusal of a list with a place to stop is handed on, and the list is not asked for again", async () => {
    const { client, fake } = await refusingStops(-32602);
    await assert.rejects(
      soon(
        client.signatures(dummyAddress(1), {
          before: null,
          until: dummySignature(3),
        }),
      ),
      /Transaction 5x5 not found/,
    );
    assert.equal(askedOf(fake, "getSignaturesForAddress").length, 1);
  });

  test("a list with no place to stop is asked for once, whatever the endpoint has no record of", async () => {
    const { client, fake } = await clientOver({});
    fake.handle = (payload) =>
      payload.method === "getSignaturesForAddress"
        ? rpcError(payload, -32020, "Transaction 5x5 not found")
        : undefined;
    await assert.rejects(
      soon(
        client.signatures(dummyAddress(1), {
          before: dummySignature(8),
          until: null,
        }),
      ),
    );
    assert.equal(askedOf(fake, "getSignaturesForAddress").length, 1);
  });

  test("a bound that is no signature is refused, and nothing is asked", async () => {
    const { client, fake } = await clientOver({ getSignaturesForAddress: [] });
    await assert.rejects(
      client.signatures(dummyAddress(1), {
        before: "no signature",
        until: null,
      }),
    );
    await assert.rejects(
      client.signatures(dummyAddress(1), { before: null, until: "nor this" }),
    );
    assert.deepEqual(askedOf(fake, "getSignaturesForAddress"), []);
  });

  test("a list the caller has given up is not asked for", async () => {
    const { client, fake } = await clientOver({ getSignaturesForAddress: [] });
    const reason = new Error("the page went away");
    await assert.rejects(
      soon(
        client.signatures(
          dummyAddress(1),
          { before: null, until: null },
          AbortSignal.abort(reason),
        ),
      ),
      (error: unknown) => error === reason,
    );
    assert.deepEqual(askedOf(fake, "getSignaturesForAddress"), []);
  });
});

describe("chain client: one past transaction", () => {
  /** A program a wallet calls. */
  const PROGRAM = dummyAddress(21);

  /** The token program, which that program calls in turn. */
  const TOKEN = dummyAddress(22);

  /** A transaction, as an endpoint lists one in parsed form. */
  const LISTED = {
    slot: 77n,
    blockTime: 1_700_000_000n,
    version: "legacy",
    meta: {
      err: null,
      fee: 5_000n,
      innerInstructions: [
        {
          index: 1n,
          instructions: [
            {
              programId: TOKEN,
              program: "spl-token",
              parsed: {
                type: "transfer",
                info: {
                  source: dummyAddress(11),
                  destination: dummyAddress(12),
                  authority: dummyAddress(13),
                  amount: "250",
                },
              },
              stackHeight: 2n,
            },
          ],
        },
      ],
    },
    transaction: {
      signatures: [dummySignature(4)],
      message: {
        accountKeys: [],
        recentBlockhash: dummyAddress(9),
        instructions: [
          {
            programId: TOKEN,
            program: "spl-token",
            parsed: { type: "closeAccount", info: {} },
            stackHeight: null,
          },
          {
            programId: PROGRAM,
            accounts: [dummyAddress(11), dummyAddress(14)],
            data: "Ldp",
            stackHeight: null,
          },
        ],
      },
    },
  };

  test("is read as its calls, each with the transfers made beneath it", async () => {
    const { client, fake } = await clientOver({ getTransaction: LISTED });
    const past = await soon(client.transaction(dummySignature(4)));
    /*- The transfer is listed under the number of the instruction that
        caused it, the second one. Kit hands that number on as a plain
        number, which is how the reader matches the two. */
    assert.deepEqual(past, {
      signature: dummySignature(4),
      slot: 77n,
      blockTime: 1_700_000_000n,
      failed: false,
      calls: [
        {
          program: PROGRAM,
          accounts: [dummyAddress(11), dummyAddress(14)],
          data: Uint8Array.of(1, 2, 3),
          transfers: [
            {
              source: dummyAddress(11),
              destination: dummyAddress(12),
              amount: 250n,
            },
          ],
        },
      ],
    });
    assert.deepEqual(askedOf(fake, "getTransaction"), [
      [
        dummySignature(4),
        {
          commitment: "confirmed",
          encoding: "jsonParsed",
          maxSupportedTransactionVersion: 0,
        },
      ],
    ]);
  });

  test("a transaction that failed says so", async () => {
    const { client } = await clientOver({
      getTransaction: {
        ...LISTED,
        meta: { ...LISTED.meta, err: { InstructionError: [1n, "Custom"] } },
      },
    });
    const past = await soon(client.transaction(dummySignature(4)));
    assert.equal(past?.failed, true);
  });

  test("a transaction the endpoint has no record of is null", async () => {
    const { client } = await clientOver({ getTransaction: null });
    assert.equal(await soon(client.transaction(dummySignature(4))), null);
  });

  test("a name that is no signature is refused, and nothing is asked", async () => {
    const { client, fake } = await clientOver({ getTransaction: null });
    await assert.rejects(client.transaction("no signature"));
    assert.deepEqual(askedOf(fake, "getTransaction"), []);
  });

  test("a read the caller has given up is not asked", async () => {
    const { client, fake } = await clientOver({ getTransaction: LISTED });
    const reason = new Error("the page went away");
    await assert.rejects(
      soon(client.transaction(dummySignature(4), AbortSignal.abort(reason))),
      (error: unknown) => error === reason,
    );
    assert.deepEqual(askedOf(fake, "getTransaction"), []);
  });
});

describe("chain client: a send", () => {
  test("hands the signed bytes to the network with no preflight, and waits for no result", async () => {
    const { client, fake } = await clientOver({
      sendTransaction: dummySignature(4),
    });
    assert.equal(await soon(client.send(WIRE)), undefined);
    const [params, ...more] = askedOf(fake, "sendTransaction");
    assert.ok(params !== undefined);
    assert.deepEqual(more, []);
    assert.equal(params[0], WIRE);
    const options = optionsOf(params, 1);
    assert.equal(options.encoding, "base64");
    /*- The follower has run the signed transaction already, and one
        node's preflight could refuse what another node has taken. */
    assert.equal(options.skipPreflight, true);
    assert.equal("minContextSlot" in options, false);
  });

  test("a send the caller has given up is not made", async () => {
    const { client, fake } = await clientOver({
      sendTransaction: dummySignature(4),
    });
    const reason = new Error("the app is stopping");
    await assert.rejects(
      soon(client.send(WIRE, AbortSignal.abort(reason))),
      (error: unknown) => error === reason,
    );
    assert.deepEqual(askedOf(fake, "sendTransaction"), []);
  });
});

describe("chain client: a transaction's status", () => {
  test("is asked for with a search of the endpoint's whole history, and no floor", async () => {
    const { client, fake } = await clientOver({
      getSignatureStatuses: statusAnswer("confirmed"),
    });
    await soon(client.status(dummySignature(4)));
    assert.deepEqual(askedOf(fake, "getSignatureStatuses"), [
      [[dummySignature(4)], { searchTransactionHistory: true }],
    ]);
  });

  test("says where the transaction landed, how settled its block is, and the slot the endpoint had reached", async () => {
    const { client } = await clientOver({
      getSignatureStatuses: statusAnswer("confirmed"),
    });
    assert.deepEqual(await soon(client.status(dummySignature(4))), {
      slot: 500n,
      status: { slot: 480n, err: null, confirmationStatus: "confirmed" },
    });
  });

  test("a final block is told apart from a confirmed one", async () => {
    const { client } = await clientOver({
      getSignatureStatuses: statusAnswer("finalized"),
    });
    const read = await soon(client.status(dummySignature(4)));
    assert.equal(read.status?.confirmationStatus, "finalized");
  });

  test("a failed transaction comes with the chain's record of the failure", async () => {
    const err = { InstructionError: [2n, { Custom: 6_001n }] };
    const { client } = await clientOver({
      getSignatureStatuses: statusAnswer("confirmed", err),
    });
    const read = await soon(client.status(dummySignature(4)));
    assert.deepEqual(read.status?.err, err);
  });

  test("a status that does not say how settled its block is counts as the least settled", async () => {
    const { client } = await clientOver({
      getSignatureStatuses: statusAnswer(null),
    });
    const read = await soon(client.status(dummySignature(4)));
    assert.equal(read.status?.confirmationStatus, "processed");
  });

  test("a transaction the endpoint has no record of has no status", async () => {
    const known = await clientOver({
      getSignatureStatuses: { context: { slot: 500n }, value: [null] },
    });
    assert.deepEqual(await soon(known.client.status(dummySignature(4))), {
      slot: 500n,
      status: null,
    });
    const short = await clientOver({
      getSignatureStatuses: { context: { slot: 501n }, value: [] },
    });
    assert.deepEqual(await soon(short.client.status(dummySignature(4))), {
      slot: 501n,
      status: null,
    });
  });

  test("a name that is no signature is refused, and nothing is asked", async () => {
    const { client, fake } = await clientOver({
      getSignatureStatuses: statusAnswer("confirmed"),
    });
    await assert.rejects(client.status("no signature"));
    assert.deepEqual(askedOf(fake, "getSignatureStatuses"), []);
  });

  test("a read the caller has given up is not asked", async () => {
    const { client, fake } = await clientOver({
      getSignatureStatuses: statusAnswer("confirmed"),
    });
    const reason = new Error("the app is stopping");
    await assert.rejects(
      soon(client.status(dummySignature(4), AbortSignal.abort(reason))),
      (error: unknown) => error === reason,
    );
    assert.deepEqual(askedOf(fake, "getSignatureStatuses"), []);
  });
});

describe("chain client: the fees paid lately", () => {
  test("are read for the accounts named, one figure for each recent slot", async () => {
    const { client, fake } = await clientOver({
      getRecentPrioritizationFees: [
        { slot: 1n, prioritizationFee: 0n },
        { slot: 2n, prioritizationFee: 150n },
        { slot: 3n, prioritizationFee: 9_000_000_000n },
      ],
    });
    const fees = await soon(
      client.recentFees([dummyAddress(1), dummyAddress(2)]),
    );
    assert.deepEqual(fees, [0n, 150n, 9_000_000_000n]);
    assert.deepEqual(askedOf(fake, "getRecentPrioritizationFees"), [
      [[dummyAddress(1), dummyAddress(2)]],
    ]);
  });

  test("no recent slot gives no fee", async () => {
    const { client } = await clientOver({ getRecentPrioritizationFees: [] });
    assert.deepEqual(await soon(client.recentFees([])), []);
  });
});

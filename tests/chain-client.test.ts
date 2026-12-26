/**
 * Tests of the app's reads of the chain (`lib/chain/chain-client.ts`):
 * the slot floor each read names, the hundred accounts one read may
 * name, and what the client makes of an endpoint's answer to a read of
 * accounts, of a blockhash, and of a trial run. The client's sends and
 * its reads of what became of a transaction are tested in
 * `chain-client-transactions.test.ts`.
 *
 * The client runs on the real Rpc Decider and on kit's own RPC layer,
 * over a fake endpoint. So each test reads the JSON-RPC request the
 * endpoint was sent, and the client is given the endpoint's answer as
 * kit hands it on. An endpoint's whole numbers are written here as kit
 * reads them from a node's answer: as big integers.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Base64EncodedWireTransaction } from "@solana/kit";
import {
  MAX_ACCOUNTS_PER_READ,
  chainClientFromRpc,
  connectChain,
} from "../lib/chain/chain-client.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  answering,
  askedOf,
  optionsOf,
  type Answers,
} from "./helpers/chain-endpoint.ts";
import {
  FIRST_SLOT,
  READ_SLOT,
  deciderFixture,
  genesisHash,
  soon,
} from "./helpers/rpc-fakes.ts";

/** A transaction's bytes, as base64; the fake endpoint never reads them. */
const WIRE = "AQID" as Base64EncodedWireTransaction;

/** The program that owns the accounts read. */
const OWNER = dummyAddress(3);

/** What the fake endpoint answers to each read these tests make. */
const ANSWERS: Answers = {
  getMultipleAccounts: {
    context: { slot: READ_SLOT },
    value: [
      {
        data: ["AQID", "base64"],
        executable: false,
        lamports: 5n,
        owner: OWNER,
        rentEpoch: 0n,
        space: 3n,
      },
      null,
    ],
  },
  getProgramAccounts: {
    context: { slot: READ_SLOT },
    value: [
      {
        pubkey: dummyAddress(6),
        account: {
          data: ["BAU=", "base64"],
          executable: false,
          lamports: 9n,
          owner: OWNER,
          rentEpoch: 0n,
          space: 2n,
        },
      },
    ],
  },
  getLatestBlockhash: {
    context: { slot: READ_SLOT },
    value: { blockhash: dummyAddress(9), lastValidBlockHeight: 777n },
  },
  simulateTransaction: {
    context: { slot: READ_SLOT },
    value: { err: null, logs: ["one", "two"], unitsConsumed: 1_234n },
  },
  getSignaturesForAddress: [],
  getEpochInfo: {
    absoluteSlot: 120n,
    blockHeight: 110n,
    epoch: 1n,
    slotIndex: 5n,
    slotsInEpoch: 432_000n,
    transactionCount: 9n,
  },
};

/** A query for a program's accounts. */
const QUERY = {
  dataSize: 120,
  holds: { offset: 8, address: dummyAddress(4) },
};

describe("chain client: the slot floor", () => {
  /** Each read that names the floor, with the place of its options. */
  const READS: ReadonlyArray<readonly [string, number]> = [
    ["getMultipleAccounts", 1],
    ["getProgramAccounts", 1],
    ["getLatestBlockhash", 0],
    ["simulateTransaction", 1],
    ["getSignaturesForAddress", 1],
    ["getEpochInfo", 0],
  ];

  /**
   * Makes each read that names the floor, once.
   *
   * @param floor - The highest slot seen, as the client is told it.
   * @returns For each read, the options the endpoint was sent.
   */
  async function readAll(
    floor: () => bigint,
  ): Promise<Array<Record<string, unknown>>> {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, floor);
    await soon(client.accounts([dummyAddress(1)]));
    await soon(client.programAccounts(OWNER, QUERY));
    await soon(client.lifetime());
    await soon(client.simulate(WIRE, "unsigned"));
    await soon(
      client.signatures(dummyAddress(1), { before: null, until: null }),
    );
    await soon(client.tip("confirmed"));
    return READS.map(([method, place]) => {
      const [params, ...more] = askedOf(fake, method);
      assert.ok(params !== undefined, `${method} was not asked`);
      assert.deepEqual(more, [], `${method} was asked more than once`);
      return optionsOf(params, place);
    });
  }

  test("is named on every read of accounts, of a blockhash, of the past and of the tip, and on a trial run", async () => {
    const options = await readAll(() => 4_242n);
    assert.deepEqual(
      options.map(({ minContextSlot }) => minContextSlot),
      [4_242n, 4_242n, 4_242n, 4_242n, 4_242n, 4_242n],
    );
  });

  test("every such read asks for the confirmed state", async () => {
    const options = await readAll(() => 4_242n);
    assert.deepEqual(
      options.map(({ commitment }) => commitment),
      READS.map(() => "confirmed"),
    );
  });

  test("is left out before any slot has been seen", async () => {
    const options = await readAll(() => 0n);
    assert.deepEqual(
      options.map((sent) => "minContextSlot" in sent),
      READS.map(() => false),
    );
  });

  test("is read anew at each call", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    let floor = 10n;
    const client = chainClientFromRpc(rpc, () => floor);
    await soon(client.lifetime());
    floor = 25n;
    await soon(client.lifetime());
    assert.deepEqual(
      askedOf(fake, "getLatestBlockhash").map(
        (params) => optionsOf(params, 0).minContextSlot,
      ),
      [10n, 25n],
    );
  });

  test("connected to the decider, it is the highest slot the decider has seen", async () => {
    const fixture = deciderFixture({ names: ["a"] });
    const { rpc, fake } = await answering(ANSWERS, fixture);
    assert.equal(rpc, fixture.decider.rpc);
    const client = connectChain(fixture.decider);
    /*- The decider has checked the endpoint, which had reached the
        fixture's first slot. Then an answer comes from a later one. */
    await soon(client.accounts([dummyAddress(1)]));
    await soon(client.accounts([dummyAddress(1)]));
    assert.deepEqual(
      askedOf(fake, "getMultipleAccounts").map(
        (params) => optionsOf(params, 1).minContextSlot,
      ),
      [FIRST_SLOT, READ_SLOT],
    );
  });
});

describe("chain client: accounts", () => {
  test("reads each account in the order asked, its bytes decoded, and null where there is none", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const read = await soon(
      client.accounts([dummyAddress(1), dummyAddress(2)]),
    );
    assert.deepEqual(read, {
      slot: READ_SLOT,
      accounts: [
        {
          address: dummyAddress(1),
          owner: OWNER,
          lamports: 5n,
          data: Uint8Array.of(1, 2, 3),
        },
        null,
      ],
    });
    assert.deepEqual(askedOf(fake, "getMultipleAccounts"), [
      [
        [dummyAddress(1), dummyAddress(2)],
        { encoding: "base64", commitment: "confirmed" },
      ],
    ]);
  });

  test("an account with no data has no bytes", async () => {
    const { rpc } = await answering({
      getMultipleAccounts: {
        context: { slot: READ_SLOT },
        value: [
          {
            data: ["", "base64"],
            executable: false,
            lamports: 1n,
            owner: OWNER,
            rentEpoch: 0n,
            space: 0n,
          },
        ],
      },
    });
    const client = chainClientFromRpc(rpc, () => 0n);
    const read = await soon(client.accounts([dummyAddress(1)]));
    assert.deepEqual(read.accounts[0]?.data, new Uint8Array());
  });

  test("an answer that lists more accounts than were asked for gives none for the rest", async () => {
    const { rpc } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const read = await soon(client.accounts([]));
    assert.deepEqual(read.accounts, [null, null]);
  });

  test("names a hundred accounts in one read", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    assert.equal(MAX_ACCOUNTS_PER_READ, 100);
    const hundred = Array.from({ length: 100 }, (_, n) => dummyAddress(n));
    await soon(client.accounts(hundred));
    assert.deepEqual(
      askedOf(fake, "getMultipleAccounts").map(([named]) => named),
      [hundred],
    );
  });

  test("refuses to name one account more, and asks nothing", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const tooMany = Array.from({ length: 101 }, (_, n) => dummyAddress(n));
    await assert.rejects(client.accounts(tooMany), (error: unknown) => {
      assert.ok(error instanceof RangeError);
      assert.equal(error.message, "one read names 100 accounts at most");
      return true;
    });
    assert.deepEqual(askedOf(fake, "getMultipleAccounts"), []);
  });

  test("a read the caller has given up is not asked", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const reason = new Error("the page went away");
    const gaveUp = AbortSignal.abort(reason);
    await assert.rejects(
      soon(client.accounts([dummyAddress(1)], gaveUp)),
      (error: unknown) => error === reason,
    );
    await assert.rejects(
      soon(client.programAccounts(OWNER, QUERY, gaveUp)),
      (error: unknown) => error === reason,
    );
    assert.deepEqual(askedOf(fake, "getMultipleAccounts"), []);
    assert.deepEqual(askedOf(fake, "getProgramAccounts"), []);
  });
});

describe("chain client: a program's accounts", () => {
  test("lists the accounts of one size that hold one address at one place", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const read = await soon(client.programAccounts(OWNER, QUERY));
    assert.deepEqual(read, {
      slot: READ_SLOT,
      accounts: [{ address: dummyAddress(6), data: Uint8Array.of(4, 5) }],
    });
    assert.deepEqual(askedOf(fake, "getProgramAccounts"), [
      [
        OWNER,
        {
          encoding: "base64",
          withContext: true,
          filters: [
            { dataSize: 120n },
            {
              memcmp: {
                offset: 8n,
                bytes: dummyAddress(4),
                encoding: "base58",
              },
            },
          ],
          commitment: "confirmed",
        },
      ],
    ]);
  });

  test("asks for a part of each account when a slice is named", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    await soon(
      client.programAccounts(OWNER, {
        ...QUERY,
        slice: { offset: 16, length: 40 },
      }),
    );
    assert.deepEqual(
      askedOf(fake, "getProgramAccounts").map(
        (params) => optionsOf(params, 1).dataSlice,
      ),
      [{ offset: 16, length: 40 }],
    );
  });

  test("a program with no such account has none", async () => {
    const { rpc } = await answering({
      getProgramAccounts: { context: { slot: 55n }, value: [] },
    });
    const client = chainClientFromRpc(rpc, () => 0n);
    assert.deepEqual(await soon(client.programAccounts(OWNER, QUERY)), {
      slot: 55n,
      accounts: [],
    });
  });
});

describe("chain client: a blockhash, a trial run and the tip", () => {
  test("the genesis hash is the endpoint's own", async () => {
    const { rpc } = await answering({});
    const client = chainClientFromRpc(rpc, () => 0n);
    assert.equal(await soon(client.genesisHash()), genesisHash());
  });

  test("a fresh blockhash comes with the last block it is good for", async () => {
    const { rpc } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    assert.deepEqual(await soon(client.lifetime()), {
      blockhash: dummyAddress(9),
      lastValidBlockHeight: 777n,
    });
  });

  test("an unsigned trial checks no signature, and takes any blockhash", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const run = await soon(client.simulate(WIRE, "unsigned"));
    assert.deepEqual(run, {
      slot: READ_SLOT,
      err: null,
      logs: ["one", "two"],
      units: 1_234n,
    });
    assert.deepEqual(askedOf(fake, "simulateTransaction"), [
      [
        WIRE,
        {
          encoding: "base64",
          sigVerify: false,
          replaceRecentBlockhash: true,
          commitment: "confirmed",
        },
      ],
    ]);
  });

  test("a signed trial checks the transaction exactly as the network will", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    await soon(client.simulate(WIRE, "signed"));
    assert.deepEqual(askedOf(fake, "simulateTransaction"), [
      [
        WIRE,
        {
          encoding: "base64",
          sigVerify: true,
          replaceRecentBlockhash: false,
          commitment: "confirmed",
        },
      ],
    ]);
  });

  test("a trial that failed gives the chain's record of the failure", async () => {
    const { rpc } = await answering({
      simulateTransaction: {
        context: { slot: 61n },
        value: {
          err: { InstructionError: [2n, { Custom: 6_001n }] },
          logs: null,
        },
      },
    });
    const client = chainClientFromRpc(rpc, () => 0n);
    /*- An endpoint that sends no log lines and no count of units is
        read as having none. */
    assert.deepEqual(await soon(client.simulate(WIRE, "signed")), {
      slot: 61n,
      err: { InstructionError: [2n, { Custom: 6_001n }] },
      logs: [],
      units: null,
    });
  });

  test("the confirmed tip is the endpoint's slot and block height", async () => {
    const { rpc } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    assert.deepEqual(await soon(client.tip("confirmed")), {
      slot: 120n,
      blockHeight: 110n,
    });
  });

  test("the final tip is asked for as final, and without the floor", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 4_242n);
    assert.deepEqual(await soon(client.tip("finalized")), {
      slot: 120n,
      blockHeight: 110n,
    });
    /*- The floor is a confirmed slot, which a final block has not
        reached yet. A node answers with its final state when no other
        is asked for, so kit may leave the word out. */
    const [params] = askedOf(fake, "getEpochInfo");
    assert.ok(params !== undefined);
    const options = optionsOf(params, 0);
    assert.equal(options.commitment ?? "finalized", "finalized");
    assert.equal("minContextSlot" in options, false);
  });

  test("a read of the tip the caller has given up is not asked", async () => {
    const { rpc, fake } = await answering(ANSWERS);
    const client = chainClientFromRpc(rpc, () => 0n);
    const reason = new Error("the app is stopping");
    await assert.rejects(
      soon(client.tip("finalized", AbortSignal.abort(reason))),
      (error: unknown) => error === reason,
    );
    assert.deepEqual(askedOf(fake, "getEpochInfo"), []);
  });
});

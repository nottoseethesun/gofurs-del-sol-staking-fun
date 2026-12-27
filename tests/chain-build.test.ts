/**
 * Tests of the build that makes a planned transaction ready for the
 * wallet (`lib/chain/build.ts`): the price of a compute unit, taken as
 * a percentile of the fees paid lately and kept between two bounds;
 * the trial run, which stops a transaction that would fail; the
 * compute budget, which is what the trial used plus a margin; and the
 * message, in which the wallet pays and the fee's two instructions
 * come first.
 *
 * The chain is one held in memory. Every setting here differs from the
 * shipped one in `config/defaults/transactions.json`, and each figure
 * expected is worked out by hand beside its test.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AccountRole,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
} from "@solana/kit";
import { COMPUTE_BUDGET_PROGRAM_ADDRESS } from "@solana-program/compute-budget";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  MAX_UNITS,
  buildTransaction,
  percentileOf,
  unitLimitFor,
  type BuildDeps,
  type BuildSettings,
} from "../lib/chain/build.ts";
import type { ChainFailure } from "../lib/staking/program-errors.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { logInto } from "./helpers/base-log.ts";
import { messageOfWire } from "./helpers/chain-signing.ts";
import { fakeChain, type FakeChain } from "./helpers/fake-chain.ts";

/** How these tests budget a transaction: no figure is the shipped one. */
const SETTINGS: BuildSettings = {
  unitMarginPercent: 30,
  unitHeadroom: 7_000,
  priorityFee: {
    percentile: 50,
    minMicroLamports: 100,
    maxMicroLamports: 5_000,
  },
};

/** The wallet that pays. */
const WALLET = dummyAddress(5);

/** The program the first planned instruction calls. */
const PROGRAM = dummyAddress(21);

/** The program the second planned instruction calls. */
const OTHER_PROGRAM = dummyAddress(24);

/** An account both planned instructions change. */
const SHARED = dummyAddress(22);

/** The planned instructions: two calls, which change three accounts. */
const PLANNED: ReadonlyArray<Instruction> = [
  {
    programAddress: PROGRAM,
    accounts: [
      { address: WALLET, role: AccountRole.WRITABLE_SIGNER },
      { address: SHARED, role: AccountRole.WRITABLE },
      { address: dummyAddress(23), role: AccountRole.READONLY },
    ],
    data: Uint8Array.of(1, 2, 3),
  },
  {
    programAddress: OTHER_PROGRAM,
    accounts: [
      { address: SHARED, role: AccountRole.WRITABLE },
      { address: dummyAddress(25), role: AccountRole.WRITABLE },
      { address: dummyAddress(26), role: AccountRole.READONLY },
    ],
    data: Uint8Array.of(9),
  },
];

/** What the explainer says of any failure. */
const REASON = "The pool would refuse it. (program error 6005)";

/** A build's surroundings, and what it asked of them. */
interface Bench {
  /** The chain held in memory. */
  readonly chain: FakeChain;
  /** Every line logged. */
  readonly lines: Array<string>;
  /** Each failure the explainer was given, with the program named. */
  readonly explained: Array<{
    readonly failure: ChainFailure;
    readonly program: string | null;
  }>;
  /** The accounts each read of the recent fees named. */
  readonly feesAskedOn: Array<ReadonlyArray<Address>>;
  /** What the build is given. */
  readonly deps: BuildDeps;
}

/**
 * Sets a build up on a chain held in memory.
 *
 * @param settings - How a transaction is budgeted.
 * @returns The chain, the log, and what the build is given.
 */
function bench(settings: BuildSettings = SETTINGS): Bench {
  const chain = fakeChain();
  const lines: Array<string> = [];
  const explained: Bench["explained"] = [];
  const feesAskedOn: Array<ReadonlyArray<Address>> = [];
  const deps: BuildDeps = {
    chain: {
      ...chain.client,
      recentFees: (accounts) => {
        feesAskedOn.push(accounts);
        return chain.client.recentFees(accounts);
      },
    },
    settings,
    explain: (failure, program) => {
      explained.push({ failure, program });
      return REASON;
    },
    log: logInto(lines),
  };
  return { chain, lines, explained, feesAskedOn, deps };
}

/** What a transaction's bytes say, as far as these tests read them. */
interface Budgeted {
  /** The message's version. */
  readonly version: unknown;
  /** The wallet that pays. */
  readonly payer: string;
  /** Its blockhash. */
  readonly blockhash: string;
  /** The compute units it asks for. */
  readonly units: number;
  /** The price it offers for each, in micro-lamports. */
  readonly price: bigint;
  /** The instructions after the fee's two. */
  readonly rest: ReadonlyArray<Instruction>;
}

/**
 * Reads a transaction's bytes. The compute-budget program reads an
 * instruction's first byte as its kind: 2 sets the unit limit, a
 * 32-bit number, and 3 sets the unit price, a 64-bit number, each
 * with its lowest byte first.
 *
 * @param wire - The transaction, in base64.
 * @returns Who pays, the blockhash, the budget, and the instructions
 *   after the fee's two.
 */
function budgeted(wire: Base64EncodedWireTransaction): Budgeted {
  const message = messageOfWire(wire);
  const [limit, price, ...rest] = message.instructions;
  assert.ok(limit !== undefined && price !== undefined);
  assert.equal(limit.programAddress, COMPUTE_BUDGET_PROGRAM_ADDRESS);
  assert.equal(price.programAddress, COMPUTE_BUDGET_PROGRAM_ADDRESS);
  assert.deepEqual([limit.accounts, price.accounts], [undefined, undefined]);
  const limitData = Uint8Array.from(limit.data ?? []);
  const priceData = Uint8Array.from(price.data ?? []);
  assert.deepEqual([limitData.length, limitData[0]], [5, 2]);
  assert.deepEqual([priceData.length, priceData[0]], [9, 3]);
  return {
    version: message.version,
    payer: message.feePayer.address,
    blockhash:
      "blockhash" in message.lifetimeConstraint
        ? message.lifetimeConstraint.blockhash
        : "a nonce",
    units: new DataView(limitData.buffer).getUint32(1, true),
    price: new DataView(priceData.buffer).getBigUint64(1, true),
    rest,
  };
}

describe("percentileOf", () => {
  test("no fees give 0", () => {
    assert.equal(percentileOf([], 50), 0n);
  });

  test("takes the fee at the percentile's rank, whatever the order given", () => {
    const fees = [40n, 10n, 30n, 20n];
    /*- Of four fees, the rank is the percentile of 4, rounded up:
        50% is the 2nd, 60% is 2.4 and so the 3rd, 75% the 3rd, 76% is
        3.04 and so the 4th. */
    assert.equal(percentileOf(fees, 50), 20n);
    assert.equal(percentileOf(fees, 60), 30n);
    assert.equal(percentileOf(fees, 75), 30n);
    assert.equal(percentileOf(fees, 76), 40n);
    assert.equal(percentileOf(fees, 100), 40n);
    assert.equal(percentileOf(fees, 1), 10n);
  });

  test("percentile 0 is the lowest fee", () => {
    assert.equal(percentileOf([40n, 10n, 30n], 0), 10n);
  });

  test("one fee is every percentile", () => {
    assert.equal(percentileOf([77n], 0), 77n);
    assert.equal(percentileOf([77n], 50), 77n);
    assert.equal(percentileOf([77n], 100), 77n);
  });

  test("leaves the list it was given as it was", () => {
    const fees = [40n, 10n, 30n, 20n];
    percentileOf(fees, 50);
    assert.deepEqual(fees, [40n, 10n, 30n, 20n]);
  });

  test("orders fees too large for a plain number exactly", () => {
    const large = 2n ** 60n;
    assert.equal(percentileOf([large + 1n, large, large + 2n], 50), large + 1n);
    assert.equal(
      percentileOf([large + 1n, large, large + 2n], 100),
      large + 2n,
    );
    assert.equal(percentileOf([large + 1n, large, large + 2n], 1), large);
  });
});

describe("unitLimitFor", () => {
  test("adds the margin, then the headroom", () => {
    /*- 60,000 and 30% is 78,000; with 7,000 on top, 85,000. */
    assert.equal(unitLimitFor(60_000n, SETTINGS), 85_000);
  });

  test("rounds the margin up to a whole unit", () => {
    /*- 333 and 30% is 432.9, so 433; with 7,000 on top, 7,433. */
    assert.equal(unitLimitFor(333n, SETTINGS), 7_433);
  });

  test("a trial that used nothing still gets the headroom", () => {
    assert.equal(unitLimitFor(0n, SETTINGS), 7_000);
  });

  test("budgets 300,000 units when the trial did not say what it used", () => {
    /*- 300,000 and 30% is 390,000; with 7,000 on top, 397,000. */
    assert.equal(unitLimitFor(null, SETTINGS), 397_000);
  });

  test("never asks for more than a transaction may have", () => {
    assert.equal(MAX_UNITS, 1_400_000);
    /*- 1,200,000 and 30% is 1,560,000, which is past the most. */
    assert.equal(unitLimitFor(1_200_000n, SETTINGS), 1_400_000);
    assert.equal(unitLimitFor(1_400_000n, SETTINGS), 1_400_000);
  });

  test("a budget just under the most is left as it is", () => {
    /*- 1,071,000 and 30% is 1,392,300; with 7,000 on top, 1,399,300. */
    assert.equal(unitLimitFor(1_071_000n, SETTINGS), 1_399_300);
  });
});

describe("buildTransaction: the price of a compute unit", () => {
  test("is the configured percentile of the fees paid lately", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [300n, 100n, 200n, 400n];
    const built = await buildTransaction(deps, WALLET, PLANNED);
    /*- The 50th percentile of four fees is the 2nd lowest: 200. */
    assert.equal(budgeted(built.wire).price, 200n);
  });

  test("follows the percentile configured", async () => {
    const { chain, deps } = bench({
      ...SETTINGS,
      priorityFee: { ...SETTINGS.priorityFee, percentile: 80 },
    });
    chain.state.fees = [300n, 100n, 200n, 400n];
    const built = await buildTransaction(deps, WALLET, PLANNED);
    /*- 80% of four is 3.2, so the 4th lowest: 400. */
    assert.equal(budgeted(built.wire).price, 400n);
  });

  test("is never under the least configured", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [1n, 2n, 3n];
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.equal(budgeted(built.wire).price, 100n);
  });

  test("is the least configured when nothing was paid lately", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [];
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.equal(budgeted(built.wire).price, 100n);
  });

  test("is never over the most configured", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [9_000n, 8_000_000n];
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.equal(budgeted(built.wire).price, 5_000n);
  });

  test("a fee at a bound is paid as it is", async () => {
    const low = bench();
    low.chain.state.fees = [100n];
    const high = bench();
    high.chain.state.fees = [5_000n];
    const atLeast = await buildTransaction(low.deps, WALLET, PLANNED);
    const atMost = await buildTransaction(high.deps, WALLET, PLANNED);
    assert.equal(budgeted(atLeast.wire).price, 100n);
    assert.equal(budgeted(atMost.wire).price, 5_000n);
  });

  test("is read for the accounts the transaction changes, each named once", async () => {
    const { deps, feesAskedOn } = bench();
    const signer = dummyAddress(27);
    await buildTransaction(deps, WALLET, [
      ...PLANNED,
      {
        programAddress: OTHER_PROGRAM,
        accounts: [{ address: signer, role: AccountRole.READONLY_SIGNER }],
      },
      { programAddress: OTHER_PROGRAM },
    ]);
    /*- The accounts only read, the programs, and the signer that is
        not changed pay nothing toward the price. */
    assert.deepEqual(feesAskedOn, [[WALLET, SHARED, dummyAddress(25)]]);
  });

  test("is the least configured when the fees cannot be read, and the log says so", async () => {
    const { chain, deps, lines } = bench();
    chain.state.fees = [300n];
    chain.state.failure = (method) =>
      method === "recentFees" ? new Error("the fees are away") : null;
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.equal(budgeted(built.wire).price, 100n);
    assert.deepEqual(lines, [
      "[tx] the recent priority fees could not be read, so the least is paid: the fees are away",
    ]);
  });
});

describe("buildTransaction: the trial run", () => {
  test("runs the transaction once, unsigned, with the most units a transaction may have", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [200n];
    await buildTransaction(deps, WALLET, PLANNED);
    const [asked, ...more] = chain.simulated;
    assert.ok(asked !== undefined);
    assert.deepEqual(more, []);
    assert.equal(asked.mode, "unsigned");
    const trial = budgeted(asked.wire);
    assert.equal(trial.units, 1_400_000);
    assert.equal(trial.price, 200n);
    assert.equal(trial.payer, WALLET);
    assert.deepEqual(trial.rest, PLANNED);
    /*- Nothing is sent by a build. */
    assert.deepEqual(chain.sent, []);
  });

  test("a trial that fails stops the build with the reason, as a request to put right", async () => {
    const { chain, deps } = bench();
    chain.state.simulation = {
      err: { InstructionError: [3, { Custom: 6005 }] },
      logs: [],
      units: null,
    };
    await assert.rejects(
      buildTransaction(deps, WALLET, PLANNED),
      (error: unknown) => {
        assert.ok(error instanceof UserError);
        assert.equal(
          error.message,
          "The app tried the transaction out on the network, and it would " +
            `fail, so nothing was sent. ${REASON}`,
        );
        assert.equal(error.status, 422);
        return true;
      },
    );
  });

  test("names the failed instruction's program, counting the fee's two instructions", async () => {
    const { chain, deps, explained } = bench();
    /*- The fee's instructions are the transaction's first two. So its
        instruction 3 is the second planned one. */
    chain.state.simulation = {
      err: { InstructionError: [3, { Custom: 6005 }] },
      logs: [],
      units: null,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(explained, [
      {
        failure: { instruction: 3, code: 6005, kind: "Custom" },
        program: OTHER_PROGRAM,
      },
    ]);
  });

  test("names the program the log says failed first, which the instruction called", async () => {
    const { chain, deps, explained } = bench();
    /*- The second planned instruction called the system program, and
        the error is the system program's. The chain still reports it
        under the instruction. */
    chain.state.simulation = {
      err: { InstructionError: [3, { Custom: 1 }] },
      logs: [
        `Program ${OTHER_PROGRAM} invoke [1]`,
        `Program ${SYSTEM_PROGRAM_ADDRESS} invoke [2]`,
        `Program ${SYSTEM_PROGRAM_ADDRESS} failed: custom program error: 0x1`,
        `Program ${OTHER_PROGRAM} failed: custom program error: 0x1`,
      ],
      units: null,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(explained, [
      {
        failure: { instruction: 3, code: 1, kind: "Custom" },
        program: SYSTEM_PROGRAM_ADDRESS,
      },
    ]);
  });

  test("reads a failure whose numbers come as kit gives them", async () => {
    const { chain, deps, explained, lines } = bench();
    chain.state.simulation = {
      err: { InstructionError: [2n, { Custom: 6001n }] },
      logs: ["one"],
      units: null,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(explained, [
      {
        failure: { instruction: 2, code: 6001, kind: "Custom" },
        program: PROGRAM,
      },
    ]);
    assert.deepEqual(lines, [
      `[tx] a trial run failed, wallet= ${WALLET}: {"InstructionError":["2",{"Custom":"6001"}]}; one`,
    ]);
  });

  test("a failure of the fee's own instruction names the compute-budget program", async () => {
    const { chain, deps, explained } = bench();
    chain.state.simulation = {
      err: { InstructionError: [0, "InvalidInstructionData"] },
      logs: [],
      units: null,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(explained, [
      {
        failure: { instruction: 0, code: null, kind: "InvalidInstructionData" },
        program: COMPUTE_BUDGET_PROGRAM_ADDRESS,
      },
    ]);
  });

  test("a failure of the whole transaction names no program", async () => {
    const { chain, deps, explained } = bench();
    chain.state.simulation = {
      err: "InsufficientFundsForFee",
      logs: [],
      units: null,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(explained, [
      {
        failure: {
          instruction: null,
          code: null,
          kind: "InsufficientFundsForFee",
        },
        program: null,
      },
    ]);
  });

  test("a failure of an instruction the transaction does not have names no program", async () => {
    const { chain, deps, explained } = bench();
    chain.state.simulation = {
      err: { InstructionError: [9, "ProgramFailedToComplete"] },
      logs: [],
      units: null,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(
      explained.map(({ failure, program }) => [failure.instruction, program]),
      [[9, null]],
    );
  });

  test("logs the chain's record of the failure, and the last four lines the programs logged", async () => {
    const { chain, deps, lines } = bench();
    chain.state.simulation = {
      err: { InstructionError: [3, { Custom: 6005 }] },
      logs: ["first", "second", "third", "fourth", "fifth"],
      units: 900n,
    };
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), UserError);
    assert.deepEqual(lines, [
      `[tx] a trial run failed, wallet= ${WALLET}: {"InstructionError":[3,{"Custom":6005}]}; second | third | fourth | fifth`,
    ]);
  });

  test("a network that cannot run the trial fails the build with its own error", async () => {
    const { chain, deps } = bench();
    const away = new Error("no endpoint answers");
    chain.state.failure = (method) => (method === "simulate" ? away : null);
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), (error) => {
      assert.equal(error, away);
      return true;
    });
  });

  test("a network that gives no blockhash fails the build before any trial", async () => {
    const { chain, deps } = bench();
    const away = new Error("no endpoint answers");
    chain.state.failure = (method) => (method === "lifetime" ? away : null);
    await assert.rejects(buildTransaction(deps, WALLET, PLANNED), (error) => {
      assert.equal(error, away);
      return true;
    });
    assert.deepEqual(chain.simulated, []);
  });
});

describe("buildTransaction: the transaction it makes", () => {
  test("is a legacy message the wallet pays for, on the chain's fresh blockhash", async () => {
    const { chain, deps } = bench();
    chain.state.lifetime = {
      blockhash: dummyAddress(33),
      lastValidBlockHeight: 4_321n,
    };
    const built = await buildTransaction(deps, WALLET, PLANNED);
    const read = budgeted(built.wire);
    assert.equal(read.version, "legacy");
    assert.equal(read.payer, WALLET);
    assert.equal(read.blockhash, dummyAddress(33));
    assert.deepEqual(built.lifetime, {
      blockhash: dummyAddress(33),
      lastValidBlockHeight: 4_321n,
    });
  });

  test("holds the fee's two instructions first, then the planned ones unchanged", async () => {
    const { deps } = bench();
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.deepEqual(budgeted(built.wire).rest, PLANNED);
    assert.equal(messageOfWire(built.wire).instructions.length, 4);
    assert.equal(built.instructions, PLANNED);
  });

  test("asks for what the trial used, with the margin and the headroom", async () => {
    const { chain, deps } = bench();
    chain.state.simulation = { err: null, logs: [], units: 50_000n };
    const built = await buildTransaction(deps, WALLET, PLANNED);
    /*- 50,000 and 30% is 65,000; with 7,000 on top, 72,000. */
    assert.equal(budgeted(built.wire).units, 72_000);
  });

  test("asks for the budget of an unknown use when the trial did not say", async () => {
    const { chain, deps } = bench();
    chain.state.simulation = { err: null, logs: [], units: null };
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.equal(budgeted(built.wire).units, 397_000);
  });

  test("never asks for more units than a transaction may have", async () => {
    const { chain, deps } = bench();
    chain.state.simulation = { err: null, logs: [], units: 1_390_000n };
    const built = await buildTransaction(deps, WALLET, PLANNED);
    assert.equal(budgeted(built.wire).units, 1_400_000);
  });

  test("states the most it can cost: the signature's fee, and the units at their price, rounded up", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [200n];
    chain.state.simulation = { err: null, logs: [], units: 50_000n };
    const built = await buildTransaction(deps, WALLET, PLANNED);
    /*- 72,000 units at 200 micro-lamports is 14,400,000 micro-lamports:
        14.4 lamports, so 15. With 5,000 for the signature, 5,015. */
    assert.equal(built.feeLamports, 5_015n);
  });

  test("a price that comes to whole lamports is not rounded further", async () => {
    const { chain, deps } = bench();
    chain.state.fees = [250n];
    chain.state.simulation = { err: null, logs: [], units: 50_000n };
    const built = await buildTransaction(deps, WALLET, PLANNED);
    /*- 72,000 units at 250 micro-lamports is 18 lamports exactly. */
    assert.equal(built.feeLamports, 5_018n);
  });

  test("is handed over unsigned", async () => {
    const { deps } = bench();
    const built = await buildTransaction(deps, WALLET, PLANNED);
    const bytes = Buffer.from(built.wire, "base64");
    /*- One signature's place, all zeros, before the message. */
    assert.equal(bytes[0], 1);
    assert.ok(bytes.subarray(1, 65).every((byte) => byte === 0));
  });
});

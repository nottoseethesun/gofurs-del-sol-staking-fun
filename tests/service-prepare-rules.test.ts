/**
 * Tests of when the staking service prepares no transaction
 * (`lib/staking/service.ts`): while the wallet's last one is on its
 * way, when the request that asked has given up waiting, when a trial
 * run shows the transaction would fail, and when the chain cannot be
 * read.
 *
 * `spec/transaction.pml` models preparing as two steps: a first check,
 * and the registering that follows the chain reads and the build. These
 * tests cover the first check, with a stand-in for the record of
 * transactions (`helpers/service-fakes.ts`).
 * `service-transactions.test.ts` covers the registering, on the app's
 * own record.
 *
 * The wallet is the hand-worked one of `helpers/service-wallet.ts`, at
 * the moment its stake unlocks. So a stake, a claim and an unstake can
 * each be prepared for it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import type { TxView } from "../lib/chain/tx-tracker.ts";
import type { StakingService } from "../lib/staking/service.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { serviceHarness } from "./helpers/service-fakes.ts";
import { walletWorld, type WalletWorld } from "./helpers/service-wallet.ts";
import { DAY, GOFURS, SOL } from "./helpers/service-world.ts";

/** One of the three transactions the service prepares. */
interface Kind {
  /** What it is, with its article, to open a test's name. */
  readonly name: string;
  /** Asks the service for it, for the hand-worked wallet. */
  readonly prepare: (
    service: StakingService,
    wallet: string,
    gaveUp: AbortSignal,
  ) => Promise<TxView>;
}

/** The three transactions, each as the hand-worked wallet may ask it. */
const KINDS: ReadonlyArray<Kind> = [
  {
    name: "a stake",
    prepare: async (service, wallet, gaveUp) =>
      service.prepareStake(
        { wallet, amount: GOFURS, lockupSeconds: 60n * DAY, nonce: 1 },
        gaveUp,
      ),
  },
  {
    name: "a claim",
    prepare: async (service, wallet, gaveUp) =>
      service.prepareClaim({ wallet, nonce: 0, unwrap: false }, gaveUp),
  },
  {
    name: "an unstake",
    prepare: async (service, wallet, gaveUp) =>
      service.prepareUnstake({ wallet, nonce: 0, unwrap: true }, gaveUp),
  },
];

/** What a person reads while their wallet's transaction is on its way. */
const ON_ITS_WAY = {
  name: "UserError",
  status: 409,
  message:
    "This wallet has a transaction on its way. Wait for it to finish; its progress is shown under Your transaction.",
};

/** What a person reads when the request for a transaction gave up. */
const GAVE_UP = {
  name: "UserError",
  status: 503,
  message:
    "The request for this transaction gave up waiting for the network, so none was prepared.",
};

/**
 * A signal of a request that is still waiting for its answer.
 *
 * @returns The signal, which never aborts.
 */
function stillWaiting(): AbortSignal {
  return new AbortController().signal;
}

/**
 * The hand-worked wallet's world at the moment its stake unlocks, with
 * the 20 sGOFURS its unstake burns in the wallet.
 *
 * @returns The world.
 */
async function unlockedWorld(): Promise<WalletWorld> {
  const made = await walletWorld();
  made.world.setClock(made.stakedAt + 1_095n * DAY);
  made.world.setAmount(made.stakeTokens, 2_000_000n);
  return made;
}

describe("while the wallet's transaction is on its way", () => {
  for (const kind of KINDS) {
    test(`${kind.name} is refused at once, before anything is read from the chain`, async () => {
      const { world, wallet } = await unlockedWorld();
      const { service, tracker } = serviceHarness(world);
      tracker.sending.add(wallet);
      await assert.rejects(
        kind.prepare(service, wallet, stillWaiting()),
        ON_ITS_WAY,
      );
      assert.deepEqual(world.chain.asked, []);
      assert.deepEqual(tracker.opened, []);
    });
  }

  test("another wallet's transaction is prepared all the same", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    const other = dummyAddress(51);
    world.giveSol(other, SOL);
    await world.giveTokens(other, world.pool.mint, 3n * GOFURS);
    tracker.sending.add(wallet);
    const view = await service.prepareStake(
      {
        wallet: other,
        amount: 3n * GOFURS,
        lockupSeconds: 60n * DAY,
        nonce: 0,
      },
      stillWaiting(),
    );
    assert.equal(view.wallet, other);
    assert.deepEqual(
      tracker.opened.map((registered) => registered.wallet),
      [other],
    );
  });

  test("once that transaction has settled, the wallet's next is prepared", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    tracker.sending.add(wallet);
    await assert.rejects(
      service.prepareClaim({ wallet, nonce: 0, unwrap: false }, stillWaiting()),
      ON_ITS_WAY,
    );
    tracker.settle(wallet);
    const view = await service.prepareClaim(
      { wallet, nonce: 0, unwrap: false },
      stillWaiting(),
    );
    assert.equal(view.kind, "claim");
    assert.equal(tracker.opened.length, 1);
  });
});

describe("a request that gave up waiting", () => {
  for (const kind of KINDS) {
    test(`${kind.name} is not registered when its request has given up by the time it is built`, async () => {
      const { world, wallet } = await unlockedWorld();
      const { service, tracker } = serviceHarness(world);
      await assert.rejects(
        kind.prepare(service, wallet, AbortSignal.abort()),
        GAVE_UP,
      );
      assert.deepEqual(tracker.opened, []);
      assert.equal(tracker.tracker.latest(wallet), null);
      assert.deepEqual(world.chain.sent, []);
    });
  }

  for (const kind of KINDS) {
    test(`${kind.name} is not registered when its request gives up while it is tried out`, async () => {
      const { world, wallet } = await unlockedWorld();
      const gaveUp = new AbortController();
      const chain: ChainClient = {
        ...world.chain.client,
        simulate: async (wire, mode) => {
          gaveUp.abort();
          return world.chain.client.simulate(wire, mode);
        },
      };
      const { service, tracker } = serviceHarness(world, { chain });
      await assert.rejects(
        kind.prepare(service, wallet, gaveUp.signal),
        GAVE_UP,
      );
      assert.equal(world.chain.simulated.length, 1);
      assert.deepEqual(tracker.opened, []);
    });
  }

  test("a request that gives up only after its transaction is registered leaves it for the wallet to sign", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    const gaveUp = new AbortController();
    const view = await service.prepareClaim(
      { wallet, nonce: 0, unwrap: false },
      gaveUp.signal,
    );
    gaveUp.abort();
    assert.deepEqual(tracker.tracker.latest(wallet), view);
  });
});

describe("a trial run that shows the transaction would fail", () => {
  test("nothing is registered, the person is told why, and the log keeps the chain's own record", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker, trouble } = serviceHarness(world);
    /*- The third instruction of the trial is the stake itself: the two
        that set the fee come first. Deposits were switched off after
        the wallet was read. */
    world.chain.state.simulation = {
      err: { InstructionError: [2, { Custom: 6013 }] },
      logs: ["Program log: Instruction: Deposit", "Program log: refused"],
      units: null,
    };
    await assert.rejects(
      service.prepareStake(
        { wallet, amount: GOFURS, lockupSeconds: 60n * DAY, nonce: 1 },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 422,
        message:
          "The stake pool is not taking new stakes: its administrator has switched deposits off. (program error 6013)",
      },
    );
    assert.deepEqual(tracker.opened, []);
    assert.deepEqual(world.chain.sent, []);
    const [line, ...others] = trouble;
    assert.deepEqual(others, []);
    assert.ok(line?.startsWith(`[tx] a trial run failed, wallet= ${wallet}: `));
    assert.ok(line?.includes('{"InstructionError":[2,{"Custom":6013}]}'));
    assert.ok(line?.includes("Program log: refused"));
  });

  test("a failure of the whole transaction is explained too", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    world.chain.state.simulation = {
      err: "InsufficientFundsForFee",
      logs: [],
      units: null,
    };
    await assert.rejects(
      service.prepareUnstake(
        { wallet, nonce: 0, unwrap: true },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 422,
        message:
          "The wallet does not hold enough SOL to pay the network fee. (InsufficientFundsForFee)",
      },
    );
    assert.deepEqual(tracker.opened, []);
  });
});

describe("when the chain cannot be read while a transaction is prepared", () => {
  test("a failure to get a blockhash reaches the caller, and nothing is registered", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "lifetime" ? new Error("the endpoint is down") : null;
    await assert.rejects(
      service.prepareClaim({ wallet, nonce: 0, unwrap: false }, stillWaiting()),
      { message: "the endpoint is down" },
    );
    assert.deepEqual(tracker.opened, []);
  });

  test("a trial run that gets no answer reaches the caller, and nothing is registered", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "simulate" ? new Error("no answer in time") : null;
    await assert.rejects(
      service.prepareClaim({ wallet, nonce: 0, unwrap: false }, stillWaiting()),
      { message: "no answer in time" },
    );
    assert.deepEqual(tracker.opened, []);
    world.chain.state.failure = null;
    const view = await service.prepareClaim(
      { wallet, nonce: 0, unwrap: false },
      stillWaiting(),
    );
    assert.equal(view.state, "awaiting-signature");
  });

  test("a wallet that cannot be read fails the request, and nothing is tried out", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "accounts" ? new Error("the endpoint is down") : null;
    await assert.rejects(
      service.prepareUnstake(
        { wallet, nonce: 0, unwrap: false },
        stillWaiting(),
      ),
      { message: "the endpoint is down" },
    );
    assert.deepEqual(tracker.opened, []);
    assert.deepEqual(world.chain.simulated, []);
  });
});

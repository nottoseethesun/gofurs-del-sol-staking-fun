/**
 * Tests of the staking service on the app's own record of transactions
 * (`lib/staking/service.ts` with `lib/chain/tx-tracker.ts`): the rules
 * of preparing that `spec/transaction.pml` checks, and the rule of
 * `spec/cache.pml` on what a page is told once a transaction settles.
 *
 * - **One on its way** (`oneOnItsWay`). Preparing is two steps, with
 *   the chain reads and the build between them. A signature that
 *   arrives in between puts the wallet's earlier transaction on its
 *   way, and the registering then refuses the new one.
 * - **A waiting transaction is replaced.** A transaction prepared while
 *   another waits for its signature takes its place, so the two can
 *   never both be sent.
 * - **Settled with its figures** (`settledWithItsFigures`). No page is
 *   told that a transaction settled beside figures read before it. The
 *   kept reads are forgotten as it settles, and an overview takes the
 *   transaction's state before it waits for its figures.
 *
 * The followers' waits are held (`helpers/service-fakes.ts`), so a
 * transaction stays on its way until a test lets the chain settle it.
 * The chain is held in memory and runs no transaction. A test changes
 * what it holds by hand, as the transaction would have. The wallet's key
 * is made while a test runs, and signs each transaction as prepared.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import type { TxView } from "../lib/chain/tx-tracker.ts";
import type { StakingService } from "../lib/staking/service.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  signView,
  testWallet,
  type TestWallet,
} from "./helpers/chain-signing.ts";
import { CLOCK_START, fakeClock, settleAll } from "./helpers/fake-clock.ts";
import {
  gate,
  heldTracker,
  serviceHarness,
  type Gate,
  type HeldTracker,
} from "./helpers/service-fakes.ts";
import { depositCall, pastOf, putPast } from "./helpers/service-past.ts";
import { walletWorld, type WalletWorld } from "./helpers/service-wallet.ts";
import { DAY, GOFURS, SOL, WORLD_TIME } from "./helpers/service-world.ts";

/** The service on the app's own record, and what a test does to it. */
interface Running {
  /** The hand-worked wallet's world. */
  readonly made: WalletWorld;
  /** The wallet itself, which signs. */
  readonly signer: TestWallet;
  /** The service under test. */
  readonly service: StakingService;
  /** The app's record of transactions, its followers held. */
  readonly held: HeldTracker;
  /** Names what happens while the next transaction is tried out. */
  readonly whileBuilt: (act: () => void) => void;
  /**
   * Holds up the service's next read of the chain's accounts: it takes
   * the chain's answer, then waits until a test lets it go on.
   */
  readonly holdNextRead: () => HeldRead;
}

/** A read of the chain that a test holds up. */
interface HeldRead {
  /** Settles once the read has taken the chain's answer. */
  readonly taken: Promise<void>;
  /** Lets the read go on, with the answer it took. */
  readonly release: () => void;
}

/** What a person reads while their wallet's transaction is on its way. */
const ON_ITS_WAY = {
  name: "UserError",
  status: 409,
  message:
    "This wallet has a transaction on its way. Wait for it to finish; its progress is shown under Your Transaction.",
};

/**
 * Builds the service over the hand-worked wallet's world, on the app's
 * own record of transactions.
 *
 * @returns The service, the record, and what a test does to them.
 */
async function running(): Promise<Running> {
  const signer = await testWallet();
  const made = await walletWorld(signer.address);
  const { world } = made;
  const inner = world.chain.client;
  const clock = fakeClock();
  const held = heldTracker(inner, world.pool.program, clock);
  let during: (() => void) | null = null;
  let slow: { readonly taken: Gate; readonly goOn: Gate } | null = null;
  const chain: ChainClient = {
    ...inner,
    accounts: async (addresses, signal) => {
      const answer = await inner.accounts(addresses, signal);
      const waitAt = slow;
      slow = null;
      if (waitAt !== null) {
        waitAt.taken.open();
        await waitAt.goOn.opened;
      }
      return answer;
    },
    simulate: async (wire, mode) => {
      const act = during;
      during = null;
      act?.();
      return inner.simulate(wire, mode);
    },
  };
  const { service } = serviceHarness(world, {
    chain,
    tracker: held.tracker,
    clock,
  });
  return {
    made,
    signer,
    service,
    held,
    whileBuilt: (act) => {
      during = act;
    },
    holdNextRead: () => {
      const taken = gate();
      const goOn = gate();
      slow = { taken, goOn };
      return { taken: taken.opened, release: goOn.open };
    },
  };
}

/**
 * A signal of a request that is still waiting for its answer.
 *
 * @returns The signal, which never aborts.
 */
function stillWaiting(): AbortSignal {
  return new AbortController().signal;
}

/**
 * Asks for a stake of 10 GOFURS for 60 days, as the wallet's second.
 *
 * @param run - The service.
 * @param gaveUp - Aborts when the request gives up.
 * @returns The prepared transaction.
 */
async function prepareStake(
  run: Running,
  gaveUp: AbortSignal = stillWaiting(),
): Promise<TxView> {
  return run.service.prepareStake(
    {
      wallet: run.made.wallet,
      amount: 10n * GOFURS,
      lockupSeconds: 60n * DAY,
      nonce: 1,
    },
    gaveUp,
  );
}

/**
 * Asks for a claim of the wallet's stake.
 *
 * @param run - The service.
 * @returns The prepared transaction.
 */
async function prepareClaim(run: Running): Promise<TxView> {
  return run.service.prepareClaim(
    { wallet: run.made.wallet, nonce: 0, unwrap: false },
    stillWaiting(),
  );
}

/**
 * Posts a prepared transaction as the wallet signed it, and lets its
 * follower check it and send it.
 *
 * @param run - The service and the record.
 * @param prepared - The transaction.
 * @returns The transaction's signature.
 */
async function sign(run: Running, prepared: TxView): Promise<string> {
  const view = run.held.tracker.signed(
    prepared.id,
    await signView(run.signer, prepared),
  );
  await settleAll();
  assert.equal(view.state, "sending");
  assert.ok(view.signature !== null, "a signed transaction has a signature");
  return view.signature;
}

/**
 * Has the chain report what became of a transaction, and lets its
 * follower read it.
 *
 * @param run - The service and the record.
 * @param signature - The transaction's signature.
 * @param err - The chain's record of its failure; `null` when it landed.
 */
async function settleOnChain(
  run: Running,
  signature: string,
  err: unknown = null,
): Promise<void> {
  run.made.world.chain.statuses.set(signature, {
    slot: 1_001n,
    err,
    confirmationStatus: "finalized",
  });
  run.held.release();
  await settleAll();
}

/**
 * Changes the chain as the stake of {@link prepareStake} does when it
 * lands: 10 GOFURS leave the wallet for the pool's vault, and the
 * wallet has a second stake, made by a transaction of its own.
 *
 * @param run - The service and the world.
 */
async function stakeLands(run: Running): Promise<void> {
  const { made } = run;
  const { world, wallet } = made;
  const receipt = await world.openStake(wallet, 1, {
    lockupSeconds: 60n * DAY,
    depositedAt: WORLD_TIME,
    amount: 10n * GOFURS,
    effectiveStake: 10_000_000_000_000_000n,
  });
  world.setAmount(made.tokens, 20n * GOFURS);
  world.setAmount(world.vault, 478_686_838n);
  const about = {
    program: world.pool.program,
    stakePool: world.pool.stakePool,
    wallet,
    receipt,
  };
  putPast(world.chain, receipt, [
    pastOf("made-stake-1", WORLD_TIME, [
      depositCall(about, {
        nonce: 1,
        amount: 10n * GOFURS,
        lockupSeconds: 60n * DAY,
      }),
    ]),
  ]);
}

describe("preparing, on the app's own record of transactions", () => {
  test("the page's overview shows the wallet's transaction as the record has it", async () => {
    const run = await running();
    const { wallet } = run.made;
    const prepared = await prepareStake(run);
    assert.equal(prepared.state, "awaiting-signature");
    assert.equal(
      prepared.status,
      "Waiting for your wallet: review the transaction there, then approve it.",
    );
    assert.equal(prepared.changedAt, CLOCK_START);
    assert.equal(prepared.feeLamports, "5006");
    const waiting = await run.service.overview(wallet, false);
    assert.deepEqual(waiting.transaction, prepared);
    const signature = await sign(run, prepared);
    const sending = await run.service.overview(wallet, false);
    assert.equal(sending.transaction?.id, prepared.id);
    assert.equal(sending.transaction?.state, "sending");
    assert.equal(sending.transaction?.signature, signature);
    assert.equal(sending.transaction?.unsigned, null);
  });

  test("a signature that arrives while the wallet's next transaction is built puts the first on its way, and the next is refused", async () => {
    const run = await running();
    const { world, wallet } = run.made;
    const first = await prepareClaim(run);
    const bytes = await signView(run.signer, first);
    run.whileBuilt(() => {
      run.held.tracker.signed(first.id, bytes);
    });
    await assert.rejects(prepareStake(run), ON_ITS_WAY);
    await settleAll();
    /*- The second passed the first check, and was built: both were
        tried out unsigned. Only the first was handed to the network. */
    assert.equal(
      world.chain.simulated.filter(({ mode }) => mode === "unsigned").length,
      2,
    );
    assert.equal(world.chain.sent.length, 1);
    const latest = run.held.tracker.latest(wallet);
    assert.equal(latest?.id, first.id);
    assert.equal(latest?.state, "sending");
  });

  test("a transaction prepared while another waits for its signature takes its place, and the first can no longer be signed", async () => {
    const run = await running();
    const { world, wallet } = run.made;
    const first = await prepareClaim(run);
    const bytes = await signView(run.signer, first);
    const second = await prepareStake(run);
    assert.notEqual(second.id, first.id);
    const replaced = await run.held.tracker.wait(
      first.id,
      first.version,
      stillWaiting(),
    );
    assert.equal(replaced.state, "replaced");
    assert.equal(replaced.done, true);
    assert.equal(
      replaced.status,
      "A newer transaction was prepared in this one's place. Nothing was sent.",
    );
    const shown = await run.service.overview(wallet, false);
    assert.deepEqual(shown.transaction, second);
    assert.throws(() => run.held.tracker.signed(first.id, bytes), {
      name: "UserError",
      status: 409,
    });
    assert.deepEqual(world.chain.sent, []);
  });

  test("two tabs that prepare at once leave the wallet one transaction to sign", async () => {
    const run = await running();
    const { wallet } = run.made;
    const [claim, stake] = await Promise.all([
      prepareClaim(run),
      prepareStake(run),
    ]);
    const now = await Promise.all(
      [claim, stake].map(async (view) =>
        run.held.tracker.wait(view.id, 0, stillWaiting()),
      ),
    );
    assert.deepEqual(now.map(({ state }) => state).sort(), [
      "awaiting-signature",
      "replaced",
    ]);
    const waiting = now.find(({ state }) => state === "awaiting-signature");
    assert.equal(run.held.tracker.latest(wallet)?.id, waiting?.id);
  });

  test("while a transaction is on its way the wallet's next is refused before anything is read, and prepared once the first has landed", async () => {
    const run = await running();
    const { world, wallet } = run.made;
    const signature = await sign(run, await prepareClaim(run));
    const asked = world.chain.asked.length;
    await assert.rejects(prepareStake(run), ON_ITS_WAY);
    assert.equal(world.chain.asked.length, asked);
    await settleOnChain(run, signature);
    const next = await prepareStake(run);
    assert.equal(next.state, "awaiting-signature");
    assert.equal(run.held.tracker.latest(wallet)?.id, next.id);
  });

  test("a request that gave up leaves the wallet's waiting transaction as it was", async () => {
    const run = await running();
    const { wallet } = run.made;
    const first = await prepareClaim(run);
    await assert.rejects(prepareStake(run, AbortSignal.abort()), {
      name: "UserError",
      status: 503,
      message:
        "The request for this transaction gave up waiting for the network, so none was prepared.",
    });
    assert.deepEqual(run.held.tracker.latest(wallet), first);
  });
});

describe("what a page is told once a transaction settles", () => {
  test("as a transaction lands, what was read before it is forgotten: the wallet's figures, the pool's, the wallet's past and the Stats", async () => {
    const run = await running();
    const { made, service } = run;
    const { world, wallet } = made;
    putPast(world.chain, made.receipt, [
      pastOf("made-stake-0", made.stakedAt, [
        depositCall(
          {
            program: world.pool.program,
            stakePool: world.pool.stakePool,
            wallet,
            receipt: made.receipt,
          },
          { nonce: 0, amount: 10n * GOFURS, lockupSeconds: 1_095n * DAY },
        ),
      ]),
    ]);
    assert.equal(
      (await service.overview(null, false)).pool.staked,
      "468686838",
    );
    assert.equal((await service.history(wallet, false)).stakes.length, 1);
    assert.equal((await service.stats("", false)).openStakes, 1);
    const signature = await sign(run, await prepareStake(run));
    await stakeLands(run);
    /*- The follower has yet to see it. The page is still told what
        was read before, beside a transaction on its way. */
    const before = await service.overview(wallet, false);
    assert.equal(before.transaction?.state, "sending");
    assert.equal(before.wallet?.stakes.length, 1);
    await settleOnChain(run, signature);
    /*- No request below asks for fresh figures, and no time passes. */
    const after = await service.overview(wallet, false);
    assert.equal(after.transaction?.state, "landed");
    assert.equal(after.transaction?.finalized, true);
    assert.deepEqual(
      after.wallet?.stakes.map(({ nonce }) => nonce),
      [0, 1],
    );
    assert.equal(after.wallet?.tokens.amount, "20000000");
    assert.equal(
      (await service.overview(null, false)).pool.staked,
      "478686838",
    );
    const history = await service.history(wallet, false);
    assert.deepEqual(
      history.stakes.map(({ depositSignature }) => depositSignature),
      ["made-stake-0", "made-stake-1"],
    );
    assert.equal((await service.stats("", false)).openStakes, 2);
  });

  test("a transaction the network refused cost its fee: the wallet's balance is read again as it fails", async () => {
    const run = await running();
    const { made, service } = run;
    const { world, wallet } = made;
    const signature = await sign(run, await prepareStake(run));
    world.giveSol(wallet, 5n * SOL - 5_006n);
    /*- The third instruction is the stake itself: the two that set the
        fee come first. */
    await settleOnChain(run, signature, {
      InstructionError: [2, { Custom: 6013 }],
    });
    const after = await service.overview(wallet, false);
    assert.equal(after.transaction?.state, "failed");
    assert.equal(
      after.transaction?.status,
      "The network refused the transaction. Only the network fee was paid.",
    );
    assert.equal(
      after.transaction?.problem,
      "The stake pool is not taking new stakes: its authority has switched deposits off. (program error 6013)",
    );
    assert.equal(after.wallet?.lamports, "4999994994");
    assert.equal(after.wallet?.stakes.length, 1);
  });

  test("an overview begun before a transaction settled says it is on its way, beside the figures from before; one that asks after is shown it landed, with the new figures", async () => {
    const run = await running();
    const { made, service } = run;
    const { wallet } = made;
    const signature = await sign(run, await prepareStake(run));
    /*- A page asks for fresh figures. Its read takes the chain's
        answer, and is then held up. */
    const slow = run.holdNextRead();
    const early = service.overview(wallet, true);
    await slow.taken;
    await stakeLands(run);
    await settleOnChain(run, signature);
    /*- Another request arrives, after the transaction has settled and
        while the first read is still under way. */
    const late = service.overview(wallet, false);
    slow.release();
    const [before, after] = await Promise.all([early, late]);
    assert.equal(before.transaction?.state, "sending");
    assert.deepEqual(
      before.wallet?.stakes.map(({ nonce }) => nonce),
      [0],
    );
    assert.equal(before.wallet?.tokens.amount, "30000000");
    assert.equal(after.transaction?.state, "landed");
    assert.deepEqual(
      after.wallet?.stakes.map(({ nonce }) => nonce),
      [0, 1],
    );
    assert.equal(after.wallet?.tokens.amount, "20000000");
  });

  test("another wallet is never shown the transaction, before or after it settles", async () => {
    const run = await running();
    const { made, service } = run;
    const other = dummyAddress(51);
    const prepared = await prepareStake(run);
    assert.equal((await service.overview(other, false)).transaction, null);
    const signature = await sign(run, prepared);
    assert.equal((await service.overview(other, false)).transaction, null);
    await settleOnChain(run, signature);
    assert.equal((await service.overview(other, true)).transaction, null);
    assert.equal(
      (await service.overview(made.wallet, false)).transaction?.id,
      prepared.id,
    );
  });
});

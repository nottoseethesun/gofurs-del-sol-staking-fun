/**
 * Tests of the transactions the staking service prepares for a wallet
 * to sign (`lib/staking/service.ts`: `prepareStake`, `prepareClaim` and
 * `prepareUnstake`): what each one does, what it costs, and that it is
 * planned on a fresh read of the wallet.
 *
 * The wallet is the hand-worked one of `helpers/service-wallet.ts`. The
 * record of transactions is a stand-in that keeps what the service
 * registers (`helpers/service-fakes.ts`).
 *
 * The amounts follow `docs/blockchain-contract-info.md`: 10 GOFURS
 * staked for 365 days mint 12.94685 sGOFURS, a claim pays everything a
 * stake may claim, and an unstake returns the stake, burns its sGOFURS
 * and pays its rewards.
 *
 * The fee is worked out by hand. A trial run uses 50,000 compute units
 * on the chain held in memory. The settings add 10% and then 1,000,
 * which gives 56,000 units. At the least price, 100 micro-lamports a
 * unit, they cost 5.6 lamports, rounded up to 6. With 5,000 lamports
 * for the signature the fee is 5,006.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createNoopSigner,
  type AccountRole,
  type Address,
  type Instruction,
} from "@solana/kit";
import {
  getCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
} from "@solana-program/token";
import { tokenAccountAddress } from "../lib/staking/addresses.ts";
import {
  claimAllInstruction,
  depositInstruction,
  withdrawInstruction,
} from "../lib/staking/instructions.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  serviceHarness,
  type FakeTracker,
  type Registered,
} from "./helpers/service-fakes.ts";
import {
  openUnlockedStake,
  receiptOf,
  walletWorld,
  type WalletWorld,
} from "./helpers/service-wallet.ts";
import { DAY, GOFURS, SOL } from "./helpers/service-world.ts";

/** An instruction's program, accounts and data, to tell two alike. */
interface InstructionParts {
  readonly program: Address;
  readonly accounts: ReadonlyArray<readonly [Address, AccountRole]>;
  readonly data: ReadonlyArray<number>;
}

/**
 * Takes an instruction apart.
 *
 * @param instruction - The instruction.
 * @returns Its program, each account with its role, and its data.
 */
function partsOf(instruction: Instruction): InstructionParts {
  return {
    program: instruction.programAddress,
    accounts: (instruction.accounts ?? []).map(
      ({ address, role }) => [address, role] as const,
    ),
    data: [...(instruction.data ?? [])],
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
 * The one transaction a service registered.
 *
 * @param tracker - The record the service was given.
 * @returns The transaction.
 */
function onlyRegistered(tracker: FakeTracker): Registered {
  const [registered, ...others] = tracker.opened;
  assert.ok(registered !== undefined, "a transaction was registered");
  assert.deepEqual(others, []);
  return registered;
}

/**
 * The instruction that opens a wallet's account for a token, if the
 * wallet has none.
 *
 * @param wallet - The wallet, which pays for the account.
 * @param account - The token account's address.
 * @param mint - The token.
 * @returns The instruction.
 */
function opens(wallet: Address, account: Address, mint: Address): Instruction {
  return getCreateAssociatedTokenIdempotentInstruction({
    payer: createNoopSigner(wallet),
    ata: account,
    owner: wallet,
    mint,
  });
}

/**
 * The pool's reward vaults, each with the hand-worked wallet's account
 * for its reward.
 *
 * @param made - The hand-worked wallet's world.
 * @returns The pairs, in the pool's order.
 */
function rewardAccounts(made: WalletWorld) {
  return [
    { vault: made.world.tokenRewards.vault, ownerAccount: made.tokens },
    { vault: made.world.solRewards.vault, ownerAccount: made.wrappedSol },
  ];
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

/** What the hand-worked stake may claim: 0.2 GOFURS and 1 SOL. */
const CLAIMABLE = [
  { symbol: "GOFURS", decimals: 6, amount: "200000" },
  { symbol: "SOL", decimals: 9, amount: "1000000000" },
];

describe("prepareStake", () => {
  test("a stake is planned, tried out once without being sent, and registered for the wallet to sign", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    const view = await service.prepareStake(
      { wallet, amount: 10n * GOFURS, lockupSeconds: 365n * DAY, nonce: 1 },
      stillWaiting(),
    );
    const registered = onlyRegistered(tracker);
    assert.equal(view, registered.view);
    assert.equal(registered.wallet, wallet);
    assert.deepEqual(registered.summary, {
      kind: "stake",
      nonce: 1,
      tokens: { symbol: "GOFURS", decimals: 6, amount: "10000000" },
      stakeTokens: { symbol: "sGOFURS", decimals: 5, amount: "1294685" },
      rewards: [],
      lockupSeconds: 31_536_000,
      unwraps: false,
    });
    assert.deepEqual(registered.built.instructions.map(partsOf), [
      partsOf(
        depositInstruction({
          program: world.pool.program,
          stakePool: world.pool.stakePool,
          vault: world.vault,
          stakeMint: world.stakeMint,
          owner: wallet,
          from: made.tokens,
          destination: made.stakeTokens,
          receipt: await receiptOf(world, wallet, 1),
          rewardVaults: [world.tokenRewards.vault, world.solRewards.vault],
          nonce: 1,
          amount: 10n * GOFURS,
          lockupDuration: 365n * DAY,
        }),
      ),
    ]);
    assert.deepEqual(registered.built.lifetime, world.chain.state.lifetime);
    assert.equal(view.unsigned, registered.built.wire);
    assert.equal(view.feeLamports, "5006");
    assert.deepEqual(
      world.chain.simulated.map(({ mode }) => mode),
      ["unsigned"],
    );
    assert.deepEqual(world.chain.sent, []);
    assert.equal(world.chain.asked.includes("send"), false);
  });

  test("a wallet with no account for the staking token has one opened ahead of its first stake", async () => {
    const { world } = await walletWorld();
    const { service, tracker } = serviceHarness(world);
    const newcomer = dummyAddress(51);
    world.giveSol(newcomer, SOL);
    const tokens = await world.giveTokens(
      newcomer,
      world.pool.mint,
      20n * GOFURS,
    );
    const stakeTokens = await tokenAccountAddress(newcomer, world.stakeMint);
    await service.prepareStake(
      {
        wallet: newcomer,
        amount: 20n * GOFURS,
        lockupSeconds: 1_095n * DAY,
        nonce: 0,
      },
      stillWaiting(),
    );
    const { summary, built } = onlyRegistered(tracker);
    /*- 20 GOFURS at the top weight of 2 have 40 shares, which mint 40
        sGOFURS. */
    assert.deepEqual(summary.stakeTokens, {
      symbol: "sGOFURS",
      decimals: 5,
      amount: "4000000",
    });
    assert.deepEqual(built.instructions.map(partsOf), [
      partsOf(opens(newcomer, stakeTokens, world.stakeMint)),
      partsOf(
        depositInstruction({
          program: world.pool.program,
          stakePool: world.pool.stakePool,
          vault: world.vault,
          stakeMint: world.stakeMint,
          owner: newcomer,
          from: tokens,
          destination: stakeTokens,
          receipt: await receiptOf(world, newcomer, 0),
          rewardVaults: [world.tokenRewards.vault, world.solRewards.vault],
          nonce: 0,
          amount: 20n * GOFURS,
          lockupDuration: 1_095n * DAY,
        }),
      ),
    ]);
  });

  test("the wallet is read fresh: tokens that have left it are not staked, though the page's last read still shows them", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    const shown = await service.overview(wallet, false);
    assert.equal(shown.wallet?.tokens.amount, "30000000");
    world.setAmount(made.tokens, 5n * GOFURS);
    await assert.rejects(
      service.prepareStake(
        { wallet, amount: 10n * GOFURS, lockupSeconds: 365n * DAY, nonce: 1 },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 422,
        message:
          "The wallet holds 5 GOFURS, which is less than the 10 GOFURS to stake.",
      },
    );
    assert.deepEqual(tracker.opened, []);
    assert.deepEqual(world.chain.simulated, []);
  });

  test("a stake number taken since the page's read is refused, and the page's next read shows the stakes as they are", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    const shown = await service.overview(wallet, false);
    assert.equal(shown.wallet?.freeNonce, 1);
    await openUnlockedStake(made);
    await assert.rejects(
      service.prepareStake(
        { wallet, amount: GOFURS, lockupSeconds: 60n * DAY, nonce: 1 },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 409,
        message:
          "This wallet's stakes have changed since the page last read them. They have been read again: check them, then stake again if you still mean to.",
      },
    );
    assert.deepEqual(tracker.opened, []);
    const asked = world.chain.asked.length;
    const next = await service.overview(wallet, false);
    assert.deepEqual(
      next.wallet?.stakes.map(({ nonce }) => nonce),
      [0, 1],
    );
    assert.equal(next.wallet?.freeNonce, 2);
    assert.equal(world.chain.asked.length, asked);
  });

  test("a stake number beyond the stakes the settings keep for a wallet is refused, naming how many that is", async () => {
    const { world, wallet } = await walletWorld();
    const { service, tracker } = serviceHarness(world);
    await assert.rejects(
      service.prepareStake(
        { wallet, amount: GOFURS, lockupSeconds: 60n * DAY, nonce: 4 },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 422,
        message:
          "This app keeps up to 4 stakes for a wallet, and this wallet has that many. Unstake one first.",
      },
    );
    assert.deepEqual(tracker.opened, []);
  });
});

describe("the network fee of a prepared transaction", () => {
  test("what transactions paid lately sets the price of a compute unit, up to the most the settings allow", async () => {
    const { world, wallet } = await walletWorld();
    const { service } = serviceHarness(world);
    const ask = { wallet, nonce: 0, unwrap: false };
    /*- The middle of the three is 600 micro-lamports a unit: 56,000
        units cost 33.6 lamports, rounded up to 34. */
    world.chain.state.fees = [800n, 400n, 600n];
    const usual = await service.prepareClaim(ask, stillWaiting());
    assert.equal(usual.feeLamports, "5034");
    /*- The settings pay 5,000 micro-lamports a unit at most: 56,000
        units cost 280 lamports. */
    world.chain.state.fees = [9_000n, 9_000n, 9_000n];
    const busy = await service.prepareClaim(ask, stillWaiting());
    assert.equal(busy.feeLamports, "5280");
  });

  test("when what was paid lately cannot be read, the least is paid and the log says why", async () => {
    const { world, wallet } = await walletWorld();
    const { service, trouble } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "recentFees" ? new Error("no fees today") : null;
    const view = await service.prepareClaim(
      { wallet, nonce: 0, unwrap: false },
      stillWaiting(),
    );
    assert.equal(view.feeLamports, "5006");
    assert.deepEqual(trouble, [
      "[tx] the recent priority fees could not be read, so the least is paid: no fees today",
    ]);
  });
});

describe("prepareClaim", () => {
  test("a claim pays everything the stake may claim, and opens the wallet's account for a reward it has none for", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    const view = await service.prepareClaim(
      { wallet, nonce: 0, unwrap: false },
      stillWaiting(),
    );
    const registered = onlyRegistered(tracker);
    assert.equal(view.kind, "claim");
    assert.deepEqual(registered.summary, {
      kind: "claim",
      nonce: 0,
      tokens: null,
      stakeTokens: null,
      rewards: CLAIMABLE,
      lockupSeconds: null,
      unwraps: false,
    });
    assert.deepEqual(registered.built.instructions.map(partsOf), [
      partsOf(opens(wallet, made.wrappedSol, world.wrappedSol)),
      partsOf(
        claimAllInstruction({
          program: world.pool.program,
          stakePool: world.pool.stakePool,
          owner: wallet,
          receipt: made.receipt,
          rewards: rewardAccounts(made),
        }),
      ),
    ]);
    assert.deepEqual(world.chain.sent, []);
  });

  test("with unwrapping asked for, the wallet's wrapped SOL account is closed after the claim, so the reward arrives as SOL", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    await service.prepareClaim(
      { wallet, nonce: 0, unwrap: true },
      stillWaiting(),
    );
    const { summary, built } = onlyRegistered(tracker);
    assert.equal(summary.unwraps, true);
    assert.deepEqual(summary.rewards, CLAIMABLE);
    assert.deepEqual(built.instructions.map(partsOf), [
      partsOf(opens(wallet, made.wrappedSol, world.wrappedSol)),
      partsOf(
        claimAllInstruction({
          program: world.pool.program,
          stakePool: world.pool.stakePool,
          owner: wallet,
          receipt: made.receipt,
          rewards: rewardAccounts(made),
        }),
      ),
      partsOf(
        getCloseAccountInstruction({
          account: made.wrappedSol,
          destination: wallet,
          owner: wallet,
        }),
      ),
    ]);
  });

  test("a claim counts rewards that reached a vault since the page's read", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    await service.overview(wallet, false);
    world.setAmount(
      world.solRewards.vault,
      world.solRewards.lastAmount + 5n * SOL,
    );
    await service.prepareClaim(
      { wallet, nonce: 0, unwrap: false },
      stillWaiting(),
    );
    /*- A tenth of the 5 SOL is the stake's, on top of its 1 SOL. */
    assert.deepEqual(
      onlyRegistered(tracker).summary.rewards.map(({ amount }) => amount),
      ["200000", "1500000000"],
    );
  });

  test("a stake with nothing to claim is refused, and nothing is tried out", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    /*- A second stake, which has claimed everything counted so far:
        5 GOFURS for 60 days. */
    await openUnlockedStake(made);
    await assert.rejects(
      service.prepareClaim({ wallet, nonce: 1, unwrap: false }, stillWaiting()),
      {
        name: "UserError",
        status: 422,
        message:
          "This stake has no rewards to claim yet. Rewards arrive as they are paid into the pool's reward vaults.",
      },
    );
    assert.deepEqual(tracker.opened, []);
    assert.deepEqual(world.chain.simulated, []);
  });

  test("a stake that is no longer there is refused", async () => {
    const { world, wallet } = await walletWorld();
    const { service, tracker } = serviceHarness(world);
    await world.closeStake(wallet, 0);
    await assert.rejects(
      service.prepareClaim({ wallet, nonce: 0, unwrap: false }, stillWaiting()),
      {
        name: "UserError",
        status: 409,
        message:
          "This stake is no longer there: it may have been unstaked already. The wallet's stakes have been read again.",
      },
    );
    assert.deepEqual(tracker.opened, []);
  });
});

describe("prepareUnstake", () => {
  test("an unstake returns the stake, burns its staking tokens and pays its rewards, unwrapped when asked", async () => {
    const made = await unlockedWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    const view = await service.prepareUnstake(
      { wallet, nonce: 0, unwrap: true },
      stillWaiting(),
    );
    const registered = onlyRegistered(tracker);
    assert.equal(view.kind, "unstake");
    assert.equal(view.feeLamports, "5006");
    assert.deepEqual(registered.summary, {
      kind: "unstake",
      nonce: 0,
      tokens: { symbol: "GOFURS", decimals: 6, amount: "10000000" },
      stakeTokens: { symbol: "sGOFURS", decimals: 5, amount: "2000000" },
      rewards: CLAIMABLE,
      lockupSeconds: 94_608_000,
      unwraps: true,
    });
    assert.deepEqual(registered.built.instructions.map(partsOf), [
      partsOf(opens(wallet, made.wrappedSol, world.wrappedSol)),
      partsOf(
        withdrawInstruction({
          program: world.pool.program,
          stakePool: world.pool.stakePool,
          vault: world.vault,
          stakeMint: world.stakeMint,
          owner: wallet,
          receipt: made.receipt,
          from: made.stakeTokens,
          destination: made.tokens,
          rewards: rewardAccounts(made),
        }),
      ),
      partsOf(
        getCloseAccountInstruction({
          account: made.wrappedSol,
          destination: wallet,
          owner: wallet,
        }),
      ),
    ]);
    assert.deepEqual(world.chain.sent, []);
  });

  test("a stake that is still locked by the chain's clock is refused, with the moment it unlocks", async () => {
    const made = await unlockedWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    world.setClock(made.stakedAt + 1_095n * DAY - 1n);
    await assert.rejects(
      service.prepareUnstake(
        { wallet, nonce: 0, unwrap: false },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 422,
        message:
          "This stake is still locked. It can be unstaked from 2029-10-06T08:00:00.000Z.",
      },
    );
    assert.deepEqual(tracker.opened, []);
    assert.deepEqual(world.chain.simulated, []);
  });

  test("an unstake the wallet lacks the staking tokens for is refused, with both amounts", async () => {
    const made = await unlockedWorld();
    const { world, wallet } = made;
    const { service, tracker } = serviceHarness(world);
    world.setAmount(made.stakeTokens, 200_000n);
    await assert.rejects(
      service.prepareUnstake(
        { wallet, nonce: 0, unwrap: false },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 422,
        message:
          "Unstaking this stake burns 20 sGOFURS, and the wallet holds 2 sGOFURS. Return the missing sGOFURS to the wallet first.",
      },
    );
    assert.deepEqual(tracker.opened, []);
  });

  test("a stake that is no longer there is refused", async () => {
    const { world, wallet } = await unlockedWorld();
    const { service, tracker } = serviceHarness(world);
    await assert.rejects(
      service.prepareUnstake(
        { wallet, nonce: 2, unwrap: false },
        stillWaiting(),
      ),
      {
        name: "UserError",
        status: 409,
        message:
          "This stake is no longer there: it may have been unstaked already. The wallet's stakes have been read again.",
      },
    );
    assert.deepEqual(tracker.opened, []);
  });
});

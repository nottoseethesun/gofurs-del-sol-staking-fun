/**
 * Tests of how the keeper of the wallets' pasts joins two readings of
 * one wallet (`lib/staking/wallet-pasts.ts`): stake number by stake
 * number, the part that reaches further stays (`kept-join.ts`).
 *
 * The one reading is what the keeper holds. The other is its next own
 * read, or what a page hands over of what its browser kept. So neither
 * a read that a provider could not answer whole, nor an older copy,
 * ever takes anything away.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { WalletKept } from "../lib/staking/kept-past.ts";
import type { NumberPast } from "../lib/staking/wallet-history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START, settleAll } from "./helpers/fake-clock.ts";
import { claimIn, stakeIn, stakeMadeIn } from "./helpers/past-slots.ts";
import {
  AT,
  OWNER,
  VAULTS,
  keeper,
  sol,
  staked,
} from "./helpers/past-wallets.ts";

/**
 * Makes the past of a stake number as a page would hand it over: one
 * stake, made in slot 100.
 *
 * @param nonce - The stake number.
 * @param slot - How far the number's list was taken.
 * @returns The number's part.
 */
function handed(nonce: number, slot: bigint): NumberPast {
  const about = { ...OWNER, receipt: dummyAddress(100 + nonce) };
  return {
    edge: { slot, signatures: [`number ${nonce} in ${slot}`] },
    stakes: [stakeMadeIn(100n, "made", about, nonce)],
  };
}

/**
 * Makes a wallet's past as a page would hand it over.
 *
 * @param numbers - The part of each stake number.
 * @param readAt - When it was read.
 * @returns The past, counted by the model pool's vaults.
 */
function keptOf(
  numbers: ReadonlyArray<NumberPast | null>,
  readAt = CLOCK_START - 5_000,
): WalletKept {
  return { rewardVaults: VAULTS, numbers, readAt };
}

describe("createWalletPasts: a copy handed over", () => {
  test("is joined with what is held, number by number: the part that reaches further stays", () => {
    const { pasts } = keeper();
    const near = [handed(0, 200n), handed(1, 500n), null, handed(3, 90n)];
    const far = [handed(0, 300n), handed(1, 400n), handed(2, 100n)];
    assert.equal(pasts.seed(AT.wallet, keptOf(near)), true);
    assert.equal(pasts.seed(AT.wallet, keptOf(far, CLOCK_START - 9_000)), true);
    assert.deepEqual(
      pasts.kept(AT.wallet),
      keptOf([far[0], near[1], far[2], near[3]].map((part) => part ?? null)),
    );
  });

  test("that reaches no further is not taken, and changes nothing", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    await pasts.read(AT.wallet, false);
    const held = pasts.kept(AT.wallet);
    assert.deepEqual(held?.numbers[0]?.edge, {
      slot: 100n,
      signatures: ["made"],
    });
    for (const numbers of [[], [null], [handed(0, 99n)], [handed(0, 100n)]]) {
      assert.equal(pasts.seed(AT.wallet, keptOf(numbers)), false);
    }
    assert.equal(pasts.kept(AT.wallet), held);
    /*- The read is young enough, and is kept still. */
    bench.clearNotes();
    await pasts.read(AT.wallet, false);
    assert.deepEqual(bench.lists, []);
  });

  test("that reaches further makes the next read go on from it, though the last read is young", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    await pasts.read(AT.wallet, false);
    bench.clearNotes();
    assert.equal(pasts.seed(AT.wallet, keptOf([handed(0, 400n)])), true);
    await pasts.read(AT.wallet, false);
    assert.equal(bench.lists[0]?.until, "number 0 in 400");
  });

  test("with nothing in it is not taken for a wallet of which nothing is held", () => {
    const { pasts } = keeper();
    assert.equal(pasts.seed(AT.wallet, keptOf([])), false);
    assert.equal(pasts.kept(AT.wallet), null);
  });

  test("is taken for each wallet by itself, and still after a read that failed", async () => {
    const { bench, pasts } = keeper();
    const other = dummyAddress(71);
    bench.chain.state.failure = (method) =>
      method === "tip" ? new Error("no answer") : null;
    await assert.rejects(pasts.read(AT.wallet, false), {
      message: "no answer",
    });
    const kept = keptOf([handed(0, 200n)]);
    assert.equal(pasts.seed(AT.wallet, kept), true);
    assert.deepEqual(pasts.kept(AT.wallet), kept);
    assert.equal(pasts.kept(other), null);
  });

  test("that was read at a moment still to come, by a clock that was wrong, is held as of now", () => {
    const { pasts } = keeper();
    const later = CLOCK_START + 86_400_000;
    pasts.seed(AT.wallet, keptOf([handed(0, 200n)], later));
    assert.equal(pasts.kept(AT.wallet)?.readAt, CLOCK_START);
    pasts.seed(AT.wallet, keptOf([handed(0, 300n)], later));
    assert.equal(pasts.kept(AT.wallet)?.readAt, CLOCK_START);
  });

  test("while a read is under way is held still once the read is over", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    let goOn = (): void => undefined;
    bench.watch.reach = () =>
      new Promise((resolve) => {
        goOn = () => {
          resolve();
        };
      });
    const reading = pasts.read(AT.wallet, false);
    await settleAll();
    const other = handed(2, 300n);
    assert.equal(pasts.seed(AT.wallet, keptOf([null, null, other])), true);
    goOn();
    await reading;
    const kept = pasts.kept(AT.wallet);
    assert.equal(kept?.numbers[2], other);
    assert.deepEqual(kept?.numbers[0]?.edge.signatures, ["made"]);
  });
});

describe("createWalletPasts: a read that a provider could not answer whole", () => {
  test("moves the numbers it could, and takes nothing from the others", async () => {
    const { bench, pasts, clock } = keeper();
    const zero = await staked(bench);
    const one = await bench.tell(1, (about) => [
      stakeIn(150n, "made too", about, 1),
    ]);
    await pasts.read(AT.wallet, false);
    const before = pasts.kept(AT.wallet);
    /*- Both stakes are claimed from. The provider lists both claims, and
        has the record of the first alone. */
    await bench.tell(0, () => [
      stakeIn(100n, "made", zero, 0),
      claimIn(200n, "claimed", zero, sol(7n)),
    ]);
    await bench.tell(1, () => [
      stakeIn(150n, "made too", one, 1),
      claimIn(250n, "claimed too", one, sol(9n)),
    ]);
    bench.chain.transactions.delete("claimed too");
    await clock.advance(1_000);
    const { past } = await pasts.read(AT.wallet, true);
    assert.equal(past.complete, false);
    const kept = pasts.kept(AT.wallet);
    assert.deepEqual(kept?.numbers[0]?.edge, {
      slot: 200n,
      signatures: ["claimed"],
    });
    assert.equal(kept?.numbers[1], before?.numbers[1]);
    assert.equal(kept?.readAt, CLOCK_START + 1_000);
  });
});

/**
 * Tests of what the card "Your Stakes" works out for a stake and for
 * a wallet, before any of it is drawn
 * (`app/staking/ui/stake-row.ts` and `app/staking/ui/stakes-panel.ts`):
 * what a stake may claim, why it cannot be unstaked yet, how much of
 * its lock-up has passed, and what the card warns a wallet of.
 *
 * A stake can be unstaked once its lock-up has ended, or at any time
 * while the pool's escape hatch is open, and the wallet must hold the
 * staking tokens the stake minted, unless the pool waives them. The
 * pool, the stake and the wallet are made up (`helpers/page-views.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { tokenMarks } from "../app/staking/ui/marks.ts";
import {
  claimablePieces,
  hasRewards,
  lockupPassed,
  unstakeBlock,
  unstakeNote,
  type RowFacts,
} from "../app/staking/ui/stake-row.ts";
import { walletWarnings } from "../app/staking/ui/stakes-panel.ts";
import type { PoolView, WalletView } from "../lib/staking/view-types.ts";
import {
  PAGE_DEPOSITED,
  PAGE_UNLOCKS,
  pagePool,
  pageStake,
  pageWallet,
} from "./helpers/page-views.ts";

/** How many milliseconds a day has. */
const DAY = 86_400_000;

/** The pool of the tests: it pays rewards in GOFURS and in SOL. */
const POOL = pagePool();

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

/**
 * Makes up a pool with some of its switches on.
 *
 * @param flags - The switches that are on.
 * @returns The pool.
 */
function poolWith(flags: Partial<PoolView["flags"]>): PoolView {
  return pagePool({ flags: { ...POOL.flags, ...flags } });
}

/**
 * Makes up a wallet that holds some staking tokens.
 *
 * @param amount - How many, in the token's smallest unit.
 * @returns The wallet.
 */
function holding(amount: string): WalletView {
  const wallet = pageWallet();
  return { ...wallet, stakeTokens: { ...wallet.stakeTokens, amount } };
}

/**
 * Puts together what a row is filled from.
 *
 * @param facts - The stake, the pool and the wallet a test sets.
 * @returns The facts, with no price and nothing in the way.
 */
function factsOf(
  facts: Partial<Pick<RowFacts, "stake" | "pool" | "wallet">>,
): RowFacts {
  return {
    stake: pageStake(),
    pool: POOL,
    wallet: pageWallet(),
    prices: {},
    held: null,
    ...facts,
  };
}

/**
 * Writes what may be claimed as the line a person reads.
 *
 * @param claimable - What may be claimed from each reward vault.
 * @param pool - The pool.
 * @returns The line, with the staked token's mark as text.
 */
function claimLine(
  claimable: ReadonlyArray<string>,
  pool: PoolView = POOL,
): string {
  const marks = tokenMarks("$gofurs");
  marks.setPool(pool);
  return marks.text(...claimablePieces(claimable, pool));
}

describe("claimablePieces", () => {
  test("lists what each reward vault owes, each amount with its own token", () => {
    const [gofurs, sol] = POOL.rewards;
    assert.deepEqual(claimablePieces(["7000000", "420"], POOL), [
      { amount: "7000000", token: gofurs?.token },
      "\u00a0· ",
      { amount: "420", token: sol?.token },
    ]);
    assert.equal(
      claimLine(["7000000", "420"]),
      `$gofurs${TIED}7\u00a0· 0.00000042${TIED}SOL`,
    );
  });

  test("leaves out a vault that owes nothing, and the dot with it", () => {
    assert.equal(claimLine(["0", "420"]), `0.00000042${TIED}SOL`);
    assert.equal(claimLine(["1500000", "0"]), `$gofurs${TIED}1.5`);
  });

  test("says so in words when nothing can be claimed", () => {
    assert.deepEqual(claimablePieces(["0", "0"], POOL), ["Nothing yet"]);
    assert.deepEqual(claimablePieces([], POOL), ["Nothing yet"]);
  });

  test("takes a vault the stake has no figure for as owing nothing", () => {
    assert.equal(claimLine(["2000000"]), `$gofurs${TIED}2`);
  });

  test("lists nothing for a vault the pool does not have", () => {
    assert.deepEqual(claimablePieces(["0", "0", "9"], POOL), ["Nothing yet"]);
    assert.deepEqual(claimablePieces(["5", "6"], pagePool({ rewards: [] })), [
      "Nothing yet",
    ]);
  });

  test("writes every digit of the smallest amount, and of the largest", () => {
    assert.equal(
      claimLine(["1", "18446744073709551615"]),
      `$gofurs${TIED}0.000001\u00a0· 18,446,744,073.709551615${TIED}SOL`,
    );
  });
});

describe("hasRewards", () => {
  test("is true when any reward vault owes the stake something", () => {
    assert.equal(hasRewards(pageStake({ claimable: ["0", "1"] })), true);
    assert.equal(hasRewards(pageStake({ claimable: ["7000000", "0"] })), true);
  });

  test("is false when none does", () => {
    assert.equal(hasRewards(pageStake({ claimable: ["0", "0"] })), false);
    assert.equal(hasRewards(pageStake({ claimable: [] })), false);
  });
});

describe("unstakeBlock", () => {
  test("says when unstaking opens, in UTC and in local time, while the lock-up runs", () => {
    const reason = unstakeBlock(factsOf({ stake: pageStake() }));
    const lead =
      "Unstaking opens when the lock-up ends, on " +
      "Sunday, 2026-08-30 12:00 UTC\u00a0· ";
    assert.ok(reason !== null && reason.startsWith(lead), String(reason));
    assert.match(
      reason.slice(lead.length),
      /^[A-Z][a-z]+day, \d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+\.$/,
    );
  });

  test("lets a stake be unstaked once its lock-up has ended", () => {
    const stake = pageStake({ unlocked: true });
    assert.equal(unstakeBlock(factsOf({ stake })), null);
  });

  test("lets a locked stake be unstaked while the pool's escape hatch is open", () => {
    const pool = poolWith({ escapeHatch: true });
    assert.equal(unstakeBlock(factsOf({ pool })), null);
  });

  test("says how many staking tokens are needed and how many the wallet holds", () => {
    const stake = pageStake({ unlocked: true });
    assert.equal(
      unstakeBlock(factsOf({ stake, wallet: holding("1499999999") })),
      "Unstaking returns 1,500 sGOFURS, and this wallet holds 1,499.999999 sGOFURS.",
    );
    assert.equal(
      unstakeBlock(factsOf({ stake, wallet: holding("0") })),
      "Unstaking returns 1,500 sGOFURS, and this wallet holds 0 sGOFURS.",
    );
  });

  test("asks for no more staking tokens than the stake minted", () => {
    const stake = pageStake({ unlocked: true });
    for (const amount of ["1500000000", "1500000001", "99000000000"]) {
      const facts = factsOf({ stake, wallet: holding(amount) });
      assert.equal(unstakeBlock(facts), null);
    }
  });

  test("asks for no staking tokens when the pool waives them", () => {
    const stake = pageStake({ unlocked: true });
    const pool = poolWith({ withdrawIgnoresStakeTokens: true });
    const facts = factsOf({ stake, pool, wallet: holding("0") });
    assert.equal(unstakeBlock(facts), null);
  });

  test("names the lock-up first when a locked stake lacks staking tokens too", () => {
    const reason = unstakeBlock(factsOf({ wallet: holding("0") }));
    assert.match(String(reason), /^Unstaking opens when the lock-up ends, on /);
  });

  test("still asks for the staking tokens while the escape hatch is open", () => {
    const pool = poolWith({ escapeHatch: true });
    assert.equal(
      unstakeBlock(factsOf({ pool, wallet: holding("500000") })),
      "Unstaking returns 1,500 sGOFURS, and this wallet holds 0.5 sGOFURS.",
    );
  });
});

describe("unstakeNote", () => {
  test("says nothing of a stake whose lock-up has ended", () => {
    const stake = pageStake({ unlocked: true });
    assert.equal(unstakeNote(factsOf({ stake })), null);
    const pool = poolWith({ escapeHatch: true });
    assert.equal(unstakeNote(factsOf({ stake, pool })), null);
  });

  test("says why a stake cannot be unstaked", () => {
    const facts = factsOf({ wallet: holding("0") });
    assert.equal(unstakeNote(facts), unstakeBlock(facts));
    assert.match(String(unstakeNote(facts)), /^Unstaking opens when /);
  });

  test("says that a locked stake can be unstaked while the pool's escape hatch is open", () => {
    const pool = poolWith({ escapeHatch: true });
    assert.equal(
      unstakeNote(factsOf({ pool })),
      "The pool's authority allows early withdrawals now, so this stake can " +
        "be unstaked before its lock-up ends.",
    );
  });
});

describe("lockupPassed", () => {
  test("goes from 0 at the deposit to 1 at the unlock, evenly", () => {
    const stake = pageStake();
    assert.equal(PAGE_UNLOCKS - PAGE_DEPOSITED, 90 * DAY);
    assert.equal(lockupPassed(stake, PAGE_DEPOSITED), 0);
    assert.equal(lockupPassed(stake, PAGE_DEPOSITED + 45 * DAY), 0.5);
    assert.equal(lockupPassed(stake, PAGE_DEPOSITED + 22.5 * DAY), 0.25);
    assert.equal(lockupPassed(stake, PAGE_UNLOCKS), 1);
  });

  test("stays at 1 after the unlock, and at 0 before the deposit", () => {
    const stake = pageStake();
    assert.equal(lockupPassed(stake, PAGE_UNLOCKS + 400 * DAY), 1);
    assert.equal(lockupPassed(stake, PAGE_DEPOSITED - DAY), 0);
  });

  test("is 1 for a lock-up that has no length", () => {
    const none = pageStake({ unlocksAt: PAGE_DEPOSITED, lockupSeconds: 0 });
    const backward = pageStake({ unlocksAt: PAGE_DEPOSITED - DAY });
    assert.equal(lockupPassed(none, PAGE_DEPOSITED - DAY), 1);
    assert.equal(lockupPassed(none, PAGE_DEPOSITED), 1);
    assert.equal(lockupPassed(backward, PAGE_DEPOSITED), 1);
  });
});

describe("walletWarnings", () => {
  test("warns of nothing when the wallet can pay, unstake and stake again", () => {
    assert.deepEqual(walletWarnings(POOL, pageWallet()), []);
  });

  test("warns a wallet that holds no SOL that every transaction needs some", () => {
    assert.deepEqual(walletWarnings(POOL, pageWallet({ lamports: "0" })), [
      "This wallet holds no SOL. Every transaction needs a little SOL for the network fee.",
    ]);
    assert.deepEqual(walletWarnings(POOL, pageWallet({ lamports: "1" })), []);
  });

  test("says how many staking tokens the wallet lacks to unstake all its stakes", () => {
    const wallet = pageWallet({ stakeTokensShort: "250000" });
    assert.deepEqual(walletWarnings(POOL, wallet), [
      "This wallet lacks 0.25 sGOFURS to unstake all its stakes. Unstaking returns the staking tokens a stake minted.",
    ]);
  });

  test("says nothing of staking tokens when the pool waives them", () => {
    const pool = poolWith({ withdrawIgnoresStakeTokens: true });
    const wallet = pageWallet({ stakeTokensShort: "250000" });
    assert.deepEqual(walletWarnings(pool, wallet), []);
  });

  test("says that no stake number is free, with how many the app looks up", () => {
    const wallet = pageWallet({ freeNonce: null, slotsLookedUp: 12 });
    assert.deepEqual(walletWarnings(POOL, wallet), [
      "This wallet has used all 12 stake numbers the app looks up, so it cannot make another stake here. Unstake one first.",
    ]);
  });

  test("takes stake number 1 as free: it is a number, and not the lack of one", () => {
    assert.deepEqual(walletWarnings(POOL, pageWallet({ freeNonce: 0 })), []);
  });

  test("gives every warning that applies: SOL first, then staking tokens, then stake numbers", () => {
    const wallet = pageWallet({
      lamports: "0",
      stakeTokensShort: "1",
      freeNonce: null,
    });
    const warnings = walletWarnings(POOL, wallet);
    assert.equal(warnings.length, 3);
    assert.match(warnings[0] ?? "", /^This wallet holds no SOL\./);
    assert.match(warnings[1] ?? "", /^This wallet lacks 0\.000001 sGOFURS /);
    assert.match(
      warnings[2] ?? "",
      /^This wallet has used all 8 stake numbers /,
    );
  });
});

/**
 * Tests of a wallet's stakes over time, as the page's timeline takes
 * them (`lib/staking/history-view.ts`): the open stakes, as their
 * receipts hold them, put together with the wallet's past, as its
 * transactions tell it.
 *
 * A past stake's weight and shares follow the pool's rule, as
 * `docs/blockchain-contract-info.md` gives it: a weight of 1 at 60
 * days, 2 at 1,095 days, a straight line between, and a longer lock-up
 * counted as 1,095 days.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import {
  historyViewOf,
  type HistoryParts,
} from "../lib/staking/history-view.ts";
import type { WeightRule } from "../lib/staking/math.ts";
import type { StakeView } from "../lib/staking/view-types.ts";
import type { PastStake } from "../lib/staking/wallet-history.ts";
import { dummyAddress } from "./helpers/addresses.ts";

/** Seconds in a day. */
const DAY = 86_400n;

/** The pool's rule: a weight of 1 at 60 days, 2 at 1,095 days. */
const RULE: WeightRule = {
  baseWeight: 1_000_000_000n,
  maxWeight: 2_000_000_000n,
  minDuration: 60n * DAY,
  maxDuration: 1_095n * DAY,
};

/** The wallet. */
const WALLET = dummyAddress(3);

/** The receipt address of the wallet's first stake number. */
const FIRST = dummyAddress(40);

/** The receipt address of its second. */
const SECOND = dummyAddress(41);

/** When the oldest stake of these tests was made: seconds since 1970. */
const MADE = 1_750_000_000n;

/**
 * A stake as its transactions tell it: 10 tokens of six decimals,
 * locked for 365 days, never paid and not unstaked.
 *
 * @param receipt - The stake's receipt.
 * @param depositedAt - When it was made: seconds since 1970.
 * @param changes - The fields a test sets itself.
 * @returns The stake.
 */
function pastStake(
  receipt: Address,
  depositedAt: bigint,
  changes: Partial<PastStake> = {},
): PastStake {
  return {
    nonce: receipt === FIRST ? 0 : 1,
    receipt,
    amount: 10_000_000n,
    lockupDuration: 365n * DAY,
    depositedAt,
    depositSignature: `made at ${depositedAt}`,
    endedAt: null,
    withdrawSignature: null,
    paid: [0n, 0n],
    claims: 0,
    ...changes,
  };
}

/**
 * An open stake as its receipt holds it: 10 tokens of six decimals,
 * locked for 365 days, with something to claim.
 *
 * @param receipt - The stake's receipt.
 * @param depositedAt - When it was made: seconds since 1970.
 * @returns The stake's view.
 */
function openStake(receipt: Address, depositedAt: bigint): StakeView {
  return {
    nonce: receipt === FIRST ? 0 : 1,
    receipt,
    amount: "10000000",
    shares: "12946859",
    weight: 1.29468599,
    lockupSeconds: Number(365n * DAY),
    depositedAt: Number(depositedAt) * 1_000,
    unlocksAt: Number(depositedAt + 365n * DAY) * 1_000,
    unlocked: false,
    stakeTokens: "1294685",
    poolShare: 0.01,
    claimable: ["5", "7"],
  };
}

/**
 * What a view is put together from.
 *
 * @param open - The wallet's open stakes.
 * @param past - Its past stakes.
 * @param whole - Whether its past was read whole.
 * @returns The parts, for a pool with two reward vaults.
 */
function parts(
  open: ReadonlyArray<StakeView>,
  past: ReadonlyArray<PastStake>,
  whole = true,
): HistoryParts {
  return {
    wallet: WALLET,
    chainTime: 1_800_000_000_000,
    rule: RULE,
    rewards: 2,
    open,
    past: { stakes: past, complete: whole, numbersRead: 5, kept: [] },
    readAt: 1_800_000_123_000,
  };
}

describe("historyViewOf", () => {
  test("an open stake's figures come from its receipt, and its past adds what it was paid", () => {
    const view = historyViewOf(
      parts(
        [openStake(FIRST, MADE)],
        [pastStake(FIRST, MADE, { paid: [1n, 2n], claims: 3 })],
      ),
    );
    assert.deepEqual(view, {
      wallet: WALLET,
      chainTime: 1_800_000_000_000,
      stakes: [
        {
          nonce: 0,
          receipt: FIRST,
          open: true,
          amount: "10000000",
          lockupSeconds: 31_536_000,
          depositedAt: 1_750_000_000_000,
          unlocksAt: 1_781_536_000_000,
          endedAt: null,
          weight: 1.29468599,
          shares: "12946859",
          paid: ["1", "2"],
          claimable: ["5", "7"],
          claims: 3,
          depositSignature: "made at 1750000000",
          withdrawSignature: null,
        },
      ],
      complete: true,
      numbersRead: 5,
      readAt: 1_800_000_123_000,
    });
  });

  test("a stake made and later unstaked is a past stake, with what it was paid and nothing left to claim", () => {
    /*- 10 tokens locked for 365 days weigh 1.29468599 by the pool's
        rule, which makes 12.946859 shares: the document's own row. */
    const view = historyViewOf(
      parts(
        [],
        [
          pastStake(FIRST, MADE, {
            endedAt: MADE + 400n * DAY,
            withdrawSignature: "unstaked",
            paid: [200_000n, 647_342_995n],
            claims: 2,
          }),
        ],
      ),
    );
    assert.deepEqual(view.stakes, [
      {
        nonce: 0,
        receipt: FIRST,
        open: false,
        amount: "10000000",
        lockupSeconds: 31_536_000,
        depositedAt: 1_750_000_000_000,
        unlocksAt: 1_781_536_000_000,
        endedAt: 1_784_560_000_000,
        weight: 1.29468599,
        shares: "12946859",
        paid: ["200000", "647342995"],
        claimable: ["0", "0"],
        claims: 2,
        depositSignature: "made at 1750000000",
        withdrawSignature: "unstaked",
      },
    ]);
    assert.equal(view.complete, true);
  });

  test("of two stakes one number has held, the unstaked one is past and the later one is open", () => {
    const again = MADE + 500n * DAY;
    const view = historyViewOf(
      parts(
        [openStake(FIRST, again)],
        [
          pastStake(FIRST, MADE, {
            endedAt: MADE + 400n * DAY,
            withdrawSignature: "unstaked",
          }),
          pastStake(FIRST, again, { paid: [0n, 9n], claims: 1 }),
        ],
      ),
    );
    assert.deepEqual(
      view.stakes.map((stake) => [
        stake.open,
        stake.depositSignature,
        stake.endedAt,
        stake.paid,
      ]),
      [
        [
          false,
          `made at ${MADE}`,
          Number(MADE + 400n * DAY) * 1_000,
          ["0", "0"],
        ],
        [true, `made at ${again}`, null, ["0", "9"]],
      ],
    );
    assert.equal(view.complete, true);
  });

  test("a past stake is the open one when their times are within a minute of each other", () => {
    for (const apart of [-60n, 60n]) {
      const view = historyViewOf(
        parts([openStake(FIRST, MADE)], [pastStake(FIRST, MADE + apart)]),
      );
      assert.equal(view.stakes.length, 1);
      assert.equal(view.stakes[0]?.open, true);
      /*- The receipt's own time is shown. */
      assert.equal(view.stakes[0]?.depositedAt, Number(MADE) * 1_000);
      assert.equal(view.complete, true);
    }
  });

  test("a past stake made at another moment than the receipt's is another stake", () => {
    const view = historyViewOf(
      parts([openStake(FIRST, MADE + 61n)], [pastStake(FIRST, MADE)]),
    );
    assert.deepEqual(
      view.stakes.map((stake) => [stake.open, stake.endedAt, stake.paid]),
      [
        [false, null, null],
        [true, null, null],
      ],
    );
    assert.equal(view.complete, false);
  });

  test("a past stake at another receipt is not the open one", () => {
    const view = historyViewOf(
      parts([openStake(SECOND, MADE)], [pastStake(FIRST, MADE)]),
    );
    assert.deepEqual(
      view.stakes.map((stake) => [stake.receipt, stake.open]),
      [
        [FIRST, false],
        [SECOND, true],
      ],
    );
    assert.equal(view.complete, false);
  });

  test("an open stake with no past is still shown, without what it was paid", () => {
    const view = historyViewOf(parts([openStake(FIRST, MADE)], []));
    const [stake] = view.stakes;
    assert.deepEqual(
      {
        open: stake?.open,
        amount: stake?.amount,
        claimable: stake?.claimable,
        paid: stake?.paid,
        claims: stake?.claims,
        depositSignature: stake?.depositSignature,
        withdrawSignature: stake?.withdrawSignature,
        endedAt: stake?.endedAt,
      },
      {
        open: true,
        amount: "10000000",
        claimable: ["5", "7"],
        paid: null,
        claims: null,
        depositSignature: null,
        withdrawSignature: null,
        endedAt: null,
      },
    );
    assert.equal(view.complete, false);
  });

  test("a past stake with no unstake and no receipt has ended, at a time not known", () => {
    const view = historyViewOf(parts([], [pastStake(FIRST, MADE)]));
    assert.deepEqual(
      view.stakes.map((stake) => [stake.open, stake.endedAt]),
      [[false, null]],
    );
    assert.equal(view.complete, false);
  });

  test("what such a stake was paid is not known, since its unstake paid it too", () => {
    const paid = pastStake(FIRST, MADE, { paid: [200_000n, 9n], claims: 2 });
    const [stake] = historyViewOf(parts([], [paid])).stakes;
    assert.equal(stake?.paid, null);
    assert.equal(stake?.claims, null);
    assert.deepEqual(stake?.claimable, ["0", "0"]);
    assert.equal(stake?.depositSignature, `made at ${MADE}`);
  });

  test("a past that was not read whole makes the view incomplete", () => {
    const view = historyViewOf(
      parts([openStake(FIRST, MADE)], [pastStake(FIRST, MADE)], false),
    );
    assert.equal(view.stakes.length, 1);
    assert.equal(view.complete, false);
  });

  test("a wallet with no stake at all has an empty, complete view", () => {
    const view = historyViewOf(parts([], []));
    assert.deepEqual(view.stakes, []);
    assert.equal(view.complete, true);
  });

  test("a lock-up longer than the pool's longest counts as the longest", () => {
    const [stake] = historyViewOf(
      parts(
        [],
        [
          pastStake(FIRST, MADE, {
            lockupDuration: 2_000n * DAY,
            endedAt: MADE + 1_100n * DAY,
          }),
        ],
      ),
    ).stakes;
    assert.equal(stake?.lockupSeconds, 94_608_000);
    assert.equal(stake?.unlocksAt, Number(MADE + 1_095n * DAY) * 1_000);
    assert.equal(stake?.weight, 2);
    assert.equal(stake?.shares, "20000000");
  });

  test("the shortest and the longest lock-up weigh 1 and 2", () => {
    const stakes = historyViewOf(
      parts(
        [],
        [
          pastStake(FIRST, MADE, {
            lockupDuration: 60n * DAY,
            endedAt: MADE + 70n * DAY,
          }),
          pastStake(SECOND, MADE + DAY, {
            lockupDuration: 1_095n * DAY,
            endedAt: MADE + 1_100n * DAY,
          }),
        ],
      ),
    ).stakes;
    assert.deepEqual(
      stakes.map((stake) => [stake.weight, stake.shares]),
      [
        [1, "10000000"],
        [2, "20000000"],
      ],
    );
  });

  test("a past stake the pool's rule does not allow has no weight and no shares", () => {
    const stakes = historyViewOf(
      parts(
        [],
        [
          pastStake(FIRST, MADE, {
            lockupDuration: 59n * DAY,
            endedAt: MADE + 60n * DAY,
          }),
          pastStake(SECOND, MADE + DAY, {
            amount: 0n,
            endedAt: MADE + 400n * DAY,
          }),
        ],
      ),
    ).stakes;
    assert.deepEqual(
      stakes.map((stake) => [stake.weight, stake.shares, stake.lockupSeconds]),
      [
        [null, null, 5_097_600],
        [null, null, 31_536_000],
      ],
    );
  });

  test("an ended stake has nothing to claim from each of the pool's reward vaults", () => {
    const view = historyViewOf({
      ...parts([], [pastStake(FIRST, MADE, { endedAt: MADE + DAY })]),
      rewards: 3,
    });
    assert.deepEqual(view.stakes[0]?.claimable, ["0", "0", "0"]);
  });

  test("the stakes stand oldest first, and those of one moment keep their order", () => {
    const view = historyViewOf(
      parts(
        [openStake(SECOND, MADE), openStake(FIRST, MADE - DAY)],
        [
          pastStake(FIRST, MADE + DAY, { endedAt: MADE + 2n * DAY }),
          pastStake(FIRST, MADE, { endedAt: MADE + DAY }),
        ],
      ),
    );
    assert.deepEqual(
      view.stakes.map((stake) => [
        stake.receipt,
        stake.open,
        stake.depositedAt,
      ]),
      [
        [FIRST, true, Number(MADE - DAY) * 1_000],
        [FIRST, false, Number(MADE) * 1_000],
        [SECOND, true, Number(MADE) * 1_000],
        [FIRST, false, Number(MADE + DAY) * 1_000],
      ],
    );
  });
});

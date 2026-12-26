/**
 * Tests of the stakes the timeline shows
 * (`timelineSpans` of `app/staking/ui/history-loader.ts`): the
 * wallet's past as it was read, brought up to date by the open stakes
 * of the latest read.
 *
 * The open stakes come with every read of the wallet. The past comes
 * later, and is read less often. So an open stake shows what it may
 * claim now, and a stake made since the past was read stands with
 * what it was paid not yet known. A stake the past has as open, and
 * the latest read no longer has, was unstaked since: it stands as
 * unstaked, and neither the time nor what it was paid is known, since
 * an unstake pays the stake's last rewards. A stake number is used
 * again once its stake is unstaked, and its receipt's address with it,
 * so one address may hold a stake of the past and an open one. A past
 * that was read no earlier than the open stakes has the later word on
 * them, and is shown as it is.
 *
 * The stakes are made up (`helpers/page-views.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { timelineSpans } from "../app/staking/ui/history-loader.ts";
import type { HistoryView, StakeSpanView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  PAGE_DEPOSITED,
  PAGE_UNLOCKS,
  pageSpan,
  pageStake,
} from "./helpers/page-views.ts";

/** How many milliseconds a day has. */
const DAY = 86_400_000;

/**
 * The chain's clock at the latest read of the open stakes: a day after
 * the past of these tests was read ({@link historyOf}).
 */
const LATER = PAGE_UNLOCKS + DAY;

/** A stake of the past: stake 1, unstaked, and paid 7 GOFURS. */
const PAST = pageSpan();

/**
 * A second stake, made 20 days after the first, as the latest read of
 * the wallet gives it: open, with something to claim.
 */
const SECOND = pageStake({
  nonce: 1,
  receipt: dummyAddress(21),
  amount: "250000000",
  shares: "500000000",
  weight: 2,
  lockupSeconds: 365 * 86_400,
  depositedAt: PAGE_DEPOSITED + 20 * DAY,
  unlocksAt: PAGE_DEPOSITED + 385 * DAY,
  claimable: ["9000", "420"],
});

/** The second stake as the past has it: read earlier, with less to claim. */
const SECOND_AS_READ = pageSpan({
  nonce: 1,
  receipt: SECOND.receipt,
  open: true,
  amount: SECOND.amount,
  lockupSeconds: SECOND.lockupSeconds,
  depositedAt: SECOND.depositedAt,
  unlocksAt: SECOND.unlocksAt,
  endedAt: null,
  weight: 2,
  shares: SECOND.shares,
  paid: ["3000", "0"],
  claimable: ["1000", "0"],
  claims: 1,
  depositSignature: "made-up-second-deposit",
  withdrawSignature: null,
});

/** The second stake as the timeline takes it before its past is read. */
const SECOND_UNREAD: StakeSpanView = {
  nonce: 1,
  receipt: SECOND.receipt,
  open: true,
  amount: "250000000",
  lockupSeconds: 365 * 86_400,
  depositedAt: SECOND.depositedAt,
  unlocksAt: SECOND.unlocksAt,
  endedAt: null,
  weight: 2,
  shares: "500000000",
  paid: null,
  claimable: ["9000", "420"],
  claims: null,
  depositSignature: null,
  withdrawSignature: null,
};

/**
 * Makes up a wallet's stakes over time.
 *
 * @param stakes - The stakes, as the past was read.
 * @returns The wallet's past.
 */
function historyOf(stakes: ReadonlyArray<StakeSpanView>): HistoryView {
  return {
    wallet: dummyAddress(30),
    chainTime: PAGE_UNLOCKS,
    stakes,
    complete: true,
    numbersRead: 2,
    readAt: PAGE_UNLOCKS,
  };
}

describe("timelineSpans", () => {
  test("shows nothing for a wallet with no stake, read or not", () => {
    assert.deepEqual(timelineSpans(null, [], LATER), []);
    assert.deepEqual(timelineSpans(historyOf([]), [], LATER), []);
  });

  test("shows the open stakes before the past is read, with what they were paid not yet known", () => {
    assert.deepEqual(timelineSpans(null, [SECOND], LATER), [SECOND_UNREAD]);
  });

  test("puts the stakes in the order they were made, the oldest first", () => {
    const first = pageStake();
    const spans = timelineSpans(null, [SECOND, first], LATER);
    assert.deepEqual(
      spans.map((span) => span.nonce),
      [0, 1],
    );
    assert.deepEqual(
      spans.map((span) => span.depositedAt),
      [PAGE_DEPOSITED, PAGE_DEPOSITED + 20 * DAY],
    );
  });

  test("shows the past as it was read when no stake is open", () => {
    assert.deepEqual(timelineSpans(historyOf([PAST]), [], LATER), [PAST]);
  });

  test("gives an open stake what it may claim now, and keeps what the past says it was paid", () => {
    const spans = timelineSpans(
      historyOf([PAST, SECOND_AS_READ]),
      [SECOND],
      LATER,
    );
    assert.deepEqual(spans, [
      PAST,
      { ...SECOND_AS_READ, claimable: ["9000", "420"] },
    ]);
  });

  test("adds a stake made since the past was read, in its place by the day it was made", () => {
    const later = pageSpan({
      nonce: 2,
      receipt: dummyAddress(22),
      depositedAt: PAGE_DEPOSITED + 40 * DAY,
      unlocksAt: PAGE_DEPOSITED + 130 * DAY,
      endedAt: PAGE_DEPOSITED + 131 * DAY,
    });
    const spans = timelineSpans(historyOf([PAST, later]), [SECOND], LATER);
    assert.deepEqual(spans, [PAST, SECOND_UNREAD, later]);
  });

  test("leaves a stake of the past as it was read, whatever is open at another address", () => {
    const [past] = timelineSpans(historyOf([PAST]), [SECOND], LATER);
    assert.deepEqual(past, PAST);
  });

  test("shows a stake the past has as open as unstaked, with the time and what it was paid not known, once the latest read no longer has it", () => {
    const spans = timelineSpans(historyOf([SECOND_AS_READ]), [], LATER);
    assert.deepEqual(spans, [
      {
        ...SECOND_AS_READ,
        open: false,
        endedAt: null,
        paid: null,
        claimable: ["0", "0"],
        claims: null,
      },
    ]);
  });

  test("keeps the transaction that made such a stake, and knows none that unstaked it", () => {
    const [ended] = timelineSpans(historyOf([SECOND_AS_READ]), [], LATER);
    assert.equal(ended?.depositSignature, "made-up-second-deposit");
    assert.equal(ended?.withdrawSignature, null);
  });

  test("shows both stakes of an address that held one stake after another", () => {
    const again = pageStake({
      depositedAt: PAGE_UNLOCKS + 30 * DAY,
      unlocksAt: PAGE_UNLOCKS + 120 * DAY,
      amount: "40000000",
      shares: "40000000",
      stakeTokens: "40000000",
      claimable: ["5", "0"],
    });
    const reopened = pageSpan({
      open: true,
      amount: "40000000",
      shares: "40000000",
      depositedAt: again.depositedAt,
      unlocksAt: again.unlocksAt,
      endedAt: null,
      paid: ["0", "0"],
      claims: 0,
      depositSignature: "made-up-second-deposit",
      withdrawSignature: null,
    });
    assert.equal(again.receipt, PAST.receipt);
    assert.deepEqual(
      timelineSpans(historyOf([PAST, reopened]), [again], LATER),
      [PAST, { ...reopened, claimable: ["5", "0"] }],
    );
  });

  test("adds a stake made at a past stake's address since the past was read", () => {
    const again = pageStake({
      depositedAt: PAGE_UNLOCKS + 30 * DAY,
      unlocksAt: PAGE_UNLOCKS + 120 * DAY,
      claimable: ["5", "0"],
    });
    assert.equal(again.receipt, PAST.receipt);
    const spans = timelineSpans(historyOf([PAST]), [again], LATER);
    assert.deepEqual(
      spans.map((span) => [span.depositedAt, span.open, span.paid]),
      [
        [PAST.depositedAt, false, ["7000000", "0"]],
        [again.depositedAt, true, null],
      ],
    );
  });

  test("takes an open stake made at another moment for another stake, though the address is the same", () => {
    const again = pageStake({
      nonce: 1,
      receipt: SECOND.receipt,
      depositedAt: SECOND.depositedAt + 200 * DAY,
      unlocksAt: SECOND.depositedAt + 290 * DAY,
      claimable: ["5", "0"],
    });
    const spans = timelineSpans(historyOf([SECOND_AS_READ]), [again], LATER);
    /*- The stake the past has is not the one its address holds now, so
        it was unstaked since. */
    assert.deepEqual(
      spans.map((span) => [
        span.depositedAt,
        span.open,
        span.claimable,
        span.paid,
      ]),
      [
        [SECOND.depositedAt, false, ["0", "0"], null],
        [again.depositedAt, true, ["5", "0"], null],
      ],
    );
  });

  test("shows a past that was read no earlier than the open stakes as it is: it has the later word", () => {
    /*- The past says the stake was unstaked. The open stakes were read
        before that, and still have it. */
    const stale = pageStake();
    assert.equal(stale.receipt, PAST.receipt);
    for (const at of [PAGE_UNLOCKS, PAGE_UNLOCKS - DAY]) {
      assert.deepEqual(timelineSpans(historyOf([PAST]), [stale], at), [PAST]);
      assert.deepEqual(
        timelineSpans(historyOf([PAST, SECOND_AS_READ]), [], at),
        [PAST, SECOND_AS_READ],
      );
    }
  });

  test("changes neither the past it was given nor the open stakes", () => {
    const later = pageSpan({
      nonce: 2,
      receipt: dummyAddress(22),
      depositedAt: PAGE_DEPOSITED + 40 * DAY,
    });
    const stakes = [later, PAST, SECOND_AS_READ];
    const open = [SECOND];
    const history = historyOf(stakes);
    const before = structuredClone({ history, open });
    timelineSpans(history, open, LATER);
    assert.deepEqual({ history, open }, before);
  });
});

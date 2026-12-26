/**
 * Tests of how one stake number's past is followed, of the order its
 * stakes are told in, and of the keeper of past transactions
 * (`lib/staking/wallet-history.ts`: `followStakeNumber`, `oldestFirst`,
 * `createTransactionKeeper`).
 *
 * A stake number is used again once its stake is unstaked, so one
 * receipt address tells of several stakes, one after another: a
 * deposit opens a stake, a claim pays it, a withdrawal pays it and
 * ends it. What a call paid is what left the pool's reward vaults
 * beneath it. Newer transactions are followed on from the stakes that
 * older ones told: the last of those goes on while it is open.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createTransactionKeeper,
  followStakeNumber,
  oldestFirst,
  type StakeNumber,
} from "../lib/staking/wallet-history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { fakeChain } from "./helpers/fake-chain.ts";
import {
  claimCall,
  depositCall,
  pastOf,
  transferFrom,
  withdrawCall,
  type PastAbout,
} from "./helpers/service-past.ts";

/** Seconds in a day. */
const DAY = 86_400n;

/** When the first stake of these tests was made: seconds since 1970. */
const MADE = 1_750_000_000n;

/** The accounts the calls of these tests name. */
const ABOUT: PastAbout = {
  program: dummyAddress(1),
  stakePool: dummyAddress(2),
  wallet: dummyAddress(3),
  receipt: dummyAddress(4),
};

/** The pool's first reward vault. */
const TOKEN_VAULT = dummyAddress(20);

/** The pool's second reward vault. */
const SOL_VAULT = dummyAddress(21);

/** The stake number whose past is followed: the wallet's third. */
const NUMBER: StakeNumber = {
  program: ABOUT.program,
  stakePool: ABOUT.stakePool,
  rewardVaults: [TOKEN_VAULT, SOL_VAULT],
  nonce: 2,
  receipt: ABOUT.receipt,
};

/** A stake of 25 tokens of six decimals, locked for 90 days. */
const TERMS = { nonce: 2, amount: 25_000_000n, lockupSeconds: 90n * DAY };

/** The stake {@link TERMS} make, as its deposit alone tells it. */
const OPENED = {
  nonce: 2,
  receipt: ABOUT.receipt,
  amount: 25_000_000n,
  lockupDuration: 90n * DAY,
  depositedAt: MADE,
  depositSignature: "made",
  endedAt: null,
  withdrawSignature: null,
  paid: [0n, 0n],
  claims: 0,
};

describe("followStakeNumber", () => {
  test("a stake made and later unstaked is told with all it was paid", () => {
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("claimed", MADE + 30n * DAY, [
          claimCall(ABOUT, [
            transferFrom(TOKEN_VAULT, 1_500n),
            transferFrom(SOL_VAULT, 2_000_000_000n),
          ]),
        ]),
        pastOf("unstaked", MADE + 100n * DAY, [
          withdrawCall(ABOUT, [
            transferFrom(TOKEN_VAULT, 500n),
            transferFrom(SOL_VAULT, 1_000_000_000n),
          ]),
        ]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, {
      stakes: [
        {
          ...OPENED,
          endedAt: MADE + 100n * DAY,
          withdrawSignature: "unstaked",
          paid: [2_000n, 3_000_000_000n],
          claims: 1,
        },
      ],
      whole: true,
    });
  });

  test("a stake that is still open has no end, and counts its claims", () => {
    const claim = claimCall(ABOUT, [transferFrom(SOL_VAULT, 7n)]);
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("first claim", MADE + DAY, [claim]),
        pastOf("second claim", MADE + 2n * DAY, [claim]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, {
      stakes: [{ ...OPENED, paid: [0n, 14n], claims: 2 }],
      whole: true,
    });
  });

  test("a number used again after an unstake holds a second stake", () => {
    const again = { nonce: 2, amount: 9_000_000n, lockupSeconds: 60n * DAY };
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("unstaked", MADE + 95n * DAY, [
          withdrawCall(ABOUT, [transferFrom(SOL_VAULT, 5n)]),
        ]),
        pastOf("made again", MADE + 200n * DAY, [depositCall(ABOUT, again)]),
        pastOf("claimed", MADE + 210n * DAY, [
          claimCall(ABOUT, [transferFrom(TOKEN_VAULT, 3n)]),
        ]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, {
      stakes: [
        {
          ...OPENED,
          endedAt: MADE + 95n * DAY,
          withdrawSignature: "unstaked",
          paid: [0n, 5n],
        },
        {
          ...OPENED,
          amount: 9_000_000n,
          lockupDuration: 60n * DAY,
          depositedAt: MADE + 200n * DAY,
          depositSignature: "made again",
          paid: [3n, 0n],
          claims: 1,
        },
      ],
      whole: true,
    });
  });

  test("only what left the pool's reward vaults counts as paid", () => {
    /*- A withdrawal also returns the stake from the stake vault, and a
        vault the pool no longer names may have paid too. Two transfers
        out of one reward vault are summed. */
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("unstaked", MADE + 95n * DAY, [
          withdrawCall(ABOUT, [
            transferFrom(dummyAddress(30), 25_000_000n),
            transferFrom(dummyAddress(31), 999n),
            transferFrom(TOKEN_VAULT, 40n),
            transferFrom(TOKEN_VAULT, 2n),
          ]),
        ]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed.stakes[0]?.paid, [42n, 0n]);
  });

  test("a claim and a withdrawal in one transaction both pay the stake", () => {
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("left", MADE + 95n * DAY, [
          claimCall(ABOUT, [transferFrom(SOL_VAULT, 10n)]),
          withdrawCall(ABOUT, [transferFrom(SOL_VAULT, 1n)]),
        ]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, {
      stakes: [
        {
          ...OPENED,
          endedAt: MADE + 95n * DAY,
          withdrawSignature: "left",
          paid: [0n, 11n],
          claims: 1,
        },
      ],
      whole: true,
    });
  });

  test("a failed transaction changed nothing, so it is passed over", () => {
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf(
          "refused",
          MADE + 10n * DAY,
          [withdrawCall(ABOUT, [transferFrom(SOL_VAULT, 5n)])],
          true,
        ),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, { stakes: [OPENED], whole: true });
  });

  test("calls of another program, another pool or another receipt are passed over", () => {
    const paying = [transferFrom(SOL_VAULT, 5n)];
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("elsewhere", MADE + DAY, [
          { ...withdrawCall(ABOUT, paying), program: dummyAddress(90) },
          withdrawCall({ ...ABOUT, stakePool: dummyAddress(91) }, paying),
          claimCall({ ...ABOUT, receipt: dummyAddress(92) }, paying),
        ]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, { stakes: [OPENED], whole: true });
  });

  test("a transaction with no time has no place on a timeline, and the past is not whole", () => {
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("timeless", null, [
          claimCall(ABOUT, [transferFrom(SOL_VAULT, 5n)]),
        ]),
      ],
      NUMBER,
    );
    assert.deepEqual(followed, { stakes: [OPENED], whole: false });
  });

  test("a deposit on a stake that is open shows that an unstake is missing", () => {
    const again = { nonce: 2, amount: 9_000_000n, lockupSeconds: 60n * DAY };
    const followed = followStakeNumber(
      [
        pastOf("made", MADE, [depositCall(ABOUT, TERMS)]),
        pastOf("made again", MADE + 200n * DAY, [depositCall(ABOUT, again)]),
      ],
      NUMBER,
    );
    assert.equal(followed.whole, false);
    assert.deepEqual(
      followed.stakes.map((stake) => [
        stake.depositSignature,
        stake.amount,
        stake.endedAt,
      ]),
      [
        ["made", 25_000_000n, null],
        ["made again", 9_000_000n, null],
      ],
    );
  });

  test("a claim or an unstake with no deposit before it tells of no stake", () => {
    const paying = [transferFrom(SOL_VAULT, 5n)];
    for (const call of [
      claimCall(ABOUT, paying),
      withdrawCall(ABOUT, paying),
    ]) {
      assert.deepEqual(
        followStakeNumber([pastOf("orphan", MADE, [call])], NUMBER),
        { stakes: [], whole: false },
      );
    }
  });

  test("a number never used tells of no stake, and its past is whole", () => {
    assert.deepEqual(followStakeNumber([], NUMBER), {
      stakes: [],
      whole: true,
    });
  });
});

describe("followStakeNumber: on from the stakes older transactions told", () => {
  /** The stake of {@link OPENED}, unstaked 95 days after it was made. */
  const ended = {
    ...OPENED,
    endedAt: MADE + 95n * DAY,
    withdrawSignature: "unstaked",
    paid: [0n, 5n],
  };

  /** What the number's second stake asks for. */
  const again = { nonce: 2, amount: 9_000_000n, lockupSeconds: 60n * DAY };

  /** The transaction that makes the number's second stake. */
  const madeAgain = pastOf("made again", MADE + 200n * DAY, [
    depositCall(ABOUT, again),
  ]);

  test("a claim and an unstake go on with the stake that was open", () => {
    const open = { ...OPENED, paid: [0n, 7n], claims: 1 };
    const followed = followStakeNumber(
      [
        pastOf("claimed again", MADE + 40n * DAY, [
          claimCall(ABOUT, [transferFrom(SOL_VAULT, 3n)]),
        ]),
        pastOf("unstaked", MADE + 100n * DAY, [
          withdrawCall(ABOUT, [
            transferFrom(TOKEN_VAULT, 2n),
            transferFrom(SOL_VAULT, 1n),
          ]),
        ]),
      ],
      NUMBER,
      [open],
    );
    assert.deepEqual(followed, {
      stakes: [
        {
          ...open,
          endedAt: MADE + 100n * DAY,
          withdrawSignature: "unstaked",
          paid: [2n, 11n],
          claims: 2,
        },
      ],
      whole: true,
    });
  });

  test("a stake that had ended stays as it was told, before the number's next stake", () => {
    assert.deepEqual(followStakeNumber([madeAgain], NUMBER, [ended]), {
      stakes: [
        ended,
        {
          ...OPENED,
          amount: 9_000_000n,
          lockupDuration: 60n * DAY,
          depositedAt: MADE + 200n * DAY,
          depositSignature: "made again",
        },
      ],
      whole: true,
    });
  });

  test("with no newer transaction, the stakes come back as they were told", () => {
    const open = {
      ...OPENED,
      depositedAt: MADE + 200n * DAY,
      depositSignature: "made again",
    };
    assert.deepEqual(followStakeNumber([], NUMBER, [ended, open]), {
      stakes: [ended, open],
      whole: true,
    });
    assert.deepEqual(followStakeNumber([], NUMBER, [ended]), {
      stakes: [ended],
      whole: true,
    });
  });

  test("a deposit on the stake that was open shows that an unstake is missing", () => {
    const followed = followStakeNumber([madeAgain], NUMBER, [OPENED]);
    assert.equal(followed.whole, false);
    assert.deepEqual(
      followed.stakes.map((stake) => [stake.depositSignature, stake.endedAt]),
      [
        ["made", null],
        ["made again", null],
      ],
    );
  });

  test("a claim when every stake told so far has ended pays no stake", () => {
    const stray = pastOf("stray", MADE + 100n * DAY, [
      claimCall(ABOUT, [transferFrom(SOL_VAULT, 5n)]),
    ]);
    assert.deepEqual(followStakeNumber([stray], NUMBER, [ended]), {
      stakes: [ended],
      whole: false,
    });
  });

  test("the stakes handed in are left as they were", () => {
    const before = [{ ...OPENED }];
    const claim = pastOf("claimed", MADE + DAY, [
      claimCall(ABOUT, [transferFrom(SOL_VAULT, 5n)]),
    ]);
    const followed = followStakeNumber([claim], NUMBER, before);
    assert.deepEqual(followed.stakes, [
      { ...OPENED, paid: [0n, 5n], claims: 1 },
    ]);
    assert.deepEqual(before, [OPENED]);
  });
});

describe("oldestFirst", () => {
  test("stakes stand by when each was made, and by number among those of one moment", () => {
    const late = { ...OPENED, nonce: 0, depositedAt: MADE + 3n * DAY };
    const twin = { ...OPENED, nonce: 4 };
    const first = { ...OPENED, nonce: 1 };
    const middle = { ...OPENED, nonce: 7, depositedAt: MADE + DAY };
    const stakes = [late, twin, first, middle];
    assert.deepEqual(oldestFirst(stakes), [first, twin, middle, late]);
    /*- The list handed in keeps its order. */
    assert.deepEqual(stakes, [late, twin, first, middle]);
  });

  test("no stake is ordered as no stake", () => {
    assert.deepEqual(oldestFirst([]), []);
  });
});

describe("createTransactionKeeper", () => {
  /**
   * How many past transactions the chain was asked for.
   *
   * @param asked - The name of each method called.
   * @returns The count.
   */
  const reads = (asked: ReadonlyArray<string>): number =>
    asked.filter((method) => method === "transaction").length;

  test("a past transaction is read from the chain once", async () => {
    const chain = fakeChain();
    const made = pastOf("made", MADE, [depositCall(ABOUT, TERMS)]);
    chain.transactions.set("made", made);
    const keeper = createTransactionKeeper(chain.client, 5);
    assert.deepEqual(await keeper.get("made"), made);
    assert.deepEqual(await keeper.get("made"), made);
    assert.equal(reads(chain.asked), 1);
  });

  test("a transaction the endpoint has no record of is asked for again", async () => {
    const chain = fakeChain();
    const keeper = createTransactionKeeper(chain.client, 5);
    assert.equal(await keeper.get("lost"), null);
    chain.transactions.set("lost", pastOf("lost", MADE, []));
    assert.equal((await keeper.get("lost"))?.signature, "lost");
    assert.equal(reads(chain.asked), 2);
  });

  test("a transaction whose time the endpoint does not know yet is asked for again", async () => {
    const chain = fakeChain();
    const known = pastOf("new", MADE, [depositCall(ABOUT, TERMS)]);
    chain.transactions.set("new", { ...known, blockTime: null });
    const keeper = createTransactionKeeper(chain.client, 5);
    assert.equal((await keeper.get("new"))?.blockTime, null);
    chain.transactions.set("new", known);
    assert.deepEqual(await keeper.get("new"), known);
    assert.deepEqual(await keeper.get("new"), known);
    assert.equal(reads(chain.asked), 2);
  });

  test("the transaction used longest ago is dropped when more are read than are kept", async () => {
    const chain = fakeChain();
    for (const name of ["a", "b", "c"]) {
      chain.transactions.set(name, pastOf(name, MADE, []));
    }
    const keeper = createTransactionKeeper(chain.client, 2);
    await keeper.get("a");
    await keeper.get("b");
    await keeper.get("a");
    await keeper.get("c");
    assert.equal(reads(chain.asked), 3);
    /*- `a` was used after `b`, so `b` was dropped to make room. */
    await keeper.get("a");
    await keeper.get("c");
    assert.equal(reads(chain.asked), 3);
    await keeper.get("b");
    assert.equal(reads(chain.asked), 4);
  });

  test("the read is given the signal that ends it early", async () => {
    const seen: Array<AbortSignal | undefined> = [];
    const keeper = createTransactionKeeper(
      {
        transaction: (_signature, signal) => {
          seen.push(signal);
          return Promise.resolve(null);
        },
      },
      5,
    );
    const stop = new AbortController();
    await keeper.get("any", stop.signal);
    assert.deepEqual(seen, [stop.signal]);
  });
});

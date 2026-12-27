/**
 * Tests of the three things a staker does: stake, claim a stake's
 * rewards, and unstake (`app/staking/ui/actions.ts`).
 *
 * Each is first put to the person in plain facts, with a warning where
 * one is due. Only when they choose to continue is the transaction
 * asked for. The facts are those of the page's latest read, and the
 * request names the wallet of that read. What becomes of it when the
 * person switches the wallet while the question is open is tested in
 * `page-tx-flow.test.ts`.
 *
 * The question, the read and the preparing are made up here. The pool,
 * the wallet and the stake are made up too (`helpers/page-views.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createActions,
  type ActionRead,
  type Actions,
} from "../app/staking/ui/actions.ts";
import type { Confirmation } from "../app/staking/ui/confirm.ts";
import { tokenMarks } from "../app/staking/ui/marks.ts";
import type { StakeRequest } from "../app/staking/ui/stake-form.ts";
import type { PreviewView, StakeView } from "../lib/staking/view-types.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  PAGE_UNLOCKS,
  pageInfo,
  pagePool,
  pageStake,
  pageWallet,
} from "./helpers/page-views.ts";

/** A year, in seconds. */
const YEAR = 365 * 86_400;

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

/** What the app says a stake of 1,000 GOFURS for a year would be. */
const PREVIEW: PreviewView = {
  amount: "1000000000",
  lockupSeconds: YEAR,
  weight: 1.29468599,
  shares: "1294685990",
  stakeTokens: "1294685990",
  unlocksAt: PAGE_UNLOCKS,
  stakeOfSupply: { share: 0.01, seaCreature: "Shrimp" },
  stakeOfPool: { share: 0.1, seaCreature: "Fish" },
  walletOfPool: null,
  walletOfPoolNow: null,
};

/** The stake the form hands over: 1,000 GOFURS for a year. */
const REQUEST: StakeRequest = {
  amount: 1_000_000_000n,
  lockupSeconds: YEAR,
  preview: PREVIEW,
};

/** A stake that may claim 7 GOFURS and 420 lamports. */
const EARNING = pageStake({ unlocked: true, claimable: ["7000000", "420"] });

/** What a test sets. */
interface Setting {
  /** The page's latest read; `null` for none. */
  readonly read?: ActionRead | null;
  /** Whether wrapped SOL is to arrive as SOL. */
  readonly unwrap?: boolean;
  /** What the person answers the question. */
  readonly goes?: boolean;
}

/** What came of an action. */
interface Outcome {
  /** What the person was asked, in order. */
  readonly asked: ReadonlyArray<Confirmation>;
  /** What was asked of the app: the path, and what was sent. */
  readonly prepared: ReadonlyArray<readonly [string, unknown]>;
}

/**
 * Runs an action, and notes what came of it.
 *
 * @param setting - The read, the option and the person's answer.
 * @param work - Takes the action.
 * @returns What the person was asked, and what was asked of the app.
 */
async function acting(
  setting: Setting,
  work: (actions: Actions) => void,
): Promise<Outcome> {
  const asked: Array<Confirmation> = [];
  const prepared: Array<readonly [string, unknown]> = [];
  const read: ActionRead = { pool: pagePool(), wallet: pageWallet() };
  work(
    createActions({
      info: pageInfo(),
      confirm: async (what) => {
        asked.push(what);
        return setting.goes ?? true;
      },
      read: () => (setting.read === undefined ? read : setting.read),
      unwrap: () => setting.unwrap ?? false,
      prepare: async (path, body) => {
        prepared.push([path, body]);
      },
    }),
  );
  await settleAll();
  return { asked, prepared };
}

/**
 * Writes the facts of the one question a person was asked, as they
 * read them.
 *
 * @param outcome - What came of the action.
 * @returns Each fact's label and its value.
 */
function factsIn({ asked }: Outcome): Array<[string, string]> {
  assert.equal(asked.length, 1);
  const marks = tokenMarks("$gofurs");
  marks.setPool(pagePool());
  return (asked[0]?.facts ?? []).map(({ label, value }) => [
    label,
    marks.text(...value),
  ]);
}

/**
 * Makes the page's read of a pool that has one of its switches on.
 *
 * @param flag - The switch.
 * @returns The read.
 */
function readWith(
  flag: "escapeHatch" | "withdrawIgnoresStakeTokens",
): ActionRead {
  const pool = pagePool();
  return {
    pool: { ...pool, flags: { ...pool.flags, [flag]: true } },
    wallet: pageWallet(),
  };
}

describe("staking", () => {
  test("puts the amount, the lock-up and what the app says of the stake to the person", async () => {
    const outcome = await acting({}, (actions) => {
      actions.stake(REQUEST);
    });
    const facts = factsIn(outcome);
    assert.deepEqual(
      facts.filter(([label]) => label !== "Unlocks About"),
      [
        ["You Stake", `$gofurs${TIED}1,000`],
        ["Lock-up", "365 days"],
        ["Weight", "×1.2947"],
        ["Staking Tokens", `1,294.68599${TIED}$sGOFURS`],
        ["It Becomes", "stake 2 of this wallet"],
      ],
    );
    const unlocks = facts.find(([label]) => label === "Unlocks About");
    assert.match(
      unlocks?.[1] ?? "",
      /^Sunday, 2026-08-30 12:00 UTC\u00a0· [A-Z][a-z]+day, 2026-08-/,
    );
    const [question] = outcome.asked;
    assert.equal(question?.title, "Confirm Your Stake");
    assert.deepEqual(
      question.facts.find(({ label }) => label === "Staking Tokens")?.notes,
      [
        "Keep these: They are the Liquid Staking Token for $gofurs, and you need them to unstake.",
        "They are not a Staking Reward.",
      ],
    );
    assert.match(
      question?.warning ?? "",
      /cannot be taken out before its lock-up ends/,
    );
  });

  test("asks the app for that stake, for the wallet of the latest read, once the person goes on", async () => {
    const { prepared } = await acting({}, (actions) => {
      actions.stake(REQUEST);
    });
    assert.deepEqual(prepared, [
      [
        "/api/stake",
        {
          wallet: pageWallet().address,
          amount: "1000000000",
          lockupSeconds: YEAR,
          nonce: 1,
        },
      ],
    ]);
  });

  test("writes as missing what the app has not said of the stake", async () => {
    const outcome = await acting({}, (actions) => {
      actions.stake({ ...REQUEST, preview: null });
    });
    const missing = factsIn(outcome).filter(([, value]) => value === "---");
    assert.deepEqual(
      missing.map(([label]) => label),
      ["Unlocks About", "Weight", "Staking Tokens"],
    );
  });

  test("asks nothing with no wallet read, or with no stake number free", async () => {
    const full = { pool: pagePool(), wallet: pageWallet({ freeNonce: null }) };
    for (const read of [null, full]) {
      const outcome = await acting({ read }, (actions) => {
        actions.stake(REQUEST);
      });
      assert.deepEqual(outcome, { asked: [], prepared: [] });
    }
  });
});

describe("claiming", () => {
  test("puts the rewards to the person, with no warning", async () => {
    const outcome = await acting({}, (actions) => {
      actions.claim(EARNING);
    });
    assert.deepEqual(factsIn(outcome), [
      ["You Claim", `$gofurs${TIED}7\u00a0· 0.00000042${TIED}SOL`],
    ]);
    const [question] = outcome.asked;
    assert.equal(question?.title, "Claim the Rewards of Stake 1");
    assert.equal(question.warning, null);
  });

  test("asks the app for the claim of that stake", async () => {
    const { prepared } = await acting({ unwrap: true }, (actions) => {
      actions.claim({ ...EARNING, nonce: 4 });
    });
    assert.deepEqual(prepared, [
      ["/api/claim", { wallet: pageWallet().address, nonce: 4, unwrap: true }],
    ]);
  });

  test("says that wrapped SOL arrives as SOL, only when it does", async () => {
    const saidFor = async (
      stake: StakeView,
      unwrap: boolean,
    ): Promise<boolean> => {
      const outcome = await acting({ unwrap }, (actions) => {
        actions.claim(stake);
      });
      return factsIn(outcome).some(([label]) => label === "Wrapped SOL");
    };
    assert.equal(await saidFor(EARNING, true), true);
    assert.equal(await saidFor(EARNING, false), false);
    /*- No SOL to claim, so none arrives. */
    const tokenOnly = pageStake({ claimable: ["7000000", "0"] });
    assert.equal(await saidFor(tokenOnly, true), false);
  });
});

describe("unstaking", () => {
  test("puts what returns, what is paid and what is given back to the person, and warns that it ends the stake", async () => {
    const outcome = await acting({}, (actions) => {
      actions.unstake(EARNING);
    });
    assert.deepEqual(factsIn(outcome), [
      ["You Receive Back", `$gofurs${TIED}1,500`],
      ["Rewards Paid With It", `$gofurs${TIED}7\u00a0· 0.00000042${TIED}SOL`],
      ["You Return", `1,500${TIED}$sGOFURS`],
    ]);
    const [question] = outcome.asked;
    assert.equal(question?.title, "Unstake Stake 1");
    assert.equal(
      question.warning,
      "Unstaking ends this stake: it earns no further rewards.",
    );
  });

  test("says that a stake with no reward is paid nothing", async () => {
    const outcome = await acting({}, (actions) => {
      actions.unstake(pageStake({ unlocked: true }));
    });
    assert.deepEqual(factsIn(outcome)[1], ["Rewards Paid With It", "Nothing"]);
  });

  test("says that nothing is given back while the pool waives the staking tokens", async () => {
    const read = readWith("withdrawIgnoresStakeTokens");
    const outcome = await acting({ read }, (actions) => {
      actions.unstake(EARNING);
    });
    assert.deepEqual(factsIn(outcome)[2], ["You Return", "Nothing"]);
  });

  test("warns that the lock-up still runs, when the pool lets a stake out early", async () => {
    const read = readWith("escapeHatch");
    const warningFor = async (stake: StakeView): Promise<string> => {
      const { asked } = await acting({ read }, (actions) => {
        actions.unstake(stake);
      });
      return asked[0]?.warning ?? "";
    };
    const early = /^This stake's lock-up has not ended\./;
    assert.match(await warningFor(pageStake()), early);
    /*- One whose lock-up has ended is not called early. */
    assert.doesNotMatch(await warningFor(EARNING), early);
  });

  test("asks the app for the unstake of that stake", async () => {
    const { prepared } = await acting({}, (actions) => {
      actions.unstake(EARNING);
    });
    assert.deepEqual(prepared, [
      [
        "/api/unstake",
        { wallet: pageWallet().address, nonce: 0, unwrap: false },
      ],
    ]);
  });
});

describe("every action", () => {
  /** Each action, taken on what it needs. */
  const TAKEN: ReadonlyArray<readonly [string, (actions: Actions) => void]> = [
    ["stake", (actions): void => actions.stake(REQUEST)],
    ["claim", (actions): void => actions.claim(EARNING)],
    ["unstake", (actions): void => actions.unstake(EARNING)],
  ];

  for (const [name, take] of TAKEN) {
    test(`asks the app for nothing when the person goes back: ${name}`, async () => {
      const { asked, prepared } = await acting({ goes: false }, take);
      assert.equal(asked.length, 1);
      assert.deepEqual(prepared, []);
    });

    test(`asks nothing while no wallet is read: ${name}`, async () => {
      const outcome = await acting({ read: null }, take);
      assert.deepEqual(outcome, { asked: [], prepared: [] });
    });
  }
});

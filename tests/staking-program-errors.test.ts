/**
 * Tests for what a person is told when the chain refuses a transaction
 * (`lib/staking/program-errors.ts` and `lib/staking/explain.ts`).
 *
 * The chain reports a refusal as a program's own code, or by a name of
 * its own. A code means something only together with the program that
 * raised it. Each code below is named in a comment as its program
 * names it: the staking program's error list starts at 6000, and the
 * token program's and the system program's start at 0. Every sentence
 * must end with the chain's code or name, so that it can be looked up.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { failureExplainer } from "../lib/staking/explain.ts";
import {
  explainFailure,
  failureOf,
  raisedBy,
  type ChainFailure,
  type KnownPrograms,
} from "../lib/staking/program-errors.ts";
import { dummyAddress } from "./helpers/addresses.ts";

/** The three programs whose codes are explained, at made-up addresses. */
const KNOWN: KnownPrograms = {
  staking: dummyAddress(41),
  token: dummyAddress(71),
  system: dummyAddress(72),
};

/** A program the app explains no code of. */
const OTHER_PROGRAM = dummyAddress(77);

/** What is said of a failure the app cannot explain. */
const UNEXPLAINED = "The network refused the transaction. Nothing was changed.";

/**
 * A failure with a program's own code, in a transaction's third
 * instruction.
 *
 * @param code - The code.
 * @returns The failure.
 */
function coded(code: number): ChainFailure {
  return { instruction: 2, code, kind: "Custom" };
}

/**
 * A failure the chain names itself.
 *
 * @param kind - The chain's name for it.
 * @returns The failure.
 */
function named(kind: string): ChainFailure {
  return { instruction: null, code: null, kind };
}

describe("the staking program's errors", () => {
  /** Each code a staker can meet, with what the person is told. */
  const sentences: ReadonlyArray<readonly [number, string]> = [
    /*- InvalidAuthority */
    [
      6000,
      "The staking program refused one of the accounts: it does not " +
        "belong to this wallet or this stake pool.",
    ],
    /*- InvalidStakePoolVault */
    [6002, "The stake pool's vault did not match the stake pool."],
    /*- InvalidRewardPoolVault */
    [
      6003,
      "A reward vault did not match the stake pool. The pool's reward " +
        "vaults may have changed; refresh and try again.",
    ],
    /*- InvalidRewardPoolVaultIndex */
    [
      6004,
      "The transaction named too few reward vaults. The pool's reward " +
        "vaults may have changed; refresh and try again.",
    ],
    /*- InvalidOwner */
    [6005, "This stake belongs to another wallet."],
    /*- InvalidStakePool */
    [6006, "This stake belongs to another stake pool."],
    /*- PrecisionMath */
    [6007, "The staking program could not do the arithmetic for this stake."],
    /*- InvalidStakeMint */
    [6008, "The staking token did not match the stake pool."],
    /*- StakeStillLocked */
    [
      6009,
      "This stake is still locked. It can be unstaked once its lock-up " +
        "has ended.",
    ],
    /*- DurationTooShort */
    [
      6012,
      "The lock-up is shorter than the shortest the stake pool allows. " +
        "Choose a longer one.",
    ],
    /*- DepositsDisabled */
    [
      6013,
      "The stake pool is not taking new stakes: its administrator has " +
        "switched deposits off.",
    ],
  ];

  for (const [code, sentence] of sentences) {
    test(`code ${code} is explained, and the code is given`, () => {
      assert.equal(
        explainFailure(coded(code), KNOWN.staking, KNOWN),
        `${sentence} (program error ${code})`,
      );
    });
  }

  test("a code only the pool's administrator can meet is still answered gently", () => {
    /*- RewardPoolIndexOccupied, InvalidStakePoolDuration and
        InvalidStakePoolWeight: raised by instructions a staker never
        sends. */
    for (const code of [6001, 6010, 6011]) {
      assert.equal(
        explainFailure(coded(code), KNOWN.staking, KNOWN),
        `${UNEXPLAINED} (program error ${code})`,
      );
    }
  });

  test("a code the program does not have is answered gently", () => {
    for (const code of [0, 1, 5999, 6014, 4_294_967_295]) {
      assert.equal(
        explainFailure(coded(code), KNOWN.staking, KNOWN),
        `${UNEXPLAINED} (program error ${code})`,
      );
    }
  });
});

describe("the token program's and the system program's errors", () => {
  test("each of the token program's codes is explained", () => {
    const sentences: ReadonlyArray<readonly [number, string]> = [
      /*- NotRentExempt */
      [0, "The wallet's balance is too small to keep a token account open."],
      /*- InsufficientFunds */
      [
        1,
        "The wallet does not hold enough tokens for this. Check the " +
          "balances above and try again.",
      ],
      /*- MintMismatch */
      [3, "A token account did not match its token."],
      /*- OwnerMismatch */
      [4, "A token account belongs to another wallet."],
      /*- AccountFrozen */
      [17, "A token account is frozen, so its tokens cannot move."],
    ];
    for (const [code, sentence] of sentences) {
      assert.equal(
        explainFailure(coded(code), KNOWN.token, KNOWN),
        `${sentence} (program error ${code})`,
      );
    }
  });

  test("each of the system program's codes is explained", () => {
    const sentences: ReadonlyArray<readonly [number, string]> = [
      /*- AccountAlreadyInUse: the receipt's address holds an account. */
      [
        0,
        "That stake number is already in use for this wallet. Refresh, " +
          "then try again.",
      ],
      /*- ResultWithNegativeLamports */
      [
        1,
        "The wallet does not hold enough SOL to pay for this. A new stake " +
          "needs a little SOL for its account, which returns on unstaking.",
      ],
    ];
    for (const [code, sentence] of sentences) {
      assert.equal(
        explainFailure(coded(code), KNOWN.system, KNOWN),
        `${sentence} (program error ${code})`,
      );
    }
  });

  test("a code neither program explains is answered gently", () => {
    assert.equal(
      explainFailure(coded(2), KNOWN.token, KNOWN),
      `${UNEXPLAINED} (program error 2)`,
    );
    assert.equal(
      explainFailure(coded(6009), KNOWN.token, KNOWN),
      `${UNEXPLAINED} (program error 6009)`,
    );
    assert.equal(
      explainFailure(coded(2), KNOWN.system, KNOWN),
      `${UNEXPLAINED} (program error 2)`,
    );
  });
});

describe("a code and the program that raised it", () => {
  test("the same code means another thing from another program", () => {
    const fromToken = explainFailure(coded(1), KNOWN.token, KNOWN);
    const fromSystem = explainFailure(coded(1), KNOWN.system, KNOWN);
    const fromStaking = explainFailure(coded(1), KNOWN.staking, KNOWN);
    assert.match(fromToken, /^The wallet does not hold enough tokens/);
    assert.match(fromSystem, /^The wallet does not hold enough SOL/);
    assert.equal(fromStaking, `${UNEXPLAINED} (program error 1)`);
  });

  test("another program's code is never read as the staking program's", () => {
    for (const code of [6000, 6009, 6013, 0, 1]) {
      assert.equal(
        explainFailure(coded(code), OTHER_PROGRAM, KNOWN),
        `${UNEXPLAINED} (program error ${code})`,
      );
    }
  });

  test("a code from a program that is not known is answered gently", () => {
    assert.equal(
      explainFailure(coded(6009), null, KNOWN),
      `${UNEXPLAINED} (program error 6009)`,
    );
  });
});

describe("the chain's own failures", () => {
  /** Each failure the chain names, with what the person is told. */
  const sentences: ReadonlyArray<readonly [string, string]> = [
    [
      "InsufficientFundsForFee",
      "The wallet does not hold enough SOL to pay the network fee.",
    ],
    [
      "InsufficientFundsForRent",
      "The wallet does not hold enough SOL: an account in this " +
        "transaction would be left below the least it must hold.",
    ],
    [
      "AccountNotFound",
      "The wallet has no SOL, so it cannot pay the network fee.",
    ],
    [
      "BlockhashNotFound",
      "The transaction was too old by the time the network saw it. " +
        "Nothing was changed; try again.",
    ],
    ["AlreadyProcessed", "The network has this transaction already."],
    [
      "ComputationalBudgetExceeded",
      "The transaction needed more computing than it had allowed for. " +
        "Nothing was changed; try again.",
    ],
    [
      "ProgramFailedToComplete",
      "The transaction needed more computing than it had allowed for. " +
        "Nothing was changed; try again.",
    ],
  ];

  for (const [kind, sentence] of sentences) {
    test(`${kind} is explained, and the name is given`, () => {
      assert.equal(
        explainFailure(named(kind), null, KNOWN),
        `${sentence} (${kind})`,
      );
    });
  }

  test("a named failure reads the same whichever program it was in", () => {
    const failure: ChainFailure = {
      instruction: 1,
      code: null,
      kind: "ComputationalBudgetExceeded",
    };
    const told = explainFailure(failure, null, KNOWN);
    for (const program of [KNOWN.staking, KNOWN.token, OTHER_PROGRAM]) {
      assert.equal(explainFailure(failure, program, KNOWN), told);
    }
  });

  test("a failure the app does not know is answered gently, with its name", () => {
    for (const kind of ["InvalidAccountData", "SomethingNew", "unknown"]) {
      assert.equal(
        explainFailure(named(kind), KNOWN.staking, KNOWN),
        `${UNEXPLAINED} (${kind})`,
      );
    }
  });
});

describe("a failure, read from the chain's record of it", () => {
  test("a failure of the whole transaction is the chain's name for it", () => {
    assert.deepEqual(failureOf("BlockhashNotFound"), {
      instruction: null,
      code: null,
      kind: "BlockhashNotFound",
    });
  });

  test("an instruction's own error gives its place and its code", () => {
    assert.deepEqual(failureOf({ InstructionError: [2, { Custom: 6009 }] }), {
      instruction: 2,
      code: 6009,
      kind: "Custom",
    });
    assert.deepEqual(failureOf({ InstructionError: [0, { Custom: 0 }] }), {
      instruction: 0,
      code: 0,
      kind: "Custom",
    });
  });

  test("numbers that arrive as big integers are read the same", () => {
    assert.deepEqual(failureOf({ InstructionError: [2n, { Custom: 6009n }] }), {
      instruction: 2,
      code: 6009,
      kind: "Custom",
    });
  });

  test("an error the chain raised for an instruction gives its place and its name", () => {
    assert.deepEqual(
      failureOf({ InstructionError: [0, "InvalidAccountData"] }),
      {
        instruction: 0,
        code: null,
        kind: "InvalidAccountData",
      },
    );
  });

  test("a failure with details of its own is known by its name", () => {
    assert.deepEqual(
      failureOf({ InsufficientFundsForRent: { account_index: 3 } }),
      { instruction: null, code: null, kind: "InsufficientFundsForRent" },
    );
    assert.deepEqual(failureOf({ DuplicateInstruction: 1 }), {
      instruction: null,
      code: null,
      kind: "DuplicateInstruction",
    });
  });

  test("a record that is no failure the chain writes is unknown, not an error", () => {
    const unknown = { instruction: null, code: null, kind: "unknown" };
    for (const record of [null, undefined, 42, true, {}, []]) {
      assert.deepEqual(failureOf(record), unknown);
    }
  });

  test("an instruction error in a shape of its own keeps what can be read", () => {
    assert.deepEqual(failureOf({ InstructionError: "odd" }), {
      instruction: null,
      code: null,
      kind: "InstructionError",
    });
    assert.deepEqual(
      failureOf({ InstructionError: [1, { BorshIoError: "x" }] }),
      { instruction: 1, code: null, kind: "unknown" },
    );
    assert.deepEqual(failureOf({ InstructionError: [1, null] }), {
      instruction: 1,
      code: null,
      kind: "unknown",
    });
    assert.deepEqual(failureOf({ InstructionError: [] }), {
      instruction: null,
      code: null,
      kind: "unknown",
    });
    assert.deepEqual(
      failureOf({ InstructionError: ["2", { Custom: "6009" }] }),
      {
        instruction: null,
        code: null,
        kind: "Custom",
      },
    );
  });

  test("read and explained, the chain's record becomes the person's sentence", () => {
    assert.equal(
      explainFailure(
        failureOf({ InstructionError: [2, { Custom: 6009 }] }),
        KNOWN.staking,
        KNOWN,
      ),
      "This stake is still locked. It can be unstaked once its lock-up " +
        "has ended. (program error 6009)",
    );
    assert.equal(
      explainFailure(failureOf("InsufficientFundsForFee"), null, KNOWN),
      "The wallet does not hold enough SOL to pay the network fee. " +
        "(InsufficientFundsForFee)",
    );
    assert.equal(
      explainFailure(
        failureOf({ InsufficientFundsForRent: { account_index: 3 } }),
        null,
        KNOWN,
      ),
      "The wallet does not hold enough SOL: an account in this transaction " +
        "would be left below the least it must hold. (InsufficientFundsForRent)",
    );
    assert.equal(
      explainFailure(failureOf({ weird: true }), KNOWN.staking, KNOWN),
      `${UNEXPLAINED} (weird)`,
    );
    assert.equal(
      explainFailure(failureOf(null), null, KNOWN),
      `${UNEXPLAINED} (unknown)`,
    );
  });
});

describe("the program that raised a failure, read from the run's log", () => {
  /** The log of a stake that failed in the system program's transfer. */
  const INNER: ReadonlyArray<string> = [
    `Program ${KNOWN.staking} invoke [1]`,
    "Program log: Instruction: Deposit",
    `Program ${KNOWN.system} invoke [2]`,
    "Transfer: insufficient lamports 1000, need 3006720",
    `Program ${KNOWN.system} failed: custom program error: 0x1`,
    `Program ${KNOWN.staking} consumed 12345 of 200000 compute units`,
    `Program ${KNOWN.staking} failed: custom program error: 0x1`,
  ];

  test("is the program that failed first: the one an instruction called", () => {
    assert.equal(raisedBy(INNER), KNOWN.system);
  });

  test("is the instruction's own program when it raised the error itself", () => {
    assert.equal(
      raisedBy([
        `Program ${KNOWN.staking} invoke [1]`,
        "Program log: AnchorError occurred. Error Code: StakeStillLocked.",
        `Program ${KNOWN.staking} failed: custom program error: 0x1779`,
      ]),
      KNOWN.staking,
    );
  });

  test("is unknown when the log names no failed program", () => {
    assert.equal(raisedBy([]), null);
    assert.equal(
      raisedBy([
        `Program ${KNOWN.staking} invoke [1]`,
        `Program ${KNOWN.staking} success`,
        "Log truncated",
      ]),
      null,
    );
  });

  test("is not read from a line a program wrote itself", () => {
    /*- A program's own lines open with `Program log:`, so none can
        pass for the chain's word that a program failed. */
    assert.equal(
      raisedBy([`Program log: Program ${KNOWN.token} failed: custom`]),
      null,
    );
  });

  test("gives the sentence of the program that raised the code, not of the one that called it", () => {
    /*- Code 1 is the system program's "not enough SOL", and the token
        program's "not enough tokens". Under the staking instruction it
        would be explained as neither. */
    const failure = failureOf({ InstructionError: [2, { Custom: 1 }] });
    assert.equal(
      explainFailure(failure, raisedBy(INNER), KNOWN),
      "The wallet does not hold enough SOL to pay for this. A new stake " +
        "needs a little SOL for its account, which returns on unstaking. " +
        "(program error 1)",
    );
    assert.equal(
      explainFailure(failure, KNOWN.staking, KNOWN),
      `${UNEXPLAINED} (program error 1)`,
    );
  });
});

describe("the explainer built for one staking program", () => {
  /** A made-up staking program, not the shipped one. */
  const staking = dummyAddress(41);

  test("it reads the staking program's codes as that program's", () => {
    const explain = failureExplainer(staking);
    assert.equal(
      explain(coded(6013), staking),
      "The stake pool is not taking new stakes: its administrator has " +
        "switched deposits off. (program error 6013)",
    );
  });

  test("it knows the token program and the system program by their addresses", () => {
    const explain = failureExplainer(staking);
    assert.equal(
      explain(coded(17), TOKEN_PROGRAM_ADDRESS),
      "A token account is frozen, so its tokens cannot move. " +
        "(program error 17)",
    );
    assert.equal(
      explain(coded(0), SYSTEM_PROGRAM_ADDRESS),
      "That stake number is already in use for this wallet. Refresh, " +
        "then try again. (program error 0)",
    );
  });

  test("another staking program's codes are not explained as this one's", () => {
    const explain = failureExplainer(staking);
    assert.equal(
      explain(coded(6009), dummyAddress(42)),
      `${UNEXPLAINED} (program error 6009)`,
    );
    assert.equal(
      explain(coded(6009), null),
      `${UNEXPLAINED} (program error 6009)`,
    );
    /*- Built for the other program, the same code is explained. */
    assert.match(
      failureExplainer(dummyAddress(42))(coded(6009), dummyAddress(42)),
      /^This stake is still locked\./,
    );
  });

  test("it explains the chain's own failures too", () => {
    assert.equal(
      failureExplainer(staking)(named("AlreadyProcessed"), null),
      "The network has this transaction already. (AlreadyProcessed)",
    );
  });
});

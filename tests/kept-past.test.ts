/**
 * Tests of what the page's browser keeps of the chain's past
 * (`lib/staking/kept-past.ts`): how the final part of the pool's past
 * and of a wallet's is written to keep, and how each is read back.
 *
 * The rules, as the module gives them:
 *
 * - Only what was worked out is kept: a count for each day, and each
 *   stake. Nothing that can be worked out again is kept, such as a
 *   receipt's address.
 * - What is kept is plain JSON: an amount is digits, and a fact the
 *   chain did not say is left out. `null` reads as left out.
 * - A kept past says what it is of: the network, the stake pool, and
 *   for a wallet the pool's reward vaults. One that is of anything
 *   else, or that does not hold together, is not used.
 *
 * The pasts are the made-up ones of `helpers/kept-samples.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { receiptAddress } from "../lib/staking/addresses.ts";
import {
  keptPoolOf,
  keptWalletOf,
  poolPastOf,
  sameList,
  walletKeptOf,
  type KeptNumber,
  type KeptStake,
  type KeptWallet,
  type KeptWalletOf,
} from "../lib/staking/kept-past.ts";
import { keptChecker } from "../lib/staking/kept-schema.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  SAMPLE_READ_AT,
  dummySignature,
  sampleOf,
  samplePoolPast,
  sampleWalletKept,
  sampleWalletOf,
  storedPool,
  storedWallet,
} from "./helpers/kept-samples.ts";
import { model } from "./helpers/staking-model.ts";

/**
 * Picks an item a test knows is there.
 *
 * @param list - The list.
 * @param index - The item's place.
 * @returns The item.
 */
function at<T>(list: ReadonlyArray<T>, index: number): T {
  const item = list[index];
  assert.ok(item !== undefined, `the list has no item ${index}`);
  return item;
}

/**
 * The sample wallet's past as a browser keeps it, with other numbers.
 *
 * @param numbers - The numbers.
 * @returns The stored shape.
 */
function withNumbers(numbers: ReadonlyArray<KeptNumber>): KeptWallet {
  return { ...storedWallet(), numbers };
}

/**
 * The sample wallet's past as a browser keeps it, with other stakes
 * for its stake number 0.
 *
 * @param stakes - The number's stakes.
 * @returns The stored shape.
 */
function withStakes(stakes: ReadonlyArray<KeptStake>): KeptWallet {
  const [first, ...rest] = storedWallet().numbers;
  assert.ok(first !== undefined);
  return withNumbers([{ ...first, stakes }, ...rest]);
}

/**
 * The two stakes the sample wallet's number 0 has held, as kept: the
 * one that ended, and the open one.
 *
 * @returns The ended stake, then the open one.
 */
function stakesOfZero(): readonly [KeptStake, KeptStake] {
  const { stakes } = at(storedWallet().numbers, 0);
  return [at(stakes, 0), at(stakes, 1)];
}

describe("the pool's past, written to keep", () => {
  test("says the network and the pool, when it was read, how far the list was taken, when the pool opened, and a count for each day from the first", () => {
    assert.deepEqual(keptPoolOf(samplePoolPast(), sampleOf()), storedPool());
  });

  test("is plain JSON: a text holds all of it", () => {
    const kept = keptPoolOf(samplePoolPast(), sampleOf());
    assert.deepEqual(JSON.parse(JSON.stringify(kept)), kept);
  });

  test("a day with no transaction between the first and the last is kept as 0, a leap day too", () => {
    const kept = keptPoolOf(
      {
        ...samplePoolPast(),
        days: [
          { day: "2024-02-28", transactions: 2 },
          { day: "2024-03-01", transactions: 5 },
        ],
      },
      sampleOf(),
    );
    /*- 2024-01-01 is 19,723 days after 1970-01-01, and 28 February is
        58 days into the year: 19,723 + 58. Then come 29 February,
        with no transaction, and 1 March. */
    assert.equal(kept.from, 19_781);
    assert.deepEqual(kept.counts, [2, 0, 5]);
  });

  test("a pool whose opening time the chain does not say is kept without one", () => {
    const kept = keptPoolOf(
      { ...samplePoolPast(), openedAt: null },
      sampleOf(),
    );
    assert.equal("opened" in kept, false);
    const { opened: _left, ...rest } = storedPool();
    assert.deepEqual(kept, rest);
  });

  test("a past with no day counted is kept with no count, and comes back with no day", () => {
    const past = { ...samplePoolPast(), days: [] };
    const kept = keptPoolOf(past, sampleOf());
    assert.deepEqual(kept.counts, []);
    assert.deepEqual(poolPastOf(kept, sampleOf()), past);
  });
});

describe("the pool's past, read back", () => {
  test("comes back as it was held: the days, the edge, the opening time and the read time", () => {
    assert.deepEqual(poolPastOf(storedPool(), sampleOf()), samplePoolPast());
    assert.deepEqual(
      poolPastOf(keptPoolOf(samplePoolPast(), sampleOf()), sampleOf()),
      samplePoolPast(),
    );
  });

  test("a day kept as 0 comes back absent", () => {
    const past = poolPastOf(storedPool(), sampleOf());
    assert.deepEqual(
      past?.days.map(({ day }) => day),
      ["2025-06-15", "2025-06-18", "2025-06-19"],
    );
  });

  test("its slot comes back as a whole number of any size, and its times as they were kept", () => {
    const past = poolPastOf(
      {
        ...storedPool(),
        edge: { slot: 9_007_199_254_740_991, signatures: [dummySignature(3)] },
      },
      sampleOf(),
    );
    assert.deepEqual(past?.edge, {
      slot: 9_007_199_254_740_991n,
      signatures: [dummySignature(3)],
    });
    assert.equal(past?.openedAt, 1_750_000_000n);
    assert.equal(past?.readAt, SAMPLE_READ_AT);
  });

  test("an opening time that was left out, or is null, comes back as not known", () => {
    const { opened: _left, ...without } = storedPool();
    assert.equal(poolPastOf(without, sampleOf())?.openedAt, null);
    /*- The check of a kept past lets null stand for a fact left out. */
    const checked = keptChecker().pool({ ...storedPool(), opened: null });
    assert.ok(checked !== null);
    assert.deepEqual(poolPastOf(checked, sampleOf()), {
      ...samplePoolPast(),
      openedAt: null,
    });
  });

  test("of another network, or of another stake pool, is not used", () => {
    const { genesisHash, stakePool } = sampleOf();
    assert.equal(
      poolPastOf({ ...storedPool(), genesis: dummyAddress(61) }, sampleOf()),
      null,
    );
    assert.equal(
      poolPastOf({ ...storedPool(), stakePool: dummyAddress(62) }, sampleOf()),
      null,
    );
    assert.equal(
      poolPastOf(storedPool(), { genesisHash: dummyAddress(61), stakePool }),
      null,
    );
    assert.equal(
      poolPastOf(storedPool(), { genesisHash, stakePool: dummyAddress(62) }),
      null,
    );
  });
});

describe("a wallet's past, written to keep", () => {
  test("says the network, the pool, the reward vaults and the wallet, when it was read, and each number that has a past, with its number", async () => {
    const held = await sampleWalletKept();
    assert.deepEqual(
      keptWalletOf(model().wallet, held, sampleOf()),
      storedWallet(),
    );
  });

  test("is plain JSON: a text holds all of it, an amount too large for a number with it", async () => {
    const kept = keptWalletOf(
      model().wallet,
      await sampleWalletKept(),
      sampleOf(),
    );
    assert.deepEqual(JSON.parse(JSON.stringify(kept)), kept);
    const open = at(at(kept?.numbers ?? [], 0).stakes, 1);
    assert.equal(open.amount, "12345678901234567890");
    assert.equal(open.lockup, "94608000");
    assert.deepEqual(open.paid, ["500000", "250000000"]);
  });

  test("a number with nothing final is left out, and the numbers after it keep their own", async () => {
    const kept = keptWalletOf(
      model().wallet,
      await sampleWalletKept(),
      sampleOf(),
    );
    assert.deepEqual(
      kept?.numbers.map(({ number }) => number),
      [0, 2],
    );
  });

  test("an open stake is kept with neither an end nor an unstaking transaction, and an ended one with both", async () => {
    const kept = keptWalletOf(
      model().wallet,
      await sampleWalletKept(),
      sampleOf(),
    );
    const [ended, open] = [
      at(at(kept?.numbers ?? [], 0).stakes, 0),
      at(at(kept?.numbers ?? [], 0).stakes, 1),
    ];
    assert.equal("to" in open, false);
    assert.equal("end" in open, false);
    assert.equal(ended.to, 1_745_200_000);
    assert.equal(ended.end, dummySignature(11));
  });

  test("a stake is kept without its number and its receipt's address, which can be worked out again", async () => {
    const kept = keptWalletOf(
      model().wallet,
      await sampleWalletKept(),
      sampleOf(),
    );
    const ended = at(at(kept?.numbers ?? [], 0).stakes, 0);
    assert.deepEqual(Object.keys(ended).sort(), [
      "amount",
      "by",
      "claims",
      "end",
      "from",
      "lockup",
      "paid",
      "to",
    ]);
  });

  test("is nothing when no number has anything final", async () => {
    const held = await sampleWalletKept();
    const wallet = model().wallet;
    assert.equal(
      keptWalletOf(wallet, { ...held, numbers: [] }, sampleOf()),
      null,
    );
    assert.equal(
      keptWalletOf(wallet, { ...held, numbers: [null, null] }, sampleOf()),
      null,
    );
  });
});

describe("a wallet's past, read back", () => {
  test("comes back as it was held, a number left out as a gap", async () => {
    const held = await sampleWalletKept();
    const read = await walletKeptOf(storedWallet(), sampleWalletOf());
    assert.deepEqual(read, held);
    assert.equal(read?.numbers.length, 3);
    assert.equal(read?.numbers[1], null);
    const kept = keptWalletOf(model().wallet, held, sampleOf());
    assert.ok(kept !== null);
    assert.deepEqual(await walletKeptOf(kept, sampleWalletOf()), held);
  });

  test("each receipt's address is worked out from the program, the wallet, the pool and the stake's number", async () => {
    const of = sampleWalletOf();
    const read = await walletKeptOf(storedWallet(), of);
    assert.deepEqual(
      read?.numbers.map((number) =>
        number?.stakes.map(({ nonce, receipt }) => [nonce, receipt]),
      ),
      [
        [
          [0, await receiptAddress(of.program, of.wallet, of.stakePool, 0)],
          [0, await receiptAddress(of.program, of.wallet, of.stakePool, 0)],
        ],
        undefined,
        [[2, await receiptAddress(of.program, of.wallet, of.stakePool, 2)]],
      ],
    );
    /*- Under another program the same numbers have other receipts: the
        address is worked out, and is not part of what was kept. */
    const program = dummyAddress(63);
    const moved = await walletKeptOf(storedWallet(), { ...of, program });
    assert.equal(
      moved?.numbers[2]?.stakes[0]?.receipt,
      await receiptAddress(program, of.wallet, of.stakePool, 2),
    );
  });

  test("of another network, of another stake pool or of another wallet is not used", async () => {
    const of = sampleWalletOf();
    const others: ReadonlyArray<KeptWallet> = [
      { ...storedWallet(), genesis: dummyAddress(61) },
      { ...storedWallet(), stakePool: dummyAddress(62) },
      { ...storedWallet(), wallet: dummyAddress(64) },
    ];
    for (const kept of others) {
      assert.equal(await walletKeptOf(kept, of), null);
    }
    const asked: ReadonlyArray<KeptWalletOf> = [
      { ...of, genesisHash: dummyAddress(61) },
      { ...of, stakePool: dummyAddress(62) },
      { ...of, wallet: dummyAddress(64) },
    ];
    for (const other of asked) {
      assert.equal(await walletKeptOf(storedWallet(), other), null);
    }
  });

  test("counted by other reward vaults than the pool has now is not used: another vault, another order, one fewer, one more", async () => {
    const of = sampleWalletOf();
    const { tokenRewards, solRewards } = model();
    const lists: ReadonlyArray<ReadonlyArray<string>> = [
      [tokenRewards, dummyAddress(65)],
      [solRewards, tokenRewards],
      [tokenRewards],
      [tokenRewards, solRewards, dummyAddress(65)],
    ];
    for (const rewardVaults of lists) {
      assert.equal(
        await walletKeptOf(storedWallet(), { ...of, rewardVaults }),
        null,
        rewardVaults.join(" "),
      );
    }
  });

  test("whose numbers do not rise is not used", async () => {
    const [zero, two] = [
      at(storedWallet().numbers, 0),
      at(storedWallet().numbers, 1),
    ];
    const of = sampleWalletOf();
    assert.equal(await walletKeptOf(withNumbers([two, zero]), of), null);
    assert.equal(await walletKeptOf(withNumbers([zero, zero]), of), null);
    /*- As they were kept, they rise, and are used. */
    assert.ok((await walletKeptOf(withNumbers([zero, two]), of)) !== null);
  });

  test("with a stake paid by another count of vaults than the pool has is not used", async () => {
    const [ended, open] = stakesOfZero();
    const of = sampleWalletOf();
    assert.equal(
      await walletKeptOf(
        withStakes([ended, { ...open, paid: ["500000"] }]),
        of,
      ),
      null,
    );
    assert.equal(
      await walletKeptOf(
        withStakes([{ ...ended, paid: ["0", "100000000", "0"] }, open]),
        of,
      ),
      null,
    );
  });

  test("with a stake that has an end but no unstaking transaction, or the reverse, is not used", async () => {
    const [ended, open] = stakesOfZero();
    const of = sampleWalletOf();
    const { end: _end, ...endless } = ended;
    const { to: _to, ...timeless } = ended;
    assert.equal(await walletKeptOf(withStakes([endless, open]), of), null);
    assert.equal(await walletKeptOf(withStakes([timeless, open]), of), null);
    assert.equal(
      await walletKeptOf(
        withStakes([ended, { ...open, to: 1_749_500_000 }]),
        of,
      ),
      null,
    );
    assert.equal(
      await walletKeptOf(
        withStakes([ended, { ...open, end: dummySignature(14) }]),
        of,
      ),
      null,
    );
  });

  test("with an open stake that is not its number's last is not used", async () => {
    const [ended, open] = stakesOfZero();
    const of = sampleWalletOf();
    assert.equal(await walletKeptOf(withStakes([open, ended]), of), null);
    assert.equal(await walletKeptOf(withStakes([open, open]), of), null);
    /*- A number may end on a stake that was unstaked. */
    const read = await walletKeptOf(withStakes([ended, ended]), of);
    assert.equal(read?.numbers[0]?.stakes.length, 2);
  });

  test("an end and an unstaking transaction that are null read as left out: the stake is open", async () => {
    const [ended, open] = stakesOfZero();
    const [zero, two] = storedWallet().numbers;
    /*- The check of a kept past lets null stand for a fact left out. */
    const checked = keptChecker().wallet({
      ...storedWallet(),
      numbers: [
        { ...zero, stakes: [ended, { ...open, to: null, end: null }] },
        two,
      ],
    });
    assert.ok(checked !== null);
    assert.deepEqual(
      await walletKeptOf(checked, sampleWalletOf()),
      await sampleWalletKept(),
    );
  });

  test("with no number comes back holding nothing", async () => {
    assert.deepEqual(await walletKeptOf(withNumbers([]), sampleWalletOf()), {
      rewardVaults: [model().tokenRewards, model().solRewards],
      numbers: [],
      readAt: SAMPLE_READ_AT,
    });
  });
});

describe("sameList", () => {
  test("two lists are alike when they hold the same texts in the same order", () => {
    assert.equal(sameList([], []), true);
    assert.equal(sameList(["a", "b"], ["a", "b"]), true);
    assert.equal(sameList(["a", "b"], ["b", "a"]), false);
    assert.equal(sameList(["a", "b"], ["a"]), false);
    assert.equal(sameList(["a"], ["a", "b"]), false);
    assert.equal(sameList(["a", "b"], ["a", "c"]), false);
  });
});

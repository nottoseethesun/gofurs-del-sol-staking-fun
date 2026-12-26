/**
 * Tests of the holders' ranking (`lib/staking/holders.ts`): who holds
 * the token, counted in the wallet and staked; the search for a wallet
 * among the holders; the part of the ranking a heat map shows; and a
 * holder as one square of it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createKeyPairSignerFromPrivateKeyBytes,
  getAddressDecoder,
  type Address,
} from "@solana/kit";
import { receiptAddress } from "../lib/staking/addresses.ts";
import {
  heatCell,
  heatmapWindow,
  rankHolders,
  searchHolder,
  type Holder,
  type RankingInput,
  type StakerTotals,
} from "../lib/staking/holders.ts";
import { dummyAddress } from "./helpers/addresses.ts";

/** The stake pool of these tests, which owns the pool's own accounts. */
const POOL = dummyAddress(100);

/** A burn address of these tests. */
const BURN = dummyAddress(101);

/**
 * What a ranking is made from, with the pool and the burn address left
 * out.
 *
 * @param accounts - Each token account: its owner and what it holds.
 * @param stakers - What each wallet has staked.
 * @param labels - Names for well-known accounts.
 * @returns The input.
 */
function input(
  accounts: ReadonlyArray<readonly [Address, bigint]>,
  stakers: ReadonlyArray<readonly [Address, StakerTotals]> = [],
  labels: ReadonlyArray<readonly [string, string]> = [],
): RankingInput {
  return {
    accounts: accounts.map(([owner, amount]) => ({ owner, amount })),
    stakers: new Map(stakers),
    excluded: new Set<string>([POOL, BURN]),
    labels: new Map(labels),
  };
}

/**
 * A ranking of made-up holders, the largest first: the holder of rank
 * 1 owns `count` tokens, the next one less, down to 1.
 *
 * @param count - How many holders, up to 255.
 * @returns The ranking.
 */
function ranking(count: number): ReadonlyArray<Holder> {
  return Array.from({ length: count }, (_, index) => ({
    rank: index + 1,
    owner: dummyAddress(index + 1),
    held: BigInt(count - index),
    staked: 0n,
    effective: 0n,
    total: BigInt(count - index),
    label: null,
    program: false,
  }));
}

/**
 * The holder of one rank.
 *
 * @param holders - The ranking.
 * @param rank - The rank, from 1.
 * @returns The holder.
 * @throws {Error} When the ranking is shorter.
 */
function ranked(holders: ReadonlyArray<Holder>, rank: number): Holder {
  const holder = holders[rank - 1];
  if (holder === undefined) {
    throw new Error(`the ranking has no rank ${rank}`);
  }
  return holder;
}

/**
 * A made-up address whose text ends in two letters: thirty zero bytes,
 * then two bytes a test chooses. `dummyAddress` gives one letter only.
 *
 * @param high - The first of the two bytes.
 * @param low - The second.
 * @returns The address.
 */
function twoLetterAddress(high: number, low: number): Address {
  const bytes = new Uint8Array(32);
  bytes[30] = high;
  bytes[31] = low;
  return getAddressDecoder().decode(bytes);
}

describe("rankHolders", () => {
  test("a holder's tokens are the sum of its token accounts and its stakes", () => {
    const wallet = dummyAddress(1);
    const [holder] = rankHolders(
      input(
        [
          [wallet, 300n],
          [wallet, 45n],
        ],
        [[wallet, { staked: 700n, effective: 1_400n, stakes: 2 }]],
      ),
    );
    assert.deepEqual(
      {
        rank: holder?.rank,
        owner: holder?.owner,
        held: holder?.held,
        staked: holder?.staked,
        effective: holder?.effective,
        total: holder?.total,
        label: holder?.label,
      },
      {
        rank: 1,
        owner: wallet,
        held: 345n,
        staked: 700n,
        effective: 1_400n,
        total: 1_045n,
        label: null,
      },
    );
  });

  test("the holder of the most is first, and a wallet that only staked is a holder too", () => {
    const small = dummyAddress(1);
    const staker = dummyAddress(2);
    const large = dummyAddress(3);
    const holders = rankHolders(
      input(
        [
          [small, 10n],
          [large, 500n],
        ],
        [[staker, { staked: 60n, effective: 120n, stakes: 1 }]],
      ),
    );
    assert.deepEqual(
      holders.map(({ rank, owner, total }) => [rank, owner, total]),
      [
        [1, large, 500n],
        [2, staker, 60n],
        [3, small, 10n],
      ],
    );
  });

  test("holders of the same amount stand in the order of their addresses", () => {
    const first = dummyAddress(14);
    const second = dummyAddress(15);
    assert.ok(first < second);
    const holders = rankHolders(
      input([
        [second, 7n],
        [first, 7n],
      ]),
    );
    assert.deepEqual(
      holders.map(({ rank, owner }) => [rank, owner]),
      [
        [1, first],
        [2, second],
      ],
    );
  });

  test("the pool's own accounts and the burn addresses are left out", () => {
    const wallet = dummyAddress(1);
    const holders = rankHolders(
      input(
        [
          [POOL, 9_000n],
          [BURN, 8_000n],
          [wallet, 1n],
        ],
        [[BURN, { staked: 5n, effective: 5n, stakes: 1 }]],
      ),
    );
    assert.deepEqual(
      holders.map(({ owner }) => owner),
      [wallet],
    );
  });

  test("an owner of empty token accounts is no holder", () => {
    assert.deepEqual(rankHolders(input([[dummyAddress(1), 0n]])), []);
  });

  test("a well-known account carries its name", () => {
    const exchange = dummyAddress(1);
    const holders = rankHolders(
      input(
        [
          [exchange, 5n],
          [dummyAddress(2), 4n],
        ],
        [],
        [[exchange, "An exchange's pool"]],
      ),
    );
    assert.deepEqual(
      holders.map(({ label }) => label),
      ["An exchange's pool", null],
    );
  });

  test("an address a program works out is marked as a program's, and a key's address is not", async () => {
    /*- A stake's receipt address is worked out by a program, so no key
        signs for it. A key pair's address is the key itself. */
    const derived = await receiptAddress(
      dummyAddress(50),
      dummyAddress(51),
      dummyAddress(52),
      0,
    );
    const signer = await createKeyPairSignerFromPrivateKeyBytes(
      new Uint8Array(32).fill(7),
    );
    const holders = rankHolders(
      input([
        [derived, 2n],
        [signer.address, 1n],
      ]),
    );
    assert.deepEqual(
      holders.map(({ owner, program }) => [owner, program]),
      [
        [derived, true],
        [signer.address, false],
      ],
    );
  });
});

describe("searchHolder", () => {
  test("nothing typed, or only spaces, searches for nothing", () => {
    assert.deepEqual(searchHolder(ranking(3), ""), { kind: "none" });
    assert.deepEqual(searchHolder(ranking(3), "   "), { kind: "none" });
  });

  test("a holder's address finds the holder, with spaces around it too", () => {
    const holders = ranking(5);
    const wanted = ranked(holders, 4);
    assert.deepEqual(searchHolder(holders, wanted.owner), {
      kind: "found",
      holder: wanted,
    });
    assert.deepEqual(searchHolder(holders, `  ${wanted.owner}\n`), {
      kind: "found",
      holder: wanted,
    });
  });

  test("capital and small letters need not match when one holder has the letters", () => {
    /*- Rank 9 is the address that ends in `A`; no other holder here
        ends in `a`. */
    const holders = ranking(12);
    const wanted = ranked(holders, 9);
    assert.notEqual(wanted.owner.toLowerCase(), wanted.owner);
    assert.deepEqual(searchHolder(holders, wanted.owner.toLowerCase()), {
      kind: "found",
      holder: wanted,
    });
  });

  test("of two holders with the same letters, each is found by its own spelling", () => {
    const capital = dummyAddress(9);
    const small = dummyAddress(33);
    assert.equal(capital.toLowerCase(), small);
    const holders = rankHolders(
      input([
        [capital, 2n],
        [small, 1n],
      ]),
    );
    const found = searchHolder(holders, small);
    assert.equal(found.kind, "found");
    assert.equal(found.kind === "found" ? found.holder.owner : null, small);
    const other = searchHolder(holders, capital);
    assert.equal(other.kind === "found" ? other.holder.owner : null, capital);
  });

  test("letters that two holders share, spelled as neither, find no holder", () => {
    const one = twoLetterAddress(2, 44);
    const other = twoLetterAddress(7, 132);
    assert.notEqual(one, other);
    assert.equal(one.toLowerCase(), other.toLowerCase());
    const holders = rankHolders(
      input([
        [one, 2n],
        [other, 1n],
      ]),
    );
    const typed = one.toLowerCase();
    assert.deepEqual(searchHolder(holders, typed), {
      kind: "absent",
      address: typed,
    });
  });

  test("a Solana address that holds none of the token is absent", () => {
    const stranger = dummyAddress(200);
    assert.deepEqual(searchHolder(ranking(5), ` ${stranger} `), {
      kind: "absent",
      address: stranger,
    });
  });

  test("text that is no Solana address is invalid", () => {
    for (const typed of ["gofurs", "0x1234", "1".repeat(31), "🐚"]) {
      assert.deepEqual(searchHolder(ranking(5), typed), { kind: "invalid" });
    }
  });
});

describe("heatmapWindow", () => {
  test("with no wallet searched for, the largest holders are shown", () => {
    const holders = ranking(200);
    const shown = heatmapWindow(holders, null, 100, 50);
    assert.equal(shown.mode, "top");
    assert.equal(shown.highlight, null);
    assert.equal(shown.holders.length, 100);
    assert.equal(shown.holders[0]?.rank, 1);
    assert.equal(shown.holders.at(-1)?.rank, 100);
  });

  test("a wallet among the top 100 is highlighted where it stands", () => {
    const holders = ranking(200);
    for (const rank of [1, 37, 100]) {
      const shown = heatmapWindow(holders, ranked(holders, rank), 100, 50);
      assert.equal(shown.mode, "top");
      assert.equal(shown.highlight, rank);
      assert.deepEqual(
        [shown.holders[0]?.rank, shown.holders.at(-1)?.rank],
        [1, 100],
      );
    }
  });

  test("a wallet outside the top 100 moves the window to the 50 above and the 50 below it", () => {
    const holders = ranking(200);
    const shown = heatmapWindow(holders, ranked(holders, 101), 100, 50);
    assert.equal(shown.mode, "around");
    assert.equal(shown.highlight, 101);
    assert.equal(shown.holders.length, 101);
    assert.deepEqual(
      [shown.holders[0]?.rank, shown.holders.at(-1)?.rank],
      [51, 151],
    );
  });

  test("near the ranking's end the window stops at the last holder", () => {
    const holders = ranking(200);
    const shown = heatmapWindow(holders, ranked(holders, 195), 100, 50);
    assert.equal(shown.mode, "around");
    assert.deepEqual(
      [shown.holders[0]?.rank, shown.holders.at(-1)?.rank],
      [145, 200],
    );
  });

  test("with other figures, the window is that many holders each way", () => {
    const holders = ranking(30);
    const shown = heatmapWindow(holders, ranked(holders, 20), 10, 3);
    assert.equal(shown.mode, "around");
    assert.equal(shown.highlight, 20);
    assert.deepEqual(
      shown.holders.map(({ rank }) => rank),
      [17, 18, 19, 20, 21, 22, 23],
    );
  });

  test("the window never starts before the first holder", () => {
    const holders = ranking(30);
    const shown = heatmapWindow(holders, ranked(holders, 4), 2, 5);
    assert.equal(shown.mode, "around");
    assert.deepEqual(
      shown.holders.map(({ rank }) => rank),
      [1, 2, 3, 4, 5, 6, 7, 8, 9],
    );
  });

  test("fewer holders than the map has squares are all shown", () => {
    const shown = heatmapWindow(ranking(4), null, 100, 50);
    assert.deepEqual(
      shown.holders.map(({ rank }) => rank),
      [1, 2, 3, 4],
    );
  });
});

describe("heatCell", () => {
  test("a square gives the holder's share of the supply and of the pool", () => {
    const holder: Holder = {
      rank: 3,
      owner: dummyAddress(1),
      held: 150_000_000n,
      staked: 50_000_000n,
      effective: 100_000_000_000_000_000n,
      total: 200_000_000n,
      label: "A named wallet",
      program: true,
    };
    /*- 200 of 4,000 tokens is a twentieth of the supply. Shares of
        1e17 in a pool of 4e17 are a quarter of it. */
    assert.deepEqual(
      heatCell(holder, 4_000_000_000n, 400_000_000_000_000_000n),
      {
        rank: 3,
        owner: dummyAddress(1),
        label: "A named wallet",
        program: true,
        total: "200000000",
        staked: "50000000",
        supplyShare: 0.05,
        poolShare: 0.25,
      },
    );
  });

  test("a holder that has staked nothing has no share of the pool", () => {
    const [holder] = ranking(1);
    assert.ok(holder !== undefined);
    const cell = heatCell(holder, 4n, 400n);
    assert.equal(cell.poolShare, 0);
    assert.equal(cell.supplyShare, 0.25);
    assert.equal(cell.staked, "0");
  });

  test("with no supply and no stakes in the pool, the shares are zero", () => {
    const [holder] = ranking(1);
    assert.ok(holder !== undefined);
    const cell = heatCell({ ...holder, effective: 5n }, 0n, 0n);
    assert.equal(cell.supplyShare, 0);
    assert.equal(cell.poolShare, 0);
  });
});

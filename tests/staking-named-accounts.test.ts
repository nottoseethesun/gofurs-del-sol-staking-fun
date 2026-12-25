/**
 * Tests for the list of accounts the app works with, each named and
 * said in a sentence (`lib/staking/named-accounts.ts`): what Settings,
 * then Contract Addresses, shows.
 *
 * The known answer is the real pool, saved from mainnet
 * (`helpers/pool-fixture.ts`). The fixture labels each account it
 * saved, so the list made from the real pool must give every label the
 * fixture's address. The sentences are checked on a small pool with
 * names of its own (`helpers/staking-model.ts`), so a name typed into
 * a sentence would show.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  namedAccounts,
  type NamedAccount,
} from "../lib/staking/named-accounts.ts";
import { readShape, readSnapshot } from "../lib/staking/pool-reader.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { poolFixture } from "./helpers/pool-fixture.ts";
import { poolChain, poolSettings } from "./helpers/staking-accounts.ts";
import {
  model,
  modelPlace,
  modelPlaces,
  modelPool,
  modelShape,
  modelSnapshot,
} from "./helpers/staking-model.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/**
 * The list made from the saved pool, read from a chain held in memory.
 *
 * @returns The named accounts, with the shipped burn addresses.
 */
async function realList(): Promise<ReadonlyArray<NamedAccount>> {
  const chain = poolChain();
  const settings = poolSettings();
  const shape = await readShape(chain.client, settings);
  const snapshot = await readSnapshot(chain.client, settings, shape, null);
  return namedAccounts(snapshot, settings.burnAddresses);
}

/**
 * The address a list gives under a label.
 *
 * @param list - The named accounts.
 * @param label - The label.
 * @returns Each address listed under it.
 */
function addressesOf(
  list: ReadonlyArray<NamedAccount>,
  label: string,
): ReadonlyArray<string> {
  return list
    .filter((account) => account.label === label)
    .map((account) => account.address);
}

describe("the real pool's accounts, named", () => {
  test("every account the fixture labels is listed under that label", async () => {
    const fixture = poolFixture();
    const list = await realList();
    assert.equal(fixture.accounts.size, 6);
    for (const [label, account] of fixture.accounts) {
      assert.deepEqual(addressesOf(list, label), [account.address]);
    }
  });

  test("the staking program is the fixture's", async () => {
    const list = await realList();
    assert.deepEqual(addressesOf(list, "Staking program"), [
      poolFixture().program,
    ]);
  });

  test("one wallet is both the pool's authority and its creator", async () => {
    /*- The contract document lists them as one account: "Pool
        authority, and creator". */
    const list = await realList();
    const authority = addressesOf(list, "Pool authority");
    assert.equal(authority.length, 1);
    assert.deepEqual(addressesOf(list, "Pool creator"), authority);
  });

  test("each shipped burn address is listed", async () => {
    const list = await realList();
    assert.deepEqual(
      addressesOf(list, "Burn address"),
      poolSettings().burnAddresses,
    );
  });
});

describe("a pool's accounts, named", () => {
  test("each is listed with its label, its address and a sentence", () => {
    const burner = dummyAddress(90);
    assert.deepEqual(namedAccounts(modelSnapshot(), [burner]), [
      {
        label: "Staking program",
        address: AT.program,
        about:
          "The on-chain program that holds the rules of staking. Every " +
          "transaction this app prepares calls it.",
      },
      {
        label: "Stake pool",
        address: AT.stakePool,
        about:
          "The program's account for GOPHER staking: its settings and " +
          "its running totals.",
      },
      {
        label: "GOPHER token",
        address: AT.token.mint,
        about: "The token that is staked: its mint.",
      },
      {
        label: "sGOPHER staking token",
        address: AT.stakeToken.mint,
        about:
          "The token a staker receives for a stake, and returns to " +
          "unstake: its mint.",
      },
      {
        label: "Stake vault",
        address: AT.vault,
        about: "The pool's token account that holds every staked GOPHER.",
      },
      {
        label: "Reward vault 1 (GOPHER)",
        address: AT.tokenRewards,
        about:
          "The pool's token account that pays rewards in GOPHER. " +
          "Whatever arrives here is shared among the stakers.",
      },
      {
        label: "Reward vault 2 (wSOL)",
        address: AT.solRewards,
        about:
          "The pool's token account that pays rewards in wSOL. " +
          "Whatever arrives here is shared among the stakers.",
      },
      {
        label: "Pool authority",
        address: AT.authority,
        about:
          "The wallet that may change the pool's settings: add a reward " +
          "vault, switch deposits off, or allow early withdrawals.",
      },
      {
        label: "Pool creator",
        address: AT.creator,
        about: "The wallet that created the pool.",
      },
      {
        label: "Burn address",
        address: burner,
        about:
          "No one holds this address's key. GOPHER sent to it is gone " +
          "for good, so the app leaves it out of the circulating supply.",
      },
    ]);
  });

  test("the authority and the creator are the ones the pool holds", () => {
    const pool = modelPool({
      authority: dummyAddress(48),
      creator: dummyAddress(49),
    });
    const list = namedAccounts(modelSnapshot({ pool }), []);
    assert.deepEqual(addressesOf(list, "Pool authority"), [dummyAddress(48)]);
    assert.deepEqual(addressesOf(list, "Pool creator"), [dummyAddress(49)]);
  });

  test("every burn address is listed, in the order given, after the pool's", () => {
    const burners = [dummyAddress(91), dummyAddress(90)];
    const list = namedAccounts(modelSnapshot(), burners);
    assert.deepEqual(addressesOf(list, "Burn address"), burners);
    assert.deepEqual(
      list.slice(-3).map((account) => account.label),
      ["Pool creator", "Burn address", "Burn address"],
    );
  });

  test("with no burn address, none is listed", () => {
    const list = namedAccounts(modelSnapshot(), []);
    assert.deepEqual(addressesOf(list, "Burn address"), []);
    assert.equal(list.at(-1)?.label, "Pool creator");
    assert.equal(list.length, 9);
  });

  test("the reward vaults are numbered in the pool's order, from 1", () => {
    /*- Three vaults, in the pool's first, third and sixth places: the
        numbers count the vaults, not the places. */
    const third = dummyAddress(80);
    const acorn = {
      mint: dummyAddress(81),
      symbol: "ACORN",
      name: "Acorns",
      decimals: 3,
    };
    const snapshot = modelSnapshot({
      pool: modelPool({
        rewardPools: modelPlaces([
          modelPlace(AT.tokenRewards),
          null,
          modelPlace(AT.solRewards),
          null,
          null,
          modelPlace(third),
        ]),
      }),
      shape: modelShape({
        rewards: [
          { index: 0, vault: AT.tokenRewards, token: AT.token },
          { index: 2, vault: AT.solRewards, token: AT.wrappedSol },
          { index: 5, vault: third, token: acorn },
        ],
      }),
      rewardAmounts: [0n, 0n, 0n],
    });
    const list = namedAccounts(snapshot, []);
    assert.deepEqual(
      list
        .filter((account) => account.label.startsWith("Reward vault"))
        .map((account) => [account.label, account.address]),
      [
        ["Reward vault 1 (GOPHER)", AT.tokenRewards],
        ["Reward vault 2 (wSOL)", AT.solRewards],
        ["Reward vault 3 (ACORN)", third],
      ],
    );
    assert.equal(
      list.find((account) => account.address === third)?.about,
      "The pool's token account that pays rewards in ACORN. Whatever " +
        "arrives here is shared among the stakers.",
    );
  });

  test("a pool without reward vaults lists none", () => {
    const snapshot = modelSnapshot({
      pool: modelPool({ rewardPools: modelPlaces([]) }),
      shape: modelShape({ rewards: [] }),
      rewardAmounts: [],
    });
    assert.deepEqual(
      namedAccounts(snapshot, []).map((account) => account.label),
      [
        "Staking program",
        "Stake pool",
        "GOPHER token",
        "sGOPHER staking token",
        "Stake vault",
        "Pool authority",
        "Pool creator",
      ],
    );
  });
});

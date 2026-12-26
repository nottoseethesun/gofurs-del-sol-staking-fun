/**
 * Tests for the first read of the stake pool (`readShape` in
 * `lib/staking/pool-reader.ts`): the accounts the pool names, and how
 * its tokens are shown.
 *
 * The chain is one held in memory (`helpers/fake-chain.ts`) with the
 * real pool's accounts on it, as saved from mainnet
 * (`helpers/pool-fixture.ts`). The pool's account names its vault, its
 * staking token and its reward vaults. So the shape must hold the
 * fixture's other accounts. A test of another pool writes its own
 * figures over the real pool's bytes (`helpers/staking-accounts.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { address, type Address } from "@solana/kit";
import type { ChainAccount } from "../lib/chain/chain-client.ts";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { EMPTY_ADDRESS } from "../lib/staking/layouts.ts";
import { TOKEN_ACCOUNT_SIZE, readShape } from "../lib/staking/pool-reader.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { shipped } from "./helpers/config.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";
import {
  mintAccount,
  poolChain,
  poolSettings,
  poolWith,
  savedReceipt,
  tokenAccount,
  wrappedSolMint,
} from "./helpers/staking-accounts.ts";
import { misconfigured } from "./helpers/staking-refusal.ts";

/** What a reward place holds for its vault while it is unused. */
const UNUSED = address(EMPTY_ADDRESS);

/** The saved pool's accounts, each by what it is. */
interface Saved {
  /** The staking program. */
  readonly program: Address;
  /** The pool's account. */
  readonly pool: ChainAccount;
  /** The mint of the token that is staked. */
  readonly token: ChainAccount;
  /** The mint of the staking token. */
  readonly stakeToken: ChainAccount;
  /** The pool's vault of staked tokens. */
  readonly vault: ChainAccount;
  /** The reward vault that pays the staked token. */
  readonly tokenRewards: ChainAccount;
  /** The reward vault that pays wrapped SOL. */
  readonly solRewards: ChainAccount;
}

/**
 * The saved pool's accounts.
 *
 * @returns Each account, by what it is.
 */
function saved(): Saved {
  const fixture = poolFixture();
  return {
    program: fixture.program,
    pool: poolAccount(fixture, POOL_LABELS.pool),
    token: poolAccount(fixture, POOL_LABELS.token),
    stakeToken: poolAccount(fixture, POOL_LABELS.stakeToken),
    vault: poolAccount(fixture, POOL_LABELS.vault),
    tokenRewards: poolAccount(fixture, POOL_LABELS.tokenRewards),
    solRewards: poolAccount(fixture, POOL_LABELS.solRewards),
  };
}

/**
 * Labels of a test's own for the pool's three mints, none of them the
 * shipped ones.
 *
 * @returns The labels, by mint.
 */
function ownLabels(): Map<string, { symbol: string; name: string }> {
  const { token, stakeToken } = saved();
  return new Map([
    [token.address, { symbol: "GOPHER", name: "Gopher Gold" }],
    [stakeToken.address, { symbol: "sGOPHER", name: "Staked Gopher" }],
    [wrappedSolMint(), { symbol: "wSOL", name: "SOL in a wrapper" }],
  ]);
}

describe("the real pool's shape", () => {
  test("it holds the program and the pool the configuration names", async () => {
    const { program, pool } = saved();
    const shape = await readShape(poolChain().client, poolSettings());
    assert.equal(shape.program, program);
    assert.equal(shape.stakePool, pool.address);
  });

  test("it holds the vault, the tokens and the reward vaults the pool names", async () => {
    const { vault, token, stakeToken, tokenRewards, solRewards } = saved();
    const shape = await readShape(poolChain().client, poolSettings());
    assert.equal(shape.vault, vault.address);
    assert.equal(shape.token.mint, token.address);
    assert.equal(shape.stakeToken.mint, stakeToken.address);
    /*- The pool's two reward vaults fill its first two places. The
        first pays the staked token, the second wrapped SOL. */
    assert.deepEqual(
      shape.rewards.map((reward) => [
        reward.index,
        reward.vault,
        reward.token.mint,
      ]),
      [
        [0, tokenRewards.address, token.address],
        [1, solRewards.address, wrappedSolMint()],
      ],
    );
  });

  test("each token's decimal places are read from its mint", async () => {
    /*- The contract document: GOFURS has six decimal places and
        sGOFURS five. The wrapped SOL mint here is a test's own, with
        four, so a figure typed into the code would show. */
    const chain = poolChain([mintAccount(wrappedSolMint(), 4, 0n)]);
    const shape = await readShape(chain.client, poolSettings());
    assert.equal(shape.token.decimals, 6);
    assert.equal(shape.stakeToken.decimals, 5);
    assert.deepEqual(
      shape.rewards.map((reward) => reward.token.decimals),
      [6, 4],
    );
  });

  test("with the shipped labels, its tokens are named as the fixture names them", async () => {
    const shape = await readShape(poolChain().client, poolSettings());
    const [first, second] = shape.rewards;
    assert.ok(first !== undefined && second !== undefined);
    assert.equal(`${shape.token.symbol} token`, POOL_LABELS.token);
    assert.equal(
      `${shape.stakeToken.symbol} staking token`,
      POOL_LABELS.stakeToken,
    );
    assert.equal(
      `Reward vault 1 (${first.token.symbol})`,
      POOL_LABELS.tokenRewards,
    );
    assert.equal(
      `Reward vault 2 (${second.token.symbol})`,
      POOL_LABELS.solRewards,
    );
  });

  test("a real token account has the size the reader expects of one", () => {
    const { vault, tokenRewards, solRewards } = saved();
    assert.equal(TOKEN_ACCOUNT_SIZE, 165);
    for (const account of [vault, tokenRewards, solRewards]) {
      assert.equal(account.data.length, TOKEN_ACCOUNT_SIZE);
    }
  });
});

describe("how a token is shown", () => {
  test("each mint is shown by the label the configuration gives it", async () => {
    const { token, stakeToken } = saved();
    const shape = await readShape(
      poolChain().client,
      poolSettings({ tokens: ownLabels() }),
    );
    assert.deepEqual(shape.token, {
      mint: token.address,
      symbol: "GOPHER",
      name: "Gopher Gold",
      decimals: 6,
    });
    assert.deepEqual(shape.stakeToken, {
      mint: stakeToken.address,
      symbol: "sGOPHER",
      name: "Staked Gopher",
      decimals: 5,
    });
    assert.deepEqual(
      shape.rewards.map((reward) => reward.token),
      [
        {
          mint: token.address,
          symbol: "GOPHER",
          name: "Gopher Gold",
          decimals: 6,
        },
        {
          mint: wrappedSolMint(),
          symbol: "wSOL",
          name: "SOL in a wrapper",
          decimals: 9,
        },
      ],
    );
  });

  test("a mint without a label is shown by the start of its address", async () => {
    const { token, stakeToken } = saved();
    const shape = await readShape(
      poolChain().client,
      poolSettings({ tokens: new Map() }),
    );
    assert.equal(shape.token.symbol, `${token.address.slice(0, 4)}…`);
    assert.equal(shape.token.name, token.address);
    assert.equal(shape.stakeToken.symbol, `${stakeToken.address.slice(0, 4)}…`);
    assert.equal(shape.stakeToken.name, stakeToken.address);
    assert.equal(shape.rewards[1]?.token.name, wrappedSolMint());
    /*- The mint's decimal places come from the chain, label or none. */
    assert.equal(shape.token.decimals, 6);
  });

  test("a label for one mint leaves the others without one", async () => {
    const { token, stakeToken } = saved();
    const shape = await readShape(
      poolChain().client,
      poolSettings({
        tokens: new Map([
          [stakeToken.address, { symbol: "sGOPHER", name: "Staked Gopher" }],
        ]),
      }),
    );
    assert.equal(shape.stakeToken.symbol, "sGOPHER");
    assert.equal(shape.token.name, token.address);
  });
});

describe("the pool's reward vaults", () => {
  test("a vault keeps its place's number when a place before it is empty", async () => {
    const { tokenRewards, solRewards } = saved();
    const chain = poolChain([
      poolWith({
        places: [
          { at: 1, rewardVault: UNUSED },
          { at: 2, rewardVault: solRewards.address },
        ],
      }),
    ]);
    const shape = await readShape(chain.client, poolSettings());
    assert.deepEqual(
      shape.rewards.map((reward) => [
        reward.index,
        reward.vault,
        reward.token.mint,
      ]),
      [
        [0, tokenRewards.address, saved().token.address],
        [2, solRewards.address, wrappedSolMint()],
      ],
    );
  });

  test("a pool without reward vaults has no rewards", async () => {
    const chain = poolChain([
      poolWith({
        places: [
          { at: 0, rewardVault: UNUSED },
          { at: 1, rewardVault: UNUSED },
        ],
      }),
    ]);
    const shape = await readShape(chain.client, poolSettings());
    assert.deepEqual(shape.rewards, []);
    assert.equal(shape.vault, saved().vault.address);
  });

  test("a vault pays the token its own account holds", async () => {
    /*- A third vault, in the pool's sixth place, holds a token that is
        neither the staked one nor wrapped SOL. */
    const vault = dummyAddress(80);
    const mint = dummyAddress(81);
    const chain = poolChain([
      poolWith({ places: [{ at: 5, rewardVault: vault }] }),
      tokenAccount(vault, mint, saved().pool.address, 7_000n),
      mintAccount(mint, 3, 1_000_000n),
    ]);
    const labels = ownLabels().set(mint, { symbol: "ACORN", name: "Acorns" });
    const shape = await readShape(
      chain.client,
      poolSettings({ tokens: labels }),
    );
    assert.equal(shape.rewards.length, 3);
    assert.deepEqual(shape.rewards[2], {
      index: 5,
      vault,
      token: { mint, symbol: "ACORN", name: "Acorns", decimals: 3 },
    });
  });
});

describe("a chain that does not hold the pool configured", () => {
  test("no account at the pool's address is refused", async () => {
    const chain = poolChain();
    chain.accounts.delete(saved().pool.address);
    await assert.rejects(
      readShape(chain.client, poolSettings()),
      misconfigured("The chain holds no account at the stake pool"),
    );
    await assert.rejects(
      readShape(
        poolChain().client,
        poolSettings({ stakePool: dummyAddress(42) }),
      ),
      misconfigured("The chain holds no account at the stake pool"),
    );
  });

  test("a pool that belongs to another program is refused", async () => {
    await assert.rejects(
      readShape(
        poolChain().client,
        poolSettings({ program: dummyAddress(41) }),
      ),
      misconfigured("The stake pool's account belongs to another program"),
    );
  });

  test("an account of the program that is not a stake pool is refused", async () => {
    /*- A stake's receipt belongs to the staking program too. */
    await assert.rejects(
      readShape(
        poolChain().client,
        poolSettings({ stakePool: savedReceipt().address }),
      ),
      misconfigured(
        "The account at the stake pool's address is not a stake pool",
      ),
    );
  });

  test("a pool that takes another token is refused", async () => {
    await assert.rejects(
      readShape(poolChain().client, poolSettings({ mint: dummyAddress(31) })),
      misconfigured("The stake pool takes another token"),
    );
    /*- The shipped configuration names the pool's own token. */
    const settings = loadStakingSettings(shipped);
    assert.equal(settings.mint, saved().token.address);
  });

  test("a reward vault that holds no tokens is refused", async () => {
    const { solRewards } = saved();
    const missing = poolChain();
    missing.accounts.delete(solRewards.address);
    const foreign = poolChain([{ ...solRewards, owner: dummyAddress(99) }]);
    const short = poolChain([
      { ...solRewards, data: solRewards.data.slice(0, 82) },
    ]);
    for (const chain of [missing, foreign, short]) {
      await assert.rejects(
        readShape(chain.client, poolSettings()),
        misconfigured("One of the pool's reward vaults holds no tokens"),
      );
    }
  });

  test("a token without a mint is refused, and the message says which", async () => {
    const { token, stakeToken } = saved();
    const cases: ReadonlyArray<readonly [Address, string]> = [
      [token.address, "the staked token"],
      [stakeToken.address, "the staking token"],
      [wrappedSolMint(), "a reward"],
    ];
    for (const [mint, what] of cases) {
      const chain = poolChain();
      chain.accounts.delete(mint);
      await assert.rejects(
        readShape(chain.client, poolSettings()),
        misconfigured(`The chain holds no token mint for ${what}`),
      );
    }
  });

  test("an account that is not the token program's mint is no mint", async () => {
    const { stakeToken, vault } = saved();
    const foreign = poolChain([{ ...stakeToken, owner: dummyAddress(99) }]);
    /*- A token account belongs to the token program, and is no mint. */
    const other = poolChain([{ ...vault, address: stakeToken.address }]);
    for (const chain of [foreign, other]) {
      await assert.rejects(
        readShape(chain.client, poolSettings()),
        misconfigured("The chain holds no token mint for the staking token"),
      );
    }
  });
});

/**
 * Test helper: the GOFURS stake pool's accounts as Solana mainnet held
 * them, read from `tests/fixtures/mainnet-stake-pool.json`. So a test
 * of the account layouts, or of anything that reads the pool, runs on
 * what the chain really holds and asks no network.
 *
 * The file holds one stake's receipt too. No real person's wallet
 * address goes into the repository, so the receipt's owner and payer
 * are a made-up address, and the receipt is at the address the staking
 * program derives for that owner's first stake. Its other figures are
 * as the chain held them.
 *
 * @module
 */
import { readFileSync } from "node:fs";
import { address, type Address } from "@solana/kit";
import { bytesOfBase64 } from "../../lib/base64.ts";
import type { ChainAccount } from "../../lib/chain/chain-client.ts";

/** One saved account, as the fixture file holds it. */
interface SavedAccount {
  readonly label?: string;
  readonly address: string;
  readonly owner: string;
  readonly lamports: string;
  readonly space: number;
  readonly dataBase64: string;
}

/** The fixture file, as saved. */
interface SavedPool {
  readonly slot: number;
  readonly program: string;
  readonly staker: string;
  readonly accounts: ReadonlyArray<SavedAccount>;
  readonly receipts: ReadonlyArray<SavedAccount>;
}

/** The saved pool, ready for a test. */
export interface PoolFixture {
  /** The slot the accounts were read at. */
  readonly slot: bigint;
  /** The staking program. */
  readonly program: Address;
  /** The made-up wallet the saved receipt names as its owner. */
  readonly staker: Address;
  /** The pool's own accounts, by the fixture's label. */
  readonly accounts: ReadonlyMap<string, ChainAccount>;
  /** The staker's receipts, in address order. */
  readonly receipts: ReadonlyArray<ChainAccount>;
  /** Every saved account, the receipts last. */
  readonly all: ReadonlyArray<ChainAccount>;
}

/** The labels the fixture gives the pool's accounts. */
export const POOL_LABELS = {
  pool: "Stake pool",
  token: "GOFURS token",
  stakeToken: "sGOFURS staking token",
  vault: "Stake vault",
  tokenRewards: "Reward vault 1 (GOFURS)",
  solRewards: "Reward vault 2 (SOL)",
} as const;

/** Where the fixture file is. */
const FIXTURE = new URL("../fixtures/mainnet-stake-pool.json", import.meta.url);

/**
 * Turns a saved account into the shape the chain client answers.
 *
 * @param saved - The account, as the file holds it.
 * @returns The account.
 */
function accountOf(saved: SavedAccount): ChainAccount {
  return {
    address: address(saved.address),
    owner: address(saved.owner),
    lamports: BigInt(saved.lamports),
    data: bytesOfBase64(saved.dataBase64),
  };
}

/**
 * Reads the saved pool. Each call reads the file again, so one test
 * cannot change what another sees.
 *
 * @returns The pool's accounts and the staker's receipts.
 */
export function poolFixture(): PoolFixture {
  const saved = JSON.parse(readFileSync(FIXTURE, "utf8")) as SavedPool;
  const labeled = saved.accounts.filter((account) => account.space > 0);
  const receipts = saved.receipts.map(accountOf);
  const accounts = new Map(
    labeled.map((account) => [account.label ?? "", accountOf(account)]),
  );
  return {
    slot: BigInt(saved.slot),
    program: address(saved.program),
    staker: address(saved.staker),
    accounts,
    receipts,
    all: [...accounts.values(), ...receipts],
  };
}

/**
 * One of the pool's saved accounts.
 *
 * @param fixture - The saved pool.
 * @param label - The account's label, one of {@link POOL_LABELS}.
 * @returns The account.
 * @throws {Error} When the fixture holds no account of that label.
 */
export function poolAccount(fixture: PoolFixture, label: string): ChainAccount {
  const account = fixture.accounts.get(label);
  if (account === undefined) {
    throw new Error(`the fixture holds no account labeled ${label}`);
  }
  return account;
}

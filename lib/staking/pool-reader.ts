/**
 * Reads the stake pool, and one wallet's place in it, from the chain.
 *
 * The pool's account names every other account: its vault, its staking
 * token and its reward vaults. Those names seldom change. So they are
 * read once, as the pool's shape ({@link readShape}). Each later read
 * ({@link readSnapshot}) then asks for everything in one request: the
 * pool, its vaults, the token's supply, the chain's clock and, for a
 * wallet, its balances and the receipts of its first stakes. One
 * request gives one moment of the chain, so the figures agree with
 * each other.
 *
 * @module
 */
import { type Address, type ReadonlyUint8Array } from "@solana/kit";
import {
  TOKEN_PROGRAM_ADDRESS,
  getMintDecoder,
  getTokenDecoder,
} from "@solana-program/token";
import { SYSVAR_CLOCK_ADDRESS, getSysvarClockDecoder } from "@solana/sysvars";
import {
  MAX_ACCOUNTS_PER_READ,
  type ChainAccount,
  type ChainClient,
} from "../chain/chain-client.ts";
import { UserError } from "../user-error.ts";
import { receiptAddresses, tokenAccountAddress } from "./addresses.ts";
import {
  AccountShapeError,
  RECEIPT_SIZE,
  decodeReceipt,
  decodeStakePool,
  usedRewardPools,
  type StakePool,
  type StakeReceipt,
} from "./layouts.ts";

/** A token account's size, in bytes. */
export const TOKEN_ACCOUNT_SIZE = 165;

/** A mint account's size, in bytes. */
const MINT_SIZE = 82;

/** How a token is shown. */
export interface TokenInfo {
  /** The token's mint. */
  readonly mint: Address;
  /** Its ticker. */
  readonly symbol: string;
  /** Its full name. */
  readonly name: string;
  /** How many decimal places its smallest unit is. */
  readonly decimals: number;
}

/** One of the pool's reward vaults. */
export interface RewardShape {
  /** The vault's place among the pool's ten, from 0. */
  readonly index: number;
  /** The vault's token account. */
  readonly vault: Address;
  /** The token it pays. */
  readonly token: TokenInfo;
}

/** The accounts the pool names, and how its tokens are shown. */
export interface PoolShape {
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The pool's vault of staked tokens. */
  readonly vault: Address;
  /** The token that is staked. */
  readonly token: TokenInfo;
  /** The token a staker receives for a stake. */
  readonly stakeToken: TokenInfo;
  /** The pool's reward vaults, in the pool's order. */
  readonly rewards: ReadonlyArray<RewardShape>;
}

/** What the readers need to know of the pool's configuration. */
export interface PoolSettings {
  /** The staking program's address. */
  readonly program: Address;
  /** The pool's account. */
  readonly stakePool: Address;
  /** The mint the pool must take. */
  readonly mint: Address;
  /** How each mint is shown, by its address. */
  readonly tokens: ReadonlyMap<string, { symbol: string; name: string }>;
  /** Owners whose holdings of the token count as burned. */
  readonly burnAddresses: ReadonlyArray<Address>;
  /** How many stake slots are looked up for a wallet. */
  readonly receiptSlots: number;
}

/** A wallet's token account, which may not exist yet. */
export interface TokenHolding {
  /** The token account's address. */
  readonly address: Address;
  /** Whether the account exists. */
  readonly exists: boolean;
  /** The tokens it holds; 0 when it does not exist. */
  readonly amount: bigint;
}

/** One of a wallet's stakes. */
export interface WalletReceipt {
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The receipt's address. */
  readonly address: Address;
  /** The receipt. */
  readonly receipt: StakeReceipt;
}

/** A wallet's place in the pool, at one moment. */
export interface WalletSnapshot {
  /** The wallet. */
  readonly address: Address;
  /** The wallet's SOL, in lamports. */
  readonly lamports: bigint;
  /** The wallet's account of the token that is staked. */
  readonly tokens: TokenHolding;
  /** The wallet's account of the staking token. */
  readonly stakeTokens: TokenHolding;
  /** The wallet's account for each reward, in the pool's order. */
  readonly rewards: ReadonlyArray<TokenHolding>;
  /** The wallet's open stakes among the slots looked up. */
  readonly receipts: ReadonlyArray<WalletReceipt>;
  /** The first unused stake number; `null` when every slot is used. */
  readonly freeNonce: number | null;
}

/** The pool, at one moment. */
export interface PoolSnapshot {
  /** The slot the read is from. */
  readonly slot: bigint;
  /** The chain's clock at that slot: seconds since 1970. */
  readonly chainTime: bigint;
  /** The accounts the pool names. */
  readonly shape: PoolShape;
  /** The pool's account. */
  readonly pool: StakePool;
  /** The staked tokens the pool's vault holds. */
  readonly vaultAmount: bigint;
  /** The token's supply. */
  readonly supply: bigint;
  /** The tokens the burn addresses hold. */
  readonly burned: bigint;
  /** The staking token's supply. */
  readonly stakeSupply: bigint;
  /** Each reward vault's balance, in the pool's order. */
  readonly rewardAmounts: ReadonlyArray<bigint>;
  /** The wallet asked about; `null` when none was. */
  readonly wallet: WalletSnapshot | null;
}

/**
 * Says why the app cannot work with what the chain holds at a
 * configured address.
 *
 * @param what - What is wrong.
 * @returns The error, for the person who configured the app.
 */
function misconfigured(what: string): UserError {
  return new UserError(
    `${what}. Check program, stakePool and mint in config/defaults/` +
      "staking.json, and any override of them.",
    500,
  );
}

/**
 * A token account's balance and mint.
 *
 * @param account - The account, or `null` when there is none.
 * @returns The two; `null` for anything but a token account.
 */
function tokenAccountOf(
  account: ChainAccount | null,
): { readonly mint: Address; readonly amount: bigint } | null {
  if (
    account === null ||
    account.owner !== TOKEN_PROGRAM_ADDRESS ||
    account.data.length !== TOKEN_ACCOUNT_SIZE
  ) {
    return null;
  }
  const { mint, amount } = getTokenDecoder().decode(account.data);
  return { mint, amount };
}

/**
 * A mint's supply and decimals.
 *
 * @param account - The account, or `null` when there is none.
 * @param what - The mint's part, for the message.
 * @returns The two.
 * @throws {UserError} When the account is not a mint.
 */
function mintOf(
  account: ChainAccount | null | undefined,
  what: string,
): { readonly supply: bigint; readonly decimals: number } {
  if (
    account === null ||
    account === undefined ||
    account.owner !== TOKEN_PROGRAM_ADDRESS ||
    account.data.length !== MINT_SIZE
  ) {
    throw misconfigured(`The chain holds no token mint for ${what}`);
  }
  const { supply, decimals } = getMintDecoder().decode(account.data);
  return { supply, decimals };
}

/**
 * Decodes the pool's account, and checks it is the pool configured.
 *
 * @param account - The account at the pool's address.
 * @param settings - The pool's configuration.
 * @returns The pool.
 * @throws {UserError} When it is not that pool.
 */
function poolOf(
  account: ChainAccount | null | undefined,
  settings: PoolSettings,
): StakePool {
  if (account === null || account === undefined) {
    throw misconfigured("The chain holds no account at the stake pool");
  }
  if (account.owner !== settings.program) {
    throw misconfigured("The stake pool's account belongs to another program");
  }
  const pool = poolBytes(account.data);
  if (pool.mint !== settings.mint) {
    throw misconfigured("The stake pool takes another token");
  }
  return pool;
}

/**
 * Decodes a stake pool, with a configuration message on failure.
 *
 * @param data - The account's bytes.
 * @returns The pool.
 * @throws {UserError} When the bytes are not a stake pool's.
 */
function poolBytes(data: ReadonlyUint8Array): StakePool {
  try {
    return decodeStakePool(data);
  } catch (error) {
    if (!(error instanceof AccountShapeError)) {
      throw error;
    }
    const wrong = misconfigured(
      "The account at the stake pool's address is not a stake pool",
    );
    wrong.cause = error;
    throw wrong;
  }
}

/**
 * Reads accounts, in as many requests as their number needs.
 *
 * @param chain - The chain client.
 * @param addresses - The accounts to read.
 * @param signal - Ends the read early.
 * @returns Each account in order, and the oldest slot among the answers.
 */
async function readAll(
  chain: ChainClient,
  addresses: ReadonlyArray<Address>,
  signal?: AbortSignal,
): Promise<{ slot: bigint; accounts: ReadonlyArray<ChainAccount | null> }> {
  const parts: Array<ReadonlyArray<Address>> = [];
  for (let at = 0; at < addresses.length; at += MAX_ACCOUNTS_PER_READ) {
    parts.push(addresses.slice(at, at + MAX_ACCOUNTS_PER_READ));
  }
  const reads = await Promise.all(
    parts.map(async (part) => chain.accounts(part, signal)),
  );
  return {
    slot: reads.reduce(
      (least, read) => (read.slot < least ? read.slot : least),
      reads[0]?.slot ?? 0n,
    ),
    accounts: reads.flatMap((read) => read.accounts),
  };
}

/**
 * Reads the accounts the pool names, and how its tokens are shown.
 *
 * @param chain - The chain client.
 * @param settings - The pool's configuration.
 * @returns The pool's shape.
 * @throws {UserError} When the chain does not hold the pool configured.
 */
export async function readShape(
  chain: ChainClient,
  settings: PoolSettings,
): Promise<PoolShape> {
  const first = await chain.accounts([settings.stakePool]);
  const pool = poolOf(first.accounts[0], settings);
  const used = usedRewardPools(pool);
  const vaults = await chain.accounts(
    used.map(({ place }) => place.rewardVault),
  );
  const rewardMints = vaults.accounts.map((account) => {
    const held = tokenAccountOf(account);
    if (held === null) {
      throw misconfigured("One of the pool's reward vaults holds no tokens");
    }
    return held.mint;
  });
  const mints = await chain.accounts([
    pool.mint,
    pool.stakeMint,
    ...rewardMints,
  ]);
  const info = (mint: Address, at: number, what: string): TokenInfo => {
    const label = settings.tokens.get(mint);
    return {
      mint,
      symbol: label?.symbol ?? `${mint.slice(0, 4)}…`,
      name: label?.name ?? mint,
      decimals: mintOf(mints.accounts[at], what).decimals,
    };
  };
  return {
    program: settings.program,
    stakePool: settings.stakePool,
    vault: pool.vault,
    token: info(pool.mint, 0, "the staked token"),
    stakeToken: info(pool.stakeMint, 1, "the staking token"),
    rewards: used.map(({ index, place }, at) => ({
      index,
      vault: place.rewardVault,
      token: info(rewardMints[at] ?? pool.mint, at + 2, "a reward"),
    })),
  };
}

/** Thrown when the pool no longer names the accounts its shape holds. */
export class ShapeChangedError extends Error {
  override readonly name = "ShapeChangedError";
}

/**
 * Whether the pool still names what its shape holds.
 *
 * @param pool - The pool, as just read.
 * @param shape - The shape read earlier.
 * @returns `true` when the vault, the staking token and every reward
 *   vault are the same.
 */
function shapeHolds(pool: StakePool, shape: PoolShape): boolean {
  const used = usedRewardPools(pool);
  return (
    pool.vault === shape.vault &&
    pool.stakeMint === shape.stakeToken.mint &&
    used.length === shape.rewards.length &&
    used.every(
      ({ index, place }, at) =>
        shape.rewards[at]?.index === index &&
        shape.rewards[at]?.vault === place.rewardVault,
    )
  );
}

/**
 * A wallet's token account, from what the chain holds at its address.
 *
 * @param address - The token account's address.
 * @param account - The account there, or `null`.
 * @returns The holding.
 */
function holdingOf(
  address: Address,
  account: ChainAccount | null | undefined,
): TokenHolding {
  const held = tokenAccountOf(account ?? null);
  return { address, exists: held !== null, amount: held?.amount ?? 0n };
}

/**
 * The accounts one wallet's read asks for.
 *
 * @param settings - The pool's configuration.
 * @param shape - The pool's shape.
 * @param wallet - The wallet.
 * @returns The wallet, its token accounts, and its receipts' addresses.
 */
async function walletAddresses(
  settings: PoolSettings,
  shape: PoolShape,
  wallet: Address,
): Promise<{
  readonly holdings: ReadonlyArray<Address>;
  readonly receipts: ReadonlyArray<Address>;
}> {
  const mints = [
    shape.token.mint,
    shape.stakeToken.mint,
    ...shape.rewards.map((reward) => reward.token.mint),
  ];
  return {
    holdings: await Promise.all(
      mints.map(async (mint) => tokenAccountAddress(wallet, mint)),
    ),
    receipts: await receiptAddresses(
      settings.program,
      wallet,
      settings.stakePool,
      settings.receiptSlots,
    ),
  };
}

/**
 * Shapes one wallet's accounts.
 *
 * @param wallet - The wallet.
 * @param plan - The addresses that were asked for.
 * @param accounts - What the chain holds at each: the wallet first, then
 *   its token accounts, then its receipts.
 * @param settings - The pool's configuration.
 * @returns The wallet's place in the pool.
 */
function walletOf(
  wallet: Address,
  plan: Awaited<ReturnType<typeof walletAddresses>>,
  accounts: ReadonlyArray<ChainAccount | null>,
  settings: PoolSettings,
): WalletSnapshot {
  const holdings = plan.holdings.map((address, at) =>
    holdingOf(address, accounts[1 + at]),
  );
  const first = 1 + plan.holdings.length;
  const receipts: Array<WalletReceipt> = [];
  let freeNonce: number | null = null;
  plan.receipts.forEach((address, nonce) => {
    const account = accounts[first + nonce];
    const open =
      account !== null &&
      account !== undefined &&
      account.owner === settings.program &&
      account.data.length === RECEIPT_SIZE;
    if (open) {
      receipts.push({ nonce, address, receipt: decodeReceipt(account.data) });
    } else {
      freeNonce ??= nonce;
    }
  });
  const [tokens, stakeTokens, ...rewards] = holdings;
  if (tokens === undefined || stakeTokens === undefined) {
    throw new Error("a wallet's read asks for its two token accounts");
  }
  return {
    address: wallet,
    lamports: accounts[0]?.lamports ?? 0n,
    tokens,
    stakeTokens,
    rewards,
    receipts,
    freeNonce,
  };
}

/**
 * Reads the pool, and one wallet's place in it, at one moment.
 *
 * @param chain - The chain client.
 * @param settings - The pool's configuration.
 * @param shape - The pool's shape, read earlier.
 * @param wallet - The wallet to read as well; `null` for the pool alone.
 * @param signal - Ends the read early.
 * @returns The snapshot.
 * @throws {ShapeChangedError} When the pool names other accounts than
 *   its shape holds: read the shape again, then this.
 */
export async function readSnapshot(
  chain: ChainClient,
  settings: PoolSettings,
  shape: PoolShape,
  wallet: Address | null,
  signal?: AbortSignal,
): Promise<PoolSnapshot> {
  const burnAccounts = await Promise.all(
    settings.burnAddresses.map(async (owner) =>
      tokenAccountAddress(owner, shape.token.mint),
    ),
  );
  const fixed = [
    shape.stakePool,
    shape.vault,
    shape.token.mint,
    shape.stakeToken.mint,
    SYSVAR_CLOCK_ADDRESS,
    ...shape.rewards.map((reward) => reward.vault),
    ...burnAccounts,
  ];
  const plan =
    wallet === null ? null : await walletAddresses(settings, shape, wallet);
  const read = await readAll(
    chain,
    [
      ...fixed,
      ...(wallet === null || plan === null
        ? []
        : [wallet, ...plan.holdings, ...plan.receipts]),
    ],
    signal,
  );
  const pool = poolOf(read.accounts[0], settings);
  if (!shapeHolds(pool, shape)) {
    throw new ShapeChangedError("the pool names other accounts than before");
  }
  const clock = read.accounts[4];
  if (clock === null || clock === undefined) {
    throw new Error("the chain gave no clock");
  }
  const amountAt = (at: number) =>
    tokenAccountOf(read.accounts[at] ?? null)?.amount ?? 0n;
  const rewardsAt = 5;
  const burnAt = rewardsAt + shape.rewards.length;
  return {
    slot: read.slot,
    chainTime: getSysvarClockDecoder().decode(clock.data).unixTimestamp,
    shape,
    pool,
    vaultAmount: amountAt(1),
    supply: mintOf(read.accounts[2], "the staked token").supply,
    burned: burnAccounts.reduce(
      (sum, _, at) => sum + amountAt(burnAt + at),
      0n,
    ),
    stakeSupply: mintOf(read.accounts[3], "the staking token").supply,
    rewardAmounts: shape.rewards.map((_, at) => amountAt(rewardsAt + at)),
    wallet:
      wallet === null || plan === null
        ? null
        : walletOf(wallet, plan, read.accounts.slice(fixed.length), settings),
  };
}

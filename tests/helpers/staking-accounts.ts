/**
 * Test helper: chain accounts for the tests of the staking modules.
 *
 * The saved pool (`pool-fixture.ts`) gives the real pool's account and
 * one receipt. A test of another pool, or of another stake, starts
 * from those bytes and writes its own figures over them, at the places
 * the program's account layouts give (`lib/staking/layouts.ts`). The
 * rest are the accounts a read needs and the saved pool lacks: the
 * chain's clock, the wrapped SOL mint, a wallet and its token accounts.
 *
 * @module
 */
import {
  address,
  getAddressEncoder,
  getI64Encoder,
  getU128Encoder,
  getU64Encoder,
  getU8Encoder,
  unixTimestamp,
  type Address,
  type Encoder,
  type ReadonlyUint8Array,
} from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  AccountState,
  TOKEN_PROGRAM_ADDRESS,
  getMintEncoder,
  getTokenEncoder,
} from "@solana-program/token";
import { SYSVAR_CLOCK_ADDRESS, getSysvarClockEncoder } from "@solana/sysvars";
import type { ChainAccount } from "../../lib/chain/chain-client.ts";
import { loadStakingSettings } from "../../lib/config/staking-settings.ts";
import {
  receiptAddress,
  tokenAccountAddress,
} from "../../lib/staking/addresses.ts";
import type { PoolSettings } from "../../lib/staking/pool-reader.ts";
import { dummyAddress } from "./addresses.ts";
import { shipped } from "./config.ts";
import { fakeChain, type FakeChain } from "./fake-chain.ts";
import { POOL_LABELS, poolAccount, poolFixture } from "./pool-fixture.ts";

/** Where a stake pool's account holds each field, in bytes. */
export const POOL_AT = {
  creator: 8,
  authority: 40,
  totalWeightedStake: 72,
  vault: 88,
  mint: 120,
  stakeMint: 152,
  rewardPools: 184,
  baseWeight: 824,
  maxWeight: 832,
  minDuration: 840,
  maxDuration: 848,
  nonce: 856,
  bumpSeed: 857,
  flags: 858,
} as const;

/** Where one of a pool's ten reward places holds each field. */
export const PLACE_AT = {
  rewardVault: 0,
  rewardsPerEffectiveStake: 32,
  lastAmount: 48,
  /** How many bytes one place takes. */
  size: 64,
} as const;

/** Where a receipt's account holds each field, in bytes. */
export const RECEIPT_AT = {
  owner: 8,
  payer: 40,
  stakePool: 72,
  lockupDuration: 104,
  depositTimestamp: 112,
  depositAmount: 120,
  effectiveStake: 128,
  claimedAmounts: 144,
  /** How many bytes one claimed amount takes. */
  claimedSize: 16,
} as const;

/** The chain's clock in every chain made here: 2027-01-01 00:00 UTC. */
export const CHAIN_TIME = 1_798_761_600n;

/** How many stake slots {@link poolSettings} looks up for a wallet. */
export const SLOTS_READ = 6;

/** A token account's least balance of SOL, in lamports. */
const TOKEN_ACCOUNT_LAMPORTS = 2_039_280n;

/** One field to write: where it goes, and its bytes when it is given. */
type Patch = readonly [at: number, bytes: ReadonlyUint8Array | null];

/**
 * A field's bytes, when a test gives the field.
 *
 * @param value - The field's value; `undefined` to leave it as saved.
 * @param encoder - Writes the value.
 * @returns The bytes, or `null` for a field left alone.
 */
function encoded<T>(
  value: T | undefined,
  encoder: Encoder<T>,
): ReadonlyUint8Array | null {
  return value === undefined ? null : encoder.encode(value);
}

/**
 * A copy of an account's bytes, with fields written over it.
 *
 * @param saved - The bytes to start from.
 * @param patches - Each field to write.
 * @returns The new bytes.
 */
function patched(saved: Uint8Array, patches: ReadonlyArray<Patch>): Uint8Array {
  const bytes = Uint8Array.from(saved);
  for (const [at, part] of patches) {
    if (part !== null) {
      bytes.set(part, at);
    }
  }
  return bytes;
}

/** The fields of one reward place a test writes; the rest stay. */
export interface PlaceFields {
  /** Which of the ten places, from 0. */
  readonly at: number;
  /** The reward vault's token account. */
  readonly rewardVault?: Address;
  /** The rewards per effective stake, scaled by 10^18. */
  readonly rewardsPerEffectiveStake?: bigint;
  /** The vault's balance when the pool last counted it. */
  readonly lastAmount?: bigint;
}

/** The fields of a stake pool a test writes; the rest stay as saved. */
export interface PoolFields {
  /** The wallet that created the pool. */
  readonly creator?: Address;
  /** The wallet that may change the pool's settings. */
  readonly authority?: Address;
  /** Every open stake's effective stake, summed. */
  readonly totalWeightedStake?: bigint;
  /** The token account that holds every staked token. */
  readonly vault?: Address;
  /** The token that is staked. */
  readonly mint?: Address;
  /** The token a staker receives for a stake. */
  readonly stakeMint?: Address;
  /** The reward places to write. */
  readonly places?: ReadonlyArray<PlaceFields>;
  /** The weight of the shortest lock-up, scaled by 10^9. */
  readonly baseWeight?: bigint;
  /** The weight of the longest lock-up, scaled by 10^9. */
  readonly maxWeight?: bigint;
  /** The shortest lock-up, in seconds. */
  readonly minDuration?: bigint;
  /** The longest lock-up, in seconds. */
  readonly maxDuration?: bigint;
  /** The number in the pool's address. */
  readonly nonce?: number;
  /** The bump of the pool's address. */
  readonly bumpSeed?: number;
  /** The pool's switches, one bit each. */
  readonly flags?: number;
}

/**
 * The patches that write one reward place.
 *
 * @param place - The place, and the fields to write.
 * @returns The patches.
 */
function placePatches(place: PlaceFields): ReadonlyArray<Patch> {
  const from = POOL_AT.rewardPools + place.at * PLACE_AT.size;
  return [
    [
      from + PLACE_AT.rewardVault,
      encoded(place.rewardVault, getAddressEncoder()),
    ],
    [
      from + PLACE_AT.rewardsPerEffectiveStake,
      encoded(place.rewardsPerEffectiveStake, getU128Encoder()),
    ],
    [from + PLACE_AT.lastAmount, encoded(place.lastAmount, getU64Encoder())],
  ];
}

/**
 * The saved pool's bytes, with a test's own fields written over them.
 *
 * @param fields - The fields to write; none for the pool as saved.
 * @returns The stake pool account's bytes.
 */
export function poolBytes(fields: PoolFields = {}): Uint8Array {
  const saved = poolAccount(poolFixture(), POOL_LABELS.pool).data;
  const addresses = getAddressEncoder();
  const u64 = getU64Encoder();
  const u8 = getU8Encoder();
  return patched(saved, [
    [POOL_AT.creator, encoded(fields.creator, addresses)],
    [POOL_AT.authority, encoded(fields.authority, addresses)],
    [
      POOL_AT.totalWeightedStake,
      encoded(fields.totalWeightedStake, getU128Encoder()),
    ],
    [POOL_AT.vault, encoded(fields.vault, addresses)],
    [POOL_AT.mint, encoded(fields.mint, addresses)],
    [POOL_AT.stakeMint, encoded(fields.stakeMint, addresses)],
    ...(fields.places ?? []).flatMap(placePatches),
    [POOL_AT.baseWeight, encoded(fields.baseWeight, u64)],
    [POOL_AT.maxWeight, encoded(fields.maxWeight, u64)],
    [POOL_AT.minDuration, encoded(fields.minDuration, u64)],
    [POOL_AT.maxDuration, encoded(fields.maxDuration, u64)],
    [POOL_AT.nonce, encoded(fields.nonce, u8)],
    [POOL_AT.bumpSeed, encoded(fields.bumpSeed, u8)],
    [POOL_AT.flags, encoded(fields.flags, u8)],
  ]);
}

/**
 * The saved pool's account, with a test's own fields written over it.
 * A chain given it after the saved accounts holds it in their place.
 *
 * @param fields - The fields to write.
 * @returns The account, at the saved pool's address.
 */
export function poolWith(fields: PoolFields): ChainAccount {
  const saved = poolAccount(poolFixture(), POOL_LABELS.pool);
  return { ...saved, data: poolBytes(fields) };
}

/** The fields of a receipt a test writes; the rest stay as saved. */
export interface ReceiptFields {
  /** The wallet the stake belongs to. */
  readonly owner?: Address;
  /** The wallet that paid for the receipt's account. */
  readonly payer?: Address;
  /** The stake pool the stake is in. */
  readonly stakePool?: Address;
  /** How long the stake is locked, in seconds. */
  readonly lockupDuration?: bigint;
  /** When the stake was made: seconds since 1970. */
  readonly depositTimestamp?: bigint;
  /** The tokens staked, in the token's smallest unit. */
  readonly depositAmount?: bigint;
  /** The tokens staked times the stake's weight. */
  readonly effectiveStake?: bigint;
  /** The claimed amounts, from place 0; places not given stay. */
  readonly claimedAmounts?: ReadonlyArray<bigint>;
}

/**
 * The saved receipt.
 *
 * @returns The one receipt the fixture holds.
 * @throws {Error} When the fixture holds none.
 */
export function savedReceipt(): ChainAccount {
  const [saved] = poolFixture().receipts;
  if (saved === undefined) {
    throw new Error("the fixture holds no receipt");
  }
  return saved;
}

/**
 * The saved receipt's bytes, with a test's own fields written over
 * them.
 *
 * @param fields - The fields to write; none for the receipt as saved.
 * @returns The receipt account's bytes.
 */
export function receiptBytes(fields: ReceiptFields = {}): Uint8Array {
  const addresses = getAddressEncoder();
  const u64 = getU64Encoder();
  const u128 = getU128Encoder();
  return patched(savedReceipt().data, [
    [RECEIPT_AT.owner, encoded(fields.owner, addresses)],
    [RECEIPT_AT.payer, encoded(fields.payer, addresses)],
    [RECEIPT_AT.stakePool, encoded(fields.stakePool, addresses)],
    [RECEIPT_AT.lockupDuration, encoded(fields.lockupDuration, u64)],
    [
      RECEIPT_AT.depositTimestamp,
      encoded(fields.depositTimestamp, getI64Encoder()),
    ],
    [RECEIPT_AT.depositAmount, encoded(fields.depositAmount, u64)],
    [RECEIPT_AT.effectiveStake, encoded(fields.effectiveStake, u128)],
    ...(fields.claimedAmounts ?? []).map((amount, place): Patch => [
      RECEIPT_AT.claimedAmounts + place * RECEIPT_AT.claimedSize,
      u128.encode(amount),
    ]),
  ]);
}

/**
 * A receipt's account, as the staking program would hold it.
 *
 * @param at - The receipt's address.
 * @param fields - The fields to write over the saved receipt's.
 * @returns The account, owned by the saved pool's program.
 */
export function receiptAccount(
  at: Address,
  fields: ReceiptFields,
): ChainAccount {
  return {
    address: at,
    owner: poolFixture().program,
    lamports: savedReceipt().lamports,
    data: receiptBytes(fields),
  };
}

/**
 * A token account.
 *
 * @param at - The account's address.
 * @param mint - The token it holds.
 * @param owner - The wallet, or the program's address, it obeys.
 * @param amount - The tokens it holds, in the token's smallest unit.
 * @returns The account, owned by the token program.
 */
export function tokenAccount(
  at: Address,
  mint: Address,
  owner: Address,
  amount: bigint,
): ChainAccount {
  return {
    address: at,
    owner: TOKEN_PROGRAM_ADDRESS,
    lamports: TOKEN_ACCOUNT_LAMPORTS,
    data: Uint8Array.from(
      getTokenEncoder().encode({
        mint,
        owner,
        amount,
        delegate: null,
        state: AccountState.Initialized,
        isNative: null,
        delegatedAmount: 0n,
        closeAuthority: null,
      }),
    ),
  };
}

/**
 * A token's mint account.
 *
 * @param at - The mint's address.
 * @param decimals - The token's decimal places.
 * @param supply - The tokens in existence, in the smallest unit.
 * @returns The account, owned by the token program.
 */
export function mintAccount(
  at: Address,
  decimals: number,
  supply: bigint,
): ChainAccount {
  return {
    address: at,
    owner: TOKEN_PROGRAM_ADDRESS,
    lamports: 1_461_600n,
    data: Uint8Array.from(
      getMintEncoder().encode({
        mintAuthority: null,
        supply,
        decimals,
        isInitialized: true,
        freezeAuthority: null,
      }),
    ),
  };
}

/**
 * The chain's clock account. Its owner is a made-up address: nothing
 * that reads the clock looks at it.
 *
 * @param time - The clock's reading: seconds since 1970.
 * @returns The account, at the clock's own address.
 */
export function clockAccount(time: bigint): ChainAccount {
  return {
    address: SYSVAR_CLOCK_ADDRESS,
    owner: dummyAddress(250),
    lamports: 1_169_280n,
    data: Uint8Array.from(
      getSysvarClockEncoder().encode({
        slot: 1_000n,
        epochStartTimestamp: unixTimestamp(time),
        epoch: 1n,
        leaderScheduleEpoch: 2n,
        unixTimestamp: unixTimestamp(time),
      }),
    ),
  };
}

/**
 * A wallet's own account, which holds its SOL.
 *
 * @param at - The wallet.
 * @param lamports - Its SOL, in lamports.
 * @returns The account, owned by the system program.
 */
export function walletAccount(at: Address, lamports: bigint): ChainAccount {
  return {
    address: at,
    owner: SYSTEM_PROGRAM_ADDRESS,
    lamports,
    data: new Uint8Array(0),
  };
}

/**
 * The mint whose rewards can be unwrapped to SOL, as shipped.
 *
 * @returns The wrapped SOL mint's address.
 */
export function wrappedSolMint(): Address {
  return address(loadStakingSettings(shipped).wrappedSolMint);
}

/**
 * The pool's settings as shipped, with a test's own in their place.
 * It looks up {@link SLOTS_READ} stake slots, which is not the shipped
 * number.
 *
 * @param changes - The settings a test sets itself.
 * @returns The settings the pool's readers take.
 */
export function poolSettings(
  changes: Partial<PoolSettings> = {},
): PoolSettings {
  const settings = loadStakingSettings(shipped);
  return {
    program: address(settings.program),
    stakePool: address(settings.stakePool),
    mint: address(settings.mint),
    tokens: settings.tokens,
    burnAddresses: settings.burnAddresses.map((item) => address(item)),
    receiptSlots: SLOTS_READ,
    ...changes,
  };
}

/**
 * A chain that holds the saved pool, and the two accounts a read of it
 * needs that were not saved: the wrapped SOL mint and the clock.
 *
 * @param extra - More accounts; one at a saved account's address takes
 *   its place.
 * @returns The chain, its clock at {@link CHAIN_TIME}.
 */
export function poolChain(extra: ReadonlyArray<ChainAccount> = []): FakeChain {
  return fakeChain([
    ...poolFixture().all,
    mintAccount(wrappedSolMint(), 9, 0n),
    clockAccount(CHAIN_TIME),
    ...extra,
  ]);
}

/** What a made-up wallet holds on a chain. */
export interface WalletHoldings {
  /** Its SOL, in lamports; no account of its own when omitted. */
  readonly lamports?: bigint;
  /** Its staked token; no token account when omitted. */
  readonly tokens?: bigint;
  /** Its staking token; no token account when omitted. */
  readonly stakeTokens?: bigint;
  /** Its wrapped SOL; no token account when omitted. */
  readonly wrappedSol?: bigint;
  /** Its stakes: each one's number, and its receipt's fields. */
  readonly stakes?: ReadonlyArray<readonly [nonce: number, ReceiptFields]>;
}

/**
 * The accounts of a made-up wallet in the saved pool: each at the
 * address the app works out for it (`lib/staking/addresses.ts`).
 *
 * @param wallet - The wallet.
 * @param holdings - What it holds.
 * @returns The accounts, for {@link poolChain}.
 */
export async function walletAccounts(
  wallet: Address,
  holdings: WalletHoldings,
): Promise<ReadonlyArray<ChainAccount>> {
  const fixture = poolFixture();
  const pool = poolAccount(fixture, POOL_LABELS.pool).address;
  const held: ReadonlyArray<readonly [Address, bigint | undefined]> = [
    [poolAccount(fixture, POOL_LABELS.token).address, holdings.tokens],
    [
      poolAccount(fixture, POOL_LABELS.stakeToken).address,
      holdings.stakeTokens,
    ],
    [wrappedSolMint(), holdings.wrappedSol],
  ];
  const accounts: Array<ChainAccount> = [];
  if (holdings.lamports !== undefined) {
    accounts.push(walletAccount(wallet, holdings.lamports));
  }
  for (const [mint, amount] of held) {
    if (amount !== undefined) {
      const at = await tokenAccountAddress(wallet, mint);
      accounts.push(tokenAccount(at, mint, wallet, amount));
    }
  }
  for (const [nonce, fields] of holdings.stakes ?? []) {
    const at = await receiptAddress(fixture.program, wallet, pool, nonce);
    accounts.push(
      receiptAccount(at, { owner: wallet, payer: wallet, ...fields }),
    );
  }
  return accounts;
}

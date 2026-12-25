/**
 * Test helper: the saved stake pool on a chain held in memory, as the
 * tests of the staking service, the Stats section and the timelines
 * need it.
 *
 * The saved pool (`pool-fixture.ts`) lacks three things a read of it
 * asks for: the chain's clock, the mint of the pool's second reward,
 * and any wallet. This helper adds them. A wallet is a made-up address
 * (`addresses.ts`). Each of its stakes is a copy of the one saved
 * receipt, with a test's own figures written over the saved ones at
 * the places `lib/staking/layouts.ts` gives, at the address the app
 * works out for the stake's number (`lib/staking/addresses.ts`).
 *
 * A test states every figure itself, a stake's effective stake too:
 * nothing here does the staking program's arithmetic.
 *
 * @module
 */
import {
  getAddressEncoder,
  getI64Encoder,
  getU128Encoder,
  getU64Encoder,
  getU8Encoder,
  unixTimestamp,
  type Address,
  type ReadonlyUint8Array,
} from "@solana/kit";
import {
  AccountState,
  TOKEN_PROGRAM_ADDRESS,
  getMintEncoder,
  getTokenDecoder,
  getTokenEncoder,
} from "@solana-program/token";
import { SYSVAR_CLOCK_ADDRESS, getSysvarClockEncoder } from "@solana/sysvars";
import type { ChainAccount } from "../../lib/chain/chain-client.ts";
import {
  receiptAddress,
  tokenAccountAddress,
} from "../../lib/staking/addresses.ts";
import { decodeStakePool } from "../../lib/staking/layouts.ts";
import type { PoolSettings } from "../../lib/staking/pool-reader.ts";
import { dummyAddress } from "./addresses.ts";
import { fakeChain, type FakeChain } from "./fake-chain.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
  type PoolFixture,
} from "./pool-fixture.ts";

/** The chain's clock in a new world: 2027-01-15 08:00:00 UTC. */
export const WORLD_TIME = 1_800_000_000n;

/** Seconds in a day. */
export const DAY = 86_400n;

/** One whole GOFURS, in its smallest unit: the token has six decimals. */
export const GOFURS = 1_000_000n;

/** One SOL, in lamports. */
export const SOL = 1_000_000_000n;

/** How many stake numbers a new world's settings look up for a wallet. */
export const WORLD_SLOTS = 4;

/**
 * A moment in UTC, as the chain's clock counts it.
 *
 * @param year - The year.
 * @param month - The month, from 1.
 * @param day - The day of the month.
 * @param hour - The hour.
 * @param minute - The minute.
 * @param second - The second.
 * @returns The moment, in seconds since 1970.
 */
export function utcSeconds(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): bigint {
  return BigInt(Date.UTC(year, month - 1, day, hour, minute, second) / 1_000);
}

/** Where a receipt holds the fields a test writes, in bytes. */
const RECEIPT_AT = {
  owner: 8,
  payer: 40,
  lockupDuration: 104,
  depositTimestamp: 112,
  depositAmount: 120,
  effectiveStake: 128,
  claimedAmounts: 144,
} as const;

/** Where a stake pool holds the fields a test writes, in bytes. */
const POOL_AT = {
  totalWeightedStake: 72,
  rewardPlaces: 184,
  flags: 858,
} as const;

/** One of a pool's ten reward places: its size, and its fields' places. */
const PLACE = {
  size: 64,
  vault: 0,
  rewardsPerEffectiveStake: 32,
  lastAmount: 48,
} as const;

/** How many bytes one of a receipt's claimed amounts takes. */
const CLAIMED_SIZE = 16;

/** Where a token account holds its amount. */
const TOKEN_AMOUNT_AT = 64;

/** Where a mint holds its supply. */
const MINT_SUPPLY_AT = 36;

/** A stake's figures, as its receipt holds them. */
export interface StakeFields {
  /** How long the stake is locked, in seconds. */
  readonly lockupSeconds: bigint;
  /** When the stake was made: seconds since 1970. */
  readonly depositedAt: bigint;
  /** The tokens staked, in the token's smallest unit. */
  readonly amount: bigint;
  /** The tokens staked times the stake's weight, as the test works it out. */
  readonly effectiveStake: bigint;
  /**
   * The pool's rewards per effective stake when the stake last
   * claimed, from place 0. When omitted they stay as saved, which is
   * the saved pool's own count: the stake then has nothing to claim.
   */
  readonly claimed?: ReadonlyArray<bigint>;
}

/** One reward place of the pool's account, as a test writes it. */
export interface PlaceEdit {
  /** Which of the ten places, from 0. */
  readonly at: number;
  /** The reward vault's token account. */
  readonly vault?: Address;
  /** The rewards per effective stake, scaled by 10^18. */
  readonly rewardsPerEffectiveStake?: bigint;
  /** The vault's balance when the pool last counted it. */
  readonly lastAmount?: bigint;
}

/** The fields of the pool's account a test writes; the rest stay. */
export interface PoolEdit {
  /** Every open stake's effective stake, summed. */
  readonly totalWeightedStake?: bigint;
  /** The pool's switches, one bit each. */
  readonly flags?: number;
  /** The reward places to write. */
  readonly places?: ReadonlyArray<PlaceEdit>;
}

/** What a new world is made with. */
export interface WorldOptions {
  /** Owners whose tokens count as burned; none when omitted. */
  readonly burnAddresses?: ReadonlyArray<Address>;
  /** How many stake numbers are looked up for a wallet. */
  readonly receiptSlots?: number;
}

/** One of the pool's reward vaults, and the saved pool's count of it. */
export interface SavedReward {
  /** The vault's token account. */
  readonly vault: Address;
  /** The saved pool's rewards per effective stake, scaled by 10^18. */
  readonly rewardsPerEffectiveStake: bigint;
  /** The vault's balance when the saved pool last counted it. */
  readonly lastAmount: bigint;
}

/** The saved pool on a chain held in memory. */
export interface ServiceWorld {
  /** The chain. */
  readonly chain: FakeChain;
  /** The saved pool. */
  readonly fixture: PoolFixture;
  /** The pool's configuration, as the readers take it. */
  readonly pool: PoolSettings;
  /** The token a staker receives for a stake. */
  readonly stakeMint: Address;
  /** The token the pool's second reward vault pays: wrapped SOL. */
  readonly wrappedSol: Address;
  /** The pool's vault of staked tokens. */
  readonly vault: Address;
  /** The pool's first reward vault, which pays the staked token. */
  readonly tokenRewards: SavedReward;
  /** The pool's second reward vault, which pays wrapped SOL. */
  readonly solRewards: SavedReward;
  /** Sets the chain's clock: seconds since 1970. */
  readonly setClock: (seconds: bigint) => void;
  /** Writes fields of the pool's account. */
  readonly editPool: (edit: PoolEdit) => void;
  /** Sets what a token account that is on the chain holds. */
  readonly setAmount: (account: Address, amount: bigint) => void;
  /** Sets the supply of a token whose mint is on the chain. */
  readonly setSupply: (mint: Address, supply: bigint) => void;
  /** Gives a wallet its own account, with SOL in it. */
  readonly giveSol: (wallet: Address, lamports: bigint) => void;
  /**
   * Gives an owner its token account for one token, at the address
   * every wallet app uses.
   */
  readonly giveTokens: (
    owner: Address,
    mint: Address,
    amount: bigint,
  ) => Promise<Address>;
  /** Opens a stake for a wallet, at one of its numbers. */
  readonly openStake: (
    wallet: Address,
    nonce: number,
    fields: StakeFields,
  ) => Promise<Address>;
  /** Closes a stake's receipt, as an unstake does. */
  readonly closeStake: (wallet: Address, nonce: number) => Promise<void>;
}

/**
 * A copy of an account's bytes, with fields written over it.
 *
 * @param saved - The bytes to start from.
 * @param fields - Each field's place and its bytes.
 * @returns The new bytes.
 */
function written(
  saved: Uint8Array,
  fields: ReadonlyArray<readonly [at: number, bytes: ReadonlyUint8Array]>,
): Uint8Array {
  const bytes = Uint8Array.from(saved);
  for (const [at, part] of fields) {
    bytes.set(part, at);
  }
  return bytes;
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
    lamports: 2_039_280n,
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
function mintAccount(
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
 * @param seconds - The clock's reading: seconds since 1970.
 * @returns The account, at the clock's own address.
 */
function clockAccount(seconds: bigint): ChainAccount {
  return {
    address: SYSVAR_CLOCK_ADDRESS,
    owner: dummyAddress(250),
    lamports: 1_169_280n,
    data: Uint8Array.from(
      getSysvarClockEncoder().encode({
        slot: 1_000n,
        epochStartTimestamp: unixTimestamp(seconds),
        epoch: 1n,
        leaderScheduleEpoch: 2n,
        unixTimestamp: unixTimestamp(seconds),
      }),
    ),
  };
}

/**
 * The fields a test's edit of the pool's account writes.
 *
 * @param edit - The edit.
 * @returns Each field's place and its bytes.
 */
function poolFields(
  edit: PoolEdit,
): ReadonlyArray<readonly [number, ReadonlyUint8Array]> {
  const fields: Array<readonly [number, ReadonlyUint8Array]> = [];
  if (edit.totalWeightedStake !== undefined) {
    fields.push([
      POOL_AT.totalWeightedStake,
      getU128Encoder().encode(edit.totalWeightedStake),
    ]);
  }
  if (edit.flags !== undefined) {
    fields.push([POOL_AT.flags, getU8Encoder().encode(edit.flags)]);
  }
  for (const place of edit.places ?? []) {
    const from = POOL_AT.rewardPlaces + place.at * PLACE.size;
    if (place.vault !== undefined) {
      fields.push([
        from + PLACE.vault,
        getAddressEncoder().encode(place.vault),
      ]);
    }
    if (place.rewardsPerEffectiveStake !== undefined) {
      fields.push([
        from + PLACE.rewardsPerEffectiveStake,
        getU128Encoder().encode(place.rewardsPerEffectiveStake),
      ]);
    }
    if (place.lastAmount !== undefined) {
      fields.push([
        from + PLACE.lastAmount,
        getU64Encoder().encode(place.lastAmount),
      ]);
    }
  }
  return fields;
}

/**
 * A stake's receipt: the saved receipt's bytes, with a wallet's own
 * figures written over the saved ones.
 *
 * @param fixture - The saved pool.
 * @param at - The receipt's address.
 * @param wallet - The wallet the stake belongs to, which also paid.
 * @param fields - The stake's figures.
 * @returns The account, owned by the staking program.
 * @throws {Error} When the fixture holds no receipt to copy.
 */
function receiptAccount(
  fixture: PoolFixture,
  at: Address,
  wallet: Address,
  fields: StakeFields,
): ChainAccount {
  const [saved] = fixture.receipts;
  if (saved === undefined) {
    throw new Error("the fixture holds no receipt to copy");
  }
  const addresses = getAddressEncoder();
  const u128 = getU128Encoder();
  return {
    address: at,
    owner: fixture.program,
    lamports: saved.lamports,
    data: written(saved.data, [
      [RECEIPT_AT.owner, addresses.encode(wallet)],
      [RECEIPT_AT.payer, addresses.encode(wallet)],
      [RECEIPT_AT.lockupDuration, getU64Encoder().encode(fields.lockupSeconds)],
      [RECEIPT_AT.depositTimestamp, getI64Encoder().encode(fields.depositedAt)],
      [RECEIPT_AT.depositAmount, getU64Encoder().encode(fields.amount)],
      [RECEIPT_AT.effectiveStake, u128.encode(fields.effectiveStake)],
      ...(fields.claimed ?? []).map(
        (amount, place) =>
          [
            RECEIPT_AT.claimedAmounts + place * CLAIMED_SIZE,
            u128.encode(amount),
          ] as const,
      ),
    ]),
  };
}

/**
 * One of the saved pool's reward vaults, with the pool's count of it.
 *
 * @param fixture - The saved pool.
 * @param at - The vault's place among the pool's ten, from 0.
 * @returns The vault and the count.
 * @throws {Error} When the saved pool has no such place.
 */
function savedReward(fixture: PoolFixture, at: number): SavedReward {
  const pool = decodeStakePool(poolAccount(fixture, POOL_LABELS.pool).data);
  const place = pool.rewardPools[at];
  if (place === undefined) {
    throw new Error(`the saved pool has no reward place ${at}`);
  }
  return {
    vault: place.rewardVault,
    rewardsPerEffectiveStake: place.rewardsPerEffectiveStake,
    lastAmount: place.lastAmount,
  };
}

/**
 * Puts the saved pool on a chain held in memory, with the chain's
 * clock at {@link WORLD_TIME} and the mint of the pool's second
 * reward. The saved receipt is left out: a test that wants it puts it
 * on the chain itself.
 *
 * @param options - The burn addresses and the stake numbers looked up.
 * @returns The world.
 */
export function serviceWorld(options: WorldOptions = {}): ServiceWorld {
  const fixture = poolFixture();
  const saved = (label: string): ChainAccount => poolAccount(fixture, label);
  const stakePool = saved(POOL_LABELS.pool).address;
  const mint = saved(POOL_LABELS.token).address;
  const stakeMint = saved(POOL_LABELS.stakeToken).address;
  const solVault = saved(POOL_LABELS.solRewards);
  const wrappedSol = getTokenDecoder().decode(solVault.data).mint;
  const chain = fakeChain([
    ...fixture.accounts.values(),
    mintAccount(wrappedSol, 9, 0n),
    clockAccount(WORLD_TIME),
  ]);
  const edit = (
    address: Address,
    fields: ReadonlyArray<readonly [number, ReadonlyUint8Array]>,
  ): void => {
    const account = chain.accounts.get(address);
    if (account === undefined) {
      throw new Error(`the world holds no account at ${address}`);
    }
    chain.accounts.set(address, {
      ...account,
      data: written(account.data, fields),
    });
  };
  const receiptOf = async (wallet: Address, nonce: number): Promise<Address> =>
    receiptAddress(fixture.program, wallet, stakePool, nonce);
  return {
    chain,
    fixture,
    pool: {
      program: fixture.program,
      stakePool,
      mint,
      tokens: new Map([
        [mint, { symbol: "GOFURS", name: "Gofurs for tests" }],
        [stakeMint, { symbol: "sGOFURS", name: "Staked Gofurs for tests" }],
        [wrappedSol, { symbol: "SOL", name: "Wrapped SOL for tests" }],
      ]),
      burnAddresses: options.burnAddresses ?? [],
      receiptSlots: options.receiptSlots ?? WORLD_SLOTS,
    },
    stakeMint,
    wrappedSol,
    vault: saved(POOL_LABELS.vault).address,
    tokenRewards: savedReward(fixture, 0),
    solRewards: savedReward(fixture, 1),
    setClock: (seconds) => {
      chain.accounts.set(SYSVAR_CLOCK_ADDRESS, clockAccount(seconds));
    },
    editPool: (change) => {
      edit(stakePool, poolFields(change));
    },
    setAmount: (account, amount) => {
      edit(account, [[TOKEN_AMOUNT_AT, getU64Encoder().encode(amount)]]);
    },
    setSupply: (token, supply) => {
      edit(token, [[MINT_SUPPLY_AT, getU64Encoder().encode(supply)]]);
    },
    giveSol: (wallet, lamports) => {
      chain.accounts.set(wallet, {
        address: wallet,
        owner: dummyAddress(0),
        lamports,
        data: new Uint8Array(0),
      });
    },
    giveTokens: async (owner, token, amount) => {
      const at = await tokenAccountAddress(owner, token);
      chain.accounts.set(at, tokenAccount(at, token, owner, amount));
      return at;
    },
    openStake: async (wallet, nonce, fields) => {
      const at = await receiptOf(wallet, nonce);
      chain.accounts.set(at, receiptAccount(fixture, at, wallet, fields));
      return at;
    },
    closeStake: async (wallet, nonce) => {
      chain.accounts.delete(await receiptOf(wallet, nonce));
    },
  };
}

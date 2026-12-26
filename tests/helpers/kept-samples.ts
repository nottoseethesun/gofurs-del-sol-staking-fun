/**
 * Test helper: a made-up past of the chain, for the tests of what the
 * page's browser keeps of it (`lib/staking/kept-past.ts`,
 * `kept-schema.ts` and `kept-exchange.ts`).
 *
 * The past is of the model pool and its one wallet
 * (`staking-model.ts`), on a network whose genesis hash is a made-up
 * address. It is given twice: as the app holds it, and as a browser
 * keeps it, written out by hand.
 *
 * - **The pool's past.** The pool opened on 2025-06-15 at 15:06:40 UTC.
 *   Three transactions named it that day, none on the two days after,
 *   one on 2025-06-18 and twelve on 2025-06-19. The list was taken
 *   through slot 2,600, in which two transactions were taken.
 * - **The wallet's past.** Stake number 0 held 4 tokens for 60 days,
 *   which were unstaked, and holds an open stake now. Number 1 has
 *   nothing final. Number 2 held one stake, which was unstaked.
 *
 * Both were read on 2025-06-20 at 06:13:20 UTC.
 *
 * A kept past is checked before it is used, and a signature must be
 * base58 of 64 to 88 characters. So the signatures here are made as
 * the dummy addresses are (`addresses.ts`): 64 bytes, all zero but the
 * last, which encode as base58 that is almost all `1`s. That fits the
 * check, and is low in entropy for the secret scanner.
 *
 * @module
 */
import { getBase58Decoder, type Address } from "@solana/kit";
import { receiptAddress } from "../../lib/staking/addresses.ts";
import type { HandKeptBody } from "../../lib/staking/api-paths.ts";
import { apiBodies } from "../../lib/staking/api-schema.ts";
import type { PoolPast } from "../../lib/staking/history.ts";
import type {
  KeptOf,
  KeptPool,
  KeptWallet,
  KeptWalletOf,
  WalletKept,
} from "../../lib/staking/kept-past.ts";
import { dummyAddress } from "./addresses.ts";
import { model } from "./staking-model.ts";

/** When the sample pasts were read: 2025-06-20 06:13:20 UTC, in ms. */
export const SAMPLE_READ_AT = 1_750_400_000_000;

/** That moment, as a log line writes it. */
export const SAMPLE_READ_TEXT = "2025-06-20T06:13:20.000Z";

/**
 * The genesis hash of the samples' network: a made-up address.
 *
 * @returns The hash.
 */
function genesis(): Address {
  return dummyAddress(60);
}

/** When the samples' pool opened: 2025-06-15 15:06:40 UTC, in seconds. */
const OPENED_AT = 1_750_000_000;

/**
 * Builds a made-up signature.
 *
 * @param n - Which one, 0 to 255.
 * @returns The signature, in base58: 64 or 65 characters, all `1` but
 *   the last one or two.
 */
export function dummySignature(n: number): string {
  const bytes = new Uint8Array(64);
  bytes[63] = n;
  return getBase58Decoder().decode(bytes);
}

/** What a page hands over of the chain's past: each part may be left out. */
export interface HandedParts {
  /** The pool's past, as the page's browser kept it. */
  readonly pool?: unknown;
  /** The connected wallet. */
  readonly wallet?: unknown;
  /** That wallet's past, as the page's browser kept it. */
  readonly walletPast?: unknown;
}

/**
 * Writes what a page hands over of the kept past as the app's server
 * reads it: sent as a text, and past the check of the request's body
 * (`lib/staking/api-schema.ts`).
 *
 * @param parts - The pool's past, the wallet and the wallet's past.
 * @returns The body, as the staking service is handed it.
 * @throws {Error} When the check of the body refuses it.
 */
export function handedOver(parts: HandedParts): HandKeptBody {
  const sent: unknown = JSON.parse(JSON.stringify(parts));
  return apiBodies().handKept(sent);
}

/**
 * The network and the pool the samples are of.
 *
 * @returns The made-up genesis hash, and the model's stake pool.
 */
export function sampleOf(): KeptOf {
  return { genesisHash: genesis(), stakePool: model().stakePool };
}

/**
 * The network, the pool, the wallet and the reward vaults the sample
 * wallet's past is of.
 *
 * @returns Those of the model, with the made-up genesis hash.
 */
export function sampleWalletOf(): KeptWalletOf {
  const at = model();
  return {
    genesisHash: genesis(),
    stakePool: at.stakePool,
    program: at.program,
    wallet: at.wallet,
    rewardVaults: [at.tokenRewards, at.solRewards],
  };
}

/**
 * The final part of the sample pool's past, as the app holds it.
 *
 * @returns The past: sixteen transactions over five days.
 */
export function samplePoolPast(): PoolPast {
  return {
    edge: { slot: 2_600n, signatures: [dummySignature(1), dummySignature(2)] },
    openedAt: BigInt(OPENED_AT),
    days: [
      { day: "2025-06-15", transactions: 3 },
      { day: "2025-06-18", transactions: 1 },
      { day: "2025-06-19", transactions: 12 },
    ],
    readAt: SAMPLE_READ_AT,
  };
}

/**
 * The sample pool's past as a browser keeps it, written out by hand.
 *
 * 2025-06-15 is 20,254 days after 1970-01-01: 20,089 days to
 * 2025-01-01, 151 more to 1 June, and 14 more. The counts run from that
 * day through 2025-06-19, with a 0 for each day without a transaction.
 *
 * @returns The stored shape.
 */
export function storedPool(): KeptPool {
  return {
    genesis: genesis(),
    stakePool: model().stakePool,
    at: SAMPLE_READ_AT,
    edge: { slot: 2_600, signatures: [dummySignature(1), dummySignature(2)] },
    opened: OPENED_AT,
    from: 20_254,
    counts: [3, 0, 0, 1, 12],
  };
}

/**
 * What the app holds of the sample wallet's past. Each stake's receipt
 * is at the address the app works out for its number
 * (`lib/staking/addresses.ts`).
 *
 * @returns The stakes of numbers 0 and 2, with nothing for number 1.
 */
export async function sampleWalletKept(): Promise<WalletKept> {
  const at = model();
  const receipt = async (nonce: number): Promise<Address> =>
    receiptAddress(at.program, at.wallet, at.stakePool, nonce);
  const first = await receipt(0);
  const third = await receipt(2);
  return {
    rewardVaults: [at.tokenRewards, at.solRewards],
    numbers: [
      {
        edge: { slot: 2_400n, signatures: [dummySignature(13)] },
        stakes: [
          {
            nonce: 0,
            receipt: first,
            amount: 4_000_000n,
            lockupDuration: 5_184_000n,
            depositedAt: 1_740_000_000n,
            depositSignature: dummySignature(10),
            endedAt: 1_745_200_000n,
            withdrawSignature: dummySignature(11),
            paid: [0n, 100_000_000n],
            claims: 0,
          },
          {
            nonce: 0,
            receipt: first,
            amount: 12_345_678_901_234_567_890n,
            lockupDuration: 94_608_000n,
            depositedAt: 1_748_000_000n,
            depositSignature: dummySignature(12),
            endedAt: null,
            withdrawSignature: null,
            paid: [500_000n, 250_000_000n],
            claims: 2,
          },
        ],
      },
      null,
      {
        edge: { slot: 2_500n, signatures: [dummySignature(21)] },
        stakes: [
          {
            nonce: 2,
            receipt: third,
            amount: 1n,
            lockupDuration: 31_536_000n,
            depositedAt: 1_746_000_000n,
            depositSignature: dummySignature(20),
            endedAt: 1_749_000_000n,
            withdrawSignature: dummySignature(21),
            paid: [7n, 0n],
            claims: 5,
          },
        ],
      },
    ],
    readAt: SAMPLE_READ_AT,
  };
}

/**
 * The sample wallet's past as a browser keeps it, written out by hand:
 * each number that has a past with its number, each amount as digits,
 * the open stake with no end, and no receipt address anywhere.
 *
 * @returns The stored shape.
 */
export function storedWallet(): KeptWallet {
  const at = model();
  return {
    genesis: genesis(),
    stakePool: at.stakePool,
    rewardVaults: [at.tokenRewards, at.solRewards],
    wallet: at.wallet,
    at: SAMPLE_READ_AT,
    numbers: [
      {
        number: 0,
        edge: { slot: 2_400, signatures: [dummySignature(13)] },
        stakes: [
          {
            amount: "4000000",
            lockup: "5184000",
            from: 1_740_000_000,
            by: dummySignature(10),
            to: 1_745_200_000,
            end: dummySignature(11),
            paid: ["0", "100000000"],
            claims: 0,
          },
          {
            amount: "12345678901234567890",
            lockup: "94608000",
            from: 1_748_000_000,
            by: dummySignature(12),
            paid: ["500000", "250000000"],
            claims: 2,
          },
        ],
      },
      {
        number: 2,
        edge: { slot: 2_500, signatures: [dummySignature(21)] },
        stakes: [
          {
            amount: "1",
            lockup: "31536000",
            from: 1_746_000_000,
            by: dummySignature(20),
            to: 1_749_000_000,
            end: dummySignature(21),
            paid: ["7", "0"],
            claims: 5,
          },
        ],
      },
    ],
  };
}

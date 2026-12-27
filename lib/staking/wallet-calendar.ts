/**
 * The calendar file of a wallet (`calendar.ts`), put together from what
 * the app reads of the wallet: its open stakes, and the transaction
 * that made each.
 *
 * Only the wallet's past tells those transactions. So a file asked for
 * while that past is first read waits for it. A read that fails leaves
 * them unknown: the file is still written, and says how many stakes
 * lack theirs.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import type { CalendarFormat } from "./api-paths.ts";
import { calendarFile } from "./calendar.ts";
import type { PoolSnapshot } from "./pool-reader.ts";
import type { CalendarFileView, HistoryView } from "./view-types.ts";
import { stakeViewsOf } from "./views.ts";

/** What every calendar file of the app is written by. */
export interface CalendarHouse {
  /** The names it gives. */
  readonly names: {
    /** The app's name. */
    readonly app: string;
    /** The blockchain's name. */
    readonly blockchain: string;
    /** What the app calls the network. */
    readonly network: string;
  };
  /** Its times. */
  readonly calendar: {
    /** How long before a stake unlocks its reminder is set, in ms. */
    readonly reminderMs: number;
    /** How long each entry lasts, in ms. */
    readonly eventMs: number;
  };
}

/** One calendar file to write. */
export interface WalletCalendar {
  /** The wallet. */
  readonly wallet: Address;
  /** The pool, with the wallet in it. */
  readonly snapshot: PoolSnapshot;
  /** Reads the wallet's stakes over time. */
  readonly history: () => Promise<HistoryView>;
  /** The file's format. */
  readonly format: CalendarFormat;
  /** The time zone local times are given in: one this computer knows. */
  readonly zone: string;
  /** When the file is written, in milliseconds since 1970. */
  readonly generatedAt: number;
  /** The log. */
  readonly log: Log;
}

/**
 * Finds the transaction that made each of a wallet's open stakes.
 *
 * @param asked - The file to write.
 * @returns Each transaction's signature, by the stake's receipt; none
 *   at all when the wallet's past could not be read.
 */
async function madeBy(
  asked: WalletCalendar,
): Promise<ReadonlyMap<string, string | null>> {
  try {
    const { stakes } = await asked.history();
    return new Map(
      stakes
        .filter(({ open }) => open)
        .map((stake) => [stake.receipt, stake.depositSignature]),
    );
  } catch (error) {
    asked.log.warn(
      "[staking] could not read the transactions that made the " +
        `stakes of ${asked.wallet}: ${messageOf(error)}`,
    );
    return new Map();
  }
}

/**
 * Writes the calendar file of a wallet.
 *
 * @param house - What every file is written by.
 * @param asked - The file to write.
 * @returns The file.
 * @throws {UserError} When the wallet has no stake to put in it.
 */
export async function walletCalendar(
  house: CalendarHouse,
  asked: WalletCalendar,
): Promise<CalendarFileView> {
  const { wallet, snapshot, format, zone, generatedAt } = asked;
  const signatures = await madeBy(asked);
  const stakes =
    snapshot.wallet === null ? [] : stakeViewsOf(snapshot, snapshot.wallet);
  return calendarFile(format, {
    ...house.names,
    ...house.calendar,
    token: snapshot.shape.token,
    stakeToken: snapshot.shape.stakeToken,
    wallet,
    stakes: stakes.map((stake) => ({
      stake,
      signature: signatures.get(stake.receipt) ?? null,
    })),
    zone,
    generatedAt,
  });
}

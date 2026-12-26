/**
 * Who holds the token: every holder ranked by all it owns, in its
 * wallet and staked, and the part of that ranking a heat map shows.
 *
 * The chain keeps a token in token accounts, each with an owner. A
 * holder's tokens are the sum of its accounts. Staked tokens sit in
 * the stake pool's own vault, so the chain lists them under the pool.
 * Here they are counted to the wallets that staked them: each stake's
 * receipt names its owner and its amount. The pool's own accounts,
 * and the burn addresses, are left out of the ranking.
 *
 * @module
 */
import { isAddress, isOffCurveAddress, type Address } from "@solana/kit";
import { fractionOf } from "./math.ts";

/** One token account: who owns it, and what it holds. */
export interface TokenAccountRow {
  /** The account's owner. */
  readonly owner: Address;
  /** The tokens it holds. */
  readonly amount: bigint;
}

/** What one wallet has staked. */
export interface StakerTotals {
  /** The tokens staked. */
  readonly staked: bigint;
  /** The effective stake of its stakes, summed. */
  readonly effective: bigint;
  /** How many stakes it has open. */
  readonly stakes: number;
}

/** A holder, in the ranking. */
export interface Holder {
  /** Its place, from 1: the holder of the most is first. */
  readonly rank: number;
  /** The holder. */
  readonly owner: Address;
  /** The tokens in its own token accounts. */
  readonly held: bigint;
  /** The tokens it has staked. */
  readonly staked: bigint;
  /** The effective stake of its stakes. */
  readonly effective: bigint;
  /** All its tokens: held and staked. */
  readonly total: bigint;
  /** A name for a well-known account; `null` for any other. */
  readonly label: string | null;
  /**
   * Whether a program, not a person's key, controls it: a pool of an
   * exchange, for one.
   */
  readonly program: boolean;
}

/** What the ranking needs to know. */
export interface RankingInput {
  /** Every token account of the token. */
  readonly accounts: ReadonlyArray<TokenAccountRow>;
  /** What each wallet has staked, by wallet. */
  readonly stakers: ReadonlyMap<Address, StakerTotals>;
  /** Owners left out: the stake pool and the burn addresses. */
  readonly excluded: ReadonlySet<string>;
  /** Names for well-known accounts, by address. */
  readonly labels: ReadonlyMap<string, string>;
}

/**
 * Ranks every holder by all it owns.
 *
 * @param input - The token accounts, the stakes, and who is left out.
 * @returns The holders that own anything, the largest first. Holders
 *   of the same amount are in the order of their addresses, so the
 *   ranking is the same every time.
 */
export function rankHolders(input: RankingInput): ReadonlyArray<Holder> {
  const held = new Map<Address, bigint>();
  for (const account of input.accounts) {
    if (!input.excluded.has(account.owner)) {
      held.set(account.owner, (held.get(account.owner) ?? 0n) + account.amount);
    }
  }
  const owners = new Set<Address>([...held.keys(), ...input.stakers.keys()]);
  const rows = [...owners]
    .filter((owner) => !input.excluded.has(owner))
    .map((owner) => {
      const staker = input.stakers.get(owner);
      const inWallet = held.get(owner) ?? 0n;
      return {
        owner,
        held: inWallet,
        staked: staker?.staked ?? 0n,
        effective: staker?.effective ?? 0n,
        total: inWallet + (staker?.staked ?? 0n),
      };
    })
    .filter((row) => row.total > 0n)
    .sort((a, b) => {
      if (a.total !== b.total) {
        return a.total > b.total ? -1 : 1;
      }
      return a.owner < b.owner ? -1 : 1;
    });
  return rows.map((row, index) => ({
    ...row,
    rank: index + 1,
    label: input.labels.get(row.owner) ?? null,
    program: isOffCurveAddress(row.owner),
  }));
}

/** What a search for a wallet among the holders found. */
export type WalletSearch =
  /** Nothing was searched for. */
  | { readonly kind: "none" }
  /** The text is not a Solana address. */
  | { readonly kind: "invalid" }
  /** A Solana address that holds none of the token. */
  | { readonly kind: "absent"; readonly address: string }
  /** A holder. */
  | { readonly kind: "found"; readonly holder: Holder };

/**
 * Finds a wallet among the holders.
 *
 * Capital and small letters need not match: an address is found by its
 * letters alone when exactly one holder has them. An address differs
 * from every other in far more than its capitals, so the match is the
 * wallet meant.
 *
 * @param holders - The ranking.
 * @param typed - What was typed.
 * @returns What was found.
 */
export function searchHolder(
  holders: ReadonlyArray<Holder>,
  typed: string,
): WalletSearch {
  const text = typed.trim();
  if (text === "") {
    return { kind: "none" };
  }
  const lower = text.toLowerCase();
  const matches = holders.filter(
    (holder) => holder.owner.toLowerCase() === lower,
  );
  const exact = matches.find((holder) => holder.owner === text);
  const holder = exact ?? (matches.length === 1 ? matches[0] : undefined);
  if (holder !== undefined) {
    return { kind: "found", holder };
  }
  return isAddress(text)
    ? { kind: "absent", address: text }
    : { kind: "invalid" };
}

/** The part of the ranking a heat map shows. */
export interface HeatmapWindow {
  /** The holders shown, in rank order. */
  readonly holders: ReadonlyArray<Holder>;
  /**
   * `top`: the largest holders. `around`: the searched wallet with its
   * neighbors above and below.
   */
  readonly mode: "top" | "around";
  /** The searched wallet's rank, when it is among those shown. */
  readonly highlight: number | null;
}

/**
 * Chooses the holders a heat map shows.
 *
 * @param holders - The ranking.
 * @param found - The searched wallet, when it is a holder.
 * @param top - How many of the largest holders are shown.
 * @param neighbors - How many holders above, and below, a searched
 *   wallet are shown, when it is not among the largest.
 * @returns The window.
 */
export function heatmapWindow(
  holders: ReadonlyArray<Holder>,
  found: Holder | null,
  top: number,
  neighbors: number,
): HeatmapWindow {
  if (found === null || found.rank <= top) {
    return {
      holders: holders.slice(0, top),
      mode: "top",
      highlight: found?.rank ?? null,
    };
  }
  const first = Math.max(0, found.rank - 1 - neighbors);
  return {
    holders: holders.slice(first, found.rank + neighbors),
    mode: "around",
    highlight: found.rank,
  };
}

/** One square of the heat maps, for the page. */
export interface HeatCell {
  /** The holder's rank. */
  readonly rank: number;
  /** The holder. */
  readonly owner: string;
  /** A name for a well-known account; `null` for any other. */
  readonly label: string | null;
  /** Whether a program controls it. */
  readonly program: boolean;
  /** All its tokens: held and staked. */
  readonly total: string;
  /** The tokens it has staked. */
  readonly staked: string;
  /** Its tokens, as a share of the circulating supply. */
  readonly supplyShare: number;
  /** Its shares, as a share of the staking pool's. */
  readonly poolShare: number;
}

/**
 * A holder as a heat map square.
 *
 * @param holder - The holder.
 * @param circulating - The circulating supply.
 * @param totalWeightedStake - Every open stake's effective stake.
 * @returns The square.
 */
export function heatCell(
  holder: Holder,
  circulating: bigint,
  totalWeightedStake: bigint,
): HeatCell {
  return {
    rank: holder.rank,
    owner: holder.owner,
    label: holder.label,
    program: holder.program,
    total: holder.total.toString(),
    staked: holder.staked.toString(),
    supplyShare: fractionOf(holder.total, circulating),
    poolShare: fractionOf(holder.effective, totalWeightedStake),
  };
}

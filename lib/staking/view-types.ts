/**
 * What the server tells the page about the pool, a wallet and a stake
 * being considered: the shapes of its answers. The server builds them
 * (`views.ts`, `history-view.ts`, `kept-past.ts`) and the page shows
 * them.
 *
 * Every token amount is a string of digits, in the token's smallest
 * unit, since a number would lose the digits of a large amount. Every
 * time is in milliseconds since 1970. Every share is a fraction: 0.25
 * for a quarter.
 *
 * This module holds types only.
 *
 * @module
 */
import type { PoolFlags } from "./flags.ts";
import type { PoolActivity } from "./history.ts";
import type { KeptPool, KeptWallet } from "./kept-past.ts";

/** How a token is shown. */
export interface TokenView {
  /** The token's mint. */
  readonly mint: string;
  /** Its ticker. */
  readonly symbol: string;
  /** Its full name. */
  readonly name: string;
  /** How many decimal places its smallest unit is. */
  readonly decimals: number;
}

/** One of the pool's reward vaults. */
export interface RewardView {
  /** The vault's place among the pool's ten, from 0. */
  readonly index: number;
  /** The vault's token account. */
  readonly vault: string;
  /** The token it pays. */
  readonly token: TokenView;
  /** The vault's balance: rewards not yet claimed. */
  readonly waiting: string;
  /** The part of the balance the pool has yet to count. */
  readonly uncounted: string;
  /**
   * What one whole staked token at the base weight has earned since
   * the vault opened, in the reward's smallest unit.
   */
  readonly perTokenAtBaseWeight: string;
}

/** The pool. */
export interface PoolView {
  /** The slot the figures are from. */
  readonly slot: string;
  /** The chain's clock at that slot. */
  readonly chainTime: number;
  /** The token that is staked. */
  readonly token: TokenView;
  /** The token a staker receives for a stake. */
  readonly stakeToken: TokenView;
  /** The tokens staked. */
  readonly staked: string;
  /** The token's supply. */
  readonly supply: string;
  /** The tokens the burn addresses hold. */
  readonly burned: string;
  /** The supply less the burned tokens. */
  readonly circulating: string;
  /** The tokens staked, as a share of the circulating supply. */
  readonly stakedShare: number;
  /**
   * Every open stake's shares, summed. A stake's shares are its tokens
   * times its weight, in the staked token's smallest unit.
   */
  readonly totalShares: string;
  /** The staking token's supply. */
  readonly stakeSupply: string;
  /** The total shares over the tokens staked. */
  readonly averageWeight: number;
  /** The weight of the shortest lock-up. */
  readonly baseWeight: number;
  /** The weight of the longest lock-up. */
  readonly maxWeight: number;
  /** The shortest lock-up, in seconds. */
  readonly minLockupSeconds: number;
  /** The longest lock-up, in seconds. */
  readonly maxLockupSeconds: number;
  /** The pool's switches. */
  readonly flags: PoolFlags;
  /** The pool's reward vaults, in the pool's order. */
  readonly rewards: ReadonlyArray<RewardView>;
}

/** A wallet's token account, which may not exist yet. */
export interface HoldingView {
  /** The token account's address. */
  readonly address: string;
  /** Whether the account exists. */
  readonly exists: boolean;
  /** The tokens it holds. */
  readonly amount: string;
}

/** One of a wallet's stakes. */
export interface StakeView {
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The receipt's address. */
  readonly receipt: string;
  /** The tokens staked. */
  readonly amount: string;
  /** The stake's shares: its tokens times its weight. */
  readonly shares: string;
  /** The stake's weight. */
  readonly weight: number;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: number;
  /** When the stake was made. */
  readonly depositedAt: number;
  /** When its lock-up ends. */
  readonly unlocksAt: number;
  /**
   * Whether its lock-up has ended, by the chain's clock. A stake whose
   * lock-up runs can be unstaked too while the pool allows early
   * withdrawals (`PoolView.flags`).
   */
  readonly unlocked: boolean;
  /** The staking tokens unstaking it burns. */
  readonly stakeTokens: string;
  /** Its shares, as a share of the pool's. */
  readonly poolShare: number;
  /**
   * What it may claim from each reward vault, in the pool's order. It
   * is also all the stake is projected to have to claim when its
   * lock-up ends: the program pays only what is sent to a reward
   * vault, and nothing is scheduled.
   */
  readonly claimable: ReadonlyArray<string>;
}

/** A share, and its Sea Creature size. */
export interface SizedShare {
  /** The share, as a fraction. */
  readonly share: number;
  /** Its Sea Creature size. */
  readonly seaCreature: string;
}

/** A wallet's place in the pool. */
export interface WalletView {
  /** The wallet. */
  readonly address: string;
  /** The wallet's SOL, in lamports. */
  readonly lamports: string;
  /** The wallet's account of the token that is staked. */
  readonly tokens: HoldingView;
  /** The wallet's account of the staking token. */
  readonly stakeTokens: HoldingView;
  /** The wallet's account for each reward, in the pool's order. */
  readonly rewards: ReadonlyArray<HoldingView>;
  /** The wallet's open stakes. */
  readonly stakes: ReadonlyArray<StakeView>;
  /** The tokens the wallet has staked. */
  readonly staked: string;
  /** The wallet's shares. */
  readonly shares: string;
  /** What the wallet may claim from each reward vault. */
  readonly claimable: ReadonlyArray<string>;
  /** Its tokens, staked or not, as a share of the circulating supply. */
  readonly ofSupply: SizedShare;
  /** Its shares, as a share of the pool's. */
  readonly ofPool: SizedShare;
  /** The number its next stake takes; `null` when none is left. */
  readonly freeNonce: number | null;
  /** How many stake numbers the app looks up for a wallet. */
  readonly slotsLookedUp: number;
  /**
   * The staking tokens the wallet lacks to unstake all its stakes; "0"
   * when it holds enough.
   */
  readonly stakeTokensShort: string;
}

/** A stake being considered. */
export interface PreviewView {
  /** The tokens to stake. */
  readonly amount: string;
  /** The lock-up the program would record, in seconds. */
  readonly lockupSeconds: number;
  /** The stake's weight. */
  readonly weight: number;
  /** The shares it would have. */
  readonly shares: string;
  /** The staking tokens it would mint. */
  readonly stakeTokens: string;
  /** When its lock-up would end, were it made now. */
  readonly unlocksAt: number;
  /** The stake alone, as a share of the circulating supply. */
  readonly stakeOfSupply: SizedShare;
  /** The stake alone, as a share of the pool after it. */
  readonly stakeOfPool: SizedShare;
  /**
   * The wallet's shares after the stake, as a share of the pool after
   * it; `null` when no wallet was named.
   */
  readonly walletOfPool: SizedShare | null;
  /** The wallet's share of the pool now; `null` when no wallet was named. */
  readonly walletOfPoolNow: SizedShare | null;
}

/** What a token is worth, as far as a price service says. */
export interface PriceView {
  /** What one whole token is worth, in US dollars. */
  readonly usd: number;
  /** When the price is from. */
  readonly at: number;
  /** The service that gave it. */
  readonly source: string;
}

/** A calendar file of a wallet's unlock dates. */
export interface CalendarFileView {
  /** The name to save the file under. */
  readonly filename: string;
  /** The file's media type. */
  readonly type: string;
  /** The file's text. */
  readonly content: string;
  /** How many stakes the file holds. */
  readonly stakes: number;
  /** How many of them lack the transaction that made them. */
  readonly withoutTransaction: number;
}

/** One of a wallet's stakes, past or present, on the timeline. */
export interface StakeSpanView {
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The receipt's address. */
  readonly receipt: string;
  /** Whether the stake is open now. */
  readonly open: boolean;
  /** The tokens staked. */
  readonly amount: string;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: number;
  /** When the stake was made. */
  readonly depositedAt: number;
  /** When its lock-up ends, or ended. */
  readonly unlocksAt: number;
  /**
   * When it was unstaked; `null` while it is open, and for a stake
   * whose unstake the app could not find.
   */
  readonly endedAt: number | null;
  /** The stake's weight; `null` when it cannot be worked out. */
  readonly weight: number | null;
  /** The stake's shares; `null` when they cannot be worked out. */
  readonly shares: string | null;
  /**
   * What it has been paid from each reward vault, in the pool's order:
   * every claim, and its unstake. `null` when its past transactions, or
   * its unstake among them, were not read.
   */
  readonly paid: ReadonlyArray<string> | null;
  /**
   * What it may claim now from each reward vault, in the pool's order:
   * nothing once it is unstaked.
   */
  readonly claimable: ReadonlyArray<string>;
  /** How many transactions claimed its rewards; `null` when not read. */
  readonly claims: number | null;
  /** The transaction that made it; `null` when it was not found. */
  readonly depositSignature: string | null;
  /** The transaction that unstaked it; `null` when there is none. */
  readonly withdrawSignature: string | null;
}

/** A wallet's stakes over time. */
export interface HistoryView {
  /** The wallet. */
  readonly wallet: string;
  /** The chain's clock when the open stakes were read. */
  readonly chainTime: number;
  /** Each stake, oldest first. */
  readonly stakes: ReadonlyArray<StakeSpanView>;
  /**
   * Whether every past transaction of the wallet's stakes was read. A
   * stake may be missing, or lack what it was paid, when this is
   * `false`.
   */
  readonly complete: boolean;
  /** How many stake numbers were looked at, from the first. */
  readonly numbersRead: number;
  /** When the wallet's past was read. */
  readonly readAt: number;
}

/** How far the read of a wallet's past has got. */
export interface HistoryProgressView {
  /** Whether a read is under way. */
  readonly reading: boolean;
  /** The stake numbers looked at so far. */
  readonly numbers: number;
  /** The past transactions read so far. */
  readonly transactions: number;
}

/** What the app answers with, when it is handed a wallet's kept past. */
export interface KeptTakenView {
  /**
   * The wallet's stakes over time, as the app holds them now, with no
   * read of the wallet's past; `null` when nothing is held of it. They
   * are told as complete: the read that follows says whether they are.
   */
  readonly history: HistoryView | null;
}

/** What is worth keeping of the chain's past, for the browser to keep. */
export interface KeptView {
  /** The pool's past; `null` where the app holds none that is whole. */
  readonly pool: KeptPool | null;
  /** A wallet's past; `null` when there is none to keep. */
  readonly wallet: KeptWallet | null;
}

/** What a read of a wallet's past found. */
export interface WalletPastView {
  /** The wallet's stakes over time. */
  readonly history: HistoryView;
  /** What the browser is to keep. */
  readonly keep: KeptView;
}

/** What a read of the pool's past found. */
export interface PoolPastView {
  /** The transactions that named the pool, counted by day. */
  readonly activity: PoolActivity;
  /** When the pool's first transaction was; `null` while not known. */
  readonly openedAt: number | null;
  /**
   * Why what is new could not be read, in a sentence for the person. The
   * rest is of an earlier read then. It is `null` when all went well.
   */
  readonly behind: string | null;
  /** What the browser is to keep. */
  readonly keep: KeptView;
}

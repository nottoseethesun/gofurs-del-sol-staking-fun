/**
 * What the page says in the place of a wallet's figures while it has
 * none: because no wallet is connected, because the one that is
 * connected is still being read, or because that read failed.
 *
 * The three are told apart in every part of the page. A page that asks
 * a person to connect a wallet while theirs is connected says what is
 * not so, and leaves them with nothing to do about it.
 *
 * Nothing here touches the page.
 *
 * @module
 */

/** Why the page has no figures of a wallet. */
export type WalletUnread =
  /** No wallet is connected. */
  | "none"
  /** One is connected, and is being read. */
  | "reading"
  /** One is connected, and could not be read. */
  | "failed";

/** What the parts of the page say in the place of a wallet's figures. */
export interface UnreadWords {
  /**
   * In the card "Your stakes"; empty with no wallet connected, when the
   * card's own markup says what connecting one shows.
   */
  readonly card: string;
  /** Over the field for the amount to stake. */
  readonly amount: string;
  /** On the button of the stake form. */
  readonly button: string;
  /** Beside that button; empty for nothing. */
  readonly stake: string;
  /** Under "your size", in the Stats section. */
  readonly size: string;
  /** In the place of the timeline of the wallet's stakes. */
  readonly timeline: string;
}

/** The words, by why there are no figures. */
export const UNREAD_WORDS: Readonly<Record<WalletUnread, UnreadWords>> = {
  none: {
    card: "",
    amount: "Connect a wallet to see how much you can stake.",
    button: "Connect a wallet to stake",
    stake: "",
    size: "connect a wallet to see it",
    timeline: "Connect a wallet to see its stakes over time.",
  },
  reading: {
    card: "Reading this wallet's tokens, stakes and rewards from the network…",
    amount: "Reading how much this wallet can stake…",
    button: "Stake",
    stake: "The wallet is being read from the network.",
    size: "reading the wallet…",
    timeline: "Reading this wallet's stakes…",
  },
  failed: {
    card:
      "This wallet is connected, and could not be read from the network " +
      "just now. The page tries again by itself.",
    amount: "How much this wallet can stake could not be read just now.",
    button: "Stake",
    stake:
      "Staking waits until this wallet is read. The page tries again by " +
      "itself.",
    size: "the wallet could not be read",
    timeline:
      "This wallet's stakes could not be read just now. The page tries " +
      "again by itself.",
  },
};

/**
 * Says why the page has no figures of a wallet, when it has none.
 *
 * @param address - The connected wallet's address; `null` for none.
 * @param hasFailed - Whether the latest read of that wallet failed.
 * @returns Why.
 */
export function whyUnread(
  address: string | null,
  hasFailed: boolean,
): WalletUnread {
  if (address === null) {
    return "none";
  }
  return hasFailed ? "failed" : "reading";
}

/**
 * What the page's log says of the app's answers: a read of the pool and
 * the wallet, the Stats figures, the pool's past and a wallet's, a
 * transaction, and the providers of the chain's past.
 *
 * Each line can be understood by itself. So it names the wallet it is
 * about, each amount has its token beside it, and each count says what
 * was counted. The lines are worded as the server's are
 * (`lib/staking/log-lines.ts`), so the two logs can be read side by
 * side. A transaction has the same name in both: the app's id for it,
 * then its signature.
 *
 * Everything here is public on the chain, or the app's own. No line
 * holds a key, a provider's address, or what a person typed.
 *
 * @module
 */
import type { TxView } from "../../../lib/chain/tx-tracker.ts";
import type { HistoryProvidersView } from "../../../lib/rpc/history-providers.ts";
import { txText } from "../../../lib/staking/log-lines.ts";
import type { OverviewView } from "../../../lib/staking/service.ts";
import type { StatsView } from "../../../lib/staking/stats.ts";
import type {
  HistoryView,
  PoolPastView,
} from "../../../lib/staking/view-types.ts";
import { tokenText } from "./format.ts";

/**
 * Says what a read of the pool and the connected wallet found.
 *
 * @param view - What it found.
 * @returns The line, with its tag.
 */
export function overviewLine(view: OverviewView): string {
  const { pool, wallet, prices } = view;
  const priced = Object.keys(prices).length;
  const connected =
    wallet === null
      ? "wallet= none connected"
      : `wallet= ${wallet.address}, open stakes= ${wallet.stakes.length}, ` +
        `staked= ${tokenText(wallet.staked, pool.token)}, ` +
        `liquid= ${tokenText(wallet.tokens.amount, pool.token)}`;
  return (
    `[overview] slot= ${pool.slot}, pool staked= ` +
    `${tokenText(pool.staked, pool.token)}, prices= ${priced}, ${connected}`
  );
}

/**
 * Says what a read of the Stats section's figures found.
 *
 * @param view - What it found.
 * @returns The line, with its tag.
 */
export function statsLine(view: StatsView): string {
  return (
    `[stats] slot= ${view.slot}, open stakes= ${view.openStakes}, ` +
    `stakers= ${view.stakers}, holders= ${view.holders}`
  );
}

/**
 * Says what a read of the pool's past found.
 *
 * @param view - What it found.
 * @returns The line, with its tag.
 */
export function activityLine(view: PoolPastView): string {
  const { activity, behind } = view;
  return (
    `[stats] the pool's past: days with a transaction= ` +
    `${activity.days.length}, whole= ${activity.complete}, read ` +
    `${new Date(activity.readAt).toISOString()}` +
    (behind === null ? "" : `, and no later: ${behind}`)
  );
}

/**
 * Says what a read of a wallet's stakes over time found.
 *
 * @param view - What it found.
 * @returns The line, with its tag.
 */
export function historyLine(view: HistoryView): string {
  const open = view.stakes.filter((stake) => stake.open).length;
  return (
    `[history] wallet= ${view.wallet}: stakes= ${view.stakes.length}, ` +
    `open= ${open}, stake numbers looked at= ${view.numbersRead}, ` +
    `whole= ${view.complete}, read ${new Date(view.readAt).toISOString()}`
  );
}

/**
 * Says what became of a transaction, and which it is.
 *
 * @param view - The transaction.
 * @param what - What became of it, such as `signed in the wallet`.
 * @param more - What else there is to say, from its comma or colon on.
 * @returns The line, with its tag.
 */
export function txLine(view: TxView, what: string, more = ""): string {
  const name =
    view.signature === null
      ? `id= ${view.id}`
      : `id= ${view.id}, signature= ${view.signature}`;
  return (
    `[tx] ${what}: ${txText(view.summary)}, wallet= ${view.wallet}, ` +
    `${name}${more}`
  );
}

/**
 * Says in which order the providers of the chain's past are asked.
 *
 * @param view - The providers.
 * @returns The line, with its tag. A provider is named, and its address
 *   is not: the address can hold a key.
 */
export function providersLine(view: HistoryProvidersView): string {
  const names = view.providers.map(({ name }) => name);
  return `[rpc] the chain's past is asked of, in order: ${names.join(", ")}`;
}

/**
 * The card "Your stakes", at the top of the page: the connected
 * wallet's totals, its Sea Creature sizes, and each of its open
 * stakes with what it may claim.
 *
 * The card is drawn again at every read of the wallet. Each stake
 * keeps its row from one read to the next (`stake-row.ts`). With no
 * wallet connected, the card says what connecting one shows.
 *
 * Above the stakes stand two totals, each with its value in US
 * dollars: the tokens staked, and the tokens the wallet holds
 * unstaked ("liquid"). Below them stand two Sea Creature sizes: the
 * wallet's share of the staking pool, and its liquid and staked
 * tokens together as a share of the circulating supply.
 *
 * @module
 */
import type {
  PoolView,
  StakeView,
  WalletView,
} from "../../../lib/staking/view-types.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import type { AppInfo } from "../server/routes.ts";
import { shareText, sizeText, solText, tokenText } from "./format.ts";
import { showAddress } from "./links.ts";
import type { TokenMarks } from "./marks.ts";
import { noteOf } from "./notices.ts";
import {
  claimablePieces,
  createStakeRow,
  type RowActions,
  type StakeRow,
} from "./stake-row.ts";
import { pricesText, worthText, type Prices } from "./usd.ts";

/** One read of the pool and the wallet. */
export interface WalletRead {
  /** The pool. */
  readonly pool: PoolView;
  /** The wallet; `null` when none is connected. */
  readonly wallet: WalletView | null;
  /** The prices. */
  readonly prices: Prices;
}

/** What the card uses from the rest of the page. */
export interface StakesPanelDeps {
  /** What the server told the page when it opened. */
  readonly info: AppInfo;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** What a stake's buttons do. */
  readonly actions: RowActions;
  /** Why no action can be taken now; `null` when one can. */
  readonly held: () => string | null;
}

/** The card "Your stakes". */
export interface StakesPanel {
  /** Draws a read of the pool and the wallet. */
  readonly draw: (read: WalletRead) => void;
  /** Draws the stakes' buttons again, as what holds an action changes. */
  readonly redraw: () => void;
  /** Whether rewards in wrapped SOL are to arrive as SOL. */
  readonly unwrap: () => boolean;
}

/** What the unwrap option says under its label. */
const UNWRAP_HINT =
  "A claim or an unstake then closes this wallet's wrapped SOL account, " +
  "which turns all the wrapped SOL in it into SOL, not only the reward.";

/**
 * What the card warns of, for a wallet.
 *
 * @param pool - The pool.
 * @param wallet - The wallet.
 * @returns Each warning, in a sentence.
 */
export function walletWarnings(
  pool: PoolView,
  wallet: WalletView,
): ReadonlyArray<string> {
  const warnings: Array<string> = [];
  if (BigInt(wallet.lamports) === 0n) {
    warnings.push(
      "This wallet holds no SOL. Every transaction needs a little SOL " +
        "for the network fee.",
    );
  }
  if (
    BigInt(wallet.stakeTokensShort) > 0n &&
    !pool.flags.withdrawIgnoresStakeTokens
  ) {
    warnings.push(
      `This wallet lacks ` +
        `${tokenText(wallet.stakeTokensShort, pool.stakeToken)} to unstake ` +
        "all its stakes. Unstaking returns the staking tokens a stake minted.",
    );
  }
  if (wallet.freeNonce === null) {
    warnings.push(
      `This wallet has used all ${wallet.slotsLookedUp} stake numbers the ` +
        "app looks up, so it cannot make another stake here.",
    );
  }
  return warnings;
}

/**
 * Builds the card.
 *
 * @param deps - What it uses from the rest of the page.
 * @returns The card.
 */
export function createStakesPanel(deps: StakesPanelDeps): StakesPanel {
  const { info, marks } = deps;
  const at = (id: string): HTMLElement => byId(`gofurs-${id}`, HTMLElement);
  const empty = at("wallet-empty");
  const full = at("wallet-full");
  const address = byId("gofurs-wallet-address", HTMLAnchorElement);
  const notes = at("wallet-notes");
  const unwrapOption = at("unwrap-option");
  const unwrapBox = byId("gofurs-unwrap", HTMLInputElement);
  const noStakes = at("stakes-empty");
  const list = byId("gofurs-stakes", HTMLUListElement);
  const calendar = at("calendar");
  const rows = new Map<string, StakeRow>();
  /*- The read last drawn, for the buttons' sake. */
  let last: WalletRead | null = null;
  /*- The option's state: what the person last set. */
  let unwrap = true;
  /*- The warnings last written. */
  let warned = "";

  unwrapBox.checked = unwrap;
  at("unwrap-hint").textContent = UNWRAP_HINT;
  unwrapBox.addEventListener("change", () => {
    unwrap = unwrapBox.checked;
  });

  const drawTotals = (pool: PoolView, wallet: WalletView): void => {
    const prices = last?.prices ?? {};
    const liquid = wallet.tokens.amount;
    showAddress(address, info, wallet.address, true);
    marks.put(at("total-staked"), { amount: wallet.staked, token: pool.token });
    at("total-staked-usd").textContent = worthText(
      [{ amount: wallet.staked, token: pool.token }],
      prices,
    );
    marks.put(at("total-liquid"), { amount: liquid, token: pool.token });
    at("total-liquid-usd").textContent = worthText(
      [{ amount: liquid, token: pool.token }],
      prices,
    );
    at("prices-text").textContent = pricesText(
      [pool.token, ...pool.rewards.map((reward) => reward.token)].filter(
        (token, index, all) =>
          all.findIndex((other) => other.mint === token.mint) === index,
      ),
      prices,
    );
    at("size-pool").textContent = sizeText(wallet.ofPool);
    at("size-pool-note").textContent = shareText(
      wallet.ofPool,
      "of the staking pool's shares",
    );
    at("size-supply").textContent = sizeText(wallet.ofSupply);
    at("size-supply-note").textContent = shareText(
      wallet.ofSupply,
      "of the circulating supply",
    );
    marks.put(
      at("wallet-claimable"),
      ...claimablePieces(wallet.claimable, pool),
    );
    at("wallet-stake-tokens").textContent = tokenText(
      wallet.stakeTokens.amount,
      pool.stakeToken,
    );
    at("wallet-sol").textContent = solText(wallet.lamports);
  };

  const drawNotes = (pool: PoolView, wallet: WalletView): void => {
    const warnings = walletWarnings(pool, wallet);
    const text = warnings.join("\n");
    if (text !== warned) {
      warned = text;
      notes.replaceChildren(
        ...warnings.map((warning) => noteOf("warning", warning)),
      );
    }
  };

  const rowOf = (stake: StakeView): StakeRow => {
    const known = rows.get(stake.receipt);
    if (known !== undefined) {
      return known;
    }
    const row = createStakeRow(marks, deps.actions);
    rows.set(stake.receipt, row);
    return row;
  };

  const drawStakes = (read: WalletRead, wallet: WalletView): void => {
    const held = deps.held();
    const open = new Set(wallet.stakes.map((stake) => stake.receipt));
    for (const [receipt, row] of rows) {
      if (!open.has(receipt)) {
        row.element.remove();
        rows.delete(receipt);
      }
    }
    wallet.stakes.forEach((stake, index) => {
      const row = rowOf(stake);
      row.fill({ stake, pool: read.pool, wallet, prices: read.prices, held });
      /*- A row moves only when it is out of place, so the focus stays. */
      if (list.children[index] !== row.element) {
        list.insertBefore(row.element, list.children[index] ?? null);
      }
    });
    setVisible(noStakes, wallet.stakes.length === 0);
    setVisible(calendar, wallet.stakes.length > 0);
  };

  const draw = (read: WalletRead): void => {
    last = read;
    const { pool, wallet } = read;
    setVisible(empty, wallet === null);
    setVisible(full, wallet !== null);
    if (wallet === null) {
      return;
    }
    drawTotals(pool, wallet);
    drawNotes(pool, wallet);
    setVisible(
      unwrapOption,
      pool.rewards.some((reward) => reward.token.mint === info.wrappedSolMint),
    );
    drawStakes(read, wallet);
  };

  return {
    draw,
    redraw: () => {
      const wallet = last?.wallet ?? null;
      if (last !== null && wallet !== null) {
        drawStakes(last, wallet);
      }
    },
    unwrap: () => unwrap,
  };
}

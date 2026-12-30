/**
 * The Stats section of the page: what the staking program's accounts
 * say of the pool as it stands, in tiles, six charts, a map of the
 * pool's activity day by day, the timeline of the pool's open stakes,
 * two heat maps, and a list of the largest stakers.
 *
 * The section reads its figures from the server (`API_PATHS.stats`),
 * when it is asked to and then by itself, once in every
 * `ClientInfo.statsRefreshMs` while the page is in view
 * (`lib/ui/next-read.ts`). Only the answer to the latest read is drawn
 * (`lib/ui/latest.ts`).
 *
 * The pool's past, for the activity map, is read in the same way, and
 * apart (`API_PATHS.activity`): it comes from the history providers, and
 * can take longer. While what is new in it cannot be read, it is asked
 * for sooner. The map then says why, and keeps the days it has.
 *
 * The status line says what is being read, and then when the figures
 * shown were read. A read that fails says so gently, and the figures
 * of the read before stay, with the time they are from. When no
 * figures were read yet, the failure is a notice the person can
 * dismiss.
 *
 * Some figures come from elsewhere: the page's entry hands the section
 * the pool at every read of it, the connected wallet, and the lock-up
 * the stake form shows. The charts, the heat maps and the list of
 * stakers write amounts of the staked token, so they are drawn once
 * both the figures and the pool are known. The pool's timeline
 * waits for both as well: the pool gives it the chain's clock and the
 * reward vaults. It values the stakes at today's prices, which come
 * with the pool, so it is drawn again when a price has changed. The
 * list marks the row of the connected wallet.
 *
 * @module
 */
import { formatAmount, formatShare } from "../../../lib/format-amount.ts";
import {
  API_PATHS,
  type ActivityBody,
  type StatsBody,
} from "../../../lib/staking/api-paths.ts";
import type { StatsView } from "../../../lib/staking/stats.ts";
import type {
  PoolPastView,
  PoolView,
  TokenView,
  WalletView,
} from "../../../lib/staking/view-types.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import { byId, onPress, setVisible, within } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { nextRead } from "../../../lib/ui/next-read.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { createActivityMap } from "./activity-map.ts";
import { readTheme } from "./chart-theme.ts";
import { createCharts } from "./charts.ts";
import type { ClientInfo } from "./client-info.ts";
import {
  DOT,
  MISSING,
  countText,
  localTime,
  shareText,
  sizeText,
  weightText,
} from "./format.ts";
import { createHeatmaps } from "./heatmaps.ts";
import type { PastKeeper } from "./kept-past.ts";
import type { LocalSettings } from "./local-settings.ts";
import { activityLine, statsLine } from "./log-lines.ts";
import type { Piece, TokenMarks } from "./marks.ts";
import { createPoolTimeline } from "./pool-timeline.ts";
import { sizeMark } from "./size-mark.ts";
import { createStakerList } from "./staker-list.ts";
import { samePrices, type Prices } from "./usd.ts";
import { createWalletSearch } from "./wallet-search.ts";
import { UNREAD_WORDS, type WalletUnread } from "./wallet-unread.ts";

/** What the Stats section uses from the rest of the client. */
export interface StatsPanelDeps {
  /** What the client knows from the start. */
  readonly info: ClientInfo;
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "along">;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** Opens the help topic of a key, as a circled "i" does. */
  readonly help: (key: string) => void;
  /** The keeping of the chain's past in this browser. */
  readonly keeper: Pick<PastKeeper, "keep" | "ofPool">;
  /** Called as the pool's past is asked for. */
  readonly pastAsked: () => void;
  /** Told when the pool opened, in ms since 1970, once that is known. */
  readonly opened: (at: number) => void;
}

/** The Stats section. */
export interface StatsPanel {
  /**
   * Reads the figures and the pool's past again. `fresh` asks the server
   * to read the chain again rather than answer from what it keeps.
   */
  readonly refresh: (fresh: boolean) => void;
  /**
   * Reads the pool's past again when it is missing, not whole or not up
   * to date, as after it is asked of another provider.
   */
  readonly readPast: () => void;
  /**
   * Draws what comes from the pool and from today's prices: called at
   * every read of the two.
   */
  readonly setPool: (pool: PoolView, prices: Prices) => void;
  /**
   * Draws "your size", and marks the wallet's row in the list of
   * stakers.
   *
   * @param wallet - The connected wallet; `null` when there are no
   *   figures of one.
   * @param why - Why there are none, for a wallet that is `null`.
   */
  readonly setWallet: (wallet: WalletView | null, why: WalletUnread) => void;
  /**
   * Marks a lock-up on the weight chart: the one the stake form shows;
   * `null` for none.
   */
  readonly setLockup: (days: number | null) => void;
}

/** What a read asks the server for. */
interface Ask {
  /** The address searched for in the heat maps; empty for none. */
  readonly wallet: string;
  /** Whether the server is to read the chain again. */
  readonly fresh: boolean;
}

/** The section's tiles. */
interface Tiles {
  /** Fills the tiles that come from the pool. */
  readonly pool: (pool: PoolView) => void;
  /** Fills the tiles that come from the section's own read. */
  readonly stats: (view: StatsView) => void;
  /** Fills "your size", or says why there is none. */
  readonly wallet: (wallet: WalletView | null, why: WalletUnread) => void;
}

/** How many decimal places a figure of the whole supply is written to. */
const SUPPLY_PLACES = 2;

/** What the status line says while a read is under way. */
const READING = "Reading every stake and every holder…";

/** What the status line says when the first read failed. */
const NOT_READ_YET = "The figures are not read yet.";

/** What a failure says when the server gave no sentence of its own. */
const COULD_NOT_READ =
  "The figures could not be read. Use “Read Again Now” to try once more.";

/** What stands in the map's place when the server gave no sentence. */
const PAST_NOT_READ =
  "The pool's past could not be read just now. The app tries again by " +
  "itself.";

/** What stands in each chart's place before the first read. */
const WAITING = "Reading…";

/** What stands in each chart's place while the pool is not read. */
const WAITING_FOR_POOL = "Waiting for the pool…";

/** What stands in each chart's place when the first read failed. */
const NO_FIGURES = "No figures yet.";

/**
 * Tells whether two tokens are written the same way.
 *
 * @param one - A token; `null` when none is known.
 * @param other - Another token.
 * @returns `true` when amounts of both read the same.
 */
function sameToken(one: TokenView | null, other: TokenView): boolean {
  return (
    one !== null &&
    one.mint === other.mint &&
    one.symbol === other.symbol &&
    one.decimals === other.decimals
  );
}

/**
 * Lists what one staked token has earned from each reward vault, a
 * line for each vault.
 *
 * @param pool - The pool.
 * @returns The pieces of the lines, for `TokenMarks.put`.
 */
function earnedPieces(pool: PoolView): Array<Piece> {
  if (pool.rewards.length === 0) {
    return ["no reward vault"];
  }
  return pool.rewards.flatMap((reward, at): Array<Piece> => {
    const earned = { amount: reward.perTokenAtBaseWeight, token: reward.token };
    return at === 0 ? [earned] : ["\n", earned];
  });
}

/**
 * Finds the section's tiles in the page.
 *
 * @param marks - Writes amounts of tokens.
 * @returns What fills the tiles.
 * @throws When the page lacks one of the tiles.
 */
function createTiles(marks: TokenMarks): Tiles {
  const tile = (name: string): HTMLElement =>
    byId(`gofurs-kpi-${name}`, HTMLElement);
  const stakedShare = tile("staked-share");
  const stakedMeter = byId("gofurs-kpi-staked-meter", HTMLMeterElement);
  const stakedNote = tile("staked-note");
  const stakers = tile("stakers");
  const stakes = tile("stakes");
  const weight = tile("weight");
  const shares = tile("shares");
  const supply = tile("supply");
  const burned = tile("burned");
  const holders = tile("holders");
  const earned = tile("earned");
  const sizeSupply = tile("size-supply");
  const sizeSupplyNote = tile("size-supply-note");
  const sizePool = tile("size-pool");
  const sizePoolNote = tile("size-pool-note");

  return {
    pool: (pool) => {
      const { token } = pool;
      /*- A figure of the whole supply is written to two places: the
          supply is a few thousand tokens, so whole tokens would hide
          a good part of a figure. */
      const whole = (amount: string): Piece => ({
        amount,
        token,
        places: SUPPLY_PLACES,
      });
      const share = formatShare(pool.stakedShare);
      stakedShare.textContent = share;
      stakedMeter.value = Math.min(1, Math.max(0, pool.stakedShare));
      stakedMeter.textContent = share;
      marks.put(
        stakedNote,
        whole(pool.staked),
        " of ",
        whole(pool.circulating),
      );
      weight.textContent =
        pool.averageWeight > 0 ? weightText(pool.averageWeight) : MISSING;
      /*- Shares are counted in the staked token's smallest unit, so
          they are written with its decimal places. They are no amount
          of tokens, and so carry no mark. */
      shares.textContent = `${formatAmount(
        BigInt(pool.totalShares),
        token.decimals,
        SUPPLY_PLACES,
      )} shares`;
      marks.put(supply, whole(pool.circulating));
      marks.put(burned, whole(pool.burned), " burned");
      marks.put(earned, ...earnedPieces(pool));
    },
    stats: (view) => {
      stakers.textContent = countText(view.stakers);
      stakes.textContent =
        view.openStakes === 1
          ? "1 open stake"
          : `${countText(view.openStakes)} open stakes`;
      holders.textContent = countText(view.holders);
    },
    wallet: (wallet, why) => {
      sizeSupply.replaceChildren(sizeMark(sizeText(wallet?.ofSupply ?? null)));
      sizePool.replaceChildren(sizeMark(sizeText(wallet?.ofPool ?? null)));
      sizeSupplyNote.textContent =
        wallet === null
          ? UNREAD_WORDS[why].size
          : shareText(wallet.ofSupply, "of the circulating supply");
      sizePoolNote.textContent =
        wallet === null
          ? UNREAD_WORDS[why].size
          : shareText(wallet.ofPool, "of the staking pool");
    },
  };
}

/**
 * Builds the Stats section. It reads nothing until `refresh` is called.
 *
 * @param deps - What the section uses from the rest of the page.
 * @returns The section.
 * @throws When the page lacks a part of the section, the stylesheet
 *   lacks one of the charts' colors, or the charts were not set up
 *   first (`setUpCharts` of `charts.ts`).
 */
export function createStatsPanel(deps: StatsPanelDeps): StatsPanel {
  const { info, marks } = deps;
  const theme = readTheme();
  const status = byId("gofurs-stats-status", HTMLParagraphElement);
  const spinner = within(status, ".gofurs-spinner", HTMLSpanElement);
  const words = within(status, ".gofurs-spinner + span", HTMLSpanElement);
  const again = byId("gofurs-stats-refresh", HTMLButtonElement);
  const notices = byId("gofurs-stats-notices", HTMLDivElement);
  const chartsHost = byId("gofurs-charts", HTMLDivElement);
  const mapsHost = byId("gofurs-heatmap-figures", HTMLDivElement);
  const listHost = byId("gofurs-staker-list", HTMLDivElement);
  const tiles = createTiles(marks);
  const charts = createCharts({
    host: chartsHost,
    info,
    marks,
    help: deps.help,
    theme,
  });
  /*- The activity map stands after the six charts, in their place. */
  const activity = createActivityMap({ host: chartsHost, help: deps.help });
  /*- The pool's timeline stands after the activity map. */
  const timeline = createPoolTimeline({
    host: chartsHost,
    info,
    marks,
    theme,
    help: deps.help,
  });
  const heatmaps = createHeatmaps({ host: mapsHost, info, marks, theme });
  const stakerList = createStakerList({
    host: listHost,
    info,
    marks,
    help: deps.help,
  });

  /*- The figures of the latest read that succeeded; none yet. */
  let view: StatsView | null = null;
  /*- The pool's past, as its latest read that succeeded told it. */
  let past: PoolPastView | null = null;
  /*- The staked token, once the pool is read. */
  let staked: TokenView | null = null;
  /*- The pool as it was last read; none yet. The pool's timeline is
      drawn from it. */
  let lastPool: PoolView | null = null;
  /*- Today's prices, as they came with that pool. */
  let prices: Prices = {};

  const say = (message: string): void => {
    charts.say(message);
    timeline.say(message);
    heatmaps.say(message);
    stakerList.say(message);
  };

  /*- Shows whether a read is under way. Figures that are being read
      again stay in place, dimmed. */
  const setBusy = (busy: boolean): void => {
    setVisible(spinner, busy);
    againPress.setOff(busy);
    for (const host of [chartsHost, mapsHost, listHost]) {
      host.classList.toggle("gofurs-dimmed", busy && view !== null);
    }
  };

  const clearNotice = (): void => {
    notices.replaceChildren();
    setVisible(notices, false);
  };

  const showNotice = (message: string): void => {
    const notice = cloneTemplate("gofurs-notice-template", HTMLDivElement);
    notice.classList.add("gofurs-notice-error");
    notice.setAttribute("role", "alert");
    part(notice, "text", HTMLParagraphElement).textContent = message;
    part(notice, "dismiss", HTMLButtonElement).addEventListener("click", () => {
      clearNotice();
      again.focus();
    });
    notices.replaceChildren(notice);
    setVisible(notices, true);
  };

  const drawTimeline = (): void => {
    if (view === null) {
      return;
    }
    if (lastPool === null) {
      timeline.say(WAITING_FOR_POOL);
    } else {
      timeline.draw(view, lastPool, prices);
    }
  };

  const drawFigures = (): void => {
    if (view === null) {
      return;
    }
    drawTimeline();
    if (staked === null) {
      charts.say(WAITING_FOR_POOL);
      heatmaps.say(WAITING_FOR_POOL);
      stakerList.say(WAITING_FOR_POOL);
      return;
    }
    charts.draw(view, staked);
    heatmaps.draw(view.heatmap, staked);
    stakerList.draw(view, staked);
  };

  const read = (fresh: boolean): void => {
    timer.disarm();
    words.textContent = READING;
    setBusy(true);
    void reader.ask({ wallet: search.wallet(), fresh });
  };

  const timer = nextRead(() => {
    read(false);
  });

  const search = createWalletSearch(() => {
    read(false);
  });

  const reader = latest<Ask, StatsView>({
    tag: "stats",
    what: "the pool's figures",
    load: (ask, signal) => {
      const body: StatsBody = { ...ask, ...deps.settings.along() };
      return postJson<StatsView>(API_PATHS.stats, body, signal);
    },
    draw: (next) => {
      pageLog.info(statsLine(next));
      view = next;
      clearNotice();
      words.textContent = `Read ${localTime(next.readAt)}${DOT}slot ${next.slot}`;
      setBusy(false);
      tiles.stats(next);
      search.show(next.heatmap);
      drawFigures();
      timer.arm(info.statsRefreshMs);
    },
    fail: (error) => {
      const message =
        error instanceof ApiError ? error.message : COULD_NOT_READ;
      if (view === null) {
        words.textContent = NOT_READ_YET;
        showNotice(message);
        say(NO_FIGURES);
      } else {
        const from = localTime(view.readAt);
        words.textContent = `${message} These figures are from ${from}.`;
      }
      setBusy(false);
      timer.arm(info.statsRefreshMs);
    },
  });

  const readPast = (fresh: boolean): void => {
    pastTimer.disarm();
    deps.pastAsked();
    void pastReader.ask({ fresh });
  };

  const pastTimer = nextRead(() => {
    readPast(false);
  });

  /*- Has the pool's past read again: sooner while it is not up to date. */
  const armPast = (isBehind: boolean): void => {
    pastTimer.arm(
      isBehind
        ? Math.min(info.refreshMs, info.statsRefreshMs)
        : info.statsRefreshMs,
    );
  };

  const pastReader = latest<Pick<Ask, "fresh">, PoolPastView>({
    tag: "stats",
    what: "the pool's past",
    load: (ask, signal) => {
      const body: ActivityBody = {
        ...ask,
        ...deps.keeper.ofPool(),
        ...deps.settings.along(),
      };
      return postJson<PoolPastView>(API_PATHS.activity, body, signal);
    },
    draw: (next) => {
      pageLog.info(activityLine(next));
      past = next;
      activity.draw(next.activity, next.behind);
      if (next.openedAt !== null) {
        deps.opened(next.openedAt);
      }
      deps.keeper.keep(next.keep);
      armPast(next.behind !== null);
    },
    fail: (error) => {
      const message = error instanceof ApiError ? error.message : PAST_NOT_READ;
      if (past === null) {
        activity.say(message);
      } else {
        past = { ...past, behind: message };
        activity.draw(past.activity, message);
      }
      armPast(true);
    },
  });

  const refresh = (fresh: boolean): void => {
    read(fresh);
    readPast(fresh);
  };

  const againPress = onPress(again, () => {
    refresh(true);
  });
  say(WAITING);
  activity.say(WAITING);

  return {
    refresh,
    readPast: () => {
      if (past?.activity.complete !== true || past.behind !== null) {
        readPast(true);
      }
    },
    setPool: (pool, read) => {
      tiles.pool(pool);
      const known = sameToken(staked, pool.token);
      const valued = samePrices(prices, read);
      lastPool = pool;
      staked = pool.token;
      prices = read;
      if (!known) {
        drawFigures();
      } else if (!valued) {
        drawTimeline();
      }
    },
    setWallet: (wallet, why) => {
      tiles.wallet(wallet, why);
      stakerList.setWallet(wallet?.address ?? null);
    },
    setLockup: charts.setLockup,
  };
}

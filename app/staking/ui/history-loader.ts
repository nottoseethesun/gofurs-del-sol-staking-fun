/**
 * The wallet's stakes over time, for the timeline below its stakes:
 * what is read, when, and what the person is told meanwhile.
 *
 * The open stakes come with every read of the wallet, at once. The
 * past ones, and what each stake was paid, must be read from the
 * wallet's old transactions, which takes from seconds to about a
 * minute the first time (`lib/staking/wallet-history.ts`). So the
 * timeline shows the open stakes right away, and gains the past when
 * it arrives. While the past is read, a line says how far the read has
 * got, from the server's own count.
 *
 * The past is read when a wallet is connected, after one of its
 * transactions settles, when the list of history providers is changed,
 * and when the person asks. It is not read again at every refresh of the
 * page. Only the answer to the latest read is drawn (`lib/ui/latest.ts`).
 *
 * What this browser kept of the wallet's past goes to the app with each
 * read (`kept-past.ts`), and what the read found is kept once it is over.
 * While the timeline has no past to show, the page first asks for the
 * stakes over time as the app holds them. It answers that at once, and
 * the timeline shows them while the app reads what is newer.
 *
 * @module
 */
import {
  API_PATHS,
  type HistoryBody,
  type ProgressBody,
} from "../../../lib/staking/api-paths.ts";
import type {
  HistoryProgressView,
  HistoryView,
  PoolView,
  StakeSpanView,
  StakeView,
  WalletPastView,
  WalletView,
} from "../../../lib/staking/view-types.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import { byId, onPress, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { bothTimes, countText } from "./format.ts";
import type { PastKeeper } from "./kept-past.ts";
import type { LocalSettings } from "./local-settings.ts";
import { historyLine } from "./log-lines.ts";
import type { Prices } from "./usd.ts";
import { UNREAD_WORDS, type WalletUnread } from "./wallet-unread.ts";

/** What the timeline draws. */
export interface TimelineFigures {
  /** The pool, as last read. */
  readonly pool: PoolView;
  /** The wallet's stakes, past and present, oldest first. */
  readonly stakes: ReadonlyArray<StakeSpanView>;
  /** The chain's clock, in milliseconds. */
  readonly now: number;
  /** Today's prices: every stake is valued at them. */
  readonly prices: Prices;
}

/** The timeline's chart, as far as the loader uses it. */
export interface TimelineChart {
  /** Draws the stakes. */
  readonly draw: (figures: TimelineFigures) => void;
  /** Shows a sentence in the chart's place. */
  readonly say: (message: string) => void;
}

/** The reading of a wallet's stakes over time. */
export interface HistoryLoader {
  /** Takes a read of the pool, the wallet and the prices. */
  readonly draw: (pool: PoolView, wallet: WalletView, prices: Prices) => void;
  /**
   * Lets go of the wallet whose past is shown, and says in the chart's
   * place why there are no figures of a wallet.
   */
  readonly unread: (why: WalletUnread) => void;
  /**
   * Reads the connected wallet's past again.
   *
   * @param fresh - Whether the server is to read the network again,
   *   whatever it has kept.
   */
  readonly refresh: (fresh: boolean) => void;
}

/** How often the page asks how far the read has got, in milliseconds. */
const PROGRESS_MS = 1_500;

/** What the chart shows while a wallet's past is not known yet. */
const OPEN_MEANWHILE = "The chart shows the open stakes meanwhile.";

/**
 * What the line says while a wallet's past is read.
 *
 * @param transactions - How many transactions were read so far.
 * @param isShown - Whether the chart shows an earlier reading of it.
 * @returns What the read has got to, and what the chart shows while it
 *   has no past to show.
 */
export function progressLine(transactions: number, isShown: boolean): string {
  const read =
    transactions === 1
      ? "1 transaction"
      : `${countText(transactions)} transactions`;
  const said =
    `Reading this wallet's past stakes from the network: ${read} read ` +
    "so far.";
  return isShown ? said : `${said} ${OPEN_MEANWHILE}`;
}

/**
 * What the line says while the timeline shows the past as it was kept.
 *
 * @param readAt - When the kept past was read.
 * @returns The sentence.
 */
export function keptLine(readAt: number): string {
  return (
    `These are this wallet's past stakes as they were read ` +
    `${bothTimes(readAt)}. Reading what is new from the network.`
  );
}

/**
 * What the line says when what is new could not be read, and the
 * timeline shows an earlier reading.
 *
 * @param readAt - When the reading shown was made.
 * @returns The sentence.
 */
export function staleLine(readAt: number): string {
  return (
    "What is new in this wallet's past stakes could not be read just " +
    `now. The chart shows them as they were read ${bothTimes(readAt)}.`
  );
}

/** What the line says when the past could not be read. */
const NOT_READ =
  "This wallet's past stakes could not be read just now, so the chart " +
  "shows its open stakes only.";

/** What the line says when only part of the past was read. */
const PARTLY_READ =
  "Part of this wallet's past could not be read, so a past stake may be " +
  "missing, or lack what it was paid.";

/**
 * An open stake as the timeline takes it, before its past is read.
 *
 * @param stake - The stake.
 * @returns The stake, with what it was paid not yet known.
 */
function provisional(stake: StakeView): StakeSpanView {
  return {
    nonce: stake.nonce,
    receipt: stake.receipt,
    open: true,
    amount: stake.amount,
    lockupSeconds: stake.lockupSeconds,
    depositedAt: stake.depositedAt,
    unlocksAt: stake.unlocksAt,
    endedAt: null,
    weight: stake.weight,
    shares: stake.shares,
    paid: null,
    claimable: stake.claimable,
    claims: null,
    depositSignature: null,
    withdrawSignature: null,
  };
}

/**
 * A stake the past has as open, once a later read of the wallet no
 * longer has it: it was unstaked since. When, and what it was paid as
 * it ended, is not known until the past is read again, and nothing of
 * it is left to claim. The app's server says the same of such a stake
 * (`lib/staking/history-view.ts`).
 *
 * @param span - The stake, as the past has it.
 * @returns The stake, as one that has ended.
 */
function endedSince(span: StakeSpanView): StakeSpanView {
  return {
    ...span,
    open: false,
    endedAt: null,
    paid: null,
    claimable: span.claimable.map(() => "0"),
    claims: null,
  };
}

/**
 * The stakes the timeline shows: the wallet's past as it was read,
 * brought up to date by the open stakes of the latest read.
 *
 * A stake number is used again once its stake is unstaked, so one
 * receipt address holds one stake after another. An open stake of the
 * past and an open stake of the latest read are the same stake when
 * they have one address and were made at one moment.
 *
 * @param history - The wallet's stakes over time; `null` before they
 *   are read.
 * @param open - The wallet's open stakes, as just read.
 * @param at - The chain's clock at that read of the open stakes.
 * @returns The stakes, oldest first. An open stake has what it may
 *   claim now. One made since the past was read stands with what it
 *   was paid not yet known. One the past has as open, and the latest
 *   read no longer has, stands as unstaked, with the time and what it
 *   was paid not known. A past that was read no earlier than the open
 *   stakes is shown as it is: it has the later word on them.
 */
export function timelineSpans(
  history: HistoryView | null,
  open: ReadonlyArray<StakeView>,
  at: number,
): ReadonlyArray<StakeSpanView> {
  if (history !== null && history.chainTime >= at) {
    return [...history.stakes];
  }
  const now = new Map(open.map((stake) => [stake.receipt, stake]));
  const shown = new Set<StakeView>();
  const spans: Array<StakeSpanView> = [];
  for (const span of history?.stakes ?? []) {
    const stake = span.open ? now.get(span.receipt) : undefined;
    if (stake !== undefined && stake.depositedAt === span.depositedAt) {
      shown.add(stake);
      spans.push({ ...span, claimable: stake.claimable });
    } else {
      spans.push(span.open ? endedSince(span) : span);
    }
  }
  for (const stake of open) {
    if (!shown.has(stake)) {
      spans.push(provisional(stake));
    }
  }
  return spans.sort((a, b) => a.depositedAt - b.depositedAt);
}

/**
 * Builds the reading of a wallet's stakes over time.
 *
 * @param chart - The timeline's chart.
 * @param keeper - The keeping of the chain's past in this browser.
 * @param settings - What the person set in this browser.
 * @param pastAsked - Called as a wallet's past is asked for.
 * @returns The reading.
 */
export function createHistoryLoader(
  chart: TimelineChart,
  keeper: Pick<PastKeeper, "hand" | "keep" | "ofWallet">,
  settings: Pick<LocalSettings, "along">,
  pastAsked: () => void,
): HistoryLoader {
  const status = byId("gofurs-timeline-status", HTMLParagraphElement);
  const again = byId("gofurs-timeline-retry", HTMLButtonElement);
  /*- The wallet whose past is shown, or being read. */
  let address: string | null = null;
  let history: HistoryView | null = null;
  /*- The latest read of the pool, the wallet's open stakes and the
      prices. */
  let last: {
    readonly pool: PoolView;
    readonly open: ReadonlyArray<StakeView>;
    readonly prices: Prices;
  } | null = null;
  /*- The timer of the next question about the read's progress. */
  let ticking: number | null = null;
  /*- Counts the reads, so that an older read's questions end. */
  let round = 0;
  /*- Whether the timeline shows the past as it was kept, while the
      app reads what is newer. */
  let showingKept = false;

  const drawChart = (): void => {
    if (last !== null) {
      chart.draw({
        pool: last.pool,
        stakes: timelineSpans(history, last.open, last.pool.chainTime),
        now: last.pool.chainTime,
        prices: last.prices,
      });
    }
  };

  const stopTicking = (): void => {
    round += 1;
    if (ticking !== null) {
      window.clearTimeout(ticking);
      ticking = null;
    }
    progress.cancel();
  };

  const progress = latest<string, HistoryProgressView>({
    tag: "history",
    what: "how far the read of the wallet's past has got",
    load: (wallet, signal) => {
      const body: ProgressBody = { wallet, ...settings.along() };
      return postJson<HistoryProgressView>(
        API_PATHS.historyProgress,
        body,
        signal,
      );
    },
    draw: (view) => {
      /*- While the past as it was kept is shown, its line stays. */
      if (view.reading && !showingKept) {
        status.textContent = progressLine(view.transactions, history !== null);
      }
    },
    /*- A count that could not be read changes nothing: the line keeps
        what it said. */
    fail: () => undefined,
  });

  const tick = (wallet: string, mine: number): void => {
    ticking = window.setTimeout(() => {
      ticking = null;
      void progress.ask(wallet).then(() => {
        if (mine === round) {
          tick(wallet, mine);
        }
      });
    }, PROGRESS_MS);
  };

  const reader = latest<{ wallet: string; fresh: boolean }, WalletPastView>({
    tag: "history",
    what: "the wallet's past stakes",
    load: async (ask, signal) => {
      /*- With nothing to show yet, the past is shown first as the app
          holds it, while it reads what is newer. */
      if (history === null) {
        const held = await keeper.hand(ask.wallet, signal);
        if (held !== null && ask.wallet === address) {
          pageLog.info(`${historyLine(held)}, as the app held it`);
          history = held;
          showingKept = true;
          status.textContent = keptLine(held.readAt);
          drawChart();
        }
      }
      const body: HistoryBody = {
        ...ask,
        ...keeper.ofWallet(ask.wallet),
        ...settings.along(),
      };
      return postJson<WalletPastView>(API_PATHS.history, body, signal);
    },
    draw: ({ history: view, keep }) => {
      pageLog.info(historyLine(view));
      stopTicking();
      history = view;
      showingKept = false;
      status.textContent = view.complete
        ? `This wallet's past stakes were read ${bothTimes(view.readAt)}.`
        : PARTLY_READ;
      offerAgain();
      drawChart();
      keeper.keep(keep);
    },
    fail: (error) => {
      stopTicking();
      showingKept = false;
      const said = history === null ? NOT_READ : staleLine(history.readAt);
      status.textContent =
        error instanceof ApiError && error.status !== 0
          ? `${said} ${error.message}`
          : said;
      offerAgain();
    },
  });

  const read = (fresh: boolean): void => {
    if (address === null) {
      return;
    }
    stopTicking();
    showingKept = false;
    status.textContent =
      history === null
        ? `Reading this wallet's past stakes from the network. ${OPEN_MEANWHILE}`
        : "Reading this wallet's past stakes from the network again.";
    /*- It is shown once a read is over, and then stays: a person who has
        just pressed it keeps the focus. */
    againPress.setOff(true);
    pastAsked();
    void reader.ask({ wallet: address, fresh });
    tick(address, round);
  };

  const againPress = onPress(again, () => {
    read(true);
  });
  const offerAgain = (): void => {
    setVisible(again, true);
    againPress.setOff(false);
  };
  chart.say(UNREAD_WORDS.none.timeline);

  return {
    unread: (why) => {
      address = null;
      history = null;
      showingKept = false;
      last = null;
      reader.cancel();
      stopTicking();
      status.textContent = "";
      setVisible(again, false);
      chart.say(UNREAD_WORDS[why].timeline);
    },
    draw: (pool, wallet, prices) => {
      last = { pool, open: wallet.stakes, prices };
      if (wallet.address !== address) {
        address = wallet.address;
        history = null;
        read(false);
      }
      drawChart();
    },
    refresh: read,
  };
}

/**
 * The page's entry: the one place where the page's code starts by
 * itself. Every other module only declares what this one calls.
 *
 * The page opens behind its Disclosure. Nothing is read from the
 * network, and no wallet is asked for anything, until the person has
 * acknowledged it. Then the page asks its server what it serves
 * (`API_PATHS.app`), builds its parts, and begins to read.
 *
 * One read keeps the page current: the overview, which holds the
 * pool, the connected wallet, the prices and the wallet's latest
 * transaction (`API_PATHS.overview`). The page asks for it when it
 * starts, when the wallet changes, when the person presses "Read again
 * now", after every action, and otherwise once in every
 * `AppInfo.refreshMs` while the page is in view. Only the answer to
 * the latest ask is drawn (`lib/ui/latest.ts`). A read that fails
 * says so gently, and the figures of the read before stay in place,
 * with the time they are from.
 *
 * @module
 */
import type { TxView } from "../../../lib/chain/tx-tracker.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import type { OverviewView } from "../../../lib/staking/service.ts";
import { ApiError, getJson, NOT_ANSWERING } from "../../../lib/ui/api.ts";
import { browserFacts, isSafari } from "../../../lib/ui/browser.ts";
import {
  askToPersist,
  browserStore,
  localStorageOrNull,
  storageManagerOrNull,
  storageNews,
} from "../../../lib/ui/browser-store.ts";
import { byId, setVisible, within } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import type { AppInfo } from "../server/routes.ts";
import { createActions } from "./actions.ts";
import { setUpCalendar } from "./calendar-download.ts";
import { readTheme } from "./chart-theme.ts";
import { setUpCharts } from "./charts.ts";
import { createConfirm } from "./confirm.ts";
import { createCopier } from "./copy.ts";
import { setUpDialogs } from "./dialogs.ts";
import { createDisclosure, type Disclosure } from "./disclosure.ts";
import { bothTimes } from "./format.ts";
import { createHelp, type Help } from "./help.ts";
import { createHistoryLoader } from "./history-loader.ts";
import { setUpKeptDialog } from "./kept-dialog.ts";
import { createPastKeeper, KEPT_KEY, type PastKeeper } from "./kept-past.ts";
import { tokenMarks } from "./marks.ts";
import { setUpMenus } from "./menus.ts";
import { createNotices, type Notices } from "./notices.ts";
import { createPoolPanel } from "./pool-panel.ts";
import { createSettingsDialogs } from "./settings-dialogs.ts";
import { createStakeForm } from "./stake-form.ts";
import { createStakeTimeline } from "./stake-timeline.ts";
import { createStakesPanel } from "./stakes-panel.ts";
import { createStatsPanel } from "./stats-panel.ts";
import { storageNoticeAcknowledged } from "./storage-notice.ts";
import { createTxFlow, type TxFlow } from "./tx-flow.ts";
import { createTxPanel } from "./tx-panel.ts";
import { createWallets, type Wallets } from "./wallets.ts";

/** One ask for the overview. */
interface Ask {
  /** The connected wallet's address; `null` when none is. */
  readonly wallet: string | null;
  /** Whether the server is to read the network again. */
  readonly fresh: boolean;
}

/** What the status line says when the read failed with no words. */
const COULD_NOT_READ =
  "The pool could not be read just now. The page tries again by itself.";

/** How long the page waits before it asks a silent app again, in ms. */
const START_RETRY_MS = 3_000;

/**
 * The overview's path for an ask.
 *
 * @param ask - The ask.
 * @returns The path, with its query.
 */
function overviewPath(ask: Ask): string {
  const query = new URLSearchParams();
  if (ask.wallet !== null) {
    query.set("wallet", ask.wallet);
  }
  if (ask.fresh) {
    query.set("fresh", "1");
  }
  const text = query.toString();
  return text === "" ? API_PATHS.overview : `${API_PATHS.overview}?${text}`;
}

/**
 * Asks the server what it serves, until it answers. A server that is
 * not running yet, or was stopped, is said so on the status line.
 *
 * @param say - Writes the status line.
 * @returns What the server serves.
 */
async function readInfo(say: (text: string) => void): Promise<AppInfo> {
  for (;;) {
    try {
      return await getJson<AppInfo>(API_PATHS.app);
    } catch (error) {
      say(error instanceof ApiError ? error.message : NOT_ANSWERING);
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, START_RETRY_MS);
      });
    }
  }
}

/**
 * Builds the page's parts, and starts its reads.
 *
 * @param info - What the server serves.
 * @param notices - The page's notices.
 * @param help - The explanations behind each circled "i".
 * @param disclosure - The Disclosure.
 */
function run(
  info: AppInfo,
  notices: Notices,
  help: Help,
  disclosure: Disclosure,
  keeper: PastKeeper,
): void {
  const reading = byId("gofurs-read-status", HTMLParagraphElement);
  const spinner = within(reading, ".gofurs-spinner", HTMLSpanElement);
  const words = byId("gofurs-read-text", HTMLSpanElement);
  const again = byId("gofurs-refresh", HTMLButtonElement);
  const marks = tokenMarks(info.tokenMark, info.tokenText);
  const copy = createCopier();
  const settings = createSettingsDialogs({ info, copy, help, disclosure });
  const pool = createPoolPanel(marks);
  const stats = createStatsPanel({ info, marks, help: help.open, keeper });
  const history = createHistoryLoader(
    createStakeTimeline({
      host: byId("gofurs-timeline-host", HTMLDivElement),
      info,
      marks,
      theme: readTheme(),
      help: help.open,
    }),
    keeper,
  );
  setUpKeptDialog(keeper);
  /*- The read last drawn; none yet. */
  let last: OverviewView | null = null;
  /*- The one timer: it waits for the next read. */
  let timer: number | null = null;
  /*- Set when a read came due while the page was out of view. */
  let overdue = false;

  /*- These four name one another, so each is reached through a
      function that is called only once all of them stand. */
  const held = (): string | null => flow.held();
  const wallets: Wallets = createWallets({
    info,
    notices,
    copy,
    changed: () => {
      flow.walletChanged();
      last = last === null ? null : { ...last, wallet: null };
      drawRead();
      read(false);
    },
  });
  const panel = createTxPanel(info, marks, {
    sign: () => {
      flow.sign();
    },
    cancel: () => {
      flow.cancel();
    },
  });
  const flow: TxFlow = createTxFlow({
    notices,
    wallets,
    draw: panel.draw,
    preparing: panel.preparing,
    focus: panel.focus,
    refresh: () => {
      read(true);
    },
    settled: (view) => {
      settled(view);
    },
    heldChanged: () => {
      stakes.redraw();
      form.redraw();
    },
  });
  const actions = createActions({
    info,
    confirm: createConfirm(marks),
    read: () =>
      last === null || last.wallet === null
        ? null
        : { pool: last.pool, wallet: last.wallet },
    unwrap: () => stakes.unwrap(),
    prepare: flow.prepare,
  });
  const stakes = createStakesPanel({
    info,
    marks,
    actions: { claim: actions.claim, unstake: actions.unstake },
    held,
  });
  const form = createStakeForm({
    info,
    marks,
    announce: notices.announce,
    held,
    connect: wallets.choose,
    submit: actions.stake,
    lockupShown: stats.setLockup,
  });

  const drawRead = (): void => {
    if (last === null) {
      return;
    }
    marks.setToken(last.pool.token);
    pool.draw(last.pool, last.prices);
    stakes.draw(last);
    form.draw(last.pool, last.wallet);
    stats.setPool(last.pool);
    stats.setWallet(last.wallet);
    history.draw(last.pool, last.wallet);
    settings.setAccounts(last.accounts);
  };

  const disarm = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    overdue = false;
  };

  /*- Sets the timer for the next read. One that comes due while the
      page is out of view is made when the page is next seen. */
  const arm = (): void => {
    disarm();
    timer = window.setTimeout(() => {
      timer = null;
      if (document.visibilityState === "visible") {
        read(false);
      } else {
        overdue = true;
      }
    }, info.refreshMs);
  };

  const reader = latest<Ask, OverviewView>({
    load: (ask, signal) => getJson<OverviewView>(overviewPath(ask), signal),
    draw: (view, ask) => {
      /*- An answer for a wallet that is no longer the one connected
          was dropped already: a newer ask replaced it. */
      last = view;
      setVisible(spinner, false);
      again.disabled = false;
      words.textContent = `Read ${bothTimes(view.pool.chainTime)} · slot ${view.pool.slot}`;
      notices.clear("read");
      drawRead();
      if (ask.wallet !== null) {
        flow.learn(view.transaction);
      }
      settings.readRpc();
      arm();
    },
    fail: (error) => {
      const message =
        error instanceof ApiError ? error.message : COULD_NOT_READ;
      setVisible(spinner, false);
      again.disabled = false;
      if (last === null) {
        words.textContent = "Not read yet.";
        notices.show("error", message, "read");
      } else {
        words.textContent =
          `${message} These figures are from ` +
          `${bothTimes(last.pool.chainTime)}.`;
      }
      settings.readRpc();
      arm();
    },
  });

  const read = (fresh: boolean): void => {
    disarm();
    setVisible(spinner, true);
    again.disabled = true;
    words.textContent = "Reading the pool from the network…";
    void reader.ask({ wallet: wallets.address(), fresh });
  };

  /*- What a settled transaction changes is read again: the pool and
      the wallet, the Stats figures and the wallet's past. */
  const settled = (view: TxView): void => {
    if (view.state === "landed" && view.summary.kind === "stake") {
      form.clear();
    }
    read(true);
    stats.refresh(true);
    history.refresh(false);
  };

  again.addEventListener("click", () => {
    read(true);
  });
  document.addEventListener("visibilitychange", () => {
    if (overdue && document.visibilityState === "visible") {
      read(false);
    }
  });
  setUpCalendar(wallets.address);
  read(false);
  stats.refresh(false);
}

/** What the page says once, when the browser had no room for the past. */
const STORAGE_FULL =
  "This browser has no room left to store all of the history the app " +
  "read, so less of it is stored. The app works as before: what is not " +
  "stored is read from the network at the next visit.";

/** What the page says once, when the browser refused to store the past. */
const STORAGE_REFUSED =
  "This browser did not let the page store the history the app read. " +
  "The app works as before: the history is read from the network at " +
  "each visit.";

/**
 * Sets up the keeping of the chain's past in this browser. In Safari
 * it first shows the notice about it, and waits for the person to go
 * on: until then nothing is stored.
 *
 * @param info - What the page needs once.
 * @param notices - The page's notices.
 * @param words - Where the page says what it waits for.
 * @returns The keeping, allowed to write.
 */
async function pastKeeper(
  info: AppInfo,
  notices: Notices,
  words: HTMLElement,
): Promise<PastKeeper> {
  const storage = localStorageOrNull();
  /*- A write that did not go well is said once, and not at each one. */
  let told = false;
  const keeper = createPastKeeper({
    store: browserStore(storage, KEPT_KEY, storageNews()),
    available: storage !== null,
    limits: info.keptPast,
    wrote: (outcome) => {
      if (outcome !== "kept" && !told) {
        told = true;
        notices.show(
          "status",
          outcome === "full" ? STORAGE_FULL : STORAGE_REFUSED,
          "stored-history",
        );
      }
    },
  });
  if (keeper.facts().available && isSafari(browserFacts())) {
    words.textContent =
      "Waiting for the notice about stored data to be acknowledged.";
    await storageNoticeAcknowledged();
    /*- Asked right after the person's click. The browser alone
        decides, and the page works either way. */
    void askToPersist(storageManagerOrNull());
    words.textContent = "Starting…";
  }
  keeper.allow();
  return keeper;
}

/**
 * Starts the page.
 */
async function main(): Promise<void> {
  const words = byId("gofurs-read-text", HTMLSpanElement);
  setUpCharts();
  setUpDialogs();
  setUpMenus();
  const notices = createNotices();
  const help = createHelp();
  const disclosure = createDisclosure();
  words.textContent = "Waiting for the Disclosure to be acknowledged.";
  await disclosure.acknowledged();
  words.textContent = "Starting…";
  const info = await readInfo((text) => {
    words.textContent = text;
  });
  const keeper = await pastKeeper(info, notices, words);
  run(info, notices, help, disclosure, keeper);
}

void main();

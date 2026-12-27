/**
 * The page's entry: the one place where the page's code starts by
 * itself. Every other module only declares what this one calls.
 *
 * The app opens behind its Disclosure. Nothing is read from the
 * network, and no wallet is asked for anything, until the person has
 * acknowledged it. Then the client asks its server which app it serves
 * (`API_PATHS.app`), builds its parts, and begins to read. Its settings
 * came with its HTML (`client-info.ts`), and what the person set is in
 * this browser (`local-settings.ts`).
 *
 * One read keeps the page current: the overview, which holds the
 * pool, the connected wallet, the prices and the wallet's latest
 * transaction (`API_PATHS.overview`). The page asks for it when it
 * starts, when the wallet changes, when the person presses "Read Again
 * Now", after every action, and otherwise once in every
 * `ClientInfo.refreshMs` while the page is in view
 * (`lib/ui/next-read.ts`). Only the answer to the latest ask is drawn
 * (`lib/ui/latest.ts`). A read that fails says so gently, and the
 * figures of the read before stay in place, with the time they are from.
 *
 * What the page does, and what goes wrong, is in its log, which the
 * browser's console shows (`lib/ui/page-log.ts`). An error that nothing
 * caught is there too, and the person is told that something went wrong
 * (`lib/ui/uncaught.ts`).
 *
 * @module
 */
import type { TxView } from "../../../lib/chain/tx-tracker.ts";
import { reasonOf } from "../../../lib/error-message.ts";
import {
  API_PATHS,
  type OverviewBody,
} from "../../../lib/staking/api-paths.ts";
import type { OverviewView } from "../../../lib/staking/service.ts";
import {
  ApiError,
  getBytes,
  getJson,
  logFailed,
  NOT_ANSWERING,
  postJson,
} from "../../../lib/ui/api.ts";
import {
  browserFacts,
  isSafari,
  viewportFor,
} from "../../../lib/ui/browser.ts";
import {
  askToPersist,
  browserStore,
  localStorageOrNull,
  storageManagerOrNull,
  storageNews,
  type StorageLike,
} from "../../../lib/ui/browser-store.ts";
import { byId, onPress, setVisible, within } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { nextRead } from "../../../lib/ui/next-read.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { watchUncaught } from "../../../lib/ui/uncaught.ts";
import type { AppInfo } from "../server/routes.ts";
import { createActions } from "./actions.ts";
import { setUpCalendar } from "./calendar-download.ts";
import { readTheme } from "./chart-theme.ts";
import { setUpCharts } from "./charts.ts";
import { clientSettings, type ClientInfo } from "./client-info.ts";
import {
  decodePicture,
  hideCoinLogo,
  LOGO_KEY,
  readCoinLogo,
  showCoinLogo,
} from "./coin-logo.ts";
import { createConfirm } from "./confirm.ts";
import { createCopier } from "./copy.ts";
import { setUpDialogs } from "./dialogs.ts";
import { createDisclosure, type Disclosure } from "./disclosure.ts";
import { DOT, localTime } from "./format.ts";
import { setUpHelpDialogs } from "./help-dialogs.ts";
import { createHelp, type Help } from "./help.ts";
import { createHistoryLoader } from "./history-loader.ts";
import { setUpHomeLink } from "./home-link.ts";
import { setUpKeptDialog } from "./kept-dialog.ts";
import { createPastKeeper, KEPT_KEY, type PastKeeper } from "./kept-past.ts";
import { leadTo } from "./links.ts";
import {
  createLocalSettings,
  SETTINGS_KEY,
  type LocalSettings,
} from "./local-settings.ts";
import { setUpLocalSettingsDialog } from "./local-settings-dialog.ts";
import { overviewLine } from "./log-lines.ts";
import { tokenMarks } from "./marks.ts";
import { setUpMenus } from "./menus.ts";
import { createNotices, type Notices } from "./notices.ts";
import { createPoolPanel } from "./pool-panel.ts";
import { setUpPriceUpdates } from "./price-updates.ts";
import { createProvidersDialog } from "./providers-dialog.ts";
import { createRpcDialog } from "./rpc-dialog.ts";
import { createSettingsDialogs } from "./settings-dialogs.ts";
import { createStakeForm } from "./stake-form.ts";
import { createStakeTimeline } from "./stake-timeline.ts";
import { createStakesPanel, type WalletRead } from "./stakes-panel.ts";
import { createStatsPanel } from "./stats-panel.ts";
import { storageNoticeAcknowledged } from "./storage-notice.ts";
import { createTxFlow, type TxFlow } from "./tx-flow.ts";
import { createTxPanel } from "./tx-panel.ts";
import { whyUnread } from "./wallet-unread.ts";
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
  "The pool could not be read just now. The app tries again by itself.";

/** What the page says of a fault of its own that nothing caught. */
const UNCAUGHT =
  "Something in this browser tab did not work as it should. If it no " +
  "longer responds, reload it. The browser's console says what went " +
  "wrong: the User Manual, under Troubleshooting, says how to open it.";

/** How long the page waits before it asks a silent app again, in ms. */
const START_RETRY_MS = 3_000;

/**
 * The least width of the page, in CSS pixels: the same as in its markup
 * (`viewport`) and in the style sheet.
 */
const LEAST_WIDTH = 750;

/**
 * Asks the server which app it serves, until it answers. A server that
 * is not running yet, or was stopped, is said so on the status line.
 *
 * @param say - Writes the status line.
 * @returns What the client knows from the start: that, and its settings.
 */
async function readInfo(say: (text: string) => void): Promise<ClientInfo> {
  const settings = clientSettings();
  /*- Why it did not answer, as last logged: a reason is logged once. */
  let logged: string | null = null;
  for (;;) {
    try {
      return { ...settings, ...(await getJson<AppInfo>(API_PATHS.app)) };
    } catch (error) {
      const why = reasonOf(error);
      if (why !== logged) {
        logged = why;
        logFailed("[page] the app did not say which it is", error);
      }
      say(error instanceof ApiError ? error.message : NOT_ANSWERING);
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, START_RETRY_MS);
      });
    }
  }
}

/** What is ready before the client's parts are built. */
interface Ready {
  /** What the client knows from the start. */
  readonly info: ClientInfo;
  /** Its notices. */
  readonly notices: Notices;
  /** The explanations behind each circled "i". */
  readonly help: Help;
  /** The Disclosure. */
  readonly disclosure: Disclosure;
  /** What the person set in this browser. */
  readonly local: LocalSettings;
  /** The keeping of the chain's past in this browser. */
  readonly keeper: PastKeeper;
}

/**
 * Builds the client's parts, and starts its reads.
 *
 * @param ready - What is ready before them.
 */
function run(ready: Ready): void {
  const { info, notices, help, disclosure, local, keeper } = ready;
  const reading = byId("gofurs-read-status", HTMLParagraphElement);
  const spinner = within(reading, ".gofurs-spinner", HTMLSpanElement);
  const words = byId("gofurs-read-text", HTMLSpanElement);
  const again = byId("gofurs-refresh", HTMLButtonElement);
  const marks = tokenMarks(info.tokenText);
  const copy = createCopier();
  const settings = createSettingsDialogs({ info, copy, help, disclosure });
  const pool = createPoolPanel(marks);
  const stats = createStatsPanel({
    info,
    settings: local,
    marks,
    help: help.open,
    keeper,
  });
  const history = createHistoryLoader(
    createStakeTimeline({
      host: byId("gofurs-timeline-host", HTMLDivElement),
      info,
      marks,
      theme: readTheme(),
      help: help.open,
    }),
    keeper,
    local,
  );
  /*- Another provider of the chain's past may have what the one before
      it could not give. */
  const providersChanged = (): void => {
    stats.readPast();
    history.refresh(false);
  };
  const rpc = createRpcDialog({ network: info.network, settings: local });
  const providers = createProvidersDialog({
    settings: local,
    notices,
    changed: providersChanged,
  });
  setUpKeptDialog(keeper);
  setUpPriceUpdates({ prices: info.prices, settings: local, notices });
  setUpLocalSettingsDialog({
    prices: info.prices,
    settings: local,
    cleared: (before) => {
      if (before.rpcOrder !== undefined) {
        rpc.read();
      }
      if (before.historyProviders !== undefined) {
        providers.read();
        providersChanged();
      }
    },
  });
  setUpHelpDialogs(info, copy);
  /*- The read last drawn; none yet. */
  let last: OverviewView | null = null;
  /*- Whether the latest read of the connected wallet failed. */
  let hasFailed = false;

  /*- These five name one another, so each is reached through a
      function that is called only once all of them stand. */
  const held = (): string | null => flow.held();
  const wallets: Wallets = createWallets({
    info,
    notices,
    copy,
    changed: () => {
      flow.walletChanged();
      calendar.walletChanged();
      hasFailed = false;
      last = last === null ? null : { ...last, wallet: null };
      drawRead();
      read(false);
    },
  });
  const calendar = setUpCalendar(wallets.address, keeper, local);
  const panel = createTxPanel(info, marks, {
    sign: () => {
      flow.sign();
    },
    cancel: () => {
      flow.cancel();
    },
  });
  const flow: TxFlow = createTxFlow({
    settings: local,
    notices,
    wallets,
    draw: panel.draw,
    preparing: panel.preparing,
    refused: panel.refused,
    focus: panel.focus,
    refresh: () => {
      read(true);
    },
    settled: (view, own) => {
      settled(view, own);
    },
    heldChanged: () => {
      stakes.redraw();
      form.redraw();
    },
  });
  const actions = createActions({
    info,
    confirm: createConfirm(marks),
    read: () => walletRead(),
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
    settings: local,
    marks,
    announce: notices.announce,
    held,
    connect: wallets.choose,
    submit: actions.stake,
    lockupShown: stats.setLockup,
  });

  /*- The read last drawn, where it has the connected wallet. */
  const walletRead = (): WalletRead | null =>
    last === null || last.wallet === null
      ? null
      : { pool: last.pool, wallet: last.wallet, prices: last.prices };

  /*- Draws the parts that show the connected wallet: its figures, or
      why there are none. */
  const drawWallet = (): void => {
    const why = whyUnread(wallets.address(), hasFailed);
    const known = walletRead();
    form.draw(last?.pool ?? null, known?.wallet ?? null, why);
    stats.setWallet(known?.wallet ?? null, why);
    if (known === null) {
      stakes.unread(why);
      history.unread(why);
    } else {
      stakes.draw(known);
      history.draw(known.pool, known.wallet, known.prices);
    }
  };

  const drawRead = (): void => {
    if (last !== null) {
      marks.setToken(last.pool.token);
      pool.draw(last.pool, last.prices);
      stats.setPool(last.pool, last.prices);
      settings.setAccounts(last.accounts);
    }
    drawWallet();
  };

  const timer = nextRead(() => {
    read(false);
  });

  /*- How the endpoints stand, for the dots in the Settings menu. */
  const readConnections = (): void => {
    rpc.read();
    providers.read();
  };

  const reader = latest<Ask, OverviewView>({
    tag: "overview",
    what: "the pool and the wallet",
    load: ({ wallet, fresh }, signal) => {
      const body: OverviewBody = {
        ...(wallet === null ? {} : { wallet }),
        fresh,
        ...local.along(),
      };
      return postJson<OverviewView>(API_PATHS.overview, body, signal);
    },
    draw: (view, ask) => {
      pageLog.info(overviewLine(view));
      /*- An answer for a wallet that is no longer the one connected
          was dropped already: a newer ask replaced it. */
      last = view;
      hasFailed = false;
      setVisible(spinner, false);
      againPress.setOff(false);
      words.textContent = `Read ${localTime(view.pool.chainTime)}${DOT}slot ${view.pool.slot}`;
      notices.clear("read");
      drawRead();
      if (ask.wallet !== null) {
        flow.learn(view.transaction);
      }
      readConnections();
      timer.arm(info.refreshMs);
    },
    fail: (error) => {
      const message =
        error instanceof ApiError ? error.message : COULD_NOT_READ;
      setVisible(spinner, false);
      againPress.setOff(false);
      hasFailed = true;
      if (walletRead() === null) {
        drawWallet();
      }
      if (last === null) {
        words.textContent = "Not read yet.";
        notices.show("error", message, "read");
      } else {
        words.textContent =
          `${message} These figures are from ` +
          `${localTime(last.pool.chainTime)}.`;
      }
      readConnections();
      timer.arm(info.refreshMs);
    },
  });

  const againPress = onPress(again, () => {
    read(true);
  });

  const read = (fresh: boolean): void => {
    timer.disarm();
    setVisible(spinner, true);
    againPress.setOff(true);
    words.textContent = "Reading the pool from the network…";
    void reader.ask({ wallet: wallets.address(), fresh });
  };

  /*- What a settled transaction changes is read again: the pool and
      the wallet, the Stats figures and the wallet's past. A stake that
      this page prepared came from its form, whose amount is then done
      with. One of another tab leaves alone what is typed here. */
  const settled = (view: TxView, own: boolean): void => {
    if (own && view.state === "landed" && view.summary.kind === "stake") {
      form.clear();
    }
    read(true);
    stats.refresh(true);
    history.refresh(false);
  };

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
  "This browser did not let the app store the history it read. The app " +
  "works as before: the history is read from the network at each visit.";

/**
 * Sets up the keeping of the chain's past in this browser.
 *
 * @param info - What the client knows from the start.
 * @param storage - The browser's storage; `null` where it has none for
 *   the app.
 * @param local - What the person set in this browser.
 * @param notices - The client's notices.
 * @returns The keeping, which may not write yet.
 */
function pastKeeper(
  info: ClientInfo,
  storage: StorageLike | null,
  local: LocalSettings,
  notices: Notices,
): PastKeeper {
  /*- A write that did not go well is said once, and not at each one. */
  let told = false;
  return createPastKeeper({
    store: browserStore(storage, KEPT_KEY, storageNews()),
    available: storage !== null,
    limits: info.keptPast,
    settings: local,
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
}

/**
 * Waits until the client may store data in this browser. In Safari it
 * first shows the notice about it, and waits for the person to go on.
 *
 * @param info - What the client knows from the start.
 * @param storage - The browser's storage; `null` where it has none for
 *   the app.
 * @param words - Where the client says what it waits for.
 */
async function storingAllowed(
  info: ClientInfo,
  storage: StorageLike | null,
  words: HTMLElement,
): Promise<void> {
  if (storage === null || !isSafari(browserFacts())) {
    return;
  }
  words.textContent =
    "Waiting for the notice about stored data to be acknowledged.";
  await storageNoticeAcknowledged(info.keptPast.characters > 0);
  pageLog.info("[stored] Safari's notice was acknowledged");
  /*- Asked right after the person's click. The browser alone decides,
      and the page works either way. */
  void askToPersist(storageManagerOrNull()).then((agreed) => {
    pageLog.info(
      "[stored] the browser is to keep what is stored: agreed= " +
        `${agreed ?? "it cannot be asked"}`,
    );
  });
  words.textContent = "Starting…";
}

/**
 * Starts the page.
 */
async function main(): Promise<void> {
  const words = byId("gofurs-read-text", HTMLSpanElement);
  const notices = createNotices();
  watchUncaught({
    host: window,
    script: import.meta.url,
    tell: () => {
      notices.show("error", UNCAUGHT, "uncaught");
    },
  });
  pageLog.info("[page] opened, and waits for the Disclosure");
  within(document, 'meta[name="viewport"]', HTMLMetaElement).content =
    viewportFor(window.screen, LEAST_WIDTH);
  setUpCharts();
  setUpDialogs();
  setUpMenus();
  setUpHomeLink();
  const help = createHelp();
  const disclosure = createDisclosure();
  words.textContent = "Waiting for the Disclosure to be acknowledged.";
  await disclosure.acknowledged();
  words.textContent = "Starting…";
  const info = await readInfo((text) => {
    words.textContent = text;
  });
  pageLog.info(
    `[page] started: ${info.name} ${info.version}, network= ` +
      `${info.network}, reads again every ${info.refreshMs / 1_000} s`,
  );
  const storage = localStorageOrNull();
  const local = createLocalSettings(
    browserStore(storage, SETTINGS_KEY, storageNews()),
  );
  const keeper = pastKeeper(info, storage, local, notices);
  await storingAllowed(info, storage, words);
  keeper.allow();
  leadTo(byId("gofurs-liquidity-pool", HTMLAnchorElement), info.liquidityPool);
  void readCoinLogo({
    mark: info.tokenMark,
    load: getBytes,
    store: browserStore(storage, LOGO_KEY),
    decode: decodePicture,
    show: showCoinLogo,
    hide: hideCoinLogo,
  });
  run({ info, notices, help, disclosure, local, keeper });
}

void main();

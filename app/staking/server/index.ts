/**
 * Entry point of Gofurs del Sol Staking Fun: `npm start`, or the
 * `gofurs-del-sol-staking-fun` command of the installed package.
 *
 * It reads the settings, connects to the chain through the Rpc
 * Decider, and serves the page and its API on this computer only.
 * Nothing in the project runs before this file does: every other
 * module only declares.
 *
 * One copy of the app runs at a time. A start that finds one running
 * says so in the log, and ends (`lib/launcher/one-copy.ts`).
 *
 * The app starts only when it can work. A setting that breaks its
 * schema, a page that is not built, a port that another program has, no
 * rpc endpoint that answers, or a stake pool the chain does not hold:
 * each stops the start with one line that says what to put right.
 *
 * The app writes four files while it runs: its log, its error log, the
 * record that it runs, and `settings.json`, which keeps what a person
 * sets in the app's Settings menu. `lib/storage/app-folders.ts` says
 * where they are, unless `--log-file` or `--data` names another place. A
 * `settings.json` that is damaged stops the start too, with a line that
 * names it.
 *
 * The logs are opened before anything else is done, and the stop
 * signals and any crash are heard from then on. So whatever ends the
 * app, its log says so.
 *
 * With `--open`, which the desktop icon gives, the page opens by itself
 * in the computer's default browser. It opens whether this start runs
 * the app or finds a copy running.
 *
 * Ctrl+C stops it in order, and so does closing its window. The server
 * stops listening, the page's open waits are answered, and the rpc
 * waits, the reads of the chain's past and the requests for prices and
 * updates end. Then the requests in flight are answered, a save under
 * way is finished, and the Sea Creature worker stops. A transaction on
 * its way still lands or expires on the chain, where the wallet's own
 * history shows it.
 *
 * @module
 */
import type { Server } from "node:http";
import { arch, platform, release } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { address as toAddress } from "@solana/kit";
import open from "open";
import { APP_NAME } from "../../../lib/app-name.ts";
import {
  FEWEST_PER_READ,
  SIGNATURES_PER_READ,
  connectChain,
} from "../../../lib/chain/chain-client.ts";
import {
  createPastChain,
  type PastChain,
} from "../../../lib/chain/past-chain.ts";
import {
  createTxTracker,
  type TxTracker,
} from "../../../lib/chain/tx-tracker.ts";
import { ConfigError, type ReadConfigText } from "../../../lib/config/load.ts";
import { loadLogSettings } from "../../../lib/config/log-settings.ts";
import { configReader } from "../../../lib/config/read-config.ts";
import {
  openSavedSettings,
  type SettingsKeeper,
} from "../../../lib/config/saved-settings.ts";
import { messageOf } from "../../../lib/error-message.ts";
import { authorityOf } from "../../../lib/http/authority.ts";
import { MAX_JSON_BYTES } from "../../../lib/http/body.ts";
import {
  closeServer,
  reserve,
  startClosing,
} from "../../../lib/http/node-adapter.ts";
import { createPageHandler } from "../../../lib/http/page-handler.ts";
import { requirePageBuilt } from "../../../lib/http/page-files.ts";
import { rpcRoutes } from "../../../lib/http/rpc-routes.ts";
import {
  deferTo,
  oneCopy,
  type CopiedApp,
  type OneCopy,
  type RunningCopy,
} from "../../../lib/launcher/one-copy.ts";
import { openPage } from "../../../lib/launcher/open-page.ts";
import { openLogs, planLogs, type AppLogs } from "../../../lib/log/app-logs.ts";
import { watchForCrash } from "../../../lib/log/crash-watch.ts";
import type { Log } from "../../../lib/log/log.ts";
import { terminalLog } from "../../../lib/log/places.ts";
import {
  createPriceFrequency,
  type PriceFrequency,
} from "../../../lib/prices/price-frequency.ts";
import {
  openSeaCreatures,
  type SeaCreatures,
} from "../../../lib/prices/sea-creature.ts";
import {
  createUsdPrices,
  geckoTerminalClient,
  poolSource,
  type UsdPrices,
} from "../../../lib/prices/usd-prices.ts";
import {
  createHistoryProviders,
  type HistoryProviders,
} from "../../../lib/rpc/history-providers.ts";
import {
  composeProviders,
  endpointsOf,
} from "../../../lib/rpc/provider-list.ts";
import {
  createRpcDecider,
  type RpcDecider,
} from "../../../lib/rpc/rpc-decider.ts";
import {
  exitCodeFor,
  shutDownInOrder,
  watchForShutdown,
} from "../../../lib/shutdown.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import { apiBodies } from "../../../lib/staking/api-schema.ts";
import { failureExplainer } from "../../../lib/staking/explain.ts";
import { createPoolHistory } from "../../../lib/staking/history.ts";
import { keptChecker } from "../../../lib/staking/kept-schema.ts";
import { txDescriber } from "../../../lib/staking/log-lines.ts";
import { createStakingService } from "../../../lib/staking/service.ts";
import { appFolders } from "../../../lib/storage/app-folders.ts";
import { dataFile } from "../../../lib/storage/data-file.ts";
import {
  RUN_RECORD_FILE,
  runRecordFile,
} from "../../../lib/storage/run-record.ts";
import { tokenMarkGetter } from "../../../lib/token-logo/saved-logo.ts";
import { createReleaseCheck } from "../../../lib/updates/release-check.ts";
import { UserError } from "../../../lib/user-error.ts";
import {
  SERVED,
  TOKEN_LOGO_ADDRESS,
  appFiles,
  readSavedLogo,
  type UiFile,
} from "./app-files.ts";
import { buildCommand, type StartOptions } from "./cli.ts";
import { apiRoutes } from "./routes.ts";
import { settingsRoutes } from "./settings-routes.ts";
import { loadSettings, type Settings } from "./settings.ts";
import { startingHandler } from "./starting.ts";
import manifest from "../../../package.json" with { type: "json" };

/** The app's folder: the installed package's, or the checkout's. */
const APP = fileURLToPath(new URL("../../../", import.meta.url));

/** This copy of the app. */
const THIS_COPY: CopiedApp = {
  name: APP_NAME,
  tag: "staking",
  pid: process.pid,
};

/** What a person can set in the app's Settings menu, and its keeper. */
interface Settable {
  readonly saved: SettingsKeeper;
  /** The reads of the chain's past, from the providers that are set. */
  readonly past: PastChain;
  readonly providers: HistoryProviders;
  readonly frequency: PriceFrequency;
}

/**
 * Builds what goes by what a person sets in the app's Settings menu.
 *
 * @param settings - The settings.
 * @param saved - What the person set, and its keeper.
 * @param seen - The highest slot seen at the endpoints that are read
 *   for the pool as it is now.
 * @param log - The app's log.
 * @returns The reads of the past, their providers, and how often the
 *   prices are asked for.
 */
function openSettable(
  settings: Settings,
  saved: SettingsKeeper,
  seen: () => bigint,
  log: Log,
): Settable {
  const { staking, network, rpc } = settings;
  const { historyProviders = [], usdPriceMinutes } = saved.current();
  const past = createPastChain({
    endpoints: endpointsOf(composeProviders(historyProviders, rpc)),
    deciderFor: (endpoints, say) =>
      createRpcDecider({
        settings: { ...rpc, endpoints },
        genesisHash: network.genesisHash,
        past: {
          address: staking.stakePool,
          firstTransactions: staking.firstTransactions,
          page: { asked: SIGNATURES_PER_READ, fewest: FEWEST_PER_READ },
        },
        seenElsewhere: seen,
        log: say,
      }),
    log,
  });
  return {
    saved,
    past,
    providers: createHistoryProviders({
      settings: rpc,
      saved: historyProviders,
      save: async (list) => saved.save({ historyProviders: list }),
      checkMs: settings.page.readDeadlineMs,
      past,
    }),
    frequency: createPriceFrequency({
      settings: settings.prices,
      saved: usdPriceMinutes,
      save: async (minutes) => saved.save({ usdPriceMinutes: minutes }),
    }),
  };
}

/** What runs while the app serves. */
interface Serving {
  readonly decider: RpcDecider;
  readonly settable: Settable;
  readonly server: Server;
  readonly tracker: TxTracker;
  readonly creatures: SeaCreatures;
  readonly prices: UsdPrices;
  /** Ends the requests for prices and updates under way. */
  readonly stopping: AbortController;
}

/**
 * Stops the app, in order.
 *
 * @param app - What runs.
 * @param signal - The signal that asked for the stop.
 * @param log - The app's log.
 */
async function shutDown(
  app: Serving,
  signal: NodeJS.Signals,
  log: Log,
): Promise<void> {
  /*- The server stops listening before anything else stops, so that
      no new request arrives meanwhile. Its requests in flight are
      waited for once what holds them open has ended: the waits for
      news, the rpc waits, and the requests for prices and updates. */
  const requestsAnswered = startClosing(app.server);
  process.exitCode = await shutDownInOrder(
    signal,
    [
      ["the page's waits for news", async () => app.tracker.stop()],
      ["the rpc waits", async () => app.decider.stopWaiting()],
      [
        "the reads of the chain's past",
        async () => app.settable.past.stopWaiting(),
      ],
      [
        "the requests for prices and updates",
        async () => {
          app.prices.stop();
          app.stopping.abort();
        },
      ],
      ["the server", requestsAnswered],
      /*- A page that is closed asks for nothing more, and what it asked
          for last may still be on its way to the disk. */
      [
        "the saved settings",
        async () => {
          await app.settable.providers.idle();
          await app.settable.saved.idle();
        },
      ],
      ["the Sea Creature sizes", async () => app.creatures.close()],
    ],
    log,
    "staking",
  );
}

/** What came of a start: the app runs, or a copy of it did already. */
type Started = { readonly app: Serving } | { readonly other: RunningCopy };

/**
 * Connects to the chain and serves the page.
 *
 * @param settings - The settings.
 * @param version - The app's version.
 * @param logs - The app's logs.
 * @param place - The one place there is for a running copy.
 * @param listening - Called once the app has its port. The page can be
 *   opened from then on.
 * @returns What runs.
 */
async function start(
  settings: Settings,
  version: string,
  logs: AppLogs,
  place: OneCopy,
  listening: () => void,
): Promise<Started> {
  const { log } = logs;
  const files = appFiles();
  await requirePageBuilt(files.isBuilt, "build");
  const { server, staking, network, explorer, tx, page, logo } = settings;
  const decider = createRpcDecider({
    settings: settings.rpc,
    genesisHash: network.genesisHash,
    log,
  });
  const settable = openSettable(
    settings,
    await openSavedSettings(
      dataFile(settings.saved),
      fileURLToPath(settings.saved),
    ),
    decider.slotFloor,
    log,
  );
  const { past, providers, frequency } = settable;
  /*- The one look for the coin's saved logo. Its answer stands until
      the app stops. */
  const tokenMark = await tokenMarkGetter({
    read: readSavedLogo,
    address: TOKEN_LOGO_ADDRESS,
    text: logo.text,
    limits: logo,
    log,
  });
  const pages = {
    listen: server,
    files: SERVED,
    read: async (file: string) => files.read(file as UiFile),
    log,
  };
  /*- The port comes first. Nothing was asked of the chain yet. */
  const taken = await place.take(server, () =>
    reserve(server, log, startingHandler(APP_NAME, pages)),
  );
  if ("other" in taken) {
    return taken;
  }
  const { port } = taken;
  listening();
  let creatures: SeaCreatures | null = null;
  try {
    await decider.start();
    /*- The providers of the chain's past are checked in the background.
        The page can be used without them. */
    past.start();
    const chain = connectChain(decider);
    const explain = failureExplainer(staking.program);
    const opened = await openSeaCreatures();
    creatures = opened;
    const tracker = createTxTracker({
      chain,
      settings: tx,
      explain,
      describe: txDescriber({
        stakePool: staking.stakePool,
        network: network.label,
      }),
      log,
    });
    const stopping = new AbortController();
    const prices = createUsdPrices({
      mints: [staking.mint, staking.wrappedSolMint],
      sources: [
        poolSource(
          "GeckoTerminal",
          geckoTerminalClient({
            network: network.geckoTerminalNetwork,
            poolsConsidered: settings.prices.poolsConsidered,
            timeoutMs: settings.prices.timeoutMs,
            stopping: stopping.signal,
          }),
          settings.prices,
        ),
      ],
      cacheMs: frequency.cacheMs,
      symbolOf: (mint) => staking.tokens.get(mint)?.symbol ?? "a token",
      log,
    });
    const history = createPoolHistory({
      chain: past,
      stakePool: toAddress(staking.stakePool),
      firstTransaction: staking.firstTransactions[0],
      maxPages: settings.history.maxPages,
      retryMs: settings.history.retryMs,
      log,
    });
    const service = createStakingService({
      chain,
      past,
      settings: {
        staking,
        stats: settings.stats,
        overviewCacheMs: page.overviewCacheMs,
        walletsKept: page.walletsKept,
        genesisHash: network.genesisHash,
        build: tx,
        names: {
          app: APP_NAME,
          blockchain: network.blockchain,
          network: network.label,
        },
        calendar: settings.calendar,
        history: settings.history,
      },
      creatures: opened,
      tracker,
      explain,
      prices,
      history,
      kept: keptChecker(),
      log,
    });
    /*- One read of the pool before the page is served. A stake pool
        the chain does not hold stops the start here, with the reason. */
    const { pool } = await service.overview(null, false);
    log.info(
      `[staking] pool= ${staking.stakePool} of ${pool.token.symbol} ` +
        `(${staking.mint}), network= ${network.label}, slot= ${pool.slot}`,
    );
    const bodies = apiBodies();
    port.serve(
      createPageHandler({
        ...pages,
        routes: [
          ...apiRoutes({
            info: {
              name: APP_NAME,
              version,
              network: network.label,
              walletChain: network.walletChain,
              explorer,
              tokenMark: tokenMark(),
              tokenText: logo.text,
              buy: staking.buy,
              wrappedSolMint: staking.wrappedSolMint,
              refreshMs: page.refreshMs,
              statsRefreshMs: settings.stats.cacheMs,
              previewDelayMs: page.previewDelayMs,
              lockupPresetDays: page.lockupPresetDays,
              keptPast: settings.history.browser,
            },
            service,
            tracker,
            updates: createReleaseCheck({
              settings: settings.updates,
              running: version,
              stopping: stopping.signal,
              log,
            }),
            bodies,
            readDeadlineMs: page.readDeadlineMs,
            historyDeadlineMs: page.historyDeadlineMs,
            /*- A hand-over holds no more than the page may keep. */
            keptBodyBytes: settings.history.browser.characters + MAX_JSON_BYTES,
          }),
          ...rpcRoutes({ status: decider.status }),
          ...settingsRoutes({ providers, frequency, bodies }),
        ],
      }),
    );
    /*- The app runs. What the runs before it left goes only now, so
        that a start that fails leaves the reason of an earlier end. */
    logs.begin();
    log.info(`[staking] rpc= ${decider.status().current}`);
    log.info(
      `[staking] ${APP_NAME} ${version}: open ` +
        `http://${authorityOf(server)} in your browser. Ctrl+C, or ` +
        "closing this window, stops the app.",
    );
    return {
      app: {
        decider,
        settable,
        server: port.server,
        tracker,
        creatures: opened,
        prices,
        stopping,
      },
    };
  } catch (error) {
    past.stopWaiting();
    await closeServer(port.server);
    await creatures?.close();
    throw error;
  }
}

/**
 * Opens the app's logs, and says in them what starts, and where they
 * are.
 *
 * @param options - The command's options.
 * @param version - The app's version.
 * @param read - Reads a config file's text.
 * @returns The logs.
 * @throws {ConfigError} When their settings are wrong.
 * @throws {UserError} When `--log-file` names a file it cannot be.
 */
function beginLogs(
  options: StartOptions,
  version: string,
  read: ReadConfigText,
): AppLogs {
  const { logs: folder } = appFolders(APP, options.data);
  const plan = planLogs(loadLogSettings(read), folder, options);
  const logs = openLogs(plan, "staking");
  watchForCrash(logs, "staking");
  logs.log.info(
    `[staking] ${APP_NAME} ${version} starts: Node ${process.version}, ` +
      `${platform()} ${release()} ${arch()}, process ${process.pid}`,
  );
  logs.log.info(`[staking] log= ${plan.file ?? "none"}`);
  logs.log.info(`[staking] error log= ${plan.errorFile}`);
  return logs;
}

/**
 * Starts the app, unless a copy of it runs already.
 *
 * @param options - The command's options.
 * @param version - The app's version.
 * @param read - Reads a config file's text.
 * @param logs - The app's logs.
 * @returns What runs; or the copy that did already.
 */
async function startOnce(
  options: StartOptions,
  version: string,
  read: ReadConfigText,
  logs: AppLogs,
): Promise<Started> {
  const { log } = logs;
  const { data, shared } = appFolders(APP, options.data);
  const place = oneCopy({
    app: THIS_COPY,
    namedAt: API_PATHS.app,
    file: runRecordFile(join(shared, RUN_RECORD_FILE)),
    log,
  });
  /*- However the app ends, its record is the last thing to go. */
  process.once("exit", place.leave);
  const other = await place.find();
  if (other !== null) {
    return { other };
  }
  const settings = loadSettings(options, read, data);
  return start(settings, version, logs, place, () => {
    if (options.open === true) {
      const address = `http://${authorityOf(settings.server)}`;
      void openPage(address, open, log, THIS_COPY.tag);
    }
  });
}

/**
 * Runs the app until it is stopped.
 *
 * @param options - The command's options.
 * @param version - The app's version.
 * @param read - Reads a config file's text.
 * @param logs - The app's logs.
 */
async function run(
  options: StartOptions,
  version: string,
  read: ReadConfigText,
  logs: AppLogs,
): Promise<void> {
  const { log } = logs;
  let serving: Serving | null = null;
  watchForShutdown(
    (signal) => {
      if (serving === null) {
        /*- Nothing is open yet that has to be closed in order. */
        log.info("[staking] stopped before it was ready");
        process.exit(exitCodeFor(signal));
      }
      void shutDown(serving, signal, log);
    },
    log,
    "staking",
  );
  const started = await startOnce(options, version, read, logs);
  if ("app" in started) {
    serving = started.app;
    return;
  }
  process.exitCode = await deferTo(
    started.other,
    THIS_COPY,
    options.open === true ? open : null,
    log,
  );
}

/**
 * Says why the app did not start.
 *
 * @param error - What stopped the start.
 * @param log - The app's log, or the terminal's when there is none yet.
 */
function tellNotStarted(error: unknown, log: Log): void {
  if (error instanceof ConfigError || error instanceof UserError) {
    /*- A setting, the rpc or the pool: one line says what to put right. */
    log.error(`[staking] ${error.message}`);
    return;
  }
  log.error(
    "[staking] the app could not start, for a reason that nothing in it " +
      `was ready for: ${messageOf(error)}`,
    error,
  );
}

const { version } = manifest;
const options = buildCommand(version).parse(process.argv).opts<StartOptions>();
const read = configReader(options.overrides ?? null);
let logs: AppLogs | null = null;
try {
  logs = beginLogs(options, version, read);
  await run(options, version, read, logs);
} catch (error) {
  tellNotStarted(error, logs?.log ?? terminalLog());
  process.exitCode = 1;
}

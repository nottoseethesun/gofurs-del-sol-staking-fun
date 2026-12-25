/**
 * Entry point of Gofurs del Sol Staking: `npm start`, or the
 * `gofurs-del-sol-staking-fun` command of the installed package.
 *
 * It reads the settings, connects to the chain through the Rpc
 * Decider, and serves the page and its API on this computer only.
 * Nothing in the project runs before this file does: every other
 * module only declares.
 *
 * The app starts only when it can work. A setting that breaks its
 * schema, a page that is not built, a port in use, no rpc endpoint that
 * answers, or a stake pool the chain does not hold: each stops the
 * start with one line that says what to put right.
 *
 * Ctrl+C stops it in order: the server stops listening, the page's
 * open waits are answered, the rpc waits and the price requests end,
 * the requests in flight are answered, and the Sea Creature worker
 * stops.
 * A transaction on its way then still lands or expires on the chain,
 * where the wallet's own history shows it.
 *
 * @module
 */
import type { Server } from "node:http";
import { address as toAddress } from "@solana/kit";
import { connectChain } from "../../../lib/chain/chain-client.ts";
import {
  createTxTracker,
  type TxTracker,
} from "../../../lib/chain/tx-tracker.ts";
import {
  loadCalendarSettings,
  loadHistorySettings,
  loadPriceSettings,
} from "../../../lib/config/feature-settings.ts";
import { ConfigError } from "../../../lib/config/load.ts";
import { loadLogoSettings } from "../../../lib/config/logo-settings.ts";
import { configReader } from "../../../lib/config/read-config.ts";
import { loadRpcSettings } from "../../../lib/config/rpc-settings.ts";
import {
  loadExplorer,
  loadNetwork,
  loadPageSettings,
  loadServerSettings,
  loadTxSettings,
} from "../../../lib/config/settings.ts";
import {
  loadStakingSettings,
  loadStatsSettings,
} from "../../../lib/config/staking-settings.ts";
import { loadSettingsOrReport } from "../../../lib/config/startup.ts";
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
import { writeLine as log } from "../../../lib/log/log-line.ts";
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
  createRpcDecider,
  type RpcDecider,
} from "../../../lib/rpc/rpc-decider.ts";
import { shutDownInOrder, watchForShutdown } from "../../../lib/shutdown.ts";
import { apiBodies } from "../../../lib/staking/api-schema.ts";
import { failureExplainer } from "../../../lib/staking/explain.ts";
import { createPoolHistory } from "../../../lib/staking/history.ts";
import { keptChecker } from "../../../lib/staking/kept-schema.ts";
import { createStakingService } from "../../../lib/staking/service.ts";
import { tokenMarkGetter } from "../../../lib/token-logo/saved-logo.ts";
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
import manifest from "../../../package.json" with { type: "json" };

/** The app's name, as the page and the log show it. */
const APP_NAME = "Gofurs del Sol Staking";

type Settings = NonNullable<ReturnType<typeof loadSettings>>;

/**
 * Loads every setting, or reports the first that is wrong.
 *
 * @param options - The command's options.
 * @returns The settings, or `null` once a problem is reported.
 */
function loadSettings(options: StartOptions) {
  return loadSettingsOrReport("staking", () => {
    const read = configReader(options.overrides ?? null);
    const staking = loadStakingSettings(read);
    const server = loadServerSettings(read);
    return {
      server: { ...server, port: options.port ?? server.port },
      staking,
      network: loadNetwork(staking.network, read),
      explorer: loadExplorer(staking.network, read),
      rpc: loadRpcSettings(staking.network, read),
      tx: loadTxSettings(read),
      stats: loadStatsSettings(read),
      page: loadPageSettings(read),
      logo: loadLogoSettings(staking.mint, read),
      prices: loadPriceSettings(read),
      calendar: loadCalendarSettings(read),
      history: loadHistorySettings(read),
    };
  });
}

/** What runs while the app serves. */
interface Serving {
  readonly decider: RpcDecider;
  readonly server: Server;
  readonly tracker: TxTracker;
  readonly creatures: SeaCreatures;
  readonly prices: UsdPrices;
  /** Ends the price requests under way. */
  readonly stopping: AbortController;
}

/**
 * Stops the app, in order.
 *
 * @param app - What runs.
 * @param signal - The signal that asked for the stop.
 */
async function shutDown(app: Serving, signal: NodeJS.Signals): Promise<void> {
  /*- The server stops listening before anything else stops, so that
      no new request arrives meanwhile. Its requests in flight are
      waited for once what holds them open has ended: the waits for
      news, the rpc waits and the price requests. */
  const requestsAnswered = startClosing(app.server);
  process.exitCode = await shutDownInOrder(
    signal,
    [
      ["the page's waits for news", async () => app.tracker.stop()],
      ["the rpc waits", async () => app.decider.stopWaiting()],
      [
        "the price requests",
        async () => {
          app.prices.stop();
          app.stopping.abort();
        },
      ],
      ["the server", requestsAnswered],
      ["the Sea Creature sizes", async () => app.creatures.close()],
    ],
    log,
    "staking",
  );
}

/**
 * Connects to the chain and serves the page.
 *
 * @param settings - The settings.
 * @param version - The app's version.
 */
async function start(settings: Settings, version: string): Promise<void> {
  const files = appFiles();
  await requirePageBuilt(files.isBuilt, "build");
  const { server, staking, network, explorer, tx, page, logo } = settings;
  /*- The one look for the coin's saved logo. Its answer stands until
      the app stops. */
  const tokenMark = await tokenMarkGetter({
    read: readSavedLogo,
    address: TOKEN_LOGO_ADDRESS,
    text: logo.text,
    limits: logo,
    log,
  });
  /*- The port comes first. A second copy of the app stops here, before
      it asks the chain for anything. */
  const port = await reserve(server, log);
  let creatures: SeaCreatures | null = null;
  try {
    const decider = createRpcDecider({
      settings: settings.rpc,
      genesisHash: network.genesisHash,
      log,
    });
    await decider.start();
    const chain = connectChain(decider);
    const explain = failureExplainer(staking.program);
    const opened = await openSeaCreatures();
    creatures = opened;
    const tracker = createTxTracker({ chain, settings: tx, explain, log });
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
      cacheMs: settings.prices.cacheMs,
      log,
    });
    const history = createPoolHistory({
      chain,
      stakePool: toAddress(staking.stakePool),
      maxPages: settings.history.maxPages,
      retryMs: settings.history.retryMs,
      log,
    });
    const service = createStakingService({
      chain,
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
    log(
      `[staking] ${pool.token.symbol} pool ${staking.stakePool} on ` +
        `${network.label}: slot ${pool.slot}`,
    );
    port.serve(
      createPageHandler({
        listen: server,
        files: SERVED,
        read: async (file) => files.read(file as UiFile),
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
            bodies: apiBodies(),
            readDeadlineMs: page.readDeadlineMs,
            historyDeadlineMs: page.historyDeadlineMs,
            /*- A hand-over holds no more than the page may keep. */
            keptBodyBytes: settings.history.browser.characters + MAX_JSON_BYTES,
          }),
          ...rpcRoutes({ status: decider.status }),
        ],
        log,
      }),
    );
    const serving: Serving = {
      decider,
      server: port.server,
      tracker,
      creatures: opened,
      prices,
      stopping,
    };
    watchForShutdown(
      (signal) => {
        void shutDown(serving, signal);
      },
      log,
      "staking",
    );
    log(`[staking] rpc= ${decider.status().current}`);
    log(
      `[staking] ${APP_NAME} ${version}: open ` +
        `http://${authorityOf(server)} in your browser. Ctrl+C stops ` +
        "the app.",
    );
  } catch (error) {
    await closeServer(port.server);
    await creatures?.close();
    throw error;
  }
}

const { version } = manifest;
const command = buildCommand(version).parse(process.argv);
const settings = loadSettings(command.opts<StartOptions>());
if (settings === null) {
  process.exitCode = 1;
} else {
  try {
    await start(settings, version);
  } catch (error) {
    /*- A setting, the rpc or the pool: one line says what to put right. */
    if (!(error instanceof ConfigError || error instanceof UserError)) {
      throw error;
    }
    log(`[staking] ${error.message}`);
    process.exitCode = 1;
  }
}

/**
 * Starts the app, and has it show each new build of its page while it runs.
 *
 * A watch over the page's source builds the page again at each change
 * (`scripts/build-watch/watch-page.ts`). The app is told of each new build,
 * and reads the page's files again (`lib/launcher/client-built.ts`). It is
 * never started again for one. So the person only reloads the page in the
 * browser.
 *
 * The app is started as the installed command starts it
 * (`lib/launcher/launch.ts`): each signal that asks for a stop is passed on
 * to it, and this command ends when the app does, with its exit code. The
 * watch ends then too.
 *
 * @module
 */
import {
  tellClientBuilt,
  type Hearer,
} from "../../lib/launcher/client-built.ts";
import {
  launch,
  type LaunchHost,
  type LaunchPlan,
  type Started,
} from "../../lib/launcher/launch.ts";
import type { ClientWatch } from "../build-page/build-client.ts";

/** What starts the app, and what watches its page. */
export interface StartWatchedDeps {
  /** The app, and its options. */
  readonly plan: LaunchPlan;
  /** The process this command runs in. */
  readonly host: LaunchHost;
  /** Starts the app's process, which can be told something. */
  readonly start: (args: ReadonlyArray<string>) => Started & Hearer;
  /**
   * Watches the page's source. It calls what it is given whenever the page
   * was built again.
   */
  readonly watch: (changed: () => void) => Promise<ClientWatch>;
}

/**
 * Starts the app beside a watch over its page. The watch begins first. So
 * the app starts with the newest page, and hears of each later one.
 *
 * @param deps - What starts the app, and what watches its page.
 */
export async function startWatched(deps: StartWatchedDeps): Promise<void> {
  const { plan, host, start, watch } = deps;
  let app: Hearer | null = null;
  const watching = await watch(() => {
    if (app !== null) {
      tellClientBuilt(app);
    }
  });
  launch(plan, {
    ...host,
    start: (args) => {
      const started = start(args);
      app = started;
      return started;
    },
    /*- The launcher sets the exit code once, when the app has ended or
        could not be started. */
    setExitCode: (code) => {
      host.setExitCode(code);
      void watching.stop();
    },
  });
}
